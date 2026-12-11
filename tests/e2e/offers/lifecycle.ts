import assert from "node:assert/strict";
import { decodeAbi, encodeAbi } from "@cushionlend/shared";
import {
  type MeshWallet,
  resolvePaymentKeyHash,
  serializeNativeScript,
} from "@meshsdk/core";
import { HexBlob, NativeScript, Script } from "@meshsdk/core-cst";
import type {
  TxRef,
  YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import {
  type BuiltTransaction,
  buildTransaction,
} from "../../../off-chain/src/tx/index.js";
import {
  type LenderOfferTerms,
  LenderOfferVault,
} from "../../../off-chain/src/tx/offers.js";
import {
  assertSingleSpendEvaluation,
  waitFor,
  waitForTransaction,
} from "../fixtures/wallets.js";

const ada = (quantity: bigint) => ({ unit: "lovelace", quantity });
type Account = { readonly wallet: MeshWallet; readonly address: string };

export async function runOfferLifecycle(
  provider: YaciLedgerProvider,
  lender: Account,
  borrower: Account,
  principalUnit: string,
  anchor: TxRef,
  scriptRef: TxRef,
) {
  const vault = new LenderOfferVault(
    provider.chain,
    {
      kind: "DeploymentConfig",
      deployment_anchor: {
        kind: "OutputReference",
        transaction_id: anchor.txHash,
        output_index: BigInt(anchor.outputIndex),
      },
      network_profile: { kind: "Devnet" },
      principal_asset: {
        kind: "AssetId",
        policy_id: principalUnit.slice(0, 56),
        asset_name: principalUnit.slice(56),
      },
      asset_lane: { kind: "Native" },
    },
    scriptRef,
  );
  let collateral: TxRef | undefined;
  async function walletPlan(account: Account, slots = 25) {
    const all = await provider.getUtxos(account.address);
    const funding = all
      .filter(
        ({ input, output }) =>
          !output.plutusData &&
          !output.dataHash &&
          !output.scriptHash &&
          (!collateral ||
            input.txHash !== collateral.txHash ||
            input.outputIndex !== collateral.outputIndex),
      )
      .map(({ input }) => input);
    const tip = await provider.getTip();
    return {
      chain: provider.chain,
      validity: { lowerSlot: tip.slot, upperSlot: tip.slot + slots },
      changeAddress: account.address,
      funding,
      collateral: account === lender && collateral ? [collateral] : [],
      maxFee: 2_000_000n,
      maxCollateral: 3_000_000n,
    };
  }

  async function submit(transaction: BuiltTransaction) {
    transaction.verify(transaction.unsignedCbor);
    const hash = await provider.submitTx(
      await lender.wallet.signTx(transaction.unsignedCbor, false, true),
    );
    assert.equal(hash, transaction.inspection.bodyHash);
    const confirmed = await waitForTransaction(provider, hash);
    assert.ok(confirmed.fee > 0n);
    return { hash, block: confirmed.block, fee: confirmed.fee.toString() };
  }

  async function confirmedOutput(ref: TxRef) {
    return waitFor("confirmed offer output", () => provider.getUtxoByRef(ref));
  }

  const setup = await buildTransaction(
    {
      ...(await walletPlan(lender)),
      lockedInputs: [],
      outputs: [{ address: lender.address, value: [ada(7_000_000n)] }],
      mint: [],
      mintPolicies: [],
      requiredSigners: [],
    },
    provider,
  );
  collateral = { txHash: (await submit(setup)).hash, outputIndex: 0 };
  await confirmedOutput(collateral);

  const terms = {
    seed_ref: { kind: "None" },
    principal: 150_000n,
    interest: 5_000n,
    collateral_ada: 4_000_000n,
    duration_ms: 60_000n,
    expiry_ms: BigInt((await provider.getTip()).time + 85) * 1000n,
    min_protection: 0n,
    max_protection: 100_000n,
    max_premium: 5_000n,
    allowed_borrower: {
      kind: "Some",
      value: resolvePaymentKeyHash(borrower.address),
    },
    deposit_lovelace: 4_000_000n,
  } satisfies LenderOfferTerms;
  async function post(offer: LenderOfferTerms, slots?: number) {
    const planned = await vault.buildPost(
      provider,
      await walletPlan(lender, slots),
      offer,
    );
    const confirmed = await submit(planned.transaction);
    await confirmedOutput(planned.ref);
    const candidate = await vault.read(provider, planned.ref);
    assert.equal(candidate.status, "open");
    assert.equal(candidate.termsHash, planned.termsHash);
    assert.equal(candidate.id, planned.id);
    return { candidate, confirmed };
  }
  async function cancel(ref: TxRef) {
    const locked = await confirmedOutput(ref);
    const planned = await vault.buildCancel(
      provider,
      await walletPlan(lender),
      ref,
      2_000_000n,
    );
    assertSingleSpendEvaluation(planned.transaction, ref);
    const confirmed = await submit(planned.transaction);
    const refundRef = { txHash: confirmed.hash, outputIndex: 0 };
    const refund = await confirmedOutput(refundRef);
    assert.equal(refund.output.address, lender.address);
    const expected = Object.fromEntries(
      locked.output.amount.map(({ unit, quantity }) => [
        unit,
        BigInt(quantity),
      ]),
    );
    expected.lovelace = (expected.lovelace ?? 0n) + planned.refundTopUp;
    assert.deepEqual(
      Object.fromEntries(
        refund.output.amount.map(({ unit, quantity }) => [
          unit,
          BigInt(quantity),
        ]),
      ),
      expected,
    );
    assert.ok(refund.output.plutusData);
    const tag = decodeAbi("tag", refund.output.plutusData, "ledger");
    assert.equal(tag.entity_id, planned.id);
    assert.equal(tag.action.kind, "CancelLenderTag");
    assert.equal(tag.role.kind, "Cancellation");
    await waitFor("offer consumption", async () =>
      (await vault.read(provider, ref)).status === "spent-or-missing"
        ? true
        : null,
    );
    return {
      ...confirmed,
      ref: refundRef,
      value: refund.output.amount,
      refundTopUp: planned.refundTopUp.toString(),
      evaluation: planned.transaction.evaluation.map(
        ({ purpose, mem, steps }) => ({
          purpose,
          mem: mem.toString(),
          steps: steps.toString(),
        }),
      ),
    };
  }

  const normal = await post(terms);
  await assert.rejects(
    vault.buildPost(provider, await walletPlan(lender), {
      ...terms,
      principal: 0n,
    }),
    TypeError,
  );
  await assert.rejects(
    vault.buildCancel(
      provider,
      await walletPlan(borrower),
      normal.candidate.ref,
      2_000_000n,
    ),
    /controlled by the lender/,
  );
  const normalRefund = await cancel(normal.candidate.ref);

  const expiry = BigInt((await provider.getTip()).time + 21) * 1000n;
  const expiring = await post({ ...terms, expiry_ms: expiry }, 12);
  const ownerKey = resolvePaymentKeyHash(lender.address);
  const nativeCbor = serializeNativeScript(
    { type: "sig", keyHash: ownerKey },
    undefined,
    0,
  ).scriptCbor;
  assert.ok(nativeCbor);
  const unrelated = Script.newNativeScript(
    NativeScript.fromCbor(HexBlob(nativeCbor)),
  );
  const unrelatedUnit = `${unrelated.hash()}54657374`;
  const legitDatum = encodeAbi("datum", {
    kind: "LendingOffer",
    value: normal.candidate.terms,
  });
  const harmlessData = encodeAbi("datum", {
    kind: "LendingOffer",
    value: { ...normal.candidate.terms, principal: 0n },
  });
  const rejectedOutputs = await buildTransaction(
    {
      ...(await walletPlan(lender)),
      lockedInputs: [],
      outputs: [
        {
          address: vault.address,
          value: [ada(4_000_000n), { unit: unrelatedUnit, quantity: 3n }],
          datum: { kind: "inline", cbor: legitDatum },
        },
        {
          address: vault.address,
          value: [
            ada(4_000_000n),
            { unit: principalUnit, quantity: 12n },
            { unit: unrelatedUnit, quantity: 7n },
          ],
          datum: { kind: "inline", cbor: harmlessData },
        },
      ],
      mint: [{ unit: unrelatedUnit, quantity: 10n }],
      mintPolicies: [
        {
          policy: unrelated.hash(),
          witness: { kind: "native", script: unrelated.toCbor() },
        },
      ],
      requiredSigners: [ownerKey],
    },
    provider,
  );
  const invalid = await submit(rejectedOutputs);
  const wrongAssetRef = { txHash: invalid.hash, outputIndex: 0 };
  const malformedRef = { txHash: invalid.hash, outputIndex: 1 };
  await confirmedOutput(wrongAssetRef);
  await confirmedOutput(malformedRef);
  assert.equal(
    (await vault.read(provider, wrongAssetRef)).status,
    "invalid-value",
  );
  assert.equal(
    (await vault.read(provider, malformedRef)).status,
    "invalid-datum",
  );
  const advertised = await vault.listOpen(provider);
  assert.ok(advertised.every(({ ref }) => ref.txHash !== invalid.hash));
  const wrongAssetRefund = await cancel(wrongAssetRef);
  const malformedRefund = await cancel(malformedRef);
  await waitFor("ledger expiry", async () =>
    (await vault.read(provider, expiring.candidate.ref)).status === "expired"
      ? true
      : null,
  );
  assert.deepEqual(await vault.listOpen(provider), []);
  const expiredRefund = await cancel(expiring.candidate.ref);

  console.log(
    `Shield offer evidence ${JSON.stringify({
      vault: { address: vault.address, scriptHash: vault.scriptHash },
      normal: {
        post: normal.confirmed,
        ref: normal.candidate.ref,
        refund: normalRefund,
      },
      expired: {
        post: expiring.confirmed,
        ref: expiring.candidate.ref,
        expiry: expiry.toString(),
        refund: expiredRefund,
      },
      rejected: {
        wrongAssetRef,
        malformedRef,
        wrongAssetRefund,
        malformedRefund,
      },
      checks: {
        T18: "wrong owner rejected",
        T36: "invalid amount and candidate filtering; full unsolicited-token recovery",
        T44: "authorized exact tagged refunds",
        expiredExcluded: true,
      },
    })}`,
  );
}
