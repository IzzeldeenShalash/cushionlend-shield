/**
 * Offer watch: a borrower's saved criteria for lending offers they would
 * accept, and the rule that decides when an open offer matches. Everything
 * here is pure and works on exact integers; the React side only stores the
 * state in this browser and turns new matches into in-app notifications.
 *
 * An offer matches a watch when all of these hold:
 * - it is open, unexpired, in the watched asset, and not the viewer's own;
 * - it is public, or private to the viewer;
 * - principal >= the watch's minimum principal;
 * - interest / principal <= the maximum rate for the term (a percentage,
 *   compared as a fraction, with no rounding);
 * - duration <= the maximum term in days;
 * - when a minimum protection is set, the offer allows at least that much
 *   protection (its maximum protection is at least the amount).
 *
 * An offer raises one notification at most, ever: once it matched any
 * watch its reference is remembered as seen and never notifies again.
 */
import type { Notification } from "../activity/notifications.js";

export type WatchedOffer = {
  ref: string;
  lender: string;
  asset: string;
  principal: string;
  interest: string;
  durationMs: string;
  expiryMs: string;
  maxProtection: string;
  allowedBorrower: string | null;
  status: "open" | "spent";
};

export type Watch = {
  id: string;
  /** Principal asset unit (policy ID and asset name, hex). */
  asset: string;
  /** Whole token units. */
  minPrincipal: string;
  /** Maximum interest over the whole term, a percentage such as "4.5". */
  maxRatePct: string;
  /** Maximum term in whole days. */
  maxTermDays: string;
  /** Minimum protection the offer must allow, or null for any. */
  minProtection: string | null;
  createdAt: number;
};

export type WatchInput = {
  asset: string;
  minPrincipal: string;
  maxRatePct: string;
  maxTermDays: string;
  minProtection: string;
};

export type WatchErrors = Partial<Record<keyof WatchInput, string>>;

export type OfferAlert = {
  ref: string;
  watchId: string;
  asset: string;
  principal: string;
  interest: string;
  durationMs: string;
  /** Wall-clock time the match was first seen. */
  atMs: number;
};

export type WatchState = {
  watches: Watch[];
  /** Offer references that already raised a notification. */
  seen: string[];
  alerts: OfferAlert[];
};

export const MAX_WATCHES = 10;
export const MAX_SEEN = 500;
export const MAX_ALERTS = 50;
const DAY_MS = 86_400_000n;
const MAX_TERM_DAYS = 365n;
const MAX_RATE_PCT = 1000n;
const AMOUNT = /^\d{1,15}$/;
const RATE = /^\d{1,4}(?:\.\d{1,4})?$/;
const DAYS = /^\d{1,3}$/;
const UNIT = /^(?:lovelace|[a-f0-9]{56}(?:[a-f0-9]{2}){0,32})$/;
const REF = /^[a-f0-9]{64}#\d{1,5}$/;
const KEY = /^[a-f0-9]{56}$/;

export const emptyState = (): WatchState => ({
  watches: [],
  seen: [],
  alerts: [],
});

/** Local storage key: one watch list per network and wallet address. */
export const storageKey = (network: string, address: string) =>
  `shield.offer-watch.v1:${network}:${address}`;

/** A percentage string as an exact fraction num / den of one. */
export function rateFraction(pct: string): { num: bigint; den: bigint } {
  if (!RATE.test(pct)) throw new RangeError("Invalid rate.");
  const [whole, frac = ""] = pct.split(".");
  return {
    num: BigInt(`${whole}${frac}`),
    den: 100n * 10n ** BigInt(frac.length),
  };
}

/** interest / principal <= pct / 100, compared exactly. */
export function rateWithin(
  interest: string,
  principal: string,
  pct: string,
): boolean {
  const p = BigInt(principal);
  if (p <= 0n) return false;
  const { num, den } = rateFraction(pct);
  return BigInt(interest) * den <= num * p;
}

