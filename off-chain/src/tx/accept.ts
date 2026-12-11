import {
  type AbiRoot,
  type AbiValue,
  agreementId,
  encodeAbi,
  intervalEligible,
  MAX_LOVELACE,
  MAX_TIME_MS,
  PROTOCOL_VERSION,
  parseQuantity,
  termsHash,
} from "@cushionlend/shared";
import type { TxRef } from "../provider/index.js";
import { referenceKey, requireLiveOutput } from "../query/index.js";
import type { LedgerReader, ProtectedSpend, Units } from "./index.js";
import {
  OfferVault,
  type OfferWalletPlan,
  payoutAddress,
  refData,
} from "./offers.js";
import { protectionMatchesOffer } from "./protection.js";
import { type OutputSpec, outputsWithMinAda } from "./value.js";

type Agreement = AbiValue<"shield/types/AgreementDatum">;
type Acceptance =
  | UnprotectedAcceptance
  | ProtectedAcceptance
  | MultiProtectedAcceptance;

export type RefinancedAgreement = {
  readonly ref: TxRef;
  readonly expectedId: string;
  readonly expectedVersion: bigint;
  readonly maxOldPayoutTopUp: bigint;
};

export type UnprotectedAcceptance = {
  readonly offer: TxRef;
  readonly expectedTermsHash: string;
  readonly stateDeposit: bigint;
  readonly maxPrincipalTopUp: bigint;
  readonly maxLenderRefundTopUp: bigint;
};

export type ProtectionSelection = {
  readonly ref: TxRef;
  readonly expectedProtectorKey: string;
  readonly expectedReserve: bigint;
  readonly expectedPremium: bigint;
  readonly maxPremiumTopUp: bigint;
  readonly maxRefundTopUp: bigint;
};

export type ProtectedAcceptance = UnprotectedAcceptance & {
  readonly protection: ProtectionSelection;
};

export type MultiProtectedAcceptance = UnprotectedAcceptance & {
  readonly protections: readonly ProtectionSelection[];
};

export class AgreementVault extends OfferVault {
  async read(provider: LedgerReader, ref: TxRef) {
    const expectedRef = referenceKey(ref);
    await this.ledgerTip(provider);
    const live = await provider.getUtxoByRef(ref);
    if (!live) return { status: "spent-or-missing" } as const;
    if (referenceKey(live.input) !== expectedRef)
      throw new Error(
        "Provider returned a different agreement output reference.",
      );
    const candidate = this.inspect(live.output);
    if (candidate.status !== "candidate") return candidate;
    if (candidate.datum.kind !== "Agreement")
      return { status: "wrong-role" } as const;
    return {
      status: "authenticated",
      ref: live.input,
      authUnit: this.scriptHash + candidate.datum.value.id,
      state: candidate.datum.value,
    } as const;
  }

  buildAccept(
    provider: LedgerReader,
    requestedWallet: OfferWalletPlan,
    requested: Acceptance,
  ) {
    return this.buildOrigination(provider, requestedWallet, requested);
  }

