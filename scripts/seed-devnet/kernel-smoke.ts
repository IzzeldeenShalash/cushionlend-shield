import assert from "node:assert/strict";
import type { MeshWallet } from "@meshsdk/core";
import { toScriptRef } from "@meshsdk/core-cst";
import type { GiftCardContract } from "../../off-chain/src/contract.js";
import type { YaciLedgerProvider } from "../../off-chain/src/provider/index.js";
import {
  buildTransaction,
  type TransactionPlan,
} from "../../off-chain/src/tx/index.js";
import {
  waitFor,
  waitForTransaction,
} from "../../tests/e2e/fixtures/wallets.js";

const ada = (quantity: bigint) => ({ unit: "lovelace", quantity });

export async function runKernelSmoke(
  provider: YaciLedgerProvider,
  wallet: MeshWallet,
  address: string,
  scaffold: GiftCardContract,
) {
  async function fundingPlan() {
    const tip = await provider.getTip();
    const walletOutputs = (await provider.getUtxos(address)).filter(
      ({ output }) =>
        !output.scriptHash && !output.plutusData && !output.dataHash,
    );
    const collateral = walletOutputs.find(
      ({ output }) =>
        output.amount.length === 1 &&
        output.amount[0]?.unit === "lovelace" &&
        output.amount[0].quantity === "6000000",
    );
    if (!collateral) throw new Error("Missing dedicated kernel collateral.");
    const funding = walletOutputs
      .filter(
        ({ input }) =>
          input.txHash !== collateral.input.txHash ||
          input.outputIndex !== collateral.input.outputIndex,
      )
      .map(({ input }) => input);
    return {
      chain: provider.chain,
      validity: { lowerSlot: tip.slot, upperSlot: tip.slot + 100 },
      funding,
      collateral: [collateral.input],
      changeAddress: address,
      requiredSigners: [],
      maxFee: 1_000_000n,
      maxCollateral: 2_000_000n,
    };
  }

  const base = await fundingPlan();
  const seed = base.funding[0];
  if (!seed) throw new Error("Missing wallet seed.");
  const scripts = scaffold.getScripts("stage10-kernel", seed);
  const mintScript = toScriptRef({
    version: "V3",
    code: scripts.giftCardScript,
  }).toCbor();
  const spendScript = toScriptRef({
    version: "V3",
    code: scripts.redeemScript,
  }).toCbor();
  const initial: TransactionPlan = {
    ...base,
    requiredFunding: [seed],
    lockedInputs: [],
    outputs: [
      {
        address: scripts.redeemAddress,
        value: [ada(3_500_000n), { unit: scripts.unit, quantity: 1n }],
        datum: { kind: "inline", cbor: "d87980" },
      },
      { address, value: [ada(5_000_000n)], referenceScript: mintScript },
    ],
    mint: [{ unit: scripts.unit, quantity: 1n }],
    mintPolicies: [
      {
        policy: scripts.policyId,
        witness: {
          source: { kind: "direct", script: mintScript },
          redeemer: "d87980",
        },
      },
    ],
  };
  const mint = await buildTransaction(initial, provider);
  assert.equal(mint.evaluation.length, 1);
  assert.equal(
    mint.inspection.totalCollateral,
    (mint.inspection.fee * 150n + 99n) / 100n,
  );
  const mintHash = await provider.submitTx(
    await wallet.signTx(mint.unsignedCbor, false, true),
  );
  assert.equal(mintHash, mint.inspection.bodyHash);
  await waitForTransaction(provider, mintHash);
  const locked = await waitFor("kernel script output", () =>
    provider.getUtxoByRef({ txHash: mintHash, outputIndex: 0 }),
  );
  const reference = { txHash: mintHash, outputIndex: 1 };
  assert.equal(locked.output.plutusData, "d87980");
  assert.equal(await provider.getScriptRef(reference), mintScript);

  const burn = await buildTransaction(
    {
      ...(await fundingPlan()),
      lockedInputs: [
        {
          ref: locked.input,
          address: scripts.redeemAddress,
          value: [ada(3_500_000n), { unit: scripts.unit, quantity: 1n }],
          datum: { kind: "inline", cbor: "d87980" },
          witness: {
            source: { kind: "direct", script: spendScript },
            redeemer: "d87980",
          },
        },
      ],
      outputs: [{ address, value: [ada(3_500_000n)] }],
      mint: [{ unit: scripts.unit, quantity: -1n }],
      mintPolicies: [
        {
          policy: scripts.policyId,
          witness: {
            source: {
              kind: "reference",
              ref: reference,
              hash: scripts.policyId,
            },
            redeemer: "d87a80",
          },
        },
      ],
    },
    provider,
  );
  assert.equal(burn.evaluation.length, 2);
  const burnHash = await provider.submitTx(
    await wallet.signTx(burn.unsignedCbor, false, true),
  );
  assert.equal(burnHash, burn.inspection.bodyHash);
  await waitForTransaction(provider, burnHash);
  assert.equal(await provider.getUtxoByRef(locked.input), null);
  assert.ok(await provider.getUtxoByRef({ txHash: burnHash, outputIndex: 0 }));
  const format = (value: unknown) =>
    JSON.stringify(value, (_, field) =>
      typeof field === "bigint" ? field.toString() : field,
    );
  console.log(
    `Shield kernel evidence ${format({
      mint: {
        txHash: mintHash,
        fee: mint.inspection.fee,
        evaluation: mint.evaluation,
        collateral: mint.inspection.totalCollateral,
      },
      burn: {
        txHash: burnHash,
        fee: burn.inspection.fee,
        evaluation: burn.evaluation,
        collateral: burn.inspection.totalCollateral,
        reference,
      },
    })}`,
  );
}
