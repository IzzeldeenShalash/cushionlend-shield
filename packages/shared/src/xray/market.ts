/**
 * Independent review of marketplace transactions built by the server. The
 * expectation comes from what the user entered and from wallet and manifest
 * facts the browser holds itself; nothing in the builder's own summary is
 * trusted. Any mismatch blocks the signing request.
 */
import { type PlainAbi, readAbi } from "./abi.js";
import type { XRay, XRayOutput, XRayRef } from "./decode.js";
import type { Mismatch } from "./intent.js";

export const MAX_VALIDITY_SLOTS = 120;

type Common = {
  /** The wallet's own outputs, as CIP-30 reported them. */
  walletUtxos: readonly XRayRef[];
  /** The wallet change address (bech32); every non-protocol output goes here. */
  changeAddress: string;
  /** Payment key hash of the change address: the only required signer. */
  ownerKeyHash: string;
  /** The custody address and principal unit of the lane, from the public manifest. */
  vaultAddress: string;
  principalUnit: string;
  maxFee: bigint;
};

export type OfferTermsExpectation = {
  principal: bigint;
  interest: bigint;
  collateralAda: bigint;
  durationMs: bigint;
  expiryMs: bigint;
  minProtection: bigint;
  maxProtection: bigint;
  maxPremium: bigint;
  depositLovelace: bigint;
  allowedBorrower: string | null;
};

export type ProtectionExpectation = {
  offer: XRayRef;
  termsHash: string;
  reserve: bigint;
  premium: bigint;
  expiryMs: bigint;
  depositLovelace: bigint;
};

export type MarketExpectation = Common &
  (
    | { action: "post-offer"; terms: OfferTermsExpectation }
    | { action: "post-protection"; protection: ProtectionExpectation }
    | {
        action: "cancel-offer" | "cancel-protection";
        target: XRayRef;
        /** The live output being cancelled, as the user saw it. */
        locked: { lovelace: bigint; principal: bigint };
        /** Lovelace the wallet may add to the refund to meet min-ADA. */
        maxTopUp: bigint;
      }
  );

const key = (r: XRayRef) => `${r.txHash}#${r.outputIndex}`;

function principalOf(out: XRayOutput, unit: string): bigint {
  return out.assets
    .filter((a) => a.unit === unit)
    .reduce((n, a) => n + BigInt(a.quantity), 0n);
}

function field(value: PlainAbi, path: string[]): PlainAbi | undefined {
  let at: PlainAbi | undefined = value;
  for (const name of path) {
    if (typeof at !== "object" || at === null || Array.isArray(at))
      return undefined;
    at = (at as Record<string, PlainAbi>)[name];
  }
  return at;
}

