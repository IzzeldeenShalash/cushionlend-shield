import assert from "node:assert/strict";
import { decodeAbi, parseQuantity } from "@cushionlend/shared";
import { type MeshWallet, resolvePaymentKeyHash } from "@meshsdk/core";
import type {
  TxRef,
  YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import { referenceKey } from "../../../off-chain/src/query/index.js";
import {
  AgreementVault,
  type ProtectedAcceptance,
} from "../../../off-chain/src/tx/accept.js";
import { LenderOfferVault } from "../../../off-chain/src/tx/offers.js";
import { ProtectionVault } from "../../../off-chain/src/tx/protection.js";
import { waitFor } from "../fixtures/wallets.js";
import {
  fixtureDeployment,
  indexed,
  type publishShieldScript,
  send,
  unlockedPost,
  walletPlan,
} from "../origination/lifecycle.js";

type Account = { readonly wallet: MeshWallet; readonly address: string };
const ada = (quantity: bigint) => ({ unit: "lovelace", quantity });

export async function runProtectedOrigination(
  provider: YaciLedgerProvider,
  lender: Account,
  protector: Account,
  borrower: Account,
  unit: string,
  anchor: TxRef,
  published: Awaited<ReturnType<typeof publishShieldScript>>,
) {
  const deployment = fixtureDeployment(unit, anchor);
  const lending = new LenderOfferVault(
    provider.chain,
    deployment,
    published.ref,
  );
  const protection = new ProtectionVault(
    provider.chain,
    deployment,
    published.ref,
  );
  const agreements = new AgreementVault(
    provider.chain,
    deployment,
    published.ref,
  );
  assert.equal(agreements.scriptHash, published.scriptHash);

  const collateralFunding = await unlockedPost(
    provider,
    await walletPlan(provider, borrower),
    [{ address: borrower.address, value: [ada(7_000_000n)] }],
  );
  const funded = await send(provider, borrower, collateralFunding);
  const collateral = await indexed(provider, {
    txHash: funded.txHash,
    outputIndex: 0,
  });

  const borrowerKey = resolvePaymentKeyHash(borrower.address);
  const protectorKey = resolvePaymentKeyHash(protector.address);
  const start = (await provider.getTip()).time;
  const deposit = 4_000_000n;
  const offerTerms = {
    seed_ref: { kind: "None" },
    principal: 190_000n,
    interest: 13_000n,
    collateral_ada: 8_000_000n,
    duration_ms: 100_000n,
    expiry_ms: BigInt(start + 240) * 1000n,
    min_protection: 55_000n,
    max_protection: 130_000n,
    max_premium: 15_000n,
    allowed_borrower: { kind: "Some", value: borrowerKey },
    deposit_lovelace: 3_700_000n,
  } as const;
  const offer = await lending.buildPost(
    provider,
    await walletPlan(provider, lender),
    offerTerms,
  );
  await send(provider, lender, offer.transaction);
  const lenderInput = await indexed(provider, offer.ref);

  const providerTerms = {
    reserve: 70_000n,
    premium: 11_200n,
    expiry_ms: BigInt(start + 210) * 1000n,
    deposit_lovelace: 3_400_000n,
  };
  const position = await protection.buildPost(
    provider,
    await walletPlan(provider, protector),
    {
      lenderOffer: offer.ref,
      expectedTermsHash: offer.termsHash,
      terms: providerTerms,
    },
  );
  await send(provider, protector, position.transaction);
  const protectorInput = await indexed(provider, position.ref);

  const plan = await walletPlan(provider, borrower);
  const wallet = {
    ...plan,
    funding: plan.funding.filter(
      (ref) => referenceKey(ref) !== referenceKey(collateral.input),
    ),
    collateral: [collateral.input],
  };
  const base = {
    offer: offer.ref,
    expectedTermsHash: offer.termsHash,
    stateDeposit: deposit,
    maxPrincipalTopUp: 2_000_000n,
    maxLenderRefundTopUp: 1_000_000n,
  };
  const accepted = {
    ...base,
    protection: {
      ref: position.ref,
      expectedProtectorKey: protectorKey,
      expectedReserve: providerTerms.reserve,
      expectedPremium: providerTerms.premium,
      maxPremiumTopUp: 2_000_000n,
      maxRefundTopUp: 1_000_000n,
    },
  } satisfies ProtectedAcceptance;
  await assert.rejects(
    agreements.buildAccept(provider, wallet, base),
    /requires funded protection/,
  );
  for (const mismatch of [
    { expectedProtectorKey: borrowerKey },
    { expectedPremium: providerTerms.premium - 1n },
    { expectedReserve: providerTerms.reserve + 1n },
  ]) {
    await assert.rejects(
      agreements.buildAccept(provider, wallet, {
        ...accepted,
        protection: { ...accepted.protection, ...mismatch },
      }),
      /differs from the approved provider, reserve or premium/,
    );
  }

  const built = await agreements.buildAccept(provider, wallet, accepted);
  const view = built.transaction.inspection;
  assert.deepEqual(view.signers, [borrowerKey]);
  assert.deepEqual(view.referenceInputs, [published.ref]);
  assert.deepEqual(view.collateral, [collateral.input]);
  const loanInputs = new Set([
    referenceKey(lenderInput.input),
    referenceKey(protectorInput.input),
  ]);
  const purposes = view.inputs.flatMap((ref, index) =>
    loanInputs.has(referenceKey(ref)) ? [`SPEND:${index}`] : [],
  );
  assert.equal(purposes.length, 2);
  assert.deepEqual(
    built.transaction.evaluation.map(({ purpose }) => purpose).sort(),
    ["MINT:0", ...purposes].sort(),
  );
  const walletInputs = await Promise.all(
    view.inputs
      .filter((ref) => !loanInputs.has(referenceKey(ref)))
      .map((ref) => indexed(provider, ref)),
  );
  assert.ok(walletInputs.length > 0);
  assert.ok(
    walletInputs.every(({ output }) => output.address === borrower.address),
  );
  const walletBalance = (asset: string) =>
    walletInputs.reduce(
      (sum, { output }) =>
        sum +
        parseQuantity(
          output.amount.find(({ unit }) => unit === asset)?.quantity ?? "0",
        ),
      0n,
    );
  const mined = await send(provider, borrower, built.transaction);
  const actualState = await indexed(provider, built.ref);
  const resolved = await agreements.read(provider, built.ref);
  assert.equal(resolved.status, "authenticated");
  assert.deepEqual(resolved.state, built.state);
  assert.deepEqual(view.mint, [{ unit: built.authUnit, quantity: 1n }]);
  const stateAsset = Object.fromEntries(
    actualState.output.amount.map(({ unit, quantity }) => [unit, quantity]),
  );
  assert.deepEqual(stateAsset, {
    lovelace: (offerTerms.collateral_ada + deposit).toString(),
    [unit]: providerTerms.reserve.toString(),
    [built.authUnit]: "1",
  });
  assert.equal(
    resolved.state.protectors[0]?.owner.payment_key_hash,
    protectorKey,
  );
  assert.equal(
    resolved.state.protectors[0]?.premium_paid,
    providerTerms.premium,
  );
  const [principal, lenderRefund, premium, protectorRefund] = await Promise.all(
    [1, 2, 3, 4].map((outputIndex) =>
      indexed(provider, { txHash: mined.txHash, outputIndex }),
    ),
  );
  assert.ok(principal && lenderRefund && premium && protectorRefund);
  const payout = (entry: typeof principal, recipient: string, role: string) => {
    assert.equal(entry.output.address, recipient);
    assert.ok(entry.output.plutusData);
    const tag = decodeAbi("tag", entry.output.plutusData, "ledger");
    assert.equal(tag.action.kind, "AcceptTag");
    assert.equal(tag.entity_id, built.state.id);
    assert.equal(tag.role.kind, role);
    assert.equal(tag.ordinal, 0n);
    return Object.fromEntries(
      entry.output.amount.map(({ unit, quantity }) => [unit, BigInt(quantity)]),
    );
  };
  const received = payout(principal, borrower.address, "Principal");
  const lenderAda = payout(lenderRefund, lender.address, "LenderOfferDeposit");
  const providerPremium = payout(premium, protector.address, "Premium");
  const providerAda = payout(
    protectorRefund,
    protector.address,
    "ProtectorOfferDeposit",
  );
  assert.equal(received[unit], offerTerms.principal);
  assert.equal(providerPremium[unit], providerTerms.premium);
  assert.deepEqual(lenderAda, { lovelace: offerTerms.deposit_lovelace });
  assert.deepEqual(providerAda, { lovelace: providerTerms.deposit_lovelace });
  const topUps = (received.lovelace ?? 0n) + (providerPremium.lovelace ?? 0n);
  const change = view.outputs[5];
  assert.ok(change && change.address === borrower.address && !change.datum);
  const changeBalance = (asset: string) =>
    change.value.find(({ unit }) => unit === asset)?.quantity ?? 0n;
  assert.equal(
    walletBalance(unit) - changeBalance(unit),
    providerTerms.premium,
  );
  assert.equal(
    walletBalance("lovelace") - changeBalance("lovelace"),
    offerTerms.collateral_ada + deposit + topUps + BigInt(mined.fee),
  );
  assert.equal(BigInt(mined.fee), view.fee);
  assert.ok(await provider.getUtxoByRef(collateral.input));
  await waitFor("both pre-funded outputs consumed", async () =>
    (await lending.read(provider, offer.ref)).status === "spent-or-missing" &&
    (await protection.read(provider, position.ref)).status ===
      "spent-or-missing"
      ? true
      : null,
  );

  console.log(
    `Shield protected evidence ${JSON.stringify({
      published,
      lender: {
        consumed: lenderInput.input,
        value: lenderInput.output.amount,
        refund: lenderRefund.input,
        received: lenderRefund.output.amount,
      },
      protector: {
        consumed: protectorInput.input,
        value: protectorInput.output.amount,
        premium: premium.input,
        premiumValue: premium.output.amount,
        refund: protectorRefund.input,
        refundValue: protectorRefund.output.amount,
      },
      borrower: {
        signer: borrowerKey,
        principal: principal.input,
        received: principal.output.amount,
        collateral: offerTerms.collateral_ada.toString(),
        stateDeposit: deposit.toString(),
        separateCollateralRef: collateral.input,
        premiumFromWallet: providerTerms.premium.toString(),
        payoutTopUps: topUps.toString(),
      },
      agreement: {
        ...mined,
        ref: built.ref,
        value: actualState.output.amount,
        id: built.state.id,
        authUnit: built.authUnit,
        remainingDebt: built.state.remaining_debt.toString(),
      },
      evaluation: built.transaction.evaluation.map(
        ({ purpose, mem, steps }) => ({
          purpose,
          mem: mem.toString(),
          steps: steps.toString(),
        }),
      ),
      checks: {
        exactSigners: true,
        separateCollateralUnspent: true,
        ledgerReconciled: true,
        wrongProviderRejected: true,
        wrongPremiumRejected: true,
        wrongReserveRejected: true,
      },
    })}`,
  );
  return {
    ref: built.ref,
    id: built.state.id,
    authUnit: built.authUnit,
    collateral: collateral.input,
  };
}
