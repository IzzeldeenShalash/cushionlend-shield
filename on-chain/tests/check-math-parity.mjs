import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PlutusData, PlutusList } from "@meshsdk/core-cst";
import {
  loanBalance,
  minAdaTopUp,
  partialRepay,
  refinance,
} from "../../packages/shared/dist/index.js";

const {
  performing,
  partial,
  protectorCases,
  refinance: renewal,
} = JSON.parse(
  readFileSync(
    new URL("../../tests/fixtures/economics/vectors.json", import.meta.url),
    "utf8",
  ),
);
const evidence = new URL("./math-parity.json", import.meta.url);
const scratch = mkdtempSync(join(tmpdir(), "shield-math-"));
const key = (byte) => byte.toString(16).padStart(2, "0").repeat(28);

function terms({ principal, interest, collateral, reserves, premiums }) {
  return {
    lender: key(1),
    borrower: key(2),
    asset: `${key(33)}0102`,
    principal,
    interest,
    collateral,
    minReserve: 0n,
    maxReserve: principal + interest,
    maxPremium: 30_000_000n,
    protectors: reserves.map((reserve, index) => ({
      owner: key(index + 3),
      reserve,
      premium: premiums[index],
    })),
  };
}

function aiken(args) {
  const run = spawnSync("aiken", args, { encoding: "utf8" });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(run.stderr || run.stdout);
  return JSON.parse(run.stdout);
}

function uplc(value) {
  if (Array.isArray(value))
    return `(con data (List [${value.map((integer) => `I ${integer}`).join(", ")}]))`;
  return `(con data (I ${value}))`;
}

const cases = [];

function check(name, type, args, expected) {
  const program = join(scratch, `${type}.cbor`);
  if (!programs.has(type)) {
    const exported = aiken([
      "export",
      "-m",
      "shield/math_parity",
      "-n",
      type,
      "on-chain",
    ]);
    writeFileSync(program, exported.compiledCode, "utf8");
    programs.add(type);
  }
  const result = aiken(["uplc", "eval", "-c", program, ...args.map(uplc)]);
  const measured = /#([a-f0-9]+)\s*\)$/.exec(result.result)?.[1];
  const numbers = new PlutusList();
  for (const quantity of expected) numbers.add(PlutusData.newInteger(quantity));
  const cbor = PlutusData.newList(numbers).toCbor();
  assert.equal(measured, cbor, name);
  cases.push({ name, cbor, amounts: expected.map(String) });
}

function partialCheck(name, input, payments, fixture) {
  const before = loanBalance(terms(input), undefined, [
    { owner: key(2), lovelace: 2_400_000n },
  ]);
  const after = payments.reduce(
    (state, payment) => partialRepay(state, payment, 1n).successor,
    before,
  );
  const expected = [
    after.debt,
    after.collateral,
    before.collateral - after.collateral,
    ...after.protectors.map(({ remainingReserve }) => remainingReserve),
    ...before.protectors.map(
      ({ remainingReserve }, index) =>
        remainingReserve - after.protectors[index].remainingReserve,
    ),
  ];
  if (fixture) assert.deepEqual(expected, fixture, name);
  check(
    name,
    "partial_vector",
    [
      input.principal,
      input.interest,
      input.collateral,
      input.reserves,
      payments,
    ],
    expected,
  );
}

function refinanceCheck(name, current, nextTerms, expectedCashFlows) {
  const { transfers } = refinance(current, nextTerms, 0n, []);
  const amount = (purpose, from, to) =>
    transfers
      .filter(
        (entry) =>
          entry.purpose === purpose &&
          entry.from.kind === from &&
          entry.to.kind === to,
      )
      .reduce((sum, entry) => sum + entry.amount, 0n);
  const numbers = [
    amount("repayment", "offer", "wallet"),
    amount("principal", "offer", "wallet"),
    amount("collateral", "current-vault", "successor-vault"),
    amount("collateral", "wallet", "successor-vault"),
    amount("collateral", "current-vault", "wallet"),
  ];
  assert.deepEqual(numbers, expectedCashFlows, name);
  check(
    name,
    "refinance_vector",
    [
      current.debt,
      nextTerms.principal,
      current.collateral,
      nextTerms.collateral,
    ],
    numbers,
  );
}

