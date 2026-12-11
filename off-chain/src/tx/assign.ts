import {
  type AbiRoot,
  type AbiValue,
  encodeAbi,
  intervalEligible,
  MAX_LOVELACE,
  MAX_QUANTITY,
  PROTOCOL_VERSION,
  parseQuantity,
  quantity,
} from "@cushionlend/shared";
import type { TxRef } from "../provider/index.js";
import { requireLiveOutput } from "../query/index.js";
import { AgreementVault } from "./accept.js";
import type { LedgerReader, OutputSpec } from "./index.js";
import { type OfferWalletPlan, payoutAddress } from "./offers.js";
import { fundPayouts, taggedPayout } from "./payouts.js";
import { minimumAda, sdkOutput } from "./value.js";

export type Position =
  | { readonly kind: "lender" }
  | { readonly kind: "protector"; readonly index: number };

export type AssignmentRequest = {
  readonly ref: TxRef;
  readonly expectedId: string;
  readonly expectedVersion: bigint;
  readonly position: Position;
  readonly buyerAddress: string;
  readonly purchase: bigint;
  readonly depositOrdinals: readonly bigint[];
  readonly addedDeposit: bigint;
  readonly maxPayoutTopUp: bigint;
};

export class AssignmentVault extends AgreementVault {
  async buildAssignment(
    provider: LedgerReader,
    requestedWallet: OfferWalletPlan,
    requested: AssignmentRequest,
  ) {
    const wallet = structuredClone(requestedWallet);
    const request = structuredClone(requested);
    const { output } = await requireLiveOutput(provider, request.ref);
    const candidate = this.inspect(output);
    if (
      candidate.status !== "candidate" ||
      candidate.datum.kind !== "Agreement" ||
      !output.plutusData
    )
      throw new TypeError(
        "Position assignment requires an authenticated live agreement.",
      );
    const prior = candidate.datum.value;
    if (
      request.expectedId !== prior.id ||
      request.expectedVersion !== prior.state_version
    )
      throw new Error("The requested position ID or version is stale.");
    if (prior.state_version >= MAX_QUANTITY)
      throw new RangeError("Agreement state version is exhausted.");
    const window = this.window(await this.ledgerTip(provider), wallet.validity);
    if (!intervalEligible(window, prior.maturity_ms, "before"))
      throw new RangeError("The assignment interval must end by maturity.");
    if (request.buyerAddress !== wallet.changeAddress)
      throw new TypeError("The buyer must fund the approved sale.");
    const buyer = this.owner(request.buyerAddress);
    const seller =
      request.position.kind === "lender"
        ? prior.lender
        : prior.protectors[request.position.index]?.owner;
    if (
      !seller ||
      (request.position.kind === "protector" &&
        !Number.isSafeInteger(request.position.index))
    )
      throw new RangeError("The protector slot does not exist.");
    if (
      [
        prior.lender,
        prior.borrower,
        ...prior.protectors.map(({ owner }) => owner),
      ].some(
        ({ payment_key_hash }) => payment_key_hash === buyer.payment_key_hash,
      )
    )
      throw new TypeError("The buyer must have a distinct payment key.");
    if (
      quantity(request.purchase, "purchase") === 0n ||
      request.purchase > (1n << 63n) - 1n
    )
      throw new RangeError(
        "The purchase must be positive and within the native asset limit.",
      );
    if (request.maxPayoutTopUp < 0n)
      throw new RangeError("Invalid payout funding cap.");
    quantity(request.addedDeposit, "added deposit");
    if (
      request.depositOrdinals.length > 4 ||
      request.depositOrdinals.some(
        (ordinal, index) =>
          typeof ordinal !== "bigint" ||
          ordinal < 0n ||
          ordinal > 3n ||
          (index > 0 &&
            ordinal <= (request.depositOrdinals[index - 1] ?? -1n)) ||
          prior.deposits[Number(ordinal)]?.owner.payment_key_hash !==
            seller.payment_key_hash,
      )
    )
      throw new RangeError(
        "Only distinct, ascending seller deposit rights can transfer.",
      );
    const deposits = prior.deposits.map((right) =>
      request.depositOrdinals.includes(right.ordinal)
        ? { ...right, owner: buyer }
        : right,
    );
    if (request.addedDeposit > 0n) {
      if (deposits.length >= 4)
        throw new RangeError("The agreement already has four deposit rights.");
      deposits.push({
        kind: "DepositRefund",
        ordinal: BigInt(deposits.length),
        lovelace: request.addedDeposit,
        owner: buyer,
      });
    }
    const value = output.amount.map(({ unit, quantity: amount }) => ({
      unit,
      quantity:
        parseQuantity(amount) +
        (unit === "lovelace" ? request.addedDeposit : 0n),
    }));
    const coin = value.find(({ unit }) => unit === "lovelace")?.quantity ?? 0n;
    if (coin > MAX_LOVELACE)
      throw new RangeError("Agreement ADA exceeds the protocol limit.");
    const slot =
      request.position.kind === "protector" ? request.position.index : -1;
    const state = {
      ...prior,
      state_version: prior.state_version + 1n,
      lender: slot === -1 ? buyer : prior.lender,
      protectors: prior.protectors.map((share, index) =>
        index === slot ? { ...share, owner: buyer } : share,
      ),
      deposits,
    };
    const stateOutput: OutputSpec = {
      address: this.address,
      datum: {
        kind: "inline",
        cbor: encodeAbi("datum", { kind: "Agreement", value: state }),
      },
      value,
    };
    const params = await provider.getProtocolParameters();
    if (coin < minimumAda(sdkOutput(stateOutput), params.coinsPerUtxoByte))
      throw new RangeError(
        "The continuing state needs an explicit additional deposit.",
      );
    const asset =
      prior.principal_asset.policy_id + prior.principal_asset.asset_name;
    const tag: AbiRoot<"tag"> = {
      kind: "SettlementTag",
      protocol_version: PROTOCOL_VERSION,
      action: { kind: slot === -1 ? "AssignLenderTag" : "AssignProtectorTag" },
      entity_id: prior.id,
      state_version: prior.state_version,
      role: { kind: "Purchase" },
      ordinal: BigInt(Math.max(0, slot)),
    };
    const assignment: AbiValue<"shield/types/Assignment"> = {
      kind: "Assignment",
      buyer,
      purchase: request.purchase,
      deposit_ordinals: request.depositOrdinals,
      added_deposit: request.addedDeposit,
    };
    const purchase = [{ unit: asset, quantity: request.purchase }];
    const { funding, outputs, topUps } = fundPayouts(
      [
        taggedPayout(
          tag,
          this.payout(payoutAddress(seller), purchase),
          purchase,
          request.maxPayoutTopUp,
        ),
      ],
      params,
      request.maxPayoutTopUp,
    );
    const transaction = await this.transact(
      {
        ...wallet,
        chain: this.chainIdentity,
        lockedInputs: [
          {
            ref: request.ref,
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
                funding,
                action:
                  slot === -1
                    ? { kind: "AssignLender", assignment }
                    : {
                        kind: "AssignProtector",
                        index: BigInt(slot),
                        assignment,
                      },
              }),
            },
          },
        ],
        referenceInputs: [],
        outputs: [stateOutput, ...outputs],
        mint: [],
        mintPolicies: [],
        requiredSigners: [
          prior.borrower.payment_key_hash,
          seller.payment_key_hash,
          buyer.payment_key_hash,
        ],
      },
      provider,
    );
    if (transaction.outputFunding[1] !== topUps[0])
      throw new Error("Live payout funding changed before evaluation.");
    return {
      ref: { txHash: transaction.inspection.bodyHash, outputIndex: 0 },
      state,
      transaction,
      seller: payoutAddress(seller),
    };
  }
}