  protected async buildOrigination(
    provider: LedgerReader,
    requestedWallet: OfferWalletPlan,
    requested: Acceptance,
    prior?: RefinancedAgreement,
  ) {
    const wallet = structuredClone(requestedWallet);
    const request = structuredClone(requested);
    const approval = prior && structuredClone(prior);
    const origin = refData(request.offer);
    const tip = await this.ledgerTip(provider);
    const { output: locked } = await requireLiveOutput(provider, request.offer);
    const candidate = this.inspect(locked);
    if (
      candidate.status !== "candidate" ||
      candidate.datum.kind !== "LendingOffer" ||
      !locked.plutusData
    )
      throw new TypeError("Acceptance requires a live funded lender offer.");
    const offer = candidate.datum.value;
    const expectedHash = termsHash(offer);
    if (expectedHash !== request.expectedTermsHash)
      throw new Error("The lender terms hash has changed or does not match.");
    if ("protection" in request && "protections" in request)
      throw new TypeError("Provide one form of protection selection.");
    const selections =
      "protections" in request
        ? request.protections
        : "protection" in request
          ? [request.protection]
          : [];
    if (selections.length > 3)
      throw new RangeError("At most three protectors may fund an agreement.");
    if (!selections.length && offer.min_protection !== 0n)
      throw new TypeError("The offer requires funded protection.");
    const refs = [
      request.offer,
      ...selections.map(({ ref }) => ref),
      ...(approval ? [approval.ref] : []),
    ].map(referenceKey);
    if (new Set(refs).size !== refs.length)
      throw new TypeError("Offer and protection references must be distinct.");
    const borrower = this.owner(wallet.changeAddress);
    if (
      borrower.payment_key_hash === offer.lender.payment_key_hash ||
      (offer.allowed_borrower.kind === "Some" &&
        offer.allowed_borrower.value !== borrower.payment_key_hash)
    )
      throw new TypeError(
        "The borrower does not satisfy the lender's allowed key.",
      );
    const window = this.window(tip, wallet.validity);
    const old = approval && (await requireLiveOutput(provider, approval.ref));
    const oldLoan = old && this.inspect(old.output);
    const current =
      oldLoan?.status === "candidate" && oldLoan.datum.kind === "Agreement"
        ? oldLoan.datum.value
        : undefined;
    if (approval) {
      if (
        !current ||
        !old?.output.plutusData ||
        approval.expectedId !== current.id ||
        approval.expectedVersion !== current.state_version
      )
        throw new Error(
          "Refinance requires the approved live agreement version.",
        );
      if (payoutAddress(current.borrower) !== payoutAddress(borrower))
        throw new TypeError("Refinance preserves the exact borrower address.");
      if (!intervalEligible(window, current.maturity_ms, "before"))
        throw new RangeError("Refinance must end by the old maturity.");
      if (offer.principal < current.remaining_debt)
        throw new RangeError("The new principal must cover the old debt.");
      if (approval.maxOldPayoutTopUp < 0n)
        throw new RangeError("Invalid old payout funding limit.");
    }
    const maturity = window.lo + offer.duration_ms;
    if (
      maturity > MAX_TIME_MS ||
      window.hi > maturity ||
      !intervalEligible(window, offer.expiry_ms, "before")
    )
      throw new RangeError(
        "Acceptance must fit the lender expiry and agreement maturity.",
      );
    if (
      request.stateDeposit <= 0n ||
      request.stateDeposit + offer.collateral_ada > MAX_LOVELACE
    )
      throw new RangeError("Invalid borrower state deposit.");

    const source = this.scriptSource();
    const members = await Promise.all(
      selections.map(async (selection) => {
        const { output } = await requireLiveOutput(provider, selection.ref);
        const funded = this.inspect(output);
        if (
          funded.status !== "candidate" ||
          funded.datum.kind !== "ProtectionOffer" ||
          !output.plutusData
        )
          throw new TypeError(
            "Acceptance requires a live funded protection commitment.",
          );
        const commitment = funded.datum.value;
        if (
          !protectionMatchesOffer(
            request.offer,
            expectedHash,
            offer,
            commitment,
          ) ||
          commitment.protector.payment_key_hash === borrower.payment_key_hash ||
          commitment.protector.payment_key_hash !==
            selection.expectedProtectorKey ||
          commitment.reserve !== selection.expectedReserve ||
          commitment.premium !== selection.expectedPremium
        )
          throw new TypeError(
            "The protection commitment differs from the approved provider, reserve or premium.",
          );
        if (!intervalEligible(window, commitment.expiry_ms, "before"))
          throw new RangeError("Acceptance must fit the protection expiry.");
        const spend: ProtectedSpend = {
          ref: selection.ref,
          address: this.address,
          value: output.amount.map(({ unit, quantity }) => ({
            unit,
            quantity: parseQuantity(quantity),
          })),
          datum: { kind: "inline", cbor: output.plutusData },
          witness: {
            source,
            redeemer: encodeAbi("spend", {
              kind: "SpendRedeemer",
              action: { kind: "FundAgreement", lender_offer_ref: origin },
              funding: [],
            }),
          },
        };
        return { commitment, spend, selection };
      }),
    );
    members.sort((a, b) => {
      const first = a.commitment.protector.payment_key_hash;
      const second = b.commitment.protector.payment_key_hash;
      return first === second ? 0 : first < second ? -1 : 1;
    });
    if (
      new Set(
        members.map(({ commitment }) => commitment.protector.payment_key_hash),
      ).size !== members.length
    )
      throw new TypeError("Each protector must use a distinct payment key.");
    const reserve = members.reduce(
      (sum, { commitment }) => sum + commitment.reserve,
      0n,
    );
    const premium = members.reduce(
      (sum, { commitment }) => sum + commitment.premium,
      0n,
    );
    if (
      reserve < offer.min_protection ||
      reserve > offer.max_protection ||
      premium > offer.max_premium
    )
      throw new RangeError(
        "The combined reserve or premium is outside the lender terms.",
      );

    const id = agreementId(origin);
    const authUnit = this.scriptHash + id;
    const state: Agreement = {
      kind: "AgreementDatum",
      version: PROTOCOL_VERSION,
      id,
      state_version: 0n,
      origin_offer_ref: origin,
      terms_hash: expectedHash,
      principal_asset: offer.principal_asset,
      original_principal: offer.principal,
      original_interest: offer.interest,
      remaining_debt: offer.principal + offer.interest,
      original_collateral_ada: offer.collateral_ada,
      remaining_collateral_ada: offer.collateral_ada,
      lender: offer.lender,
      borrower,
      protectors: members.map(({ commitment }) => ({
        kind: "ProtectorShare",
        owner: commitment.protector,
        original_reserve: commitment.reserve,
        remaining_reserve: commitment.reserve,
        premium_paid: commitment.premium,
      })),
      deposits: [
        {
          kind: "DepositRefund",
          owner: borrower,
          lovelace: request.stateDeposit,
          ordinal: 0n,
        },
      ],
      started_at_ms: window.lo,
      maturity_ms: maturity,
      refinance_from: current
        ? { kind: "Some", value: current.id }
        : { kind: "None" },
      asset_lane: offer.asset_lane,
    };
    const principalUnit =
      offer.principal_asset.policy_id + offer.principal_asset.asset_name;
    const stateOutput: OutputSpec = {
      address: this.address,
      value: [
        {
          unit: "lovelace",
          quantity: offer.collateral_ada + request.stateDeposit,
        },
        { unit: authUnit, quantity: 1n },
        ...(reserve > 0n ? [{ unit: principalUnit, quantity: reserve }] : []),
      ],
      datum: {
        kind: "inline",
        cbor: encodeAbi("datum", { kind: "Agreement", value: state }),
      },
    };
    const tag: AbiRoot<"tag"> = {
      kind: "SettlementTag",
      protocol_version: PROTOCOL_VERSION,
      action: { kind: current ? "RefinanceTag" : "AcceptTag" },
      entity_id: id,
      state_version: 0n,
      role: { kind: "Principal" },
      ordinal: 0n,
    };
    const payouts: { tag: AbiRoot<"tag">; output: OutputSpec }[] = [];
    const addPayout = (
      role: AbiRoot<"tag">["role"],
      address: string,
      value: Units,
      maxTopUp: bigint,
      ordinal = 0n,
    ) => {
      const payoutTag = { ...tag, role, ordinal };
      payouts.push({
        tag: payoutTag,
        output: {
          address: this.payout(address, value),
          value,
          maxTopUp,
          datum: { kind: "inline", cbor: encodeAbi("tag", payoutTag) },
        },
      });
    };
    const surplus = offer.principal - (current?.remaining_debt ?? 0n);
    if (surplus > 0n)
      addPayout(
        { kind: "Principal" },
        payoutAddress(borrower),
        [{ unit: principalUnit, quantity: surplus }],
        request.maxPrincipalTopUp,
      );
    addPayout(
      { kind: "LenderOfferDeposit" },
      payoutAddress(offer.lender),
      [{ unit: "lovelace", quantity: offer.deposit_lovelace }],
      request.maxLenderRefundTopUp,
    );
    for (const [index, { commitment, selection }] of members.entries()) {
      const recipient = payoutAddress(commitment.protector);
      if (commitment.premium > 0n)
        addPayout(
          { kind: "Premium" },
          recipient,
          [{ unit: principalUnit, quantity: commitment.premium }],
          selection.maxPremiumTopUp,
          BigInt(index),
        );
      addPayout(
        { kind: "ProtectorOfferDeposit" },
        recipient,
        [{ unit: "lovelace", quantity: commitment.deposit_lovelace }],
        selection.maxRefundTopUp,
        BigInt(index),
      );
    }
    const oldPayoutStart = payouts.length;
    const retiring: ProtectedSpend[] = [];
    if (approval && current && old?.output.plutusData) {
      const addOld = (
        role: AbiRoot<"tag">["role"],
        owner: Agreement["borrower"],
        value: Units,
        ordinal = 0n,
      ) => {
        const oldTag = {
          ...tag,
          entity_id: current.id,
          state_version: current.state_version,
          role,
          ordinal,
        };
        payouts.push({
          tag: oldTag,
          output: {
            address: this.payout(payoutAddress(owner), value),
            value,
            maxTopUp: approval.maxOldPayoutTopUp,
            datum: { kind: "inline", cbor: encodeAbi("tag", oldTag) },
          },
        });
      };
      addOld({ kind: "Repayment" }, current.lender, [
        { unit: principalUnit, quantity: current.remaining_debt },
      ]);
      const released = current.remaining_collateral_ada - offer.collateral_ada;
      if (released > 0n)
        addOld({ kind: "Collateral" }, current.borrower, [
          { unit: "lovelace", quantity: released },
        ]);
      current.protectors.forEach((share, ordinal) => {
        if (share.remaining_reserve > 0n)
          addOld(
            { kind: "Reserve" },
            share.owner,
            [{ unit: principalUnit, quantity: share.remaining_reserve }],
            BigInt(ordinal),
          );
      });
      for (const right of current.deposits)
        addOld(
          { kind: "StateDeposit" },
          right.owner,
          [{ unit: "lovelace", quantity: right.lovelace }],
          right.ordinal,
        );
      retiring.push({
        ref: approval.ref,
        address: this.address,
        value: old.output.amount.map(({ unit, quantity }) => ({
          unit,
          quantity: parseQuantity(quantity),
        })),
        datum: { kind: "inline", cbor: old.output.plutusData },
        witness: {
          source,
          redeemer: encodeAbi("spend", {
            kind: "SpendRedeemer",
            action: { kind: "Refinance", new_offer_ref: origin },
            funding: [],
          }),
        },
      });
    }
    const parameters = await provider.getProtocolParameters();
    const plannedFunding: AbiValue<"shield/types/OutputFunding">[] = [];
    const payoutFunding: bigint[] = [];
    const payoutOutputs = payouts.map(({ tag, output }) => {
      const quoted = outputsWithMinAda(
        output,
        parameters.coinsPerUtxoByte,
        parameters.maxValSize,
      );
      const economicAda =
        output.value.find(({ unit }) => unit === "lovelace")?.quantity ?? 0n;
      const quotedAda =
        quoted.value.find(({ unit }) => unit === "lovelace")?.quantity ?? 0n;
      const topUp = quotedAda - economicAda;
      payoutFunding.push(topUp);
      if (topUp > 0n)
        plannedFunding.push({ kind: "OutputFunding", tag, lovelace: topUp });
      return { ...output, maxTopUp: topUp };
    });
    if (
      approval &&
      payoutFunding
        .slice(oldPayoutStart)
        .reduce((sum, amount) => sum + amount, 0n) > approval.maxOldPayoutTopUp
    )
      throw new RangeError(
        "Old agreement payout top-ups exceed the approved limit.",
      );
    const protectionRefs = members.map(({ spend }) => refData(spend.ref));
    const transaction = await this.transact(
      {
        ...wallet,
        chain: this.chainIdentity,
        lockedInputs: [
          {
            ref: request.offer,
            address: this.address,
            value: locked.amount.map(({ unit, quantity }) => ({
              unit,
              quantity: parseQuantity(quantity),
            })),
            datum: { kind: "inline", cbor: locked.plutusData },
            witness: {
              source,
              redeemer: encodeAbi("spend", {
                kind: "SpendRedeemer",
                action: approval
                  ? {
                      kind: "RefinanceAccept",
                      old_loan_ref: refData(approval.ref),
                    }
                  : { kind: "Accept" },
                funding: plannedFunding,
              }),
            },
          },
          ...members.map(({ spend }) => spend),
          ...retiring,
        ],
        referenceInputs: [],
        outputs: [stateOutput, ...payoutOutputs],
        mint: [
          { unit: authUnit, quantity: 1n },
          ...(current
            ? [{ unit: this.scriptHash + current.id, quantity: -1n }]
            : []),
        ],
        mintPolicies: [
          {
            policy: this.scriptHash,
            witness: {
              source,
              redeemer: encodeAbi("mint", {
                kind: "AuthRedeemer",
                actions: [
                  approval
                    ? {
                        kind: "RefinanceAuth",
                        old_loan_ref: refData(approval.ref),
                        new_offer_ref: origin,
                        protection_refs: protectionRefs,
                      }
                    : {
                        kind: "Originate",
                        offer_ref: origin,
                        protection_refs: protectionRefs,
                      },
                ],
              }),
            },
          },
        ],
        requiredSigners: [borrower.payment_key_hash],
      },
      provider,
    );
    if (
      payoutFunding.some(
        (amount, index) => transaction.outputFunding[index + 1] !== amount,
      )
    )
      throw new Error("Live payout funding changed before evaluation.");
    return {
      transaction,
      ref: { txHash: transaction.inspection.bodyHash, outputIndex: 0 },
      state,
      authUnit,
    };
  }
}
