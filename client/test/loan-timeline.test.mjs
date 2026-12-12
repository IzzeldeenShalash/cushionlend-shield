import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loanTimeline,
  originalCollateral,
  receiptTotals,
  SLOT_ZERO_MS,
  slotToMs,
  utcText,
} from "../dist/features/loans/timeline.js";

const ID = "1".repeat(64);
const NEXT = "2".repeat(64);
const tx = (c) => c.repeat(64);
const loan = (over = {}) => ({
  loanId: ID,
  status: "closed",
  version: "2",
  borrower: "b".repeat(56),
  lender: "l".repeat(56),
  protectors: [
    {
      protector: "p".repeat(56),
      originalReserve: "300",
      remainingReserve: "150",
      premiumPaid: "18",
    },
    {
      protector: "q".repeat(56),
      originalReserve: "200",
      remainingReserve: "100",
      premiumPaid: "12",
    },
  ],
  originalPrincipal: "1000",
  originalInterest: "50",
  remainingDebt: "525",
  // 100 ADA at opening, 47.5 released by the partial repayment.
  remainingCollateralLovelace: "52500000",
  startedAtMs: String(slotToMs("1000")),
  maturityMs: String(slotToMs("2000000")),
  refinanceFrom: null,
  ...over,
});
const step = (
  c,
  action,
  height,
  slot,
  flows = {},
  versions = [null, null],
) => ({
  eventId: `${c}:${action}`,
  action,
  txHash: tx(c),
  blockHeight: height,
  slot: String(slot),
  priorVersion: versions[0],
  newVersion: versions[1],
  flows,
});
const created = step("a", "agreement-created", 10, 1000, {}, [null, "0"]);
const partial = step(
  "b",
  "agreement-updated",
  20,
  5000,
  {
    updateAction: "PartialTag",
    "tokens:Repayment": "525",
    "lovelace:Repayment": "1500000",
    "lovelace:Collateral": "47500000",
    "tokens:Reserve": "250",
    debtDelta: "-525",
    collateralDelta: "-47500000",
  },
  ["0", "1"],
);
const sale = step(
  "c",
  "agreement-updated",
  30,
  6000,
  {
    updateAction: "AssignLenderTag",
    "tokens:Purchase": "540",
    debtDelta: "0",
    collateralDelta: "0",
  },
  ["1", "2"],
);
const repaid = step(
  "d",
  "agreement-closed",
  40,
  7000,
  {
    closeAction: "RepayTag",
    "tokens:Repayment": "525",
    "lovelace:Collateral": "52500000",
    "tokens:Reserve": "250",
    "lovelace:StateDeposit": "3000000",
  },
  ["2", null],
);

test("ledger time: Preprod slot zero plus one second per slot", () => {
  assert.equal(slotToMs("0"), SLOT_ZERO_MS);
  assert.equal(utcText(slotToMs("86400")), "2022-06-21 00:00:00 UTC");
});

test("collateral at opening is the current one less every recorded change", () => {
  assert.equal(
    originalCollateral(loan(), [created, partial, sale]),
    100_000_000n,
  );
  // A change the index did not record makes it unknown, never guessed.
  const bare = { ...partial, flows: { updateAction: "PartialTag" } };
  assert.equal(originalCollateral(loan(), [created, bare]), null);
  assert.equal(originalCollateral(loan(), []), 52_500_000n);
});

test("every transition becomes a step, oldest first, with tagged amounts", () => {
  // Out of order on input; ordered by block on output.
  const entries = loanTimeline(loan(), [repaid, sale, created, partial], null);
  assert.deepEqual(
    entries.map((e) => [e.kind, e.title]),
    [
      ["origination", "Agreement opened"],
      ["protection", "Protector 1 committed"],
      ["protection", "Protector 2 committed"],
      ["partial", "Partial repayment"],
      ["sale", "Lender position sold"],
      ["repayment", "Repaid in full"],
    ],
  );
  const [open, p1, , part, sold, full] = entries;
  assert.deepEqual(
    open.amounts.map((a) => [a.label, a.unit, a.value]),
    [
      ["Principal", "token", 1000n],
      ["Interest", "token", 50n],
      ["Collateral locked", "lovelace", 100_000_000n],
    ],
  );
  assert.equal(open.atMs, slotToMs("1000"));
  assert.equal(open.txHash, tx("a"));
  assert.equal(open.version, "created at 0");
  assert.equal(open.detail, "2 protectors committed reserves.");
  // Commitments share the origination's transaction and time.
  assert.deepEqual(
    [p1.txHash, p1.atMs, p1.amounts.map((a) => [a.label, a.value])],
    [
      tx("a"),
      open.atMs,
      [
        ["Reserve", 300n],
        ["Premium paid", 18n],
      ],
    ],
  );
  assert.deepEqual(
    part.amounts.map((a) => [a.label, a.unit, a.value]),
    [
      ["Repaid", "token", 525n],
      ["Collateral released", "lovelace", 47_500_000n],
      ["Reserve returned", "token", 250n],
    ],
  );
  assert.equal(part.version, "0 → 1");
  assert.deepEqual(
    sold.amounts.map((a) => [a.label, a.value]),
    [["Sale price", 540n]],
  );
  assert.deepEqual(
    full.amounts.map((a) => [a.label, a.unit, a.value]),
    [
      ["Repaid", "token", 525n],
      ["Collateral returned", "lovelace", 52_500_000n],
      ["Reserve returned", "token", 250n],
      ["State deposit returned", "lovelace", 3_000_000n],
    ],
  );
  assert.equal(full.version, "2 → closed");
});