/** Check the form and return a watch's criteria, or the errors by field. */
export function validateWatch(input: WatchInput): {
  errors: WatchErrors;
  criteria?: Omit<Watch, "id" | "createdAt">;
} {
  const errors: WatchErrors = {};
  const v = {
    asset: input.asset.trim(),
    minPrincipal: input.minPrincipal.trim(),
    maxRatePct: input.maxRatePct.trim(),
    maxTermDays: input.maxTermDays.trim(),
    minProtection: input.minProtection.trim(),
  };
  if (!UNIT.test(v.asset)) errors.asset = "Choose an asset.";
  if (!AMOUNT.test(v.minPrincipal))
    errors.minPrincipal = "Minimum principal must be a whole number.";
  if (!RATE.test(v.maxRatePct))
    errors.maxRatePct =
      "Maximum rate must be a number with at most 4 decimals.";
  else {
    const { num, den } = rateFraction(v.maxRatePct);
    if (num * 100n > MAX_RATE_PCT * den)
      errors.maxRatePct = `Maximum rate must be at most ${MAX_RATE_PCT}%.`;
  }
  if (
    !DAYS.test(v.maxTermDays) ||
    BigInt(v.maxTermDays) < 1n ||
    BigInt(v.maxTermDays) > MAX_TERM_DAYS
  )
    errors.maxTermDays = `Maximum term must be between 1 and ${MAX_TERM_DAYS} days.`;
  if (v.minProtection !== "" && !AMOUNT.test(v.minProtection))
    errors.minProtection = "Minimum protection must be a whole number.";
  if (Object.keys(errors).length) return { errors };
  const strip = (n: string) => BigInt(n).toString();
  return {
    errors,
    criteria: {
      asset: v.asset,
      minPrincipal: strip(v.minPrincipal),
      maxRatePct: v.maxRatePct,
      maxTermDays: strip(v.maxTermDays),
      minProtection:
        v.minProtection === "" || BigInt(v.minProtection) === 0n
          ? null
          : strip(v.minProtection),
    },
  };
}

/** The form's values for an existing watch, for editing. */
export const watchInput = (w: Watch): WatchInput => ({
  asset: w.asset,
  minPrincipal: w.minPrincipal,
  maxRatePct: w.maxRatePct,
  maxTermDays: w.maxTermDays,
  minProtection: w.minProtection ?? "",
});

/** Whether one offer meets one watch, for the viewer, at nowMs. */
export function matchesWatch(
  offer: WatchedOffer,
  watch: Watch,
  ctx: { viewer: string | null; nowMs: number },
): boolean {
  try {
    if (offer.status !== "open") return false;
    if (BigInt(offer.expiryMs) <= BigInt(Math.floor(ctx.nowMs))) return false;
    if (offer.asset !== watch.asset) return false;
    if (ctx.viewer !== null && offer.lender === ctx.viewer) return false;
    if (offer.allowedBorrower !== null && offer.allowedBorrower !== ctx.viewer)
      return false;
    const principal = BigInt(offer.principal);
    if (principal < BigInt(watch.minPrincipal)) return false;
    if (!rateWithin(offer.interest, offer.principal, watch.maxRatePct))
      return false;
    if (BigInt(offer.durationMs) > BigInt(watch.maxTermDays) * DAY_MS)
      return false;
    if (
      watch.minProtection !== null &&
      BigInt(offer.maxProtection) < BigInt(watch.minProtection)
    )
      return false;
    return true;
  } catch {
    // A malformed number in either side is never a match.
    return false;
  }
}

/**
 * Offers that match a watch and have not notified before, each once (the
 * first watch it meets, in list order).
 */
export function findNewMatches(
  offers: readonly WatchedOffer[],
  watches: readonly Watch[],
  seen: Iterable<string>,
  ctx: { viewer: string | null; nowMs: number },
): { offer: WatchedOffer; watchId: string }[] {
  const done = new Set(seen);
  const out: { offer: WatchedOffer; watchId: string }[] = [];
  for (const offer of offers) {
    if (done.has(offer.ref)) continue;
    const watch = watches.find((w) => matchesWatch(offer, w, ctx));
    if (!watch) continue;
    done.add(offer.ref);
    out.push({ offer, watchId: watch.id });
  }
  return out;
}

/** The state after new matches: alerts added and their offers seen. */
export function recordMatches(
  state: WatchState,
  found: readonly { offer: WatchedOffer; watchId: string }[],
  atMs: number,
): WatchState {
  if (found.length === 0) return state;
  const alerts: OfferAlert[] = found.map(({ offer, watchId }) => ({
    ref: offer.ref,
    watchId,
    asset: offer.asset,
    principal: offer.principal,
    interest: offer.interest,
    durationMs: offer.durationMs,
    atMs,
  }));
  return {
    ...state,
    seen: [...state.seen, ...found.map((f) => f.offer.ref)].slice(-MAX_SEEN),
    alerts: [...alerts, ...state.alerts].slice(0, MAX_ALERTS),
  };
}

/** Exact percentage with two decimals, e.g. "4.50%". */
export function ratePct(interest: string, principal: string): string {
  const p = BigInt(principal);
  if (p <= 0n) return "—";
  const bp = (BigInt(interest) * 10_000n) / p;
  return `${bp / 100n}.${(bp % 100n).toString().padStart(2, "0")}%`;
}

