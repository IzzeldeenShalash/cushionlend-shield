import {
  type AbiRoot,
  type AbiValue,
  encodeAbi,
  intervalEligible,
  multiplyDivide,
  PROTOCOL_VERSION,
  parseQuantity,
  quantity,
} from "@cushionlend/shared";
import type { TxRef } from "../provider/index.js";
import { requireLiveOutput } from "../query/index.js";
import { AgreementVault } from "./accept.js";
import type { LedgerReader, OutputSpec, Units } from "./index.js";
import { type OfferWalletPlan, payoutAddress } from "./offers.js";
import { fundPayouts, type TaggedPayout, taggedPayout } from "./payouts.js";
import { minimumAda, sdkOutput } from "./value.js";

export type PartialRepayment = {
  readonly agreement: TxRef;
  readonly expectedId: string;
  readonly expectedVersion: bigint;
  readonly payment: bigint;
  readonly maxPayoutTopUp: bigint;
};

export class PartialRepaymentVault extends AgreementVault {
  async buildPartial(
    provider: LedgerReader,
    requestedWallet: OfferWalletPlan,
    requested: PartialRepayment,
  ) {
    const wallet = structuredClone(requestedWallet);
    const { agreement, expectedId, expectedVersion, payment, maxPayoutTopUp } =
      structuredClone(requested);
    const { output } = await requireLiveOutput(provider, agreement);
    const candidate = this.inspect(output);
    if (
      candidate.status !== "candidate" ||
      candidate.datum.kind !== "Agreement" ||
      !output.plutusData
    )
      throw new TypeError(
        "Partial repayment requires an authenticated live agreement.",
      );
    const prior = candidate.datum.value;
    if (prior.id !== expectedId || prior.state_version !== expectedVersion)
      throw new Error(
        "The requested agreement ID or version does not match the live loan.",
      );
    if (
      quantity(payment, "partial payment") === 0n ||
      payment >= prior.remaining_debt
    )
      throw new RangeError(
        "Partial payment must be positive and below remaining debt.",
      );
    if (prior.state_version >= (1n << 64n) - 1n)
      throw new RangeError("Agreement state version is exhausted.");
    if (maxPayoutTopUp < 0n)
      throw new RangeError("Invalid payout funding limit.");
    const window = this.window(await this.ledgerTip(provider), wallet.validity);
    if (!intervalEligible(window, prior.maturity_ms, "before"))
      throw new RangeError(
        "The partial repayment interval must end by maturity.",
      );

    const initialDebt = prior.original_principal + prior.original_interest;
    const debt = prior.remaining_debt - payment;
    const collateral = multiplyDivide(
      prior.original_collateral_ada,
      debt,
      initialDebt,
      "ceil",
    );
    const authUnit = this.scriptHash + prior.id;
    const asset =
      prior.principal_asset.policy_id + prior.principal_asset.asset_name;
    const protectors = prior.protectors.map((share) => ({
      ...share,
      remaining_reserve: multiplyDivide(
        share.original_reserve,
        debt,
        initialDebt,
        "floor",
      ),
    }));
    const state = {
      ...prior,
      state_version: prior.state_version + 1n,
      remaining_debt: debt,
      remaining_collateral_ada: collateral,
      protectors,
    };
    const deposits = state.deposits.reduce(
      (sum, right) => sum + right.lovelace,
      0n,
    );
    const reserve = protectors.reduce(
      (sum, share) => sum + share.remaining_reserve,
      0n,
    );
    const stateOutput: OutputSpec = {
      address: this.address,
      value: [
        { unit: "lovelace", quantity: collateral + deposits },
        { unit: authUnit, quantity: 1n },
        ...(reserve > 0n ? [{ unit: asset, quantity: reserve }] : []),
      ],
      datum: {
        kind: "inline",
        cbor: encodeAbi("datum", { kind: "Agreement", value: state }),
      },
    };
    const parameters = await provider.getProtocolParameters();
    if (
      collateral + deposits <
      minimumAda(sdkOutput(stateOutput), parameters.coinsPerUtxoByte)
    )
      throw new RangeError(
        "The exact continuing agreement falls below minimum ADA.",
      );

    const tag: AbiRoot<"tag"> = {
      kind: "SettlementTag",
      protocol_version: PROTOCOL_VERSION,
      action: { kind: "PartialTag" },
      entity_id: prior.id,
      state_version: prior.state_version,
      role: { kind: "Repayment" },
      ordinal: 0n,
    };
    const payouts: TaggedPayout[] = [];
    const add = (
      role: AbiRoot<"tag">["role"],
      owner: AbiValue<"shield/types/Owner">,
      value: Units,
      ordinal = 0n,
    ) =>
      payouts.push(
        taggedPayout(
          { ...tag, role, ordinal },
          this.payout(payoutAddress(owner), value),
          value,
          maxPayoutTopUp,
        ),
      );
    add({ kind: "Repayment" }, prior.lender, [
      { unit: asset, quantity: payment },
    ]);
    const releasedCollateral = prior.remaining_collateral_ada - collateral;
    if (releasedCollateral > 0n)
      add({ kind: "Collateral" }, prior.borrower, [
        { unit: "lovelace", quantity: releasedCollateral },
      ]);
    for (const [index, share] of prior.protectors.entries()) {
      const next = protectors[index];
      if (!next) throw new Error("Missing protector continuation.");
      const released = share.remaining_reserve - next.remaining_reserve;
      if (released > 0n)
        add(
          { kind: "Reserve" },
          share.owner,
          [{ unit: asset, quantity: released }],
          BigInt(index),
        );
    }
    const { funding, outputs, topUps } = fundPayouts(
      payouts,
      parameters,
      maxPayoutTopUp,
    );
    const transaction = await this.transact(
      {
        ...wallet,
        chain: this.chainIdentity,
        lockedInputs: [
          {
            ref: agreement,
            address: this.address,
            value: output.amount.map(({ unit, quantity }) => ({
              unit,
              quantity: parseQuantity(quantity),
            })),
            datum: { kind: "inline", cbor: output.plutusData },
            witness: {
              source: this.scriptSource(),
              redeemer: encodeAbi("spend", {
                kind: "SpendRedeemer",
                action: { kind: "Partial", payment },
                funding,
              }),
            },
          },
        ],
        referenceInputs: [],
        outputs: [stateOutput, ...outputs],
        mint: [],
        mintPolicies: [],
        requiredSigners: [prior.borrower.payment_key_hash],
      },
      provider,
    );
    if (
      topUps.some(
        (amount, index) => transaction.outputFunding[index + 1] !== amount,
      )
    )
      throw new Error("Live payout funding changed before evaluation.");
    return {
      ref: { txHash: transaction.inspection.bodyHash, outputIndex: 0 },
      authUnit,
      state,
      transaction,
    };
  }
}
