import assert from "node:assert/strict";
import { decodeAbi, encodeAbi } from "@cushionlend/shared";
import { type MeshWallet, resolvePaymentKeyHash } from "@meshsdk/core";
import {
  type DevnetIdentity,
  ProviderError,
  type TxRef,
  type YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import { referenceKey } from "../../../off-chain/src/query/index.js";
import { AgreementVault } from "../../../off-chain/src/tx/accept.js";
import { DefaultVault } from "../../../off-chain/src/tx/default.js";
import { LenderOfferVault } from "../../../off-chain/src/tx/offers.js";
import { ProtectionVault } from "../../../off-chain/src/tx/protection.js";
import { waitFor, waitForTransaction } from "../fixtures/wallets.js";
import {
  fixtureDeployment,
  indexed,
  type publishShieldScript,
  send,
  unlockedPost,
  walletPlan,
} from "../origination/lifecycle.js";
import { cli } from "../repay/lifecycle.js";

type Account = { readonly wallet: MeshWallet; readonly address: string };
const ada = (quantity: bigint) => ({ unit: "lovelace", quantity });

export async function runDefaultClaim(
  provider: YaciLedgerProvider,
  identity: DevnetIdentity,
  lender: Account,
  borrower: Account,
  protector: Account,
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
  const claims = new DefaultVault(provider.chain, deployment, published.ref);

  const initial = await unlockedPost(
    provider,
    await walletPlan(provider, lender),
    [
      { address: lender.address, value: [ada(5_000_000n)] },
      { address: lender.address, value: [ada(5_000_000n)] },
      { address: lender.address, value: [ada(7_000_000n)] },
    ],
  );
  const funded = await send(provider, lender, initial);
  const [first, second, collateral] = [0, 1, 2].map((outputIndex) => ({
    txHash: funded.txHash,
    outputIndex,
  }));
  assert.ok(first && second && collateral);
  await Promise.all(
    [first, second, collateral].map((ref) => indexed(provider, ref)),
  );
  const borrowingFunds = await unlockedPost(
    provider,
    await walletPlan(provider, borrower),
    [{ address: borrower.address, value: [ada(7_000_000n)] }],
  );
  const borrowingSeed = await send(provider, borrower, borrowingFunds);
  const borrowerCollateral = await indexed(provider, {
    txHash: borrowingSeed.txHash,
    outputIndex: 0,
  });
  const ts = (await provider.getTip()).time;
  const lenderWallet = await walletPlan(provider, lender);
  const exclusions = new Set([first, second, collateral].map(referenceKey));
  const borrowerKey = resolvePaymentKeyHash(borrower.address);
  const lenderKey = resolvePaymentKeyHash(lender.address);
  const collateralAmount = 7_000_000n;
  const depositAmount = 3_900_000n;
  const reserve = 85_000n;
  const offer = await lending.buildPost(
    provider,
    {
      ...lenderWallet,
      funding: lenderWallet.funding.filter(
        (ref) => !exclusions.has(referenceKey(ref)),
      ),
    },
    {
      seed_ref: { kind: "None" },
      principal: 179_000n,
      interest: 12_000n,
      collateral_ada: collateralAmount,
      duration_ms: 24_000n,
      expiry_ms: BigInt(ts + 210) * 1000n,
      min_protection: 60_000n,
      max_protection: 130_000n,
      max_premium: 12_000n,
      allowed_borrower: { kind: "Some", value: borrowerKey },
      deposit_lovelace: 3_700_000n,
    },
  );
  await send(provider, lender, offer.transaction);
  await indexed(provider, offer.ref);
  const committed = await protection.buildPost(
    provider,
    await walletPlan(provider, protector),
    {
      lenderOffer: offer.ref,
      expectedTermsHash: offer.termsHash,
      terms: {
        reserve,
        premium: 5400n,
        expiry_ms: BigInt(ts + 175) * 1000n,
        deposit_lovelace: 3_400_000n,
      },
    },
  );
  await send(provider, protector, committed.transaction);
  await indexed(provider, committed.ref);
  const borrowing = await walletPlan(provider, borrower);
  const loan = await agreements.buildAccept(
    provider,
    {
      ...borrowing,
      validity: {
        lowerSlot: borrowing.validity.lowerSlot,
        upperSlot: borrowing.validity.lowerSlot + 16,
      },
      funding: borrowing.funding.filter(
        (ref) => referenceKey(ref) !== referenceKey(borrowerCollateral.input),
      ),
      collateral: [borrowerCollateral.input],
    },
    {
      offer: offer.ref,
      expectedTermsHash: offer.termsHash,
      stateDeposit: depositAmount,
      maxPrincipalTopUp: 2_000_000n,
      maxLenderRefundTopUp: 1_000_000n,
      protection: {
        ref: committed.ref,
        expectedProtectorKey: resolvePaymentKeyHash(protector.address),
        expectedReserve: reserve,
        expectedPremium: 5400n,
        maxPremiumTopUp: 2_000_000n,
        maxRefundTopUp: 1_000_000n,
      },
    },
  );
  await send(provider, borrower, loan.transaction);
  await indexed(provider, loan.ref);
  const request = {
    agreement: loan.ref,
    expectedId: loan.state.id,
    maxPayoutTopUp: 2_000_000n,
  };
  const bound = {
    chain: identity,
    deploymentCbor: encodeAbi("config", deployment),
    scriptRef: published.ref,
    request,
  };
  const early = await cli("status", bound, "default");
  assert.ok(early.ok);
  assert.equal(early.response.status, "active");
  const ownerWallet = await walletPlan(provider, lender);
  const plan = { ...ownerWallet, funding: [first], collateral: [collateral] };
  await assert.rejects(
    claims.buildDefault(provider, plan, request),
    /start at or after maturity/,
  );
  await assert.rejects(
    claims.buildDefault(
      provider,
      { ...plan, changeAddress: borrower.address },
      request,
    ),
    /requires the lender key/,
  );

  const eligible = await waitFor("mature agreement", async () => {
    const current = await claims.readEligibility(
      provider,
      loan.ref,
      loan.state.id,
    );
    return current.status === "eligible-unclaimed" ? current : null;
  });
  assert.ok(eligible.observedAtMs >= loan.state.maturity_ms);
  assert.ok(await provider.getUtxoByRef(loan.ref));
  const mature = await cli("status", bound, "default");
  assert.ok(mature.ok);
  assert.equal(mature.response.status, "eligible-unclaimed");
  const tip = await provider.getTip();
  const maturitySlot =
    tip.slot +
    Number(
      (loan.state.maturity_ms - BigInt(tip.time) * 1000n) /
        BigInt(provider.chain.slotLengthMs),
    );
  const wallet = {
    ...plan,
    validity: { lowerSlot: maturitySlot, upperSlot: tip.slot + 40 },
  };
  await assert.rejects(
    claims.buildDefault(
      provider,
      {
        ...wallet,
        validity: { ...wallet.validity, lowerSlot: maturitySlot - 1 },
      },
      request,
    ),
    /start at or after maturity/,
  );
  const approved = await claims.buildDefault(provider, wallet, request);
  const competing = await claims.buildDefault(
    provider,
    { ...wallet, funding: [second] },
    request,
  );
  assert.notEqual(
    approved.transaction.inspection.bodyHash,
    competing.transaction.inspection.bodyHash,
  );
  const replay = await lender.wallet.signTx(
    competing.transaction.unsignedCbor,
    false,
    true,
  );
  assert.equal(
    (await claims.observeClaim(provider, approved)).status,
    "unconfirmed",
  );
  assert.deepEqual(approved.transaction.inspection.signers, [lenderKey]);
  assert.deepEqual(approved.transaction.inspection.mint, [
    { unit: loan.authUnit, quantity: -1n },
  ]);
  const prepared = await cli("prepare", { ...bound, wallet }, "default");
  assert.ok(prepared.ok);
  const { bodyHash, unsignedCbor } = prepared.response;
  assert.ok(bodyHash && unsignedCbor);
  assert.equal(bodyHash, approved.transaction.inspection.bodyHash);
  const witnessSetCbor = await lender.wallet.signTx(unsignedCbor, false, false);
  const submitted = await cli(
    "submit",
    { ...bound, wallet, bodyHash, witnessSetCbor },
    "default",
  );
  assert.ok(submitted.ok);
  assert.equal(submitted.response.txHash, bodyHash);
  const tx = await waitForTransaction(provider, bodyHash);
  const confirmed = await waitFor("verified default claim", async () => {
    const observed = await claims.observeClaim(provider, approved);
    return observed.status === "claimed" ? observed : null;
  });
  assert.equal(confirmed.tx.block, tx.block);
  const proceeds = await indexed(provider, confirmed.payout);
  const refund = await indexed(provider, { txHash: bodyHash, outputIndex: 1 });
  const coin = approved.transaction.outputFunding;
  assert.equal(proceeds.output.address, lender.address);
  assert.deepEqual(
    Object.fromEntries(
      proceeds.output.amount.map(({ unit, quantity }) => [unit, quantity]),
    ),
    {
      lovelace: (collateralAmount + (coin[0] ?? 0n)).toString(),
      [unit]: reserve.toString(),
    },
  );
  assert.equal(refund.output.address, borrower.address);
  assert.deepEqual(refund.output.amount, [
    {
      unit: "lovelace",
      quantity: (depositAmount + (coin[1] ?? 0n)).toString(),
    },
  ]);
  assert.ok(proceeds.output.plutusData && refund.output.plutusData);
  assert.equal(
    decodeAbi("tag", proceeds.output.plutusData, "ledger").role.kind,
    "DefaultProceeds",
  );
  assert.equal(
    decodeAbi("tag", refund.output.plutusData, "ledger").role.kind,
    "StateDeposit",
  );
  assert.ok(await provider.getUtxoByRef(second));
  assert.ok(await provider.getUtxoByRef(collateral));
  assert.ok(
    (await provider.getTip()).slot < competing.transaction.inspection.upperSlot,
  );
  await assert.rejects(
    provider.submitTx(replay),
    (error: unknown) =>
      error instanceof ProviderError &&
      error.code === "http" &&
      error.status === 400,
  );
  assert.equal(
    await provider.getTx(competing.transaction.inspection.bodyHash),
    null,
  );
  assert.equal(
    (await claims.readEligibility(provider, loan.ref, loan.state.id)).status,
    "spent-or-missing",
  );
  assert.ok(
    (await provider.getUtxos(claims.address)).every(({ output }) =>
      output.amount.every(({ unit }) => unit !== loan.authUnit),
    ),
  );
  console.log(
    `Shield default evidence ${JSON.stringify({
      published,
      loan: {
        ref: loan.ref,
        id: loan.state.id,
        authUnit: loan.authUnit,
        maturityMs: loan.state.maturity_ms.toString(),
      },
      maturity: {
        before: early.response.status,
        eligible: mature.response.status,
        observedAtMs: eligible.observedAtMs.toString(),
        exactLowerSlot: maturitySlot,
        crossingRejected: true,
      },
      claim: {
        status: confirmed.status,
        txHash: bodyHash,
        block: tx.block,
        fee: tx.fee.toString(),
        signer: lenderKey,
        programs: approved.transaction.evaluation.map(
          ({ purpose, mem, steps }) => ({
            purpose,
            mem: mem.toString(),
            steps: steps.toString(),
          }),
        ),
      },
      proceeds: {
        ref: proceeds.input,
        address: proceeds.output.address,
        value: proceeds.output.amount,
      },
      refund: {
        ref: refund.input,
        address: refund.output.address,
        value: refund.output.amount,
      },
      rejectedReplay: {
        hash: competing.transaction.inspection.bodyHash,
        status: 400,
        separateWalletInputLive: true,
      },
      checks: {
        noSuccessor: true,
        earlyRejected: true,
        wrongSignerRejected: true,
        independentCli: true,
        collateralUnspent: true,
      },
    })}`,
  );
}
