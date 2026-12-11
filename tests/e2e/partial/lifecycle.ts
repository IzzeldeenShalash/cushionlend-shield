import assert from "node:assert/strict";
import { decodeAbi } from "@cushionlend/shared";
import type {
  TxRef,
  YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import { DefaultVault } from "../../../off-chain/src/tx/default.js";
import { payoutAddress } from "../../../off-chain/src/tx/offers.js";
import { PartialRepaymentVault } from "../../../off-chain/src/tx/partial.js";
import { RepaymentVault } from "../../../off-chain/src/tx/repay.js";
import { waitFor } from "../fixtures/wallets.js";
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
} from "../origination/lifecycle.js";

const payoutCap = 9_000_000n;
const stringify = (value: unknown) =>
  JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );

export async function runPartial(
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
  const partials = new PartialRepaymentVault(
    provider.chain,
    deployment,
    published.ref,
  );
  const repayments = new RepaymentVault(
    provider.chain,
    deployment,
    published.ref,
  );
  const defaults = new DefaultVault(provider.chain, deployment, published.ref);

  type LiveLoan = Pick<
    Awaited<ReturnType<typeof prepareLoan>>,
    "ref" | "state" | "authUnit"
  >;
  const request = (loan: LiveLoan, payment: bigint) => ({
    agreement: loan.ref,
    expectedId: loan.state.id,
    expectedVersion: loan.state.state_version,
    payment,
    maxPayoutTopUp: payoutCap,
  });
  async function repayPart(loan: LiveLoan, payment: bigint) {
    const plan = await loanWallet(provider, borrower);
    plan.validity.upperSlot = plan.validity.lowerSlot + 12;
    const built = await partials.buildPartial(
      provider,
      plan,
      request(loan, payment),
    );
    const confirmed = await send(provider, borrower, built.transaction);
    const observed = await indexed(provider, built.ref);
    assert.ok(observed.output.plutusData);
    assert.deepEqual(decodeAbi("datum", observed.output.plutusData, "ledger"), {
      kind: "Agreement",
      value: built.state,
    });
    assert.deepEqual(built.transaction.inspection.mint, []);
    assert.equal(await provider.getUtxoByRef(loan.ref), null);
    assert.equal(built.authUnit, loan.authUnit);
    assert.equal(built.state.state_version, loan.state.state_version + 1n);
    assert.equal(
      built.state.remaining_debt,
      loan.state.remaining_debt - payment,
    );
    const reserve = built.state.protectors.reduce(
      (sum, share) => sum + share.remaining_reserve,
      0n,
    );
    const deposits = loan.state.deposits.reduce(
      (sum, refund) => sum + refund.lovelace,
      0n,
    );
    const priorValue = {
      lovelace: (built.state.remaining_collateral_ada + deposits).toString(),
      [loan.authUnit]: "1",
      ...(reserve > 0n ? { [unit]: reserve.toString() } : {}),
    };
    assert.deepEqual(
      Object.fromEntries(
        observed.output.amount.map((asset) => [asset.unit, asset.quantity]),
      ),
      priorValue,
    );
    const expected = [
      {
        role: "Repayment",
        ordinal: 0n,
        asset: unit,
        amount: payment,
        address: lender.address,
      },
      {
        role: "Collateral",
        ordinal: 0n,
        asset: "lovelace",
        amount:
          loan.state.remaining_collateral_ada -
          built.state.remaining_collateral_ada,
        address: borrower.address,
      },
      ...loan.state.protectors.map((share, index) => ({
        role: "Reserve",
        ordinal: BigInt(index),
        asset: unit,
        amount:
          share.remaining_reserve -
          (built.state.protectors[index]?.remaining_reserve ?? 0n),
        address: payoutAddress(share.owner),
      })),
    ].filter(({ amount }) => amount > 0n);
    assert.equal(built.transaction.outputFunding.length, expected.length + 1);
    const payouts = await Promise.all(
      expected.map(async ({ role, ordinal, amount, asset, address }, index) => {
        const { output } = await indexed(provider, {
          txHash: confirmed.txHash,
          outputIndex: index + 1,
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
          [
            "PartialTag",
            loan.state.id,
            loan.state.state_version,
            role,
            ordinal,
          ],
        );
        assert.equal(output.address, address);
        const topUp = built.transaction.outputFunding[index + 1] ?? 0n;
        const expectedValue =
          asset === "lovelace"
            ? { lovelace: (amount + topUp).toString() }
            : { lovelace: topUp.toString(), [asset]: amount.toString() };
        assert.deepEqual(
          Object.fromEntries(
            output.amount.map((item) => [item.unit, item.quantity]),
          ),
          expectedValue,
        );
        return { role, ordinal, amount, asset, address };
      }),
    );
    return {
      ...built,
      evidence: {
        ...confirmed,
        ref: built.ref,
        version: built.state.state_version,
        payment,
        value: priorValue,
        payouts,
        stateBytes: observed.output.plutusData.length / 2,
        budget: await limits(provider, built.transaction),
      },
    };
  }

  setStep("originating the split-payment loan");
  const loan = await prepareLoan(
    provider,
    lender,
    borrower,
    protectors,
    unit,
    anchor,
    published,
  );
  const wallet = await loanWallet(provider, borrower);
  for (const invalid of [0n, -1n, 72_000n, 72_001n, 1n << 63n]) {
    await assert.rejects(
      partials.buildPartial(provider, wallet, request(loan, invalid)),
      RangeError,
    );
  }
  await assert.rejects(
    partials.buildPartial(provider, wallet, {
      ...request(loan, 1n),
      payment: 1.5 as unknown as bigint,
    }),
    RangeError,
  );
  await assert.rejects(
    partials.buildPartial(provider, wallet, {
      ...request(loan, 1n),
      expectedVersion: 1n,
    }),
    /ID or version/,
  );
  await assert.rejects(
    partials.buildPartial(provider, wallet, {
      ...request(loan, 1n),
      maxPayoutTopUp: 0n,
    }),
    /funding|top-up/i,
  );
  await assert.rejects(
    partials.buildPartial(provider, wallet, request(loan, 71_999n)),
    /continuing agreement falls below minimum ADA/,
  );

  setStep("applying split payments");
  const first = await repayPart(loan, 1n);
  const second = await repayPart(first, 1n);
  assert.equal(
    second.evidence.payouts.filter(({ role }) => role === "Reserve").length,
    0,
  );
  const split = await repayPart(second, 23_998n);
  await assert.rejects(
    partials.buildPartial(
      provider,
      await loanWallet(provider, borrower),
      request(loan, 1n),
    ),
    /spent|missing/i,
  );
  assert.equal(split.state.remaining_debt, 48_000n);
  assert.equal(split.state.remaining_collateral_ada, 4_000_000n);
  assert.deepEqual(
    split.state.protectors
      .map(({ remaining_reserve }) => remaining_reserve)
      .toSorted((a, b) => (a < b ? -1 : 1)),
    [6_000n, 6_666n, 7_333n],
  );

  setStep("fully repaying a version-three agreement");
  const close = await repayments.buildRepay(
    provider,
    await loanWallet(provider, borrower),
    request(split, 0n),
  );
  const repaid = await send(provider, borrower, close.transaction);
  assert.deepEqual(close.transaction.inspection.mint, [
    { unit: split.authUnit, quantity: -1n },
  ]);
  assert.equal(await provider.getUtxoByRef(split.ref), null);
  const full = await indexed(provider, {
    txHash: repaid.txHash,
    outputIndex: 0,
  });
  assert.equal(
    full.output.amount.find(({ unit: asset }) => asset === unit)?.quantity,
    "48000",
  );
  assert.ok(full.output.plutusData);
  assert.equal(
    decodeAbi("tag", full.output.plutusData, "ledger").state_version,
    3n,
  );

  setStep("originating the single-payment loan");
  const other = await prepareLoan(
    provider,
    lender,
    borrower,
    protectors,
    unit,
    anchor,
    published,
    43_000n,
  );
  setStep("applying the equivalent single payment");
  const single = await repayPart(other, 24_000n);
  const amounts = ({ state }: LiveLoan) => ({
    debt: state.remaining_debt,
    collateral: state.remaining_collateral_ada,
    protectors: state.protectors,
    deposits: state.deposits,
  });
  assert.deepEqual(amounts(split), amounts(single));
  assert.equal(single.state.state_version, 1n);
  assert.notEqual(single.state.id, split.state.id);

  setStep("claiming default on a partially repaid loan");
  const eligible = await waitFor(
    "partially repaid agreement maturity",
    async () => {
      const observation = await defaults.readEligibility(
        provider,
        single.ref,
        single.state.id,
      );
      return observation.status === "eligible-unclaimed" ? observation : null;
    },
  );
  const claim = await defaults.buildDefault(
    provider,
    await loanWallet(provider, lender),
    request(single, 0n),
  );
  const claimed = await send(provider, lender, claim.transaction);
  assert.deepEqual(claim.transaction.inspection.mint, [
    { unit: single.authUnit, quantity: -1n },
  ]);
  assert.equal(await provider.getUtxoByRef(single.ref), null);
  const proceeds = await indexed(provider, {
    txHash: claimed.txHash,
    outputIndex: 0,
  });
  assert.equal(proceeds.output.address, lender.address);
  assert.deepEqual(
    Object.fromEntries(
      proceeds.output.amount.map((asset) => [asset.unit, asset.quantity]),
    ),
    { lovelace: "4000000", [unit]: "19999" },
  );
  assert.ok(proceeds.output.plutusData);
  assert.equal(
    decodeAbi("tag", proceeds.output.plutusData, "ledger").state_version,
    1n,
  );
  const refund = await indexed(provider, {
    txHash: claimed.txHash,
    outputIndex: 1,
  });
  assert.equal(refund.output.address, borrower.address);
  assert.deepEqual(refund.output.amount, [
    { unit: "lovelace", quantity: "4000000" },
  ]);

  console.log(
    "Shield partial evidence " +
      stringify({
        reference: published,
        split: [first.evidence, second.evidence, split.evidence],
        single: single.evidence,
        equivalentAmounts: amounts(single),
        full: repaid,
        default: {
          ...claimed,
          observedAtMs: eligible.observedAtMs,
          proceeds: proceeds.output.amount,
          deposit: refund.output.amount,
        },
        staleVersionRejected: true,
        spentReferenceRejected: true,
        invalidPaymentsRejected: true,
        payoutCapRejected: true,
        stateShortfallRejected: true,
      }),
  );
}
