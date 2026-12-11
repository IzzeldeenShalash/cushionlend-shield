import {
  type AbiRoot,
  type AbiValue,
  agreementId,
  intervalEligible,
  type OfferDatum,
  PROTOCOL_VERSION,
} from "@cushionlend/shared";
import type { UTxO } from "@meshsdk/common";
import type { TxRef } from "../provider/index.js";
import { referenceKey } from "../query/index.js";
import {
  type LenderOfferReader,
  LenderOfferVault,
  milliseconds,
  OfferVault,
  type OfferWalletPlan,
  refData,
} from "./offers.js";
import type { ChainIdentity, LedgerReader } from "./plan.js";
import type { ProgrammableVault } from "./programmable/vault.js";

type Commitment = AbiValue<"shield/types/ProtectionDatum">;
type Lender = Extract<
  Awaited<ReturnType<LenderOfferVault["read"]>>,
  { terms: unknown }
>;

export type ProtectionTerms = Pick<
  Commitment,
  "reserve" | "premium" | "expiry_ms" | "deposit_lovelace"
>;
export type ProtectionRequest = {
  readonly lenderOffer: TxRef;
  readonly expectedTermsHash: string;
  readonly terms: ProtectionTerms;
};
type ProtectionCandidate = {
  readonly status: "open" | "expired" | "orphaned" | "incompatible";
  readonly ref: TxRef;
  readonly id: string;
  readonly terms: Commitment;
};

export function protectionMatchesOffer(
  ref: TxRef,
  hash: string,
  terms: OfferDatum,
  commitment: Commitment,
): boolean {
  const owner = commitment.protector.payment_key_hash;
  return (
    commitment.lender_offer_ref.transaction_id === ref.txHash &&
    commitment.lender_offer_ref.output_index === BigInt(ref.outputIndex) &&
    commitment.terms_hash === hash &&
    commitment.principal_asset.policy_id === terms.principal_asset.policy_id &&
    commitment.principal_asset.asset_name ===
      terms.principal_asset.asset_name &&
    commitment.asset_lane.kind === terms.asset_lane.kind &&
    owner !== terms.lender.payment_key_hash &&
    (terms.allowed_borrower.kind === "None" ||
      terms.allowed_borrower.value !== owner) &&
    commitment.reserve > 0n &&
    commitment.reserve <= terms.max_protection &&
    commitment.premium >= 0n &&
    commitment.premium <= terms.max_premium
  );
}

function compatible(lender: Lender, commitment: Commitment): boolean {
  return protectionMatchesOffer(
    lender.ref,
    lender.termsHash,
    lender.terms,
    commitment,
  );
}

export class ProtectionVault extends OfferVault {
  readonly #lender: LenderOfferVault;

  constructor(
    chain: ChainIdentity,
    config: AbiRoot<"config">,
    reference?: TxRef,
    programmable?: ProgrammableVault,
  ) {
    super(chain, config, reference, programmable);
    this.#lender = new LenderOfferVault(chain, config, undefined, programmable);
  }

  #candidate(
    item: UTxO,
    commitment: Commitment,
    now: bigint,
    parent: Awaited<ReturnType<LenderOfferVault["read"]>>,
  ): ProtectionCandidate {
    let status: ProtectionCandidate["status"];
    if (parent.status === "spent-or-missing") status = "orphaned";
    else if (
      (parent.status !== "open" && parent.status !== "expired") ||
      !compatible(parent, commitment)
    )
      status = "incompatible";
    else if (parent.status === "expired" || commitment.expiry_ms <= now)
      status = "expired";
    else status = "open";
    return {
      status,
      ref: item.input,
      id: agreementId(refData(item.input)),
      terms: commitment,
    };
  }

  async read(provider: LedgerReader, ref: TxRef) {
    const key = referenceKey(ref);
    const now = milliseconds(await this.ledgerTip(provider));
    const item = await provider.getUtxoByRef(ref);
    if (!item) return { status: "spent-or-missing" } as const;
    if (referenceKey(item.input) !== key)
      throw new Error(
        "Provider returned a different protection commitment reference.",
      );
    const candidate = this.inspect(item.output);
    if (candidate.status !== "candidate") return candidate;
    if (candidate.datum.kind !== "ProtectionOffer")
      return { status: "wrong-role" } as const;
    const commitment = candidate.datum.value;
    const parent = await this.#lender.read(provider, {
      txHash: commitment.lender_offer_ref.transaction_id,
      outputIndex: Number(commitment.lender_offer_ref.output_index),
    });
    return this.#candidate(item, commitment, now, parent);
  }

  async listOpen(
    provider: LenderOfferReader,
    lenderOffer: TxRef,
  ): Promise<ProtectionCandidate[]> {
    const now = milliseconds(await this.ledgerTip(provider));
    const parent = await this.#lender.read(provider, lenderOffer);
    if (parent.status !== "open") return [];
    const seen = new Set<string>();
    const commitments: ProtectionCandidate[] = [];
    for (const item of await provider.getUtxos(this.address)) {
      const key = referenceKey(item.input);
      if (seen.has(key))
        throw new Error(
          "Provider returned a duplicate protection commitment reference.",
        );
      seen.add(key);
      const candidate = this.inspect(item.output);
      if (
        candidate.status !== "candidate" ||
        candidate.datum.kind !== "ProtectionOffer"
      )
        continue;
      const commitment = this.#candidate(
        item,
        candidate.datum.value,
        now,
        parent,
      );
      if (commitment.status === "open") commitments.push(commitment);
    }
    return commitments;
  }

  async buildPost(
    provider: LedgerReader,
    requestedWallet: OfferWalletPlan,
    requested: ProtectionRequest,
  ) {
    const wallet = structuredClone(requestedWallet);
    const {
      lenderOffer: ref,
      expectedTermsHash,
      terms,
    } = structuredClone(requested);
    const lender = await this.#lender.read(provider, ref);
    if (lender.status !== "open")
      throw new Error("Protection requires a live, unexpired lender offer.");
    if (lender.termsHash !== expectedTermsHash)
      throw new Error(
        "The expected lender terms hash does not match the live offer.",
      );
    const commitment: Commitment = {
      ...terms,
      kind: "ProtectionDatum",
      version: PROTOCOL_VERSION,
      lender_offer_ref: refData(ref),
      terms_hash: lender.termsHash,
      protector: this.owner(wallet.changeAddress),
      principal_asset: lender.terms.principal_asset,
      asset_lane: lender.terms.asset_lane,
    };
    if (!compatible(lender, commitment))
      throw new TypeError("Incompatible protector, reserve, or premium.");
    const tip = await this.ledgerTip(provider);
    const window = this.window(tip, wallet.validity);
    if (
      !intervalEligible(window, lender.terms.expiry_ms, "before") ||
      !intervalEligible(window, commitment.expiry_ms, "before")
    )
      throw new RangeError(
        "Posting must fit both the lender and commitment expiry.",
      );
    const transaction = await this.post(
      provider,
      wallet,
      { kind: "ProtectionOffer", value: commitment },
      [ref],
    );
    const output = { txHash: transaction.inspection.bodyHash, outputIndex: 0 };
    return {
      transaction,
      ref: output,
      id: agreementId(refData(output)),
      terms: commitment,
    };
  }

  buildCancel(
    provider: LedgerReader,
    wallet: OfferWalletPlan,
    target: TxRef,
    maxRefundTopUp: bigint,
    datumPreimage?: string,
  ) {
    return this.cancel(
      "ProtectionOffer",
      provider,
      wallet,
      target,
      maxRefundTopUp,
      datumPreimage,
    );
  }
}