/** Check the decoded body against the user's expectation. Empty means approved. */
export function checkMarketTx(xray: XRay, want: MarketExpectation): Mismatch[] {
  const out: Mismatch[] = [];
  const check = (name: string, expected: unknown, actual: unknown) => {
    const e = String(expected);
    const a = String(actual);
    if (e !== a) out.push({ field: name, expected: e, actual: a });
  };
  const owned = new Set(want.walletUtxos.map(key));
  const cancelling =
    want.action === "cancel-offer" || want.action === "cancel-protection";

  check("networkId", 0, xray.networkId ?? "absent");
  for (const input of xray.inputs) {
    const own = owned.has(key(input));
    const target =
      cancelling && key(input) === key((want as { target: XRayRef }).target);
    if (!own && !target)
      check("inputs", "a wallet output or the cancelled offer", key(input));
  }
  if (cancelling) {
    const target = (want as { target: XRayRef }).target;
    check(
      "inputs.target",
      key(target),
      xray.inputs.some((i) => key(i) === key(target)) ? key(target) : "missing",
    );
  }
  for (const c of xray.collateral)
    if (!owned.has(key(c))) check("collateral", "a wallet output", key(c));
  if (
    xray.collateralReturn &&
    xray.collateralReturn.address !== want.changeAddress
  )
    check(
      "collateralReturn",
      want.changeAddress,
      xray.collateralReturn.address,
    );
  check("mint", "none", xray.mint.length ? JSON.stringify(xray.mint) : "none");
  check("requiredSigners", want.ownerKeyHash, xray.requiredSigners.join(","));
  if (xray.withdrawals.length || xray.certificates || xray.governanceActions)
    check("sideEffects", "none", "withdrawals, certificates or governance");
  if (xray.unrecognizedFields.length)
    check("unrecognizedFields", "none", xray.unrecognizedFields.join(","));
  if (BigInt(xray.fee) > want.maxFee)
    out.push({ field: "fee", expected: `<= ${want.maxFee}`, actual: xray.fee });
  const { lowerSlot, upperSlot } = xray.validity;
  if (
    lowerSlot === undefined ||
    upperSlot === undefined ||
    upperSlot <= lowerSlot ||
    upperSlot - lowerSlot > MAX_VALIDITY_SLOTS
  )
    check(
      "validity",
      `a bounded window of at most ${MAX_VALIDITY_SLOTS} slots`,
      `${lowerSlot ?? "open"}..${upperSlot ?? "open"}`,
    );

  const vault = xray.outputs.filter((o) => o.address === want.vaultAddress);
  const others = xray.outputs.filter((o) => o.address !== want.vaultAddress);
  for (const o of others) {
    if (o.address !== want.changeAddress)
      check("outputs", `your address ${want.changeAddress}`, o.address);
    if (o.referenceScriptHash)
      check("outputs.referenceScript", "none", o.referenceScriptHash);
  }

  if (want.action === "post-offer" || want.action === "post-protection") {
    check("vaultOutputs", 1, vault.length);
    const [locked] = vault;
    if (!locked) return out;
    const deposit =
      want.action === "post-offer"
        ? want.terms.depositLovelace
        : want.protection.depositLovelace;
    const amount =
      want.action === "post-offer"
        ? want.terms.principal
        : want.protection.reserve;
    check("vault.lovelace", deposit, locked.lovelace);
    check("vault.principal", amount, principalOf(locked, want.principalUnit));
    check("vault.assets", 1, locked.assets.length);
    if (locked.referenceScriptHash)
      check("vault.referenceScript", "none", locked.referenceScriptHash);
    if (locked.datum?.kind !== "inline") {
      check("vault.datum", "inline", locked.datum?.kind ?? "absent");
      return out;
    }
    let datum: PlainAbi;
    try {
      datum = readAbi("datum", locked.datum.cbor);
    } catch (error) {
      check("vault.datum", "a valid vault datum", (error as Error).message);
      return out;
    }
    const [policy, name] = [
      want.principalUnit.slice(0, 56),
      want.principalUnit.slice(56),
    ];
    const v = (path: string) => field(datum, ["value", ...path.split(".")]);
    const owner = want.action === "post-offer" ? "lender" : "protector";
    check(
      "datum.kind",
      want.action === "post-offer" ? "LendingOffer" : "ProtectionOffer",
      field(datum, ["kind"]),
    );
    check("datum.version", 1, v("version"));
    check(`datum.${owner}`, want.ownerKeyHash, v(`${owner}.payment_key_hash`));
    check(
      `datum.${owner}.payout`,
      want.ownerKeyHash,
      v(`${owner}.payout_address.payment_credential.value`),
    );
    check("datum.asset.policy", policy, v("principal_asset.policy_id"));
    check("datum.asset.name", name, v("principal_asset.asset_name"));
    check("datum.deposit", deposit, v("deposit_lovelace"));
    if (want.action === "post-offer") {
      const t = want.terms;
      check("datum.seed", "None", v("seed_ref.kind"));
      check("datum.principal", t.principal, v("principal"));
      check("datum.interest", t.interest, v("interest"));
      check("datum.collateral", t.collateralAda, v("collateral_ada"));
      check("datum.duration", t.durationMs, v("duration_ms"));
      check("datum.expiry", t.expiryMs, v("expiry_ms"));
      check("datum.minProtection", t.minProtection, v("min_protection"));
      check("datum.maxProtection", t.maxProtection, v("max_protection"));
      check("datum.maxPremium", t.maxPremium, v("max_premium"));
      check(
        "datum.allowedBorrower",
        t.allowedBorrower ?? "None",
        t.allowedBorrower
          ? v("allowed_borrower.value")
          : v("allowed_borrower.kind"),
      );
    } else {
      const p = want.protection;
      check(
        "datum.offer",
        key(p.offer),
        `${v("lender_offer_ref.transaction_id")}#${v("lender_offer_ref.output_index")}`,
      );
      check("datum.termsHash", p.termsHash, v("terms_hash"));
      check("datum.reserve", p.reserve, v("reserve"));
      check("datum.premium", p.premium, v("premium"));
      check("datum.expiry", p.expiryMs, v("expiry_ms"));
    }
    return out;
  }

  // Cancellation: nothing new is locked, and the refund returns the whole
  // locked value to the owner (topped up with at most maxTopUp lovelace).
  check("vaultOutputs", 0, vault.length);
  const refund = others.find(
    (o) =>
      principalOf(o, want.principalUnit) >= want.locked.principal &&
      o.datum?.kind === "inline",
  );
  if (!refund) {
    check("refund", "an output returning the locked value to you", "missing");
    return out;
  }
  check(
    "refund.principal",
    want.locked.principal,
    principalOf(refund, want.principalUnit),
  );
  const lovelace = BigInt(refund.lovelace);
  if (
    lovelace < want.locked.lovelace ||
    lovelace > want.locked.lovelace + want.maxTopUp
  )
    check(
      "refund.lovelace",
      `${want.locked.lovelace}..${want.locked.lovelace + want.maxTopUp}`,
      refund.lovelace,
    );
  try {
    const tag = readAbi("tag", (refund.datum as { cbor: string }).cbor);
    check(
      "refund.tag",
      want.action === "cancel-offer"
        ? "CancelLenderTag"
        : "CancelProtectionTag",
      field(tag, ["action", "kind"]),
    );
  } catch (error) {
    check("refund.tag", "a settlement tag", (error as Error).message);
  }
  return out;
}
