import {
  type AbiRoot,
  agreementId,
  type DeploymentIdentity,
  decodeOfferForRecovery,
  encodeAbi,
  inspectVaultCandidate,
  intervalEligible,
  type OfferDatum,
  ownerValid,
  PROTOCOL_VERSION,
  parseQuantity,
  referenceIsValid,
  termsHash,
  vaultAddress,
} from "@cushionlend/shared";
import type { UTxO } from "@meshsdk/common";
import {
  applyParamsToScript,
  BaseAddress,
  CredentialType,
  EnterpriseAddress,
  Hash28ByteBase16,
  NetworkId,
  toScriptRef,
} from "@meshsdk/core-cst";
import { bundledBlueprint } from "../blueprint.generated.js";
import { findValidator } from "../contract.js";
import type { ChainTip, TxRef } from "../provider/index.js";
import { referenceKey, requireLiveOutput } from "../query/index.js";
import { buildTransaction } from "./index.js";
import type { ChainIdentity, LedgerReader, TransactionPlan } from "./plan.js";
import {
  isVerifiedProgrammableVault,
  type ProgrammableVault,
} from "./programmable/vault.js";
import {
  balances,
  outputsWithMinAda,
  paymentAddress,
  type Units,
} from "./value.js";

type Config = AbiRoot<"config">;
type Owner = OfferDatum["lender"];
export type OfferWalletPlan = Pick<
  TransactionPlan,
  | "funding"
  | "collateral"
  | "validity"
  | "changeAddress"
  | "maxFee"
  | "maxCollateral"
> & { readonly programmableFunding?: readonly TxRef[] };
export type LenderOfferTerms = Omit<
  OfferDatum,
  "kind" | "version" | "lender" | "principal_asset" | "asset_lane"
>;
export interface LenderOfferReader extends LedgerReader {
  getUtxos(address: string): Promise<UTxO[]>;
}
type OfferCandidate = {
  readonly status: "open" | "expired";
  readonly ref: TxRef;
  readonly id: string;
  readonly termsHash: string;
  readonly terms: OfferDatum;
};

export function ownerFromAddress(address: string): Owner {
  const parsed = paymentAddress(address);
  const base = parsed.asBase();
  const key = (base ?? parsed.asEnterprise())?.getPaymentCredential();
  const stake = base?.getStakeCredential();
  if (
    key?.type !== CredentialType.KeyHash ||
    (stake && stake.type !== CredentialType.KeyHash)
  )
    throw new TypeError(
      "An offer owner needs a key payment address and, when present, a key stake credential.",
    );
  return {
    kind: "Owner",
    payment_key_hash: key.hash,
    payout_address: {
      kind: "Address",
      payment_credential: { kind: "VerificationKey", value: key.hash },
      stake_credential: stake
        ? {
            kind: "Some",
            value: {
              kind: "Inline",
              value: { kind: "VerificationKey", value: stake.hash },
            },
          }
        : { kind: "None" },
    },
  };
}

export function payoutAddress(owner: Owner): string {
  const payment = {
    type: CredentialType.KeyHash,
    hash: Hash28ByteBase16(owner.payment_key_hash),
  };
  const stake = owner.payout_address.stake_credential;
  if (stake.kind === "None")
    return EnterpriseAddress.fromCredentials(NetworkId.Testnet, payment)
      .toAddress()
      .toBech32();
  if (stake.value.kind !== "Inline")
    throw new TypeError("Unsupported owner stake credential.");
  return BaseAddress.fromCredentials(NetworkId.Testnet, payment, {
    type: CredentialType.KeyHash,
    hash: Hash28ByteBase16(stake.value.value.value),
  })
    .toAddress()
    .toBech32();
}

export function refData(ref: TxRef) {
  referenceKey(ref);
  return {
    kind: "OutputReference" as const,
    transaction_id: ref.txHash,
    output_index: BigInt(ref.outputIndex),
  };
}

function outputValue(output: UTxO["output"]): Units {
  return output.amount.map(({ unit, quantity }) => ({
    unit,
    quantity: parseQuantity(quantity),
  }));
}

export function milliseconds(tip: ChainTip): bigint {
  if (!Number.isSafeInteger(tip.time) || tip.time < 0)
    throw new RangeError("Invalid ledger tip time.");
  return BigInt(tip.time) * 1000n;
}

/** Instantiate from trusted deployment configuration and its expected chain. */
export class OfferVault {
  readonly #identity: DeploymentIdentity;
  readonly #script: string;
  readonly #reference?: TxRef;
  readonly #chain: ChainIdentity;
  readonly #programmable?: ProgrammableVault;
  readonly #logicalAddress: string;
  readonly address: string;
  readonly scriptHash: string;

