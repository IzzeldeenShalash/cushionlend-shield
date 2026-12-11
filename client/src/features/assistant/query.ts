import type { LoanView } from "../loans/model";
import type { OfferView } from "../market/model";
import type { AgentAction } from "./agent";

/**
 * The assistant's data questions, run in this browser: a filter from a fixed
 * list (validated by the server and again here) applied to rows read from the
 * app's own API. The model only proposed the filter; every row and figure
 * shown comes from the chain index.
 */
export const QUERY_SUBJECTS = [
  "my-loans",
  "offers",
  "protection-offers",
] as const;
export type QuerySubject = (typeof QUERY_SUBJECTS)[number];
export const FILTER_KEYS = [
  "maturityDays",
  "minRate",
  "maxRate",
  "minDays",
  "maxDays",
  "minAmount",
  "maxAmount",
  "asset",
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type QueryFilter = Partial<Record<FilterKey, string>>;

const DAYS = /^[1-9]\d{0,3}$/;
const RATE = /^(?:0|[1-9]\d{0,3})(?:\.\d{1,2})?$/;
const WHOLE = /^(?:0|[1-9]\d{0,14})$/;
const PATTERN: Record<FilterKey, RegExp> = {
  maturityDays: DAYS,
  minRate: RATE,
  maxRate: RATE,
  minDays: DAYS,
  maxDays: DAYS,
  minAmount: WHOLE,
  maxAmount: WHOLE,
  asset: /^(?:tusdm|cip113)$/,
};

/**
 * The action's subject and filter when every part is on the list, within
 * bounds and consistent (min not above max); otherwise null.
 */
export function checkQuery(
  a: AgentAction,
): { subject: QuerySubject; filter: QueryFilter } | null {
  if (a.type !== "query") return null;
  if (!(QUERY_SUBJECTS as readonly string[]).includes(a.target)) return null;
  const subject = a.target as QuerySubject;
  const raw = a.filter ?? {};
  const filter: QueryFilter = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!(FILTER_KEYS as readonly string[]).includes(k)) return null;
    if (typeof v !== "string" || !PATTERN[k as FilterKey].test(v)) return null;
    filter[k as FilterKey] = v;
  }
  if (filter.maturityDays && subject !== "my-loans") return null;
  for (const k of ["maturityDays", "minDays", "maxDays"] as const)
    if (filter[k] && Number(filter[k]) > 3650) return null;
  const order = (lo?: string, hi?: string) =>
    lo === undefined || hi === undefined || Number(lo) <= Number(hi);
  if (
    !order(filter.minRate, filter.maxRate) ||
    !order(filter.minDays, filter.maxDays) ||
    !order(filter.minAmount, filter.maxAmount)
  )
    return null;
  if (!Object.keys(filter).some((k) => k !== "asset")) return null;
  return { subject, filter };
}

const DAY_MS = 86_400_000n;

/** A percentage with up to two places as basis points (8.5 -> 850). */
function basisPoints(rate: string): bigint {
  const [whole = "0", frac = ""] = rate.split(".");
  return BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0").slice(0, 2));
}

/** part/whole against a percentage, exactly. */
function rateWithin(part: string, whole: string, f: QueryFilter): boolean {
  const w = BigInt(whole);
  if (w === 0n) return !f.minRate && !f.maxRate;
  const p = BigInt(part) * 10_000n;
  if (f.minRate && p < basisPoints(f.minRate) * w) return false;
  if (f.maxRate && p > basisPoints(f.maxRate) * w) return false;
  return true;
}

function termWithin(ms: bigint, f: QueryFilter): boolean {
  if (f.minDays && ms < BigInt(f.minDays) * DAY_MS) return false;
  if (f.maxDays && ms > BigInt(f.maxDays) * DAY_MS) return false;
  return true;
}