const programs = new Set();
try {
  const original = {
    principal: BigInt(performing.principal),
    interest: BigInt(performing.interest),
    collateral: BigInt(performing.collateral),
    reserves: performing.reserves.map(BigInt),
    premiums: performing.premiums.map(BigInt),
  };
  const golden = [
    partial.debt,
    partial.collateral,
    partial.releasedCollateral,
    ...partial.reserves,
    ...partial.releasedReserves,
  ].map(BigInt);
  partialCheck(
    "published-partial",
    original,
    [BigInt(partial.payment)],
    golden,
  );
  partialCheck(
    "published-split-partial",
    original,
    partial.split.map(BigInt),
    golden,
  );
  for (const sample of protectorCases) {
    const input = {
      ...original,
      reserves: sample.reserves.map(BigInt),
      premiums: sample.premiums.map(BigInt),
    };
    const state = loanBalance(terms(input));
    const count = input.reserves.length;
    const totals = [state.initialDebt, state.totalReserve, state.totalPremium];
    assert.deepEqual(
      totals,
      [performing.debt, sample.defaultReserve, sample.totalPremium].map(BigInt),
    );
    check(
      `origination-totals-${count}`,
      "terms_vector",
      [input.principal, input.interest, input.reserves, input.premiums],
      totals,
    );
    partialCheck(`partial-${count}-protectors`, input, [
      BigInt(partial.payment),
    ]);
  }
  partialCheck(
    "edge-of-v1-quantity-envelope",
    {
      principal: (1n << 63n) - 3n,
      interest: 2n,
      collateral: 44_999_999_997_599_999n,
      reserves: [1n],
      premiums: [0n],
    },
    [1_337n],
  );
  partialCheck(
    "one-lovelace-rounding",
    {
      principal: 3n,
      interest: 0n,
      collateral: 1n,
      reserves: [1n],
      premiums: [0n],
    },
    [1n],
  );
  const initial = terms(original);
  for (const payment of [
    0n,
    BigInt(performing.debt),
    BigInt(performing.debt) + 1n,
  ]) {
    assert.throws(() => partialRepay(loanBalance(initial), payment, 1n));
    check(
      `rejected-partial-${payment}`,
      "partial_vector",
      [
        original.principal,
        original.interest,
        original.collateral,
        original.reserves,
        [payment],
      ],
      [],
    );
  }
  const old = loanBalance(
    { ...initial, collateral: BigInt(renewal.oldInitialCollateral) },
    BigInt(renewal.oldDebt),
  );
  const newLoan = {
    ...initial,
    principal: BigInt(renewal.newPrincipal),
    maxReserve: BigInt(performing.totalReserve),
  };
  refinanceCheck(
    "refinance-top-up",
    old,
    { ...newLoan, collateral: BigInt(renewal.newCollateral) },
    [
      renewal.oldDebt,
      renewal.borrowerSurplus,
      renewal.oldCollateral,
      renewal.borrowerTopUp,
      "0",
    ].map(BigInt),
  );
  refinanceCheck(
    "refinance-refund",
    old,
    { ...newLoan, collateral: BigInt(renewal.lowerCollateral) },
    [
      renewal.oldDebt,
      renewal.borrowerSurplus,
      renewal.lowerCollateral,
      "0",
      renewal.borrowerCollateralRefund,
    ].map(BigInt),
  );
  const insufficient = BigInt(renewal.insufficientPrincipal);
  assert.throws(
    () =>
      refinance(
        old,
        {
          ...newLoan,
          principal: insufficient,
          collateral: BigInt(renewal.newCollateral),
          maxReserve: BigInt(performing.totalReserve),
        },
        0n,
        [],
      ),
    /sufficient new principal/,
  );
  check(
    "refinance-rejects-underfunding",
    "refinance_vector",
    [old.debt, insufficient, old.collateral, BigInt(renewal.newCollateral)],
    [],
  );
  for (const [economic, minimum] of [
    [0n, 1_570_000n],
    [1_400_000n, 1_570_000n],
    [1_570_001n, 1_570_000n],
  ]) {
    check(
      `minimum-ada-${economic}`,
      "top_up_vector",
      [economic, minimum],
      [minAdaTopUp(economic, minimum)],
    );
  }
  const data = `${JSON.stringify({ fixtureVersion: 1, cases }, null, 2)}\n`;
  if (process.argv.includes("--write")) writeFileSync(evidence, data, "utf8");
  else
    assert.equal(readFileSync(evidence, "utf8").replaceAll("\r\n", "\n"), data);
  console.log(
    `Matched ${cases.length} byte-for-byte Aiken/TypeScript settlement math vectors.`,
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
