import assert from "node:assert/strict";
import { type AbiRoot, decodeAbi, encodeAbi } from "@cushionlend/shared";
import { type MeshWallet, resolvePaymentKeyHash } from "@meshsdk/core";
import {
  ProviderError,
  type TxRef,
  type YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import {
  type BuiltTransaction,
  buildTransaction,
} from "../../../off-chain/src/tx/index.js";
import { LenderOfferVault, refData } from "../../../off-chain/src/tx/offers.js";
import {
  type ProtectionRequest,
  ProtectionVault,
} from "../../../off-chain/src/tx/protection.js";
import {
  assertSingleSpendEvaluation,
  waitFor,
  waitForTransaction,
} from "../fixtures/wallets.js";

type Account = { readonly address: string; readonly wallet: MeshWallet };
const ada = (quantity: bigint) => ({ unit: "lovelace", quantity });

export async function runProtectionLifecycle(
  provider: YaciLedgerProvider,
  lender: Account,
  protector: Account,
  borrower: Account,
  unit: string,
  anchor: TxRef,
  scriptRef: TxRef,
) {
  const config = {
    kind: "DeploymentConfig",
    deployment_anchor: refData(anchor),
    network_profile: { kind: "Devnet" },
    principal_asset: {
      kind: "AssetId",
      policy_id: unit.slice(0, 56),
      asset_name: unit.slice(56),
    },
    asset_lane: { kind: "Native" },
  } satisfies AbiRoot<"config">;
  const lending = new LenderOfferVault(provider.chain, config, scriptRef);
  const protection = new ProtectionVault(provider.chain, config, scriptRef);
  assert.equal(lending.address, protection.address);
  assert.equal(lending.scriptHash, protection.scriptHash);
  const collateral = new Map<string, TxRef>();

  async function walletPlan(account: Account, slots = 60) {
    const tip = await provider.getTip();
    const reserved = collateral.get(account.address);
    const funding = (await provider.getUtxos(account.address))
      .filter(
        ({ input, output }) =>
          !output.plutusData &&
          !output.dataHash &&
          !output.scriptHash &&
          (!reserved ||
            input.txHash !== reserved.txHash ||
            input.outputIndex !== reserved.outputIndex),
      )
      .map(({ input }) => input);
    return {
      chain: provider.chain,
      funding,
      changeAddress: account.address,
      collateral: reserved ? [reserved] : [],
      validity: { lowerSlot: tip.slot, upperSlot: tip.slot + slots },
      maxFee: 2_000_000n,
      maxCollateral: 3_000_000n,
    };
  }

  async function postRaw(
    account: Account,
    outputs: Parameters<typeof buildTransaction>[0]["outputs"],
  ) {
    return buildTransaction(
      {
        ...(await walletPlan(account)),
        outputs,
        lockedInputs: [],
        mint: [],
        mintPolicies: [],
        requiredSigners: [],
      },
      provider,
    );
  }

  async function submit(account: Account, transaction: BuiltTransaction) {
    transaction.verify(transaction.unsignedCbor);
    const txHash = await provider.submitTx(
      await account.wallet.signTx(transaction.unsignedCbor, false, true),
    );
    assert.equal(txHash, transaction.inspection.bodyHash);
    const confirmed = await waitForTransaction(provider, txHash);
    return { txHash, block: confirmed.block, fee: confirmed.fee.toString() };
  }

  function output(ref: TxRef) {
    return waitFor("confirmed protection scenario output", () =>
      provider.getUtxoByRef(ref),
    );
  }

  for (const account of [lender, protector]) {
    const { txHash } = await submit(
      account,
      await postRaw(account, [
        { address: account.address, value: [ada(7_000_000n)] },
      ]),
    );
    const ref = { txHash, outputIndex: 0 };
    await output(ref);
    collateral.set(account.address, ref);
  }

  const tip = await provider.getTip();
  const offer = await lending.buildPost(provider, await walletPlan(lender), {
    seed_ref: { kind: "None" },
    principal: 200_000n,
    interest: 15_000n,
    collateral_ada: 9_000_000n,
    duration_ms: 90_000n,
    expiry_ms: BigInt(tip.time + 270) * 1000n,
    min_protection: 15_000n,
    max_protection: 180_000n,
    max_premium: 20_000n,
    allowed_borrower: {
      kind: "Some",
      value: resolvePaymentKeyHash(borrower.address),
    },
    deposit_lovelace: 4_000_000n,
  });
  const lenderPost = await submit(lender, offer.transaction);
  await output(offer.ref);

  const request: ProtectionRequest = {
    lenderOffer: offer.ref,
    expectedTermsHash: offer.termsHash,
    terms: {
      reserve: 125_000n,
      premium: 9_000n,
      expiry_ms: BigInt(tip.time + 240) * 1000n,
      deposit_lovelace: 4_000_000n,
    },
  };
  const plan = await walletPlan(protector);
  await assert.rejects(
    protection.buildPost(provider, plan, {
      ...request,
      expectedTermsHash: "01".repeat(32),
    }),
    /terms hash/,
  );
  await assert.rejects(
    protection.buildPost(provider, plan, {
      ...request,
      terms: { ...request.terms, expiry_ms: BigInt(tip.time) * 1000n },
    }),
    /both the lender and commitment expiry/,
  );
  await assert.rejects(
    protection.buildPost(provider, plan, {
      ...request,
      terms: { ...request.terms, premium: 20_001n },
    }),
    /Incompatible protector, reserve, or premium/,
  );
  await assert.rejects(
    protection.buildPost(provider, await walletPlan(borrower), request),
    /Incompatible protector/,
  );

  async function post() {
    const built = await protection.buildPost(
      provider,
      await walletPlan(protector),
      request,
    );
    assert.deepEqual(built.transaction.inspection.referenceInputs, [offer.ref]);
    const confirmed = await submit(protector, built.transaction);
    await output(built.ref);
    const candidate = await protection.read(provider, built.ref);
    assert.equal(candidate.status, "open");
    assert.equal(candidate.terms.premium, request.terms.premium);
    assert.equal(
      candidate.terms.protector.payment_key_hash,
      resolvePaymentKeyHash(protector.address),
    );
    assert.equal(candidate.terms.terms_hash, offer.termsHash);
    assert.deepEqual(candidate.terms.lender_offer_ref, refData(offer.ref));
    return { built, confirmed };
  }

  async function cancel(ref: TxRef) {
    const locked = await output(ref);
    const built = await protection.buildCancel(
      provider,
      await walletPlan(protector),
      ref,
      1_000_000n,
    );
    assertSingleSpendEvaluation(built.transaction, ref);
    assert.deepEqual(built.transaction.inspection.referenceInputs, [scriptRef]);
    const confirmed = await submit(protector, built.transaction);
    const refund = await output({ txHash: confirmed.txHash, outputIndex: 0 });
    assert.equal(refund.output.address, protector.address);
    const actual = Object.fromEntries(
      refund.output.amount.map(({ unit, quantity }) => [
        unit,
        BigInt(quantity),
      ]),
    );
    const expected = Object.fromEntries(
      locked.output.amount.map(({ unit, quantity }) => [
        unit,
        BigInt(quantity),
      ]),
    );
    expected.lovelace = (expected.lovelace ?? 0n) + built.refundTopUp;
    assert.deepEqual(actual, expected);
    assert.ok(refund.output.plutusData);
    const tag = decodeAbi("tag", refund.output.plutusData, "ledger");
    assert.equal(tag.action.kind, "CancelProtectionTag");
    assert.equal(tag.role.kind, "Cancellation");
    assert.equal(tag.entity_id, built.id);
    await waitFor("protection input spent", async () =>
      (await protection.read(provider, ref)).status === "spent-or-missing"
        ? true
        : null,
    );
    return { ...confirmed, refunded: refund.output.amount, tag: tag.entity_id };
  }

  const normal = await post();
  await assert.rejects(
    protection.buildCancel(
      provider,
      await walletPlan(lender),
      normal.built.ref,
      1_000_000n,
    ),
    /controlled by the protector/,
  );
  const normalRefund = await cancel(normal.built.ref);
  const basis = normal.built.terms;
  const wrongAsset = { ...basis.principal_asset, asset_name: "01" };
  const malformed = [
    {
      terms: { ...basis, terms_hash: "02".repeat(32) },
      reserve: basis.reserve,
      status: "incompatible",
    },
    {
      terms: { ...basis, principal_asset: wrongAsset },
      reserve: basis.reserve,
      status: "invalid-datum",
    },
    { terms: basis, reserve: basis.reserve - 1n, status: "invalid-value" },
    {
      terms: { ...basis, expiry_ms: BigInt(tip.time) * 1000n },
      reserve: basis.reserve,
      status: "expired",
    },
  ] as const;
  const invalid = await submit(
    protector,
    await postRaw(
      protector,
      malformed.map(({ terms, reserve }) => ({
        address: protection.address,
        value: [ada(terms.deposit_lovelace), { unit, quantity: reserve }],
        datum: {
          kind: "inline",
          cbor: encodeAbi("datum", { kind: "ProtectionOffer", value: terms }),
        },
      })),
    ),
  );
  for (const [outputIndex, { status }] of malformed.entries()) {
    const ref = { txHash: invalid.txHash, outputIndex };
    await output(ref);
    assert.equal((await protection.read(provider, ref)).status, status);
  }
  const invalidRefund = await cancel({
    txHash: invalid.txHash,
    outputIndex: 1,
  });

  const surviving = await post();
  assert.deepEqual(
    (await protection.listOpen(provider, offer.ref)).map(({ ref }) => ref),
    [surviving.built.ref],
  );

  const pending = await protection.buildPost(
    provider,
    await walletPlan(protector, 85),
    request,
  );
  const signedPending = await protector.wallet.signTx(
    pending.transaction.unsignedCbor,
    false,
    true,
  );
  const cancellation = await lending.buildCancel(
    provider,
    await walletPlan(lender),
    offer.ref,
    1_000_000n,
  );
  const lenderRefund = await submit(lender, cancellation.transaction);
  await waitFor("lender cancellation indexed", async () =>
    (await lending.read(provider, offer.ref)).status === "spent-or-missing"
      ? true
      : null,
  );
  assert.equal(
    (await protection.read(provider, surviving.built.ref)).status,
    "orphaned",
  );
  assert.deepEqual(await protection.listOpen(provider, offer.ref), []);
  assert.ok(
    (await provider.getTip()).slot < pending.transaction.inspection.upperSlot,
  );
  for (const spending of pending.transaction.inspection.inputs)
    assert.ok(await provider.getUtxoByRef(spending));
  assert.deepEqual(pending.transaction.inspection.referenceInputs, [offer.ref]);
  await assert.rejects(
    provider.submitTx(signedPending),
    (error: unknown) =>
      error instanceof ProviderError &&
      error.code === "http" &&
      error.status === 400,
  );
  assert.equal(await provider.getTx(pending.ref.txHash), null);
  await assert.rejects(
    protection.buildPost(provider, await walletPlan(protector), request),
    /live, unexpired lender offer/,
  );
  const orphanRefund = await cancel(surviving.built.ref);
  console.log(
    `Shield protection evidence ${JSON.stringify({
      vault: { address: protection.address, scriptHash: protection.scriptHash },
      lender: {
        ...lenderPost,
        ref: offer.ref,
        termsHash: offer.termsHash,
        refund: lenderRefund,
      },
      normal: {
        ...normal.confirmed,
        ref: normal.built.ref,
        refund: normalRefund,
      },
      invalid: {
        ...invalid,
        statuses: malformed.map(({ status }) => status),
        refund: invalidRefund,
      },
      orphan: {
        ...surviving.confirmed,
        ref: surviving.built.ref,
        refund: orphanRefund,
      },
      race: {
        unconfirmedBodyHash: pending.ref.txHash,
        rejectedStatus: 400,
        spendingInputsLive: true,
        liveValidity: true,
        spentReference: offer.ref,
      },
      terms: {
        reserve: request.terms.reserve.toString(),
        premium: request.terms.premium.toString(),
        expiry: request.terms.expiry_ms.toString(),
        protector: protector.address,
      },
    })}`,
  );
}
