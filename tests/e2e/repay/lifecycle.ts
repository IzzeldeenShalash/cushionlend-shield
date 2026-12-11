import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decodeAbi, encodeAbi } from "@cushionlend/shared";
import { type MeshWallet, resolvePaymentKeyHash } from "@meshsdk/core";
import { deserializeTx, vkeyWitnessSetFor } from "@meshsdk/core-cst";
import type {
  DevnetIdentity,
  TxRef,
  YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import { referenceKey } from "../../../off-chain/src/query/index.js";
import { RepaymentVault } from "../../../off-chain/src/tx/repay.js";
import { waitFor, waitForTransaction } from "../fixtures/wallets.js";
import {
  fixtureDeployment,
  indexed,
  type publishShieldScript,
  type runOrigination,
  walletPlan,
} from "../origination/lifecycle.js";
import type { runProtectedOrigination } from "../protected/lifecycle.js";

type Account = { readonly wallet: MeshWallet; readonly address: string };
type Mode = "local" | "prepare" | "submit" | "status";

export async function cli(
  mode: Mode,
  request: object,
  command: "repay" | "default" = "repay",
) {
  const env = { ...process.env, CARDANO_NETWORK: "devnet" };
  for (const key of [
    "YACI_ADMIN_URL",
    "BLOCKFROST_PROJECT_ID",
    "MNEMONIC",
    "MONGODB_URI",
    "DATABASE_URL",
  ] as const)
    Reflect.deleteProperty(env, key);
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(new URL("../../../off-chain/src/cli.ts", import.meta.url)),
      command,
      mode,
    ],
    {
      cwd: fileURLToPath(new URL("../../../", import.meta.url)),
      env,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  const completed = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  child.stdin.end(
    JSON.stringify(request, (_, value) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  );
  const exit = await completed;
  if (exit !== 0) return { ok: false, exit, stderr } as const;
  return {
    ok: true,
    exit: 0,
    response: JSON.parse(stdout) as {
      status: string;
      txHash?: string;
      unsignedCbor?: string;
      bodyHash?: string;
      requiredWitnesses?: string[];
    },
  } as const;
}

export async function runRepayments(
  provider: YaciLedgerProvider,
  identity: DevnetIdentity,
  borrower: Account,
  borrowerWords: string[],
  lender: Account,
  unit: string,
  anchor: TxRef,
  published: Awaited<ReturnType<typeof publishShieldScript>>,
  unprotected: Awaited<ReturnType<typeof runOrigination>>,
  protectedLoan: Awaited<ReturnType<typeof runProtectedOrigination>>,
) {
  const deployment = fixtureDeployment(unit, anchor);
  const vault = new RepaymentVault(provider.chain, deployment, published.ref);
  const borrowerKey = resolvePaymentKeyHash(borrower.address);
  const bound = {
    chain: identity,
    deploymentCbor: encodeAbi("config", deployment),
    scriptRef: published.ref,
  };

  async function close(target: typeof unprotected, mode: "local" | "external") {
    const live = await vault.read(provider, target.ref);
    assert.equal(live.status, "authenticated");
    const state = live.state;
    const base = await walletPlan(provider, borrower);
    const wallet = {
      ...base,
      funding: base.funding.filter(
        (ref) => referenceKey(ref) !== referenceKey(protectedLoan.collateral),
      ),
      collateral: [protectedLoan.collateral],
      validity: {
        lowerSlot: base.validity.lowerSlot,
        upperSlot: base.validity.lowerSlot + 28,
      },
    };
    const request = {
      agreement: target.ref,
      expectedId: target.id,
      maxPayoutTopUp: 5_000_000n,
    };
    await assert.rejects(
      vault.buildRepay(
        provider,
        {
          ...wallet,
          validity: {
            ...wallet.validity,
            upperSlot: wallet.validity.lowerSlot + 120,
          },
        },
        request,
      ),
      /interval must end by maturity/,
    );
    await assert.rejects(
      vault.buildRepay(
        provider,
        { ...wallet, changeAddress: lender.address },
        request,
      ),
      /requires the borrower key/,
    );
    const expected = await vault.buildRepay(provider, wallet, request);
    const { inspection } = expected.transaction;
    assert.deepEqual(inspection.signers, [borrowerKey]);
    assert.deepEqual(inspection.mint, [
      { unit: target.authUnit, quantity: -1n },
    ]);
    const scriptIndex = inspection.inputs.findIndex(
      (ref) => referenceKey(ref) === referenceKey(target.ref),
    );
    assert.ok(scriptIndex >= 0);
    assert.deepEqual(
      expected.transaction.evaluation.map(({ purpose }) => purpose).sort(),
      ["MINT:0", `SPEND:${scriptIndex}`],
    );

    let result: Awaited<ReturnType<typeof cli>>;
    if (mode === "local") {
      result = await cli("local", {
        ...bound,
        wallet,
        request,
        mnemonic: borrowerWords,
      });
    } else {
      const preparation = await cli("prepare", { ...bound, wallet, request });
      assert.ok(preparation.ok);
      const { unsignedCbor, bodyHash, requiredWitnesses } =
        preparation.response;
      assert.equal(preparation.response.status, "awaiting-signature");
      assert.equal(bodyHash, inspection.bodyHash);
      assert.deepEqual(requiredWitnesses, [borrowerKey]);
      assert.ok(unsignedCbor && bodyHash);
      const signed = await borrower.wallet.signTx(unsignedCbor, false, true);
      const vkeys = deserializeTx(signed).witnessSet().vkeys()?.values();
      assert.ok(vkeys?.length);
      const witnessSetCbor = vkeyWitnessSetFor(unsignedCbor, vkeys);
      const missing = await cli("submit", {
        ...bound,
        wallet,
        request,
        bodyHash,
        witnessSetCbor: "a0",
      });
      assert.ok(!missing.ok && /signature is missing/.test(missing.stderr));
      result = await cli("submit", {
        ...bound,
        wallet,
        request,
        bodyHash,
        witnessSetCbor,
      });
    }
    if (!result.ok) {
      // The CLI failure may include transaction or signer internals. The outer
      // fixture reports only this fixed error and its source line.
      throw new Error("Standalone repayment command failed.");
    }
    assert.equal(result.response.status, "submitted");
    const hash = result.response.txHash;
    assert.equal(hash, inspection.bodyHash);
    assert.ok(hash);
    const confirmed = await waitForTransaction(provider, hash);
    assert.equal(confirmed.fee, inspection.fee);
    const tagged = [];
    const expectedRoles = [
      "Repayment",
      "Collateral",
      ...(state.protectors.length ? ["Reserve"] : []),
      "StateDeposit",
    ];
    for (const [index, role] of expectedRoles.entries()) {
      const ref = { txHash: hash, outputIndex: index };
      const confirmedOutput = await indexed(provider, ref);
      const planned = inspection.outputs[index];
      assert.ok(planned && confirmedOutput.output.plutusData);
      const tag = decodeAbi("tag", confirmedOutput.output.plutusData, "ledger");
      assert.equal(tag.action.kind, "RepayTag");
      assert.equal(tag.role.kind, role);
      assert.equal(tag.entity_id, state.id);
      assert.equal(confirmedOutput.output.address, planned.address);
      assert.deepEqual(
        Object.fromEntries(
          confirmedOutput.output.amount.map(({ unit, quantity }) => [
            unit,
            BigInt(quantity),
          ]),
        ),
        Object.fromEntries(
          planned.value.map(({ unit, quantity }) => [unit, quantity]),
        ),
      );
      tagged.push({
        ref,
        role,
        address: confirmedOutput.output.address,
        value: confirmedOutput.output.amount,
      });
    }
    const economic = [
      [unit, state.remaining_debt],
      ["lovelace", state.remaining_collateral_ada],
      ...state.protectors.map(
        ({ remaining_reserve }) => [unit, remaining_reserve] as const,
      ),
      ["lovelace", state.deposits[0]?.lovelace],
    ] as const;
    for (const [index, [asset, amount]] of economic.entries()) {
      const quantity: string | undefined = tagged[index]?.value.find(
        (entry) => entry.unit === asset,
      )?.quantity;
      assert.equal(
        BigInt(quantity ?? "0"),
        (amount ?? 0n) +
          (asset === "lovelace"
            ? (expected.transaction.outputFunding[index] ?? 0n)
            : 0n),
      );
    }
    await waitFor("closed agreement consumed", async () =>
      (await vault.read(provider, target.ref)).status === "spent-or-missing"
        ? true
        : null,
    );
    const successors = (await provider.getUtxos(vault.address)).filter(
      ({ output }) =>
        output.amount.some(({ unit }) => unit === target.authUnit),
    );
    assert.deepEqual(successors, []);
    assert.ok(await provider.getUtxoByRef(protectedLoan.collateral));
    await assert.rejects(
      vault.buildRepay(provider, wallet, request),
      /unavailable or spent/,
    );
    return {
      mode,
      spent: target.ref,
      authUnit: target.authUnit,
      txHash: hash,
      block: confirmed.block,
      fee: confirmed.fee.toString(),
      payouts: tagged,
      budgets: expected.transaction.evaluation.map(
        ({ purpose, mem, steps }) => ({
          purpose,
          mem: mem.toString(),
          steps: steps.toString(),
        }),
      ),
    };
  }

  const plain = await close(unprotected, "local");
  const shielded = await close(protectedLoan, "external");
  console.log(
    `Shield repayment evidence ${JSON.stringify({
      published,
      plain,
      shielded,
      directCli: true,
      borrowerOnly: true,
      signedExternalWitnessSet: true,
      appServerRequired: false,
      databaseRequired: false,
      administrativeEndpointRequired: false,
      replayRejected: true,
    })}`,
  );
}