function amountWithin(amount: string, f: QueryFilter): boolean {
  const a = BigInt(amount);
  if (f.minAmount && a < BigInt(f.minAmount)) return false;
  if (f.maxAmount && a > BigInt(f.maxAmount)) return false;
  return true;
}

/** The lane a filter's asset names; the native tUSDM lane by default. */
export const laneOf = (f: QueryFilter) =>
  f.asset === "cip113" ? ("programmable" as const) : ("native" as const);

/** Query parameters the read API already supports for this filter. */
export function offerParams(f: QueryFilter) {
  return {
    lane: laneOf(f),
    ...(f.minAmount ? { minPrincipal: f.minAmount } : {}),
    ...(f.maxAmount ? { maxPrincipal: f.maxAmount } : {}),
    ...(f.maxDays
      ? { maxDurationMs: (BigInt(f.maxDays) * DAY_MS).toString() }
      : {}),
  };
}

/**
 * Open public offers that meet the filter. For protection offers, only
 * offers that accept protection count, and the rate is the most premium
 * allowed as a share of the most protection allowed.
 */
export function matchOffers(
  offers: OfferView[],
  subject: "offers" | "protection-offers",
  f: QueryFilter,
  nowMs: number,
): OfferView[] {
  const lane = laneOf(f);
  return offers.filter(
    (o) =>
      o.status === "open" &&
      Number(o.expiryMs) > nowMs &&
      !o.allowedBorrower &&
      o.lane === lane &&
      (subject === "offers" || BigInt(o.maxProtection) > 0n) &&
      (subject === "protection-offers"
        ? rateWithin(o.maxPremium, o.maxProtection, f)
        : rateWithin(o.interest, o.principal, f)) &&
      termWithin(BigInt(o.durationMs), f) &&
      amountWithin(o.principal, f),
  );
}

export type LoanRole = "borrowing" | "lending" | "protecting";

/** The user's active loans that meet the filter, soonest maturity first. */
export function matchLoans(
  loans: { role: LoanRole; loan: LoanView }[],
  f: QueryFilter,
  nowMs: number,
): { role: LoanRole; loan: LoanView }[] {
  const now = BigInt(Math.floor(nowMs));
  return loans
    .filter(({ loan: l }) => {
      if (l.status !== "active") return false;
      if (f.asset && l.lane !== laneOf(f)) return false;
      const maturity = BigInt(l.maturityMs);
      if (
        f.maturityDays &&
        (maturity < now || maturity > now + BigInt(f.maturityDays) * DAY_MS)
      )
        return false;
      return (
        rateWithin(l.originalInterest, l.originalPrincipal, f) &&
        termWithin(maturity - BigInt(l.startedAtMs), f) &&
        amountWithin(l.originalPrincipal, f)
      );
    })
    .sort((a, b) =>
      Number(BigInt(a.loan.maturityMs) - BigInt(b.loan.maturityMs)),
    );
}

/** The conditions in words, from the filter's own values. */
export function conditions(subject: QuerySubject, f: QueryFilter): string[] {
  const rate = subject === "protection-offers" ? "Premium" : "Interest rate";
  const out: string[] = [];
  if (f.maturityDays) out.push(`Matures within ${f.maturityDays} days`);
  if (f.minRate) out.push(`${rate} ≥ ${f.minRate}%`);
  if (f.maxRate) out.push(`${rate} ≤ ${f.maxRate}%`);
  if (f.minDays) out.push(`Term ≥ ${f.minDays} days`);
  if (f.maxDays) out.push(`Term ≤ ${f.maxDays} days`);
  if (f.minAmount)
    out.push(`Principal ≥ ${Number(f.minAmount).toLocaleString("en-US")}`);
  if (f.maxAmount)
    out.push(`Principal ≤ ${Number(f.maxAmount).toLocaleString("en-US")}`);
  if (f.asset) out.push(f.asset === "cip113" ? "CIP-113 lane" : "tUSDM");
  return out;
}