  constructor(
    chain: ChainIdentity,
    config: Config,
    reference?: TxRef,
    programmable?: ProgrammableVault,
  ) {
    if (
      (chain.network !== "devnet" && chain.network !== "preprod") ||
      !/^[0-9a-f]{64}$/.test(chain.fingerprint) ||
      !Number.isSafeInteger(chain.slotLengthMs) ||
      chain.slotLengthMs < 1 ||
      (chain.network === "devnet" ? "Devnet" : "Preprod") !==
        config.network_profile.kind ||
      (programmable
        ? reference !== undefined ||
          !isVerifiedProgrammableVault(programmable) ||
          config.asset_lane.kind !== "Programmable" ||
          programmable.configCbor !== encodeAbi("config", config) ||
          programmable.chain.fingerprint !== chain.fingerprint ||
          programmable.chain.network !== chain.network ||
          programmable.chain.slotLengthMs !== chain.slotLengthMs
        : config.asset_lane.kind !== "Native") ||
      !referenceIsValid(config.deployment_anchor) ||
      !/^[0-9a-f]{56}$/.test(config.principal_asset.policy_id) ||
      !/^(?:[0-9a-f]{2}){0,32}$/.test(config.principal_asset.asset_name)
    )
      throw new TypeError("Invalid offer deployment or custody lane.");
    if (!bundledBlueprint)
      throw new Error("Build the Shield validator blueprint first.");
    this.#programmable = programmable;
    if (programmable) {
      this.scriptHash = programmable.scriptHash;
      this.#script = programmable.referenceScript;
    } else {
      const applied = applyParamsToScript(
        findValidator(bundledBlueprint, "offer_vault.shield.spend"),
        [encodeAbi("config", config)],
        "CBOR",
      );
      const script = toScriptRef({ version: "V3", code: applied });
      this.scriptHash = script.hash();
      this.#script = script.toCbor();
    }
    if (this.scriptHash === config.principal_asset.policy_id)
      throw new TypeError(
        "Principal policy conflicts with the Shield script identity.",
      );
    this.#identity = {
      scriptHash: this.scriptHash,
      config: structuredClone(config),
    };
    if (reference) {
      referenceKey(reference);
      this.#reference = { ...reference };
    }
    this.#chain = { ...chain };
    this.#logicalAddress = vaultAddress(this.#identity);
    this.address = programmable?.address ?? this.#logicalAddress;
  }

  protected get config(): Config {
    return structuredClone(this.#identity.config);
  }

  protected get chainIdentity(): ChainIdentity {
    return { ...this.#chain };
  }

  get referenceScript(): string {
    return this.#script;
  }

  protected scriptSource() {
    if (this.#programmable) return this.#programmable.mintSource;
    return this.#reference
      ? {
          kind: "reference" as const,
          ref: { ...this.#reference },
          hash: this.scriptHash,
        }
      : { kind: "direct" as const, script: this.#script };
  }

  protected owner(address: string): Owner {
    const owner = ownerFromAddress(address);
    if (!this.#programmable) return owner;
    return {
      ...owner,
      payout_address: {
        ...owner.payout_address,
        stake_credential: { kind: "None" },
      },
    };
  }

  protected payout(address: string, value: Units): string {
    const { policy_id, asset_name } = this.#identity.config.principal_asset;
    if (
      this.#programmable &&
      value.some(({ unit }) => unit === policy_id + asset_name)
    )
      return this.#programmable.holder(
        ownerFromAddress(address).payment_key_hash,
      );
    return address;
  }

  protected async transact(
    plan: TransactionPlan & Pick<OfferWalletPlan, "programmableFunding">,
    provider: LedgerReader,
  ) {
    if (!this.#programmable) {
      if (plan.programmableFunding?.length)
        throw new TypeError("Native plans cannot use programmable funding.");
      return buildTransaction(plan, provider);
    }
    const prepared = await this.#programmable.prepare(
      plan,
      plan.programmableFunding ?? [],
      ownerFromAddress(plan.changeAddress).payment_key_hash,
    );
    return buildTransaction(prepared, provider);
  }

  protected async ledgerTip(provider: LedgerReader) {
    if (
      provider.chain.network !== this.#chain.network ||
      provider.chain.fingerprint !== this.#chain.fingerprint ||
      provider.chain.slotLengthMs !== this.#chain.slotLengthMs
    )
      throw new TypeError(
        "Offer deployment does not match the provider chain.",
      );
    await provider.verifyIdentity();
    return provider.getTip();
  }

  protected inspect(output: UTxO["output"]) {
    if (output.address !== this.address)
      return { status: "wrong-address" } as const;
    return inspectVaultCandidate(this.#identity, {
      address: this.#logicalAddress,
      inlineDatum: output.plutusData ?? "",
      value: Object.fromEntries(balances(outputValue(output))),
      hasReferenceScript: Boolean(output.scriptHash || output.scriptRef),
    });
  }

  protected window(tip: ChainTip, validity: OfferWalletPlan["validity"]) {
    const now = milliseconds(tip);
    const slotMs = BigInt(this.#chain.slotLengthMs);
    return {
      lo: now + (BigInt(validity.lowerSlot) - BigInt(tip.slot)) * slotMs,
      hi: now + (BigInt(validity.upperSlot) - BigInt(tip.slot)) * slotMs,
    };
  }

  protected post(
    provider: LedgerReader,
    wallet: OfferWalletPlan,
    datum: Extract<
      AbiRoot<"datum">,
      { kind: "LendingOffer" | "ProtectionOffer" }
    >,
    referenceInputs: readonly TxRef[] = [],
  ) {
    const { value } = datum;
    const cbor = encodeAbi("datum", datum);
    const { policy_id, asset_name } = value.principal_asset;
    const amounts = [
      { unit: "lovelace", quantity: value.deposit_lovelace },
      {
        unit: policy_id + asset_name,
        quantity: "principal" in value ? value.principal : value.reserve,
      },
    ];
    const candidate = inspectVaultCandidate(this.#identity, {
      address: this.#logicalAddress,
      inlineDatum: cbor,
      value: Object.fromEntries(
        amounts.map(({ unit, quantity }) => [unit, quantity]),
      ),
      hasReferenceScript: false,
    });
    if (candidate.status !== "candidate")
      throw new TypeError(
        datum.kind === "LendingOffer"
          ? "Invalid lender offer terms or value."
          : "Invalid protection commitment terms or value.",
      );
    return this.transact(
      {
        ...wallet,
        chain: this.#chain,
        referenceInputs,
        lockedInputs: [],
        outputs: [
          {
            address: this.address,
            value: amounts,
            datum: { kind: "inline", cbor },
          },
        ],
        mint: [],
        mintPolicies: [],
        requiredSigners: [
          "lender" in value
            ? value.lender.payment_key_hash
            : value.protector.payment_key_hash,
        ],
      },
      provider,
    );
  }

  protected async cancel(
    role: "LendingOffer" | "ProtectionOffer",
    provider: LedgerReader,
    requested: OfferWalletPlan,
    target: TxRef,
    maxRefundTopUp: bigint,
    datumPreimage?: string,
  ) {
    const wallet = structuredClone(requested);
    const ref = { ...target };
    const id = agreementId(refData(ref));
    await this.ledgerTip(provider);
    const { output } = await requireLiveOutput(provider, ref);
    if (output.address !== this.address)
      throw new Error("Cancellation input is outside the offer vault.");
    const cbor =
      output.plutusData ?? (output.dataHash ? datumPreimage : undefined);
    if (!cbor)
      throw new TypeError("Cancellation requires a recognizable offer datum.");
    const datum = decodeOfferForRecovery(cbor);
    if (datum.kind !== role)
      throw new TypeError(
        "Cancellation datum is outside the expected offer role.",
      );
    const owner =
      datum.kind === "LendingOffer"
        ? datum.value.lender
        : datum.value.protector;
    if (datum.value.version !== PROTOCOL_VERSION || !ownerValid(owner))
      throw new TypeError("Cancellation requires a bound v1 offer owner.");
    const lender = role === "LendingOffer";
    if (
      ownerFromAddress(wallet.changeAddress).payment_key_hash !==
      owner.payment_key_hash
    )
      throw new TypeError(
        lender
          ? "The cancellation wallet must be controlled by the lender."
          : "The cancellation wallet must be controlled by the protector.",
      );

    const tag: AbiRoot<"tag"> = {
      kind: "SettlementTag",
      protocol_version: PROTOCOL_VERSION,
      action: { kind: lender ? "CancelLenderTag" : "CancelProtectionTag" },
      entity_id: id,
      state_version: 0n,
      role: { kind: "Cancellation" },
      ordinal: 0n,
    };
    const value = outputValue(output);
    const refund = {
      address: this.payout(payoutAddress(owner), value),
      value,
      datum: { kind: "inline" as const, cbor: encodeAbi("tag", tag) },
      maxTopUp: maxRefundTopUp,
    };
    const parameters = await provider.getProtocolParameters();
    const quoted = outputsWithMinAda(
      refund,
      parameters.coinsPerUtxoByte,
      parameters.maxValSize,
    );
    const ada = (value: Units) =>
      value.find(({ unit }) => unit === "lovelace")?.quantity ?? 0n;
    const topUp = ada(quoted.value) - ada(refund.value);
    const redeemer = encodeAbi("spend", {
      kind: "SpendRedeemer",
      action: { kind: lender ? "CancelLender" : "CancelProtection" },
      funding:
        topUp === 0n ? [] : [{ kind: "OutputFunding", tag, lovelace: topUp }],
    });
    const transaction = await this.transact(
      {
        ...wallet,
        chain: this.#chain,
        lockedInputs: [
          {
            ref,
            address: this.address,
            value: refund.value,
            ...(output.scriptHash
              ? { attachedScriptHash: output.scriptHash }
              : {}),
            datum: { kind: output.plutusData ? "inline" : "provided", cbor },
            witness: {
              source: this.scriptSource(),
              redeemer,
            },
          },
        ],
        outputs: [{ ...refund, maxTopUp: topUp }],
        mint: [],
        mintPolicies: [],
        requiredSigners: [owner.payment_key_hash],
      },
      provider,
    );
    if (transaction.outputFunding[0] !== topUp)
      throw new Error("Live refund funding changed before evaluation.");
    return { transaction, id, refundTopUp: topUp };
  }
}

export class LenderOfferVault extends OfferVault {
  #candidate(item: UTxO, now: bigint) {
    const result = this.inspect(item.output);
    if (result.status !== "candidate") return result;
    if (result.datum.kind !== "LendingOffer")
      return { status: "wrong-role" } as const;
    const terms = result.datum.value;
    return {
      status: terms.expiry_ms > now ? "open" : "expired",
      ref: item.input,
      id: agreementId(refData(item.input)),
      termsHash: termsHash(terms),
      terms,
    } satisfies OfferCandidate;
  }

  async read(provider: LedgerReader, ref: TxRef) {
    referenceKey(ref);
    const tip = await this.ledgerTip(provider);
    const item = await provider.getUtxoByRef(ref);
    if (!item) return { status: "spent-or-missing" } as const;
    if (referenceKey(item.input) !== referenceKey(ref))
      throw new Error("Provider returned a different lender offer reference.");
    return this.#candidate(item, milliseconds(tip));
  }

  async listOpen(provider: LenderOfferReader): Promise<OfferCandidate[]> {
    const now = milliseconds(await this.ledgerTip(provider));
    const refKeys = new Set<string>();
    const offers: OfferCandidate[] = [];
    for (const item of await provider.getUtxos(this.address)) {
      const key = referenceKey(item.input);
      if (refKeys.has(key))
        throw new Error(
          "Provider returned a duplicate lender offer reference.",
        );
      refKeys.add(key);
      const candidate = this.#candidate(item, now);
      if (candidate.status === "open") offers.push(candidate);
    }
    return offers;
  }

  async buildPost(
    provider: LedgerReader,
    requested: OfferWalletPlan,
    terms: LenderOfferTerms,
  ) {
    const wallet = structuredClone(requested);
    const config = this.config;
    const offer: OfferDatum = {
      ...structuredClone(terms),
      kind: "OfferDatum",
      version: PROTOCOL_VERSION,
      lender: this.owner(wallet.changeAddress),
      principal_asset: config.principal_asset,
      asset_lane: config.asset_lane,
    };
    const tip = await this.ledgerTip(provider);
    if (
      !intervalEligible(
        this.window(tip, wallet.validity),
        offer.expiry_ms,
        "before",
      )
    )
      throw new RangeError(
        "Posting requires a valid interval ending by the offer expiry.",
      );
    const transaction = await this.post(provider, wallet, {
      kind: "LendingOffer",
      value: offer,
    });
    const ref = { txHash: transaction.inspection.bodyHash, outputIndex: 0 };
    return {
      transaction,
      ref,
      id: agreementId(refData(ref)),
      termsHash: termsHash(offer),
    };
  }

  buildCancel(
    provider: LedgerReader,
    request: OfferWalletPlan,
    target: TxRef,
    maxRefundTopUp: bigint,
    datumPreimage?: string,
  ) {
    return this.cancel(
      "LendingOffer",
      provider,
      request,
      target,
      maxRefundTopUp,
      datumPreimage,
    );
  }
}
