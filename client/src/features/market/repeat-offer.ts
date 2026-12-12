/**
 * Repeat an offer: the create-offer form's values from one of the wallet's
 * own past offers, and their encoding in the form's address. Pure, so the
 * mapping is tested on its own.
 *
 * Terms are copied as they were (asset, principal, interest, term,
 * collateral, protection limits, premium cap, locked ADA, borrower
 * restriction). The expiry is not: the form carries the offer's lifetime
 * in hours (the original expiry minus its creation, rounded up), and the
 * new expiry is computed from the chain time when the transaction is
 * built. Collateral and locked ADA round up to whole ADA, so a repeated
 * offer never asks for less than the original did.
 */

export type RepeatableOffer = {
  ref: string;
  lane: "native" | "programmable";
  asset: string;
  principal: string;
  interest: string;
  collateralLovelace: string;
  depositLovelace: string;
  durationMs: string;
  expiryMs: string;
  minProtection: string;
  maxProtection: string;
  maxPremium: string;
  allowedBorrower: string | null;
  createdSlot: string;
};

export type TermUnit = "minutes" | "hours" | "days";

/** The create-offer form's fields, as text. */
export type OfferFields = {
  principal: string;
  interest: string;
  collateralAda: string;
  term: string;
  termUnit: TermUnit;
  expiryHours: string;
  minProtection: string;
  maxProtection: string;
  maxPremium: string;
  depositAda: string;
};

export type RepeatDraft = {
  /** The offer it repeats. */
  ref: string;
  fields: OfferFields;
  /** Payment key hash of the only borrower allowed, or null for anyone. */
  borrower: string | null;
};

/** Preprod slot zero in POSIX milliseconds; one slot per second. */
export const SLOT_ZERO_MS = 1_655_683_200_000n;
export const DEFAULT_LIFETIME_HOURS = 24n;
const MIN_LIFETIME_HOURS = 1n;
const MAX_LIFETIME_HOURS = 720n;
const MIN_DEPOSIT_ADA = 3n;
const MAX_DEPOSIT_ADA = 100n;
const HOUR_MS = 3_600_000n;
const LOVELACE = 1_000_000n;
const UNITS: { unit: TermUnit; ms: bigint }[] = [
  { unit: "days", ms: 86_400_000n },
  { unit: "hours", ms: HOUR_MS },
  { unit: "minutes", ms: 60_000n },
];
const REF = /^[a-f0-9]{64}#\d{1,5}$/;
const KEY = /^[a-f0-9]{56}$/;
const INT = /^\d{1,15}$/;

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
const clamp = (v: bigint, lo: bigint, hi: bigint) =>
  v < lo ? lo : v > hi ? hi : v;

/** "1a2b3c4d…9f0e#0": the reference shortened for people. */
export function shortRef(ref: string): string {
  const [tx = "", index = "0"] = ref.split("#");
  return tx.length > 12 ? `${tx.slice(0, 8)}…${tx.slice(-4)}#${index}` : ref;
}

/**
 * The offer's lifetime in whole hours (expiry minus creation, rounded up),
 * within the form's 1 to 720 hours; 24 when the creation time is unknown.
 */
export function lifetimeHours(offer: {
  expiryMs: string;
  createdSlot: string;
}): bigint {
  if (!INT.test(offer.createdSlot) || !INT.test(offer.expiryMs))
    return DEFAULT_LIFETIME_HOURS;
  const created = SLOT_ZERO_MS + BigInt(offer.createdSlot) * 1000n;
  const span = BigInt(offer.expiryMs) - created;
  if (span <= 0n) return DEFAULT_LIFETIME_HOURS;
  return clamp(ceilDiv(span, HOUR_MS), MIN_LIFETIME_HOURS, MAX_LIFETIME_HOURS);
}

/** The largest unit that states the term exactly (minutes rounded up). */
export function termOf(durationMs: string): { term: string; unit: TermUnit } {
  const ms = BigInt(durationMs);
  const exact = UNITS.find((u) => ms > 0n && ms % u.ms === 0n);
  if (exact) return { term: String(ms / exact.ms), unit: exact.unit };
  return { term: String(ceilDiv(ms, 60_000n)), unit: "minutes" };
}

/**
 * The form values that repeat an offer, or null when the browser form
 * cannot post it (another lane or asset than the form's).
 */
export function repeatDraft(
  offer: RepeatableOffer,
  formAsset: string,
): RepeatDraft | null {
  if (offer.lane !== "native" || offer.asset !== formAsset) return null;
  if (!REF.test(offer.ref)) return null;
  const { term, unit } = termOf(offer.durationMs);
  return {
    ref: offer.ref,
    fields: {
      principal: BigInt(offer.principal).toString(),
      interest: BigInt(offer.interest).toString(),
      collateralAda: String(
        ceilDiv(BigInt(offer.collateralLovelace), LOVELACE),
      ),
      term,
      termUnit: unit,
      expiryHours: String(lifetimeHours(offer)),
      minProtection: BigInt(offer.minProtection).toString(),
      maxProtection: BigInt(offer.maxProtection).toString(),
      maxPremium: BigInt(offer.maxPremium).toString(),
      depositAda: String(
        clamp(
          ceilDiv(BigInt(offer.depositLovelace), LOVELACE),
          MIN_DEPOSIT_ADA,
          MAX_DEPOSIT_ADA,
        ),
      ),
    },
    borrower:
      offer.allowedBorrower && KEY.test(offer.allowedBorrower)
        ? offer.allowedBorrower
        : null,
  };
}

