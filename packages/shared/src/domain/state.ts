import {
  CredentialType,
  EnterpriseAddress,
  Hash28ByteBase16,
  NetworkId,
} from "@meshsdk/core-cst";
import { multiplyDivide } from "../math/amounts.js";
import {
  type AbiRoot,
  type AbiValue,
  agreementId,
  decodeAbi,
  encodeAbi,
  type encodeOutputRef,
  type OfferDatum,
  PROTOCOL_VERSION,
} from "./codec.js";

export const MAX_LOVELACE = 45_000_000_000_000_000n;
export const MAX_NATIVE_AMOUNT = (1n << 63n) - 1n;
export const MAX_TIME_MS = 253_402_300_799_999n;
export const MAX_VALIDITY_WIDTH_MS = 120_000n;
export const MAX_DURATION_MS = 365n * 24n * 60n * 60n * 1000n;
export const MAX_DATUM_BYTES = 2048;
export const MAX_DEPOSITS = 4;
export const MAX_AUTH_GROUPS = 4;
export const MAX_FUNDING_ENTRIES = 18;
export const MIN_PARTIAL_PAYMENT = 1n;
const MAX_PROTECTORS = 3;

type Owner = AbiValue<"shield/types/Owner">;
type Asset = AbiValue<"shield/types/AssetId">;
type Protection = AbiValue<"shield/types/ProtectionDatum">;
type Agreement = AbiValue<"shield/types/AgreementDatum">;

/** Load this identity from the verified deployment, never from a vault datum. */
export type DeploymentIdentity = {
  readonly scriptHash: string;
  readonly config: AbiRoot<"config">;
};

type VaultOutput = {
  readonly address: string;
  readonly inlineDatum: string;
  readonly value: Readonly<Record<string, bigint>>;
  readonly hasReferenceScript: boolean;
};

type Candidate =
  | { readonly status: "candidate"; readonly datum: AbiRoot<"datum"> }
  | { readonly status: "wrong-address" | "invalid-datum" | "invalid-value" };

function hex(value: string, bytes: number): boolean {
  return value.length === 2 * bytes && !/[^a-f0-9]/.test(value);
}

function bounded(value: bigint, max: bigint, min = 0n): boolean {
  return value >= min && value <= max;
}

export function ownerValid(owner: Owner): boolean {
  const { payment_credential: payment, stake_credential: stake } =
    owner.payout_address;
  return (
    payment.kind === "VerificationKey" &&
    hex(owner.payment_key_hash, 28) &&
    owner.payment_key_hash === payment.value &&
    (stake.kind === "None" ||
      (stake.value.kind === "Inline" &&
        stake.value.value.kind === "VerificationKey" &&
        hex(stake.value.value.value, 28)))
  );
}

export function vaultAddress(identity: DeploymentIdentity): string {
  if (!hex(identity.scriptHash, 28))
    throw new TypeError("Invalid deployment script hash.");
  return EnterpriseAddress.fromCredentials(NetworkId.Testnet, {
    type: CredentialType.ScriptHash,
    hash: Hash28ByteBase16(identity.scriptHash),
  })
    .toAddress()
    .toBech32();
}

function matchesAsset(asset: Asset, config: AbiRoot<"config">): boolean {
  return (
    hex(asset.policy_id, 28) &&
    asset.asset_name.length <= 64 &&
    asset.policy_id === config.principal_asset.policy_id &&
    asset.asset_name === config.principal_asset.asset_name
  );
}

export function minimumDuration(
  profile: AbiRoot<"config">["network_profile"],
): bigint {
  return profile.kind === "Preprod" ? 300_000n : 5_000n;
}

function offerValid(offer: OfferDatum, config: AbiRoot<"config">): boolean {
  const debt = offer.principal + offer.interest;
  return (
    (offer.seed_ref.kind === "None" ||
      referenceIsValid(offer.seed_ref.value)) &&
    ownerValid(offer.lender) &&
    bounded(offer.principal, MAX_NATIVE_AMOUNT, 1n) &&
    bounded(offer.interest, MAX_NATIVE_AMOUNT) &&
    bounded(debt, MAX_NATIVE_AMOUNT, 1n) &&
    bounded(offer.collateral_ada, MAX_LOVELACE, 1n) &&
    bounded(
      offer.duration_ms,
      MAX_DURATION_MS,
      minimumDuration(config.network_profile),
    ) &&
    bounded(offer.expiry_ms, MAX_TIME_MS, 1n) &&
    bounded(offer.min_protection, offer.max_protection) &&
    bounded(offer.max_protection, debt, offer.min_protection) &&
    bounded(offer.max_premium, MAX_NATIVE_AMOUNT) &&
    (offer.allowed_borrower.kind === "None" ||
      (hex(offer.allowed_borrower.value, 28) &&
        offer.allowed_borrower.value !== offer.lender.payment_key_hash)) &&
    bounded(offer.deposit_lovelace, MAX_LOVELACE, 1n)
  );
}

function protectionValid(offer: Protection): boolean {
  return (
    referenceIsValid(offer.lender_offer_ref) &&
    hex(offer.terms_hash, 32) &&
    ownerValid(offer.protector) &&
    bounded(offer.reserve, MAX_NATIVE_AMOUNT, 1n) &&
    bounded(offer.premium, MAX_NATIVE_AMOUNT) &&
    bounded(offer.expiry_ms, MAX_TIME_MS, 1n) &&
    bounded(offer.deposit_lovelace, MAX_LOVELACE, 1n)
  );
}

