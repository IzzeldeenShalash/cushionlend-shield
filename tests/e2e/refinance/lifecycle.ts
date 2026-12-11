import assert from "node:assert/strict";
import { decodeAbi } from "@cushionlend/shared";
import { resolvePaymentKeyHash } from "@meshsdk/core";
import type {
  TxRef,
  YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import {
  LenderOfferVault,
  payoutAddress,
} from "../../../off-chain/src/tx/offers.js";
import { ProtectionVault } from "../../../off-chain/src/tx/protection.js";
import { RefinanceVault } from "../../../off-chain/src/tx/refinance.js";
import {
  type Account,
  limits,
  loanWallet,
  prepareLoan,
} from "../multiparty/lifecycle.js";
import {
  fixtureDeployment,
  indexed,
  type publishShieldScript,
  send,
  walletPlan,
} from "../origination/lifecycle.js";

export async function runRefinance(
  provider: YaciLedgerProvider,
  lender: Account,
  borrower: Account,
  protectors: readonly Account[],
  unit: string,
  anchor: TxRef,
  published: Awaited<ReturnType<typeof publishShieldScript>>,
  setStep: (step: string) => void,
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
  const refinance = new RefinanceVault(
    provider.chain,
    deployment,
    published.ref,
  );

  async function postTerms(
    principal: bigint,
    collateral: bigint,
    members: readonly Account[],
  ) {
    const now = BigInt((await provider.getTip()).time) * 1000n;
    const offer = await lending.buildPost(
      provider,
      await walletPlan(provider, lender),
      {
        seed_ref: { kind: "None" },
        principal,
        interest: 2_000n,
        collateral_ada: collateral,
        duration_ms: 180_000n,
        expiry_ms: now + 250_000n,
        min_protection: members.length ? 20_000n : 0n,
        max_protection: 40_000n,
        max_premium: 10_000n,
        allowed_borrower: {
          kind: "Some",
          value: resolvePaymentKeyHash(borrower.address),
        },
        deposit_lovelace: 4_000_000n,
      },
    );
    await send(provider, lender, offer.transaction);
    await indexed(provider, offer.ref);
    const selections = [];
    for (const [index, owner] of members.entries()) {
      const reserve = 10_000n + BigInt(index) * 1_000n;
      const premium = BigInt(index) * 1_200n;
      const commitment = await protection.buildPost(
        provider,
        await walletPlan(provider, owner),
        {
          lenderOffer: offer.ref,
          expectedTermsHash: offer.termsHash,
          terms: {
            reserve,
            premium,
            expiry_ms: now + 240_000n,
            deposit_lovelace: 3_400_000n,
          },
        },
      );
      await send(provider, owner, commitment.transaction);
      await indexed(provider, commitment.ref);
      selections.push({
        ref: commitment.ref,
        expectedProtectorKey: resolvePaymentKeyHash(owner.address),
        expectedReserve: reserve,
        expectedPremium: premium,
        maxPremiumTopUp: 2_000_000n,
        maxRefundTopUp: 1_000_000n,
      });
    }
    return {
      offer: offer.ref,
      expectedTermsHash: offer.termsHash,
      protections: selections.toReversed(),
      stateDeposit: 4_000_000n,
      maxPrincipalTopUp: 2_000_000n,
      maxLenderRefundTopUp: 1_000_000n,
    };
  }

  type Loan = Pick<
    Awaited<ReturnType<typeof prepareLoan>>,
    "ref" | "state" | "authUnit"
  >;
  const approval = (old: Loan) => ({
    ref: old.ref,
    expectedId: old.state.id,
    expectedVersion: old.state.state_version,
    maxOldPayoutTopUp: 10_000_000n,
  });
  async function settle(
    old: Loan,
    principal: bigint,
    collateral: bigint,
    members: readonly Account[],
  ) {
    const fresh = await postTerms(principal, collateral, members);
    const wallet = await loanWallet(provider, borrower);
    wallet.validity.upperSlot = wallet.validity.lowerSlot + 16;
    await assert.rejects(
      refinance.buildRefinance(provider, wallet, {
        old: { ...approval(old), expectedVersion: 1n },
        fresh,
      }),
      /live agreement version/,
    );
    const result = await refinance.buildRefinance(provider, wallet, {
      old: approval(old),
      fresh,
    });
    const confirmed = await send(provider, borrower, result.transaction);
    const indexedState = await indexed(provider, result.ref);
    assert.ok(indexedState.output.plutusData);
    assert.deepEqual(
      decodeAbi("datum", indexedState.output.plutusData, "ledger"),
      { kind: "Agreement", value: result.state },
    );
    assert.deepEqual(result.state.refinance_from, {
      kind: "Some",
      value: old.state.id,
    });
    assert.notEqual(result.state.id, old.state.id);
    assert.deepEqual(result.state.borrower, old.state.borrower);
    assert.equal(result.state.state_version, 0n);
    assert.equal(result.state.remaining_debt, principal + 2000n);
    assert.equal(result.state.remaining_collateral_ada, collateral);
    assert.equal(result.state.deposits[0]?.lovelace, 4_000_000n);
    assert.equal(result.state.protectors.length, members.length);
    const reserve = result.state.protectors.reduce(
      (sum, share) => sum + share.remaining_reserve,
      0n,
    );
    assert.deepEqual(
      Object.fromEntries(
        indexedState.output.amount.map(({ unit, quantity }) => [
          unit,
          quantity,
        ]),
      ),
      {
        lovelace: (collateral + 4_000_000n).toString(),
        [result.authUnit]: "1",
        ...(reserve > 0n ? { [unit]: reserve.toString() } : {}),
      },
    );
    assert.deepEqual(
      Object.fromEntries(
        result.transaction.inspection.mint.map(({ unit, quantity }) => [
          unit,
          quantity,
        ]),
      ),
      { [result.authUnit]: 1n, [old.authUnit]: -1n },
    );
    assert.deepEqual(result.transaction.inspection.signers, [
      old.state.borrower.payment_key_hash,
    ]);
    await Promise.all(
      [old.ref, fresh.offer, ...fresh.protections.map(({ ref }) => ref)].map(
        async (ref) => assert.equal(await provider.getUtxoByRef(ref), null),
      ),
    );

    const obligation = (
      scope: Loan,
      role: string,
      address: string,
      asset: string,
      amount: bigint,
      ordinal = 0n,
    ) => ({
      id: scope.state.id,
      version: scope.state.state_version,
      role,
      address,
      asset,
      amount,
      ordinal,
    });
    const obligations = [
      obligation(
        result,
        "Principal",
        borrower.address,
        unit,
        principal - old.state.remaining_debt,
      ),
      obligation(
        result,
        "LenderOfferDeposit",
        lender.address,
        "lovelace",
        4_000_000n,
      ),
      ...result.state.protectors.flatMap((share, ordinal) => [
        obligation(
          result,
          "Premium",
          payoutAddress(share.owner),
          unit,
          share.premium_paid,
          BigInt(ordinal),
        ),
        obligation(
          result,
          "ProtectorOfferDeposit",
          payoutAddress(share.owner),
          "lovelace",
          3_400_000n,
          BigInt(ordinal),
        ),
      ]),
      obligation(
        old,
        "Repayment",
        payoutAddress(old.state.lender),
        unit,
        old.state.remaining_debt,
      ),
      obligation(
        old,
        "Collateral",
        borrower.address,
        "lovelace",
        old.state.remaining_collateral_ada - collateral,
      ),
      ...old.state.protectors.map((share, ordinal) =>
        obligation(
          old,
          "Reserve",
          payoutAddress(share.owner),
          unit,
          share.remaining_reserve,
          BigInt(ordinal),
        ),
      ),
      ...old.state.deposits.map((refund) =>
        obligation(
          old,
          "StateDeposit",
          payoutAddress(refund.owner),
          "lovelace",
          refund.lovelace,
          refund.ordinal,
        ),
      ),
    ].filter(({ amount }) => amount > 0n);
    assert.equal(
      result.transaction.outputFunding.length,
      obligations.length + 1,
    );
    const payouts = await Promise.all(
      obligations.map(
        async ({ id, version, role, address, asset, amount, ordinal }, i) => {
          const { output } = await indexed(provider, {
            txHash: confirmed.txHash,
            outputIndex: i + 1,
          });
          assert.ok(output.plutusData);
          const tag = decodeAbi("tag", output.plutusData, "ledger");
          assert.deepEqual(
            [
              tag.action.kind,
              tag.entity_id,
              tag.state_version,
              tag.role.kind,
              tag.ordinal,
            ],
            ["RefinanceTag", id, version, role, ordinal],
          );
          assert.equal(output.address, address);
          const added = result.transaction.outputFunding[i + 1] ?? 0n;
          assert.deepEqual(
            Object.fromEntries(
              output.amount.map(({ unit, quantity }) => [unit, quantity]),
            ),
            asset === "lovelace"
              ? { lovelace: (amount + added).toString() }
              : { [asset]: amount.toString(), lovelace: added.toString() },
          );
          return {
            role,
            ordinal,
            address,
            amount,
            asset,
            id,
            version,
            adaTopUp: added,
          };
        },
      ),
    );
    return {
      ...result,
      evidence: {
        old: {
          ref: old.ref,
          id: old.state.id,
          auth: old.authUnit,
          debt: old.state.remaining_debt,
        },
        new: {
          ref: result.ref,
          id: result.state.id,
          auth: result.authUnit,
          debt: result.state.remaining_debt,
          datumBytes: indexedState.output.plutusData.length / 2,
        },
        ...confirmed,
        payouts,
        collateralDelta: collateral - old.state.remaining_collateral_ada,
        fees: result.transaction.inspection.fee,
        budget: await limits(provider, result.transaction),
      },
    };
  }

  setStep("opening three-protector source agreement");
  const old = await prepareLoan(
    provider,
    lender,
    borrower,
    protectors,
    unit,
    anchor,
    published,
  );
  setStep("rejecting an underfunded fresh offer");
  const short = await postTerms(old.state.remaining_debt - 1n, 8_000_000n, []);
  const wallet = await loanWallet(provider, borrower);
  await assert.rejects(
    refinance.buildRefinance(provider, wallet, {
      old: approval(old),
      fresh: short,
    }),
    /cover the old debt/,
  );
  assert.ok(await provider.getUtxoByRef(old.ref));
  assert.ok(await provider.getUtxoByRef(short.offer));

  setStep("refinancing with three protectors and collateral top-up");
  const topUp = await settle(old, 90_000n, 8_000_000n, protectors);
  setStep("refinancing at exact debt with collateral release");
  const release = await settle(topUp, 92_000n, 5_000_000n, []);
  assert.equal(
    release.evidence.payouts.some(({ role }) => role === "Principal"),
    false,
  );
  assert.equal(topUp.evidence.collateralDelta, 2_000_000n);
  assert.equal(release.evidence.collateralDelta, -3_000_000n);
  console.log(
    "Shield refinance evidence " +
      JSON.stringify(
        {
          reference: published,
          topUp: topUp.evidence,
          release: release.evidence,
          underfundedRejected: true,
          staleVersionRejected: true,
        },
        (_, value) => (typeof value === "bigint" ? value.toString() : value),
      ),
  );
  return release;
}