/* Address parameters, in a fixed order. `borrower` is the parameter the
 * form already reads for a private offer. */
const PARAMS: [keyof OfferFields, string][] = [
  ["principal", "principal"],
  ["interest", "interest"],
  ["collateralAda", "collateral"],
  ["term", "term"],
  ["termUnit", "unit"],
  ["expiryHours", "lifetime"],
  ["minProtection", "minProtection"],
  ["maxProtection", "maxProtection"],
  ["maxPremium", "maxPremium"],
  ["depositAda", "deposit"],
];

/** The draft as the create-offer page's query string (without "?"). */
export function repeatQuery(d: RepeatDraft): string {
  const pairs: [string, string][] = [
    ["repeat", d.ref],
    ...PARAMS.map(([field, name]): [string, string] => [name, d.fields[field]]),
    ...(d.borrower ? [["borrower", d.borrower] as [string, string]] : []),
  ];
  return pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}

/** The page address that opens the form with the draft. */
export const repeatPath = (d: RepeatDraft) =>
  `/app/market/new?${repeatQuery(d)}`;

/**
 * The draft from the page's query string, or null when there is none or
 * any value is malformed (then nothing is prefilled). The form still
 * validates every value before anything is built.
 */
export function readRepeat(params: {
  get(name: string): string | null;
}): RepeatDraft | null {
  const ref = params.get("repeat");
  if (!ref || !REF.test(ref)) return null;
  const fields: Partial<OfferFields> = {};
  for (const [field, name] of PARAMS) {
    const v = params.get(name);
    if (v === null) return null;
    if (field === "termUnit") {
      if (v !== "minutes" && v !== "hours" && v !== "days") return null;
      fields.termUnit = v;
    } else {
      if (!INT.test(v)) return null;
      fields[field] = v;
    }
  }
  const borrower = params.get("borrower");
  if (borrower !== null && !KEY.test(borrower)) return null;
  return { ref, fields: fields as OfferFields, borrower };
}

/* ------------------------------------------------------- own offer history */

/*
 * The index lists only the wallet's open offers. To repeat one that was
 * accepted or cancelled, this browser remembers the wallet's own offers it
 * has seen open (public terms only), per network and address.
 */

export const MAX_HISTORY = 20;

/** Local storage key of the wallet's remembered offers. */
export const historyKey = (network: string, address: string) =>
  `shield.own-offers.v1:${network}:${address}`;

const pick = (o: RepeatableOffer): RepeatableOffer => ({
  ref: o.ref,
  lane: o.lane,
  asset: o.asset,
  principal: o.principal,
  interest: o.interest,
  collateralLovelace: o.collateralLovelace,
  depositLovelace: o.depositLovelace,
  durationMs: o.durationMs,
  expiryMs: o.expiryMs,
  minProtection: o.minProtection,
  maxProtection: o.maxProtection,
  maxPremium: o.maxPremium,
  allowedBorrower: o.allowedBorrower,
  createdSlot: o.createdSlot,
});

const newestFirst = (a: RepeatableOffer, b: RepeatableOffer) => {
  const x = BigInt(a.createdSlot);
  const y = BigInt(b.createdSlot);
  return x === y ? 0 : x > y ? -1 : 1;
};

/** The history with the currently open offers added (newest first, bounded). */
export function rememberOffers(
  history: readonly RepeatableOffer[],
  open: readonly RepeatableOffer[],
): RepeatableOffer[] {
  const byRef = new Map<string, RepeatableOffer>();
  for (const o of [...open, ...history])
    if (!byRef.has(o.ref)) byRef.set(o.ref, pick(o));
  return [...byRef.values()].sort(newestFirst).slice(0, MAX_HISTORY);
}

/** Remembered offers that are no longer open: accepted or cancelled. */
export function closedOffers(
  history: readonly RepeatableOffer[],
  open: readonly { ref: string }[],
): RepeatableOffer[] {
  const live = new Set(open.map((o) => o.ref));
  return history.filter((o) => !live.has(o.ref));
}

function parseOffer(v: unknown): RepeatableOffer | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const ints = [
    "principal",
    "interest",
    "collateralLovelace",
    "depositLovelace",
    "durationMs",
    "expiryMs",
    "minProtection",
    "maxProtection",
    "maxPremium",
    "createdSlot",
  ] as const;
  if (typeof o.ref !== "string" || !REF.test(o.ref)) return null;
  if (o.lane !== "native" && o.lane !== "programmable") return null;
  if (typeof o.asset !== "string" || o.asset.length > 120) return null;
  for (const k of ints)
    if (typeof o[k] !== "string" || !/^\d{1,20}$/.test(o[k] as string))
      return null;
  if (
    o.allowedBorrower !== null &&
    (typeof o.allowedBorrower !== "string" || !KEY.test(o.allowedBorrower))
  )
    return null;
  return pick(o as unknown as RepeatableOffer);
}

/** Stored history, checked entry by entry; malformed entries are dropped. */
export function parseHistory(raw: unknown): RepeatableOffer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(parseOffer)
    .filter((o): o is RepeatableOffer => o !== null)
    .slice(0, MAX_HISTORY);
}
