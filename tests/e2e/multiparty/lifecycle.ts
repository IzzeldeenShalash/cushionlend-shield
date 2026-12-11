import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeAbi } from "@cushionlend/shared";
import { type MeshWallet, resolvePaymentKeyHash } from "@meshsdk/core";
import type {
  TxRef,
  YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import { referenceKey } from "../../../off-chain/src/query/index.js";
import { AgreementVault } from "../../../off-chain/src/tx/accept.js";
import type { BuiltTransaction } from "../../../off-chain/src/tx/index.js";
import {
  LenderOfferVault,
  payoutAddress,
} from "../../../off-chain/src/tx/offers.js";
import { ProtectionVault } from "../../../off-chain/src/tx/protection.js";
import { RepaymentVault } from "../../../off-chain/src/tx/repay.js";
import { waitForTransaction } from "../fixtures/wallets.js";
import {
  fixtureDeployment,
  indexed,
  type publishShieldScript,
  send,
  walletPlan,
} from "../origination/lifecycle.js";

export type Account = { readonly wallet: MeshWallet; readonly address: string };
const vectors: {
  readonly expected: {
    readonly twoProtectors: {
      readonly lockedReserve: string;
      readonly totalPremium: string;
      readonly originationTaggedOutputs: number;
    };
    readonly threeProtectors: {
      readonly lockedReserve: string;
      readonly totalPremium: string;
      readonly originationTaggedOutputs: number;
    };
    readonly twoTerminalRepaymentsWithThreeProtectorsEach: {
      readonly distinctTaggedOutputs: number;
      readonly distinctAuthBurns: number;
    };
  };
} = JSON.parse(
  readFileSync(
    new URL("../../fixtures/multiparty/vectors.json", import.meta.url),
    "utf8",
  ).replace(/^\uFEFF/, ""),
);

export async function loanWallet(
  provider: YaciLedgerProvider,
  borrower: Account,
) {
  const wallet = await walletPlan(provider, borrower);
  const eligible = await provider.getUtxos(borrower.address);
  const collateral = eligible.find(
    ({ input, output }) =>
      wallet.funding.some((ref) => referenceKey(ref) === referenceKey(input)) &&
      output.amount.length === 1 &&
      output.amount[0]?.unit === "lovelace" &&
      BigInt(output.amount[0].quantity) === 6_000_000n,
  );
  assert.ok(collateral);
  return {
    ...wallet,
    funding: wallet.funding.filter(
      (ref) => referenceKey(ref) !== referenceKey(collateral.input),
    ),
    collateral: [collateral.input],
  };
}

export async function prepareLoan(
  provider: YaciLedgerProvider,
  lender: Account,
  borrower: Account,
  protectors: readonly Account[],
  unit: string,
  anchor: TxRef,
  published: Awaited<ReturnType<typeof publishShieldScript>>,
  duration = 160_000n,
  setStep?: (step: string) => void,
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
  const ts = (await provider.getTip()).time;
  setStep?.("lender offer");
  const offer = await lending.buildPost(
    provider,
    await loanWallet(provider, lender),
    {
      seed_ref: { kind: "None" },
      principal: 70_000n,
      interest: 2_000n,
      collateral_ada: 6_000_000n,
      duration_ms: duration,
      expiry_ms: BigInt(ts + 240) * 1000n,
      min_protection: 16_000n,
      max_protection: 35_000n,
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
  for (const [index, owner] of protectors.entries()) {
    setStep?.(`commitment ${index + 1}`);
    const reserve = 9_000n + BigInt(index) * 1_000n;
    const premium = BigInt(index) * 1_100n;
    const committed = await protection.buildPost(
      provider,
      await walletPlan(provider, owner),
      {
        lenderOffer: offer.ref,
        expectedTermsHash: offer.termsHash,
        terms: {
          reserve,
          premium,
          expiry_ms: BigInt(ts + 225) * 1000n,
          deposit_lovelace: 3_400_000n,
        },
      },
    );
    await send(provider, owner, committed.transaction);
    await indexed(provider, committed.ref);
    selections.push({
      ref: committed.ref,
      expectedProtectorKey: resolvePaymentKeyHash(owner.address),
      expectedReserve: reserve,
      expectedPremium: premium,
      maxPremiumTopUp: 2_000_000n,
      maxRefundTopUp: 1_000_000n,
    });
  }
  setStep?.("acceptance");
  const wallet = await loanWallet(provider, borrower);
  wallet.validity.upperSlot = wallet.validity.lowerSlot + 16;
  const request = {
    offer: offer.ref,
    expectedTermsHash: offer.termsHash,
    stateDeposit: 4_000_000n,
    maxPrincipalTopUp: 2_000_000n,
    maxLenderRefundTopUp: 1_000_000n,
    protections: selections.toReversed(),
  };
  if (selections.length === 3) {
    const repeated = request.protections[0];
    assert.ok(repeated);
    await assert.rejects(
      agreements.buildAccept(provider, wallet, {
        ...request,
        protections: [...request.protections, repeated],
      }),
      /three|3/i,
    );
    await assert.rejects(
      agreements.buildAccept(provider, wallet, {
        ...request,
        protections: [repeated, repeated],
      }),
      /distinct|duplicate/i,
    );
  }
  const loan = await agreements.buildAccept(provider, wallet, request);
  await send(provider, borrower, loan.transaction);
  const state = await indexed(provider, loan.ref);
  assert.ok(state.output.plutusData);
  assert.deepEqual(decodeAbi("datum", state.output.plutusData, "ledger"), {
    kind: "Agreement",
    value: loan.state,
  });
  assert.deepEqual(
    loan.state.protectors.map(
      ({ owner, original_reserve, remaining_reserve, premium_paid }) => [
        owner.payment_key_hash,
        original_reserve,
        remaining_reserve,
        premium_paid,
      ],
    ),
    selections
      .toSorted((a, b) =>
        a.expectedProtectorKey.localeCompare(b.expectedProtectorKey),
      )
      .map((selection) => [
        selection.expectedProtectorKey,
        selection.expectedReserve,
        selection.expectedReserve,
        selection.expectedPremium,
      ]),
  );
  const expected = [
    ["Principal", 0n, unit, 70_000n, borrower.address],
    ["LenderOfferDeposit", 0n, "lovelace", 4_000_000n, lender.address],
    ...loan.state.protectors.flatMap((share, index) => {
      const ordinal = BigInt(index);
      const recipient = payoutAddress(share.owner);
      const deposit = [
        "ProtectorOfferDeposit",
        ordinal,
        "lovelace",
        3_400_000n,
        recipient,
      ] as const;
      return share.premium_paid > 0n
        ? [
            ["Premium", ordinal, unit, share.premium_paid, recipient] as const,
            deposit,
          ]
        : [deposit];
    }),
  ] as const;
  const payouts = await Promise.all(
    expected.map(async ([role, ordinal, asset, quantity, recipient], index) => {
      const out = await indexed(provider, {
        txHash: loan.ref.txHash,
        outputIndex: index + 1,
      });
      assert.ok(out.output.plutusData);
      const tag = decodeAbi("tag", out.output.plutusData, "ledger");
      assert.deepEqual(
        [
          tag.action.kind,
          tag.entity_id,
          tag.state_version,
          tag.role.kind,
          tag.ordinal,
        ],
        ["AcceptTag", loan.state.id, 0n, role, ordinal],
      );
      assert.equal(out.output.address, recipient);
      const additional = loan.transaction.outputFunding[index + 1] ?? 0n;
      const value =
        asset === "lovelace"
          ? { lovelace: (quantity + additional).toString() }
          : { lovelace: additional.toString(), [asset]: quantity.toString() };
      assert.deepEqual(
        Object.fromEntries(
          out.output.amount.map(({ unit, quantity }) => [unit, quantity]),
        ),
        value,
      );
      return { role, ordinal: ordinal.toString(), recipient, value };
    }),
  );
  const expectedTotals =
    protectors.length === 2
      ? vectors.expected.twoProtectors
      : vectors.expected.threeProtectors;
  assert.equal(payouts.length, expectedTotals.originationTaggedOutputs);
  assert.equal(
    loan.state.protectors
      .reduce((sum, share) => sum + share.remaining_reserve, 0n)
      .toString(),
    expectedTotals.lockedReserve,
  );
  assert.equal(
    loan.state.protectors
      .reduce((sum, share) => sum + share.premium_paid, 0n)
      .toString(),
    expectedTotals.totalPremium,
  );
  return { ...loan, payouts, stateBytes: state.output.plutusData.length / 2 };
}

export async function limits(
  provider: Pick<YaciLedgerProvider, "getProtocolParameters">,
  tx: BuiltTransaction,
) {
  const params = await provider.getProtocolParameters();
  const mem = tx.evaluation.reduce((sum, program) => sum + program.mem, 0n);
  const steps = tx.evaluation.reduce((sum, program) => sum + program.steps, 0n);
  assert.ok(
    tx.expectedSignedSize <= params.maxTxSize &&
      mem <= params.maxTxExMem &&
      steps <= params.maxTxExSteps,
  );
  return {
    signedBytes: tx.expectedSignedSize,
    maxTxSize: params.maxTxSize,
    mem: mem.toString(),
    steps: steps.toString(),
    maxMem: params.maxTxExMem.toString(),
    maxSteps: params.maxTxExSteps.toString(),
  };
}

export async function runMultiparty(
  provider: YaciLedgerProvider,
  lender: Account,
  borrower: Account,
  sponsor: Account,
  protectors: readonly Account[],
  unit: string,
  anchor: TxRef,
  published: Awaited<ReturnType<typeof publishShieldScript>>,
  setStep: (step: string) => void,
) {
  const repayments = new RepaymentVault(
    provider.chain,
    fixtureDeployment(unit, anchor),
    published.ref,
  );
  const first = await prepareLoan(
    provider,
    lender,
    borrower,
    protectors.slice(0, 2),
    unit,
    anchor,
    published,
    undefined,
    (step) => setStep(`two-provider ${step}`),
  );
  const request = ({ ref, state: { id } }: typeof first) => ({
    agreement: ref,
    expectedId: id,
    maxPayoutTopUp: 6_000_000n,
    action: "Repay" as const,
  });
  setStep("two-provider repayment");
  const single = await repayments.buildRepay(
    provider,
    await loanWallet(provider, borrower),
    request(first),
  );
  await send(provider, borrower, single.transaction);
  for (let ordinal = 0; ordinal < 2; ordinal++) {
    const out = await indexed(provider, {
      txHash: single.transaction.inspection.bodyHash,
      outputIndex: 2 + ordinal,
    });
    assert.ok(out.output.plutusData);
    const tag = decodeAbi("tag", out.output.plutusData, "ledger");
    assert.equal(tag.role.kind, "Reserve");
    assert.equal(tag.ordinal, BigInt(ordinal));
    assert.equal(
      out.output.amount.find((asset) => asset.unit === unit)?.quantity,
      first.state.protectors[ordinal]?.remaining_reserve.toString(),
    );
  }
  const second = await prepareLoan(
    provider,
    lender,
    borrower,
    protectors,
    unit,
    anchor,
    published,
    undefined,
    (step) => setStep(`first three-provider ${step}`),
  );
  const third = await prepareLoan(
    provider,
    lender,
    borrower,
    protectors,
    unit,
    anchor,
    published,
    undefined,
    (step) => setStep(`second three-provider ${step}`),
  );
  setStep("two-loan repayment batch");
  const wallet = await loanWallet(provider, sponsor);
  await assert.rejects(
    repayments.buildBatch(provider, wallet, [request(second), request(second)]),
    /distinct/,
  );
  const batch = await repayments.buildBatch(provider, wallet, [
    request(third),
    request(second),
  ]);
  const tx = batch.transaction;
  tx.verify(tx.unsignedCbor);
  assert.deepEqual(tx.inspection.signers, [
    resolvePaymentKeyHash(borrower.address),
  ]);
  assert.deepEqual(
    [...tx.requiredWitnesses].sort(),
    [borrower, sponsor]
      .map(({ address }) => resolvePaymentKeyHash(address))
      .sort(),
  );
  const authorized = await borrower.wallet.signTx(tx.unsignedCbor, true, true);
  const signed = await sponsor.wallet.signTx(authorized, true, true);
  const txHash = await provider.submitTx(signed);
  assert.equal(txHash, tx.inspection.bodyHash);
  const confirmed = await waitForTransaction(provider, txHash);
  const sent = {
    txHash,
    block: confirmed.block,
    fee: confirmed.fee.toString(),
  };
  assert.deepEqual(
    batch.transaction.inspection.mint.toSorted((a, b) =>
      a.unit.localeCompare(b.unit),
    ),
    [second, third]
      .map(({ authUnit: unit }) => ({ unit, quantity: -1n }))
      .sort((a, b) => a.unit.localeCompare(b.unit)),
  );
  const tags = new Set<string>();
  for (const [group, { loan }] of batch.operations.entries()) {
    const expected = [
      ["Repayment", 0n, unit, loan.remaining_debt, lender.address],
      [
        "Collateral",
        0n,
        "lovelace",
        loan.remaining_collateral_ada,
        borrower.address,
      ],
      ...loan.protectors.map(
        (share, ordinal) =>
          [
            "Reserve",
            BigInt(ordinal),
            unit,
            share.remaining_reserve,
            protectors.find(
              (account) =>
                resolvePaymentKeyHash(account.address) ===
                share.owner.payment_key_hash,
            )?.address,
          ] as const,
      ),
      [
        "StateDeposit",
        0n,
        "lovelace",
        loan.deposits[0]?.lovelace,
        borrower.address,
      ],
    ] as const;
    for (const [
      index,
      [role, ordinal, asset, quantity, owner],
    ] of expected.entries()) {
      const out = await indexed(provider, {
        txHash: sent.txHash,
        outputIndex: group * 6 + index,
      });
      assert.ok(out.output.plutusData);
      const tag = decodeAbi("tag", out.output.plutusData, "ledger");
      assert.deepEqual(
        [tag.entity_id, tag.role.kind, tag.ordinal],
        [loan.id, role, ordinal],
      );
      assert.equal(out.output.address, owner);
      const actual = out.output.amount.find(
        ({ unit }) => unit === asset,
      )?.quantity;
      assert.equal(actual, quantity?.toString());
      tags.add([tag.entity_id, tag.role.kind, tag.ordinal].join("/"));
    }
  }
  const expectedBatch =
    vectors.expected.twoTerminalRepaymentsWithThreeProtectorsEach;
  assert.equal(tags.size, expectedBatch.distinctTaggedOutputs);
  assert.equal(
    batch.transaction.inspection.mint.length,
    expectedBatch.distinctAuthBurns,
  );
  for (const { ref } of [first, second, third])
    assert.equal(await provider.getUtxoByRef(ref), null);
  console.log(
    "Shield multiparty evidence " +
      JSON.stringify({
        reference: published,
        twoProviderRepayment: single.transaction.inspection.bodyHash,
        originations: await Promise.all(
          [first, second, third].map(async (loan) => ({
            ref: loan.ref,
            id: loan.state.id,
            stateBytes: loan.stateBytes,
            payouts: loan.payouts,
            shares: loan.state.protectors.map(
              ({ owner, original_reserve, premium_paid }) => ({
                owner: owner.payment_key_hash,
                reserve: original_reserve.toString(),
                premium: premium_paid.toString(),
              }),
            ),
            budget: await limits(provider, loan.transaction),
          })),
        ),
        batch: {
          ...sent,
          distinctTags: [...tags],
          budget: await limits(provider, batch.transaction),
          signers: tx.requiredWitnesses,
        },
        duplicateSelectionRejected: true,
        fourthSelectionRejected: true,
        duplicateBatchRejected: true,
      }),
  );
}