function agreementValid(loan: Agreement, config: AbiRoot<"config">): boolean {
  const debt = loan.original_principal + loan.original_interest;
  const owners = [
    loan.lender,
    loan.borrower,
    ...loan.protectors.map(({ owner }) => owner),
  ];
  if (
    !hex(loan.id, 32) ||
    !hex(loan.terms_hash, 32) ||
    (loan.refinance_from.kind === "Some" &&
      (!hex(loan.refinance_from.value, 32) ||
        loan.id === loan.refinance_from.value)) ||
    loan.original_principal === 0n ||
    !bounded(debt, MAX_NATIVE_AMOUNT, 1n) ||
    !bounded(loan.remaining_debt, debt, 1n) ||
    !bounded(loan.original_collateral_ada, MAX_LOVELACE, 1n) ||
    loan.remaining_collateral_ada !==
      multiplyDivide(
        loan.original_collateral_ada,
        loan.remaining_debt,
        debt,
        "ceil",
      ) ||
    !bounded(loan.maturity_ms, MAX_TIME_MS) ||
    !bounded(
      loan.maturity_ms - loan.started_at_ms,
      MAX_DURATION_MS,
      minimumDuration(config.network_profile),
    ) ||
    loan.protectors.length > MAX_PROTECTORS ||
    loan.deposits.length === 0 ||
    loan.deposits.length > MAX_DEPOSITS ||
    !owners.every(ownerValid) ||
    new Set(owners.map(({ payment_key_hash }) => payment_key_hash)).size !==
      owners.length
  ) {
    return false;
  }
  if (
    !referenceIsValid(loan.origin_offer_ref) ||
    loan.id !== agreementId(loan.origin_offer_ref)
  )
    return false;
  let reserves = 0n;
  let premiums = 0n;
  for (const share of loan.protectors) {
    if (
      !bounded(share.original_reserve, debt, 1n) ||
      share.remaining_reserve !==
        multiplyDivide(
          share.original_reserve,
          loan.remaining_debt,
          debt,
          "floor",
        )
    ) {
      return false;
    }
    reserves += share.original_reserve;
    premiums += share.premium_paid;
  }
  const depositTotal = loan.deposits.reduce(
    (sum, deposit) => sum + deposit.lovelace,
    loan.remaining_collateral_ada,
  );
  return (
    reserves <= debt &&
    premiums <= MAX_NATIVE_AMOUNT &&
    depositTotal <= MAX_LOVELACE &&
    loan.deposits.every(
      (deposit, index) =>
        deposit.ordinal === BigInt(index) &&
        ownerValid(deposit.owner) &&
        deposit.lovelace > 0n,
    )
  );
}

export function inspectVaultCandidate(
  identity: DeploymentIdentity,
  output: VaultOutput,
): Candidate {
  if (output.address !== vaultAddress(identity))
    return { status: "wrong-address" };
  const { config } = identity;
  let datum: AbiRoot<"datum">;
  try {
    datum = decodeAbi("datum", output.inlineDatum, "ledger");
    if (encodeAbi("datum", datum).length > MAX_DATUM_BYTES * 2)
      return { status: "invalid-datum" };
    const value = datum.value;
    if (
      value.version !== PROTOCOL_VERSION ||
      value.asset_lane.kind !== config.asset_lane.kind ||
      !matchesAsset(value.principal_asset, config)
    )
      return { status: "invalid-datum" };
    const valid =
      datum.kind === "LendingOffer"
        ? offerValid(datum.value, config)
        : datum.kind === "ProtectionOffer"
          ? protectionValid(datum.value)
          : agreementValid(datum.value, config);
    if (!valid) return { status: "invalid-datum" };
  } catch {
    return { status: "invalid-datum" };
  }
  const asset =
    config.principal_asset.policy_id + config.principal_asset.asset_name;
  const expected: Record<string, bigint> = {};
  if (datum.kind === "Agreement") {
    const loan = datum.value;
    const reserve = loan.protectors.reduce(
      (sum, share) => sum + share.remaining_reserve,
      0n,
    );
    expected.lovelace = loan.deposits.reduce(
      (sum, deposit) => sum + deposit.lovelace,
      loan.remaining_collateral_ada,
    );
    if (reserve > 0n) expected[asset] = reserve;
    expected[identity.scriptHash + loan.id] = 1n;
  } else {
    expected.lovelace = datum.value.deposit_lovelace;
    expected[asset] =
      datum.kind === "LendingOffer"
        ? datum.value.principal
        : datum.value.reserve;
  }
  const units = Object.keys(output.value);
  if (
    output.hasReferenceScript ||
    units.length !== Object.keys(expected).length ||
    !units.every(
      (unit) =>
        Object.hasOwn(expected, unit) && expected[unit] === output.value[unit],
    )
  ) {
    return { status: "invalid-value" };
  }
  return { status: "candidate", datum };
}

/** Validate an already normalized finite half-open POSIX millisecond interval. */
export function intervalEligible(
  interval: { readonly lo: bigint; readonly hi: bigint },
  deadline: bigint,
  branch: "before" | "at-or-after",
): boolean {
  const { lo, hi } = interval;
  return (
    bounded(lo, MAX_TIME_MS) &&
    bounded(hi, MAX_TIME_MS, lo + 1n) &&
    hi - lo <= MAX_VALIDITY_WIDTH_MS &&
    bounded(deadline, MAX_TIME_MS, 1n) &&
    (branch === "before" ? hi <= deadline : lo >= deadline)
  );
}

export function referenceIsValid(
  ref: Parameters<typeof encodeOutputRef>[0],
): boolean {
  return hex(ref.transaction_id, 32) && bounded(ref.output_index, 65535n);
}