test("without settlement tags a partial repayment reads the state deltas", () => {
  const untagged = {
    ...partial,
    flows: {
      updateAction: "PartialTag",
      debtDelta: "-400",
      collateralDelta: "-1000000",
    },
  };
  const [, , , part] = loanTimeline(loan(), [created, untagged], null);
  assert.deepEqual(
    part.amounts.map((a) => [a.label, a.value]),
    [
      ["Repaid", 400n],
      ["Collateral released", 1_000_000n],
    ],
  );
});

test("claim, refinance and sale of a protector position", () => {
  const claim = step("e", "agreement-closed", 50, 9000, {
    closeAction: "DefaultTag",
    "lovelace:DefaultProceeds": "52500000",
    "tokens:DefaultProceeds": "250",
    "lovelace:StateDeposit": "3000000",
  });
  const claimed = loanTimeline(
    loan({ protectors: [] }),
    [created, claim],
    null,
  );
  assert.deepEqual(
    claimed.map((e) => e.kind),
    ["origination", "claim"],
  );
  assert.equal(claimed[0].detail, "0 protectors committed reserves.");
  assert.deepEqual(
    claimed[1].amounts.map((a) => [a.label, a.unit, a.value]),
    [
      ["Collateral claimed", "lovelace", 52_500_000n],
      ["Reserves paid to the lender", "token", 250n],
      ["State deposit returned", "lovelace", 3_000_000n],
    ],
  );

  const refi = step("f", "agreement-closed", 50, 9000, {
    closeAction: "RefinanceTag",
    "tokens:Repayment": "525",
  });
  const [, last] = loanTimeline(
    loan({ protectors: [] }),
    [created, refi],
    NEXT,
  );
  assert.deepEqual(
    [last.kind, last.title, last.link],
    [
      "refinance",
      "Refinanced",
      { loanId: NEXT, label: "Replaced by agreement" },
    ],
  );
  // The successor opens "by refinance" and links back.
  const [opened] = loanTimeline(
    loan({ loanId: NEXT, refinanceFrom: ID, protectors: [] }),
    [created],
    null,
  );
  assert.deepEqual(
    [opened.title, opened.link],
    ["Opened by refinance", { loanId: ID, label: "Replaces agreement" }],
  );

  const protectorSale = step("g", "agreement-updated", 60, 9100, {
    updateAction: "AssignProtectorTag",
    "tokens:Purchase": "120",
  });
  const [s] = loanTimeline(loan(), [protectorSale], null);
  assert.deepEqual([s.kind, s.title], ["sale", "Protector position sold"]);
});

test("unclassified steps are shown as such, with no invented amounts", () => {
  const odd = step("h", "agreement-updated", 70, 9200, {
    updateAction: "unknown",
  });
  const shut = step("i", "agreement-closed", 80, 9300, {
    closeAction: "unknown",
  });
  const entries = loanTimeline(loan(), [odd, shut], null);
  assert.deepEqual(
    entries.map((e) => [e.kind, e.title, e.amounts.length]),
    [
      ["update", "Agreement updated", 0],
      ["close", "Agreement closed", 0],
    ],
  );
  // A malformed amount is dropped, not parsed loosely.
  const bad = step("j", "agreement-updated", 90, 9400, {
    updateAction: "PartialTag",
    "tokens:Repayment": "12abc",
  });
  assert.deepEqual(loanTimeline(loan(), [bad], null)[0].amounts, []);
  assert.deepEqual(loanTimeline(loan(), [], null), []);
});

test("receipt totals sum the timeline exactly", () => {
  const entries = loanTimeline(loan(), [created, partial, sale, repaid], null);
  assert.deepEqual(receiptTotals(entries), {
    repaid: 1050n,
    collateralReturned: 100_000_000n,
    collateralClaimed: 0n,
    premiums: 30n,
    sales: 1,
  });
});