const whole = (v: string) => BigInt(v).toLocaleString("en-US");
const days = (ms: string) => {
  const d = BigInt(ms);
  return d % DAY_MS === 0n
    ? `${d / DAY_MS} ${d === DAY_MS ? "day" : "days"}`
    : `${(d * 10n) / DAY_MS / 10n}.${((d * 10n) / DAY_MS) % 10n} days`;
};

/** One line describing a watch's criteria. */
export function describeWatch(w: Watch, ticker: string): string {
  return [
    `At least ${whole(w.minPrincipal)} ${ticker}`,
    `up to ${w.maxRatePct}% for the term`,
    `up to ${w.maxTermDays} ${w.maxTermDays === "1" ? "day" : "days"}`,
    ...(w.minProtection
      ? [`protection of ${whole(w.minProtection)} ${ticker} allowed`]
      : []),
  ].join(" · ");
}

/** The borrow page of an offer. */
export const borrowPath = (ref: string) =>
  `/app/borrow/${encodeURIComponent(ref)}`;

/** An alert as an in-app notification (it links to the borrow page). */
export function alertNotification(
  alert: OfferAlert,
  ticker: string,
): Notification {
  const txHash = alert.ref.split("#")[0] ?? "";
  return {
    id: `offer:${alert.ref}`,
    kind: "offer",
    loanId: txHash,
    role: "borrower",
    title: "Matching offer",
    body: `A new offer of ${whole(alert.principal)} ${ticker} at ${ratePct(alert.interest, alert.principal)} for ${days(alert.durationMs)} matches your offer watch.`,
    txHash: null,
    blockHeight: null,
    atMs: alert.atMs,
    rolledBack: false,
    href: borrowPath(alert.ref),
  };
}

/* ------------------------------------------------------------- storage */

const isText = (v: unknown, re: RegExp): v is string =>
  typeof v === "string" && re.test(v);

function parseWatch(v: unknown): Watch | null {
  if (typeof v !== "object" || v === null) return null;
  const w = v as Record<string, unknown>;
  if (typeof w.id !== "string" || !/^[\w-]{1,40}$/.test(w.id)) return null;
  const { criteria } = validateWatch({
    asset: typeof w.asset === "string" ? w.asset : "",
    minPrincipal: typeof w.minPrincipal === "string" ? w.minPrincipal : "",
    maxRatePct: typeof w.maxRatePct === "string" ? w.maxRatePct : "",
    maxTermDays: typeof w.maxTermDays === "string" ? w.maxTermDays : "",
    minProtection: typeof w.minProtection === "string" ? w.minProtection : "",
  });
  if (!criteria) return null;
  return {
    id: w.id,
    ...criteria,
    createdAt:
      typeof w.createdAt === "number" && Number.isFinite(w.createdAt)
        ? w.createdAt
        : 0,
  };
}

function parseAlert(v: unknown): OfferAlert | null {
  if (typeof v !== "object" || v === null) return null;
  const a = v as Record<string, unknown>;
  if (
    !isText(a.ref, REF) ||
    typeof a.watchId !== "string" ||
    !isText(a.asset, UNIT) ||
    !isText(a.principal, AMOUNT) ||
    !isText(a.interest, AMOUNT) ||
    !isText(a.durationMs, AMOUNT) ||
    typeof a.atMs !== "number" ||
    !Number.isFinite(a.atMs)
  )
    return null;
  return {
    ref: a.ref,
    watchId: a.watchId,
    asset: a.asset,
    principal: a.principal,
    interest: a.interest,
    durationMs: a.durationMs,
    atMs: a.atMs,
  };
}

/** Stored state, checked field by field; anything malformed is dropped. */
export function parseState(raw: unknown): WatchState {
  if (typeof raw !== "object" || raw === null) return emptyState();
  const r = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const watches = list(r.watches)
    .map(parseWatch)
    .filter((w): w is Watch => w !== null)
    .slice(0, MAX_WATCHES);
  const seen = [
    ...new Set(list(r.seen).filter((x): x is string => isText(x, REF))),
  ].slice(-MAX_SEEN);
  const alerts = list(r.alerts)
    .map(parseAlert)
    .filter((a): a is OfferAlert => a !== null)
    .slice(0, MAX_ALERTS);
  return { watches, seen, alerts };
}

/** Whether a string is a payment key hash (the viewer's identity). */
export const isKeyHash = (v: string | null): v is string =>
  v !== null && KEY.test(v);
