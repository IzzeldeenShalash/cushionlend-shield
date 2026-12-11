import type { Document } from "mongodb";
import { type AnalyticsService, MAX_DOCS } from "./index.js";

/**
 * Pricing history (MCP F20): the interest and premium rates that indexed
 * agreements of one principal asset and a similar term actually used, split
 * by how each agreement ended. Every figure is computed here from confirmed,
 * indexed agreements; nothing is estimated, suggested or forecast, and no
 * model is involved.
 */

const DAY_MS = 86_400_000n;

/** Term buckets by the agreement's term (maturity minus start). */
export const TERM_BUCKETS = [
  { id: "day", label: "Terms up to 1 day", maxMs: DAY_MS },
  { id: "week", label: "Terms over 1 day, up to 7 days", maxMs: 7n * DAY_MS },
  {
    id: "month",
    label: "Terms over 7 days, up to 30 days",
    maxMs: 30n * DAY_MS,
  },
  {
    id: "quarter",
    label: "Terms over 30 days, up to 90 days",
    maxMs: 90n * DAY_MS,
  },
  { id: "long", label: "Terms over 90 days", maxMs: null },
] as const;
export type TermBucket = (typeof TERM_BUCKETS)[number];

/** Groups smaller than this show no range. */
export const MIN_SAMPLE = 3;

export const OUTCOMES = ["repaid", "defaulted", "refinanced", "open"] as const;
type Outcome = (typeof OUTCOMES)[number];

const CLOSE: Record<string, Outcome> = {
  RepayTag: "repaid",
  DefaultTag: "defaulted",
  RefinanceTag: "refinanced",
};

export function bucketFor(termMs: bigint): TermBucket | null {
  if (termMs <= 0n) return null;
  return (
    TERM_BUCKETS.find((b) => b.maxMs === null || termMs <= b.maxMs) ?? null
  );
}

/** A rate as an exact fraction: amount per base amount. */
export type Ratio = { num: bigint; den: bigint };

const compare = (a: Ratio, b: Ratio) => {
  const l = a.num * b.den;
  const r = b.num * a.den;
  return l < r ? -1 : l > r ? 1 : 0;
};

/** num/den rounded half-to-even, for non-negative values. */
function roundHalfEven(num: bigint, den: bigint): bigint {
  const q = num / den;
  const twice = 2n * (num % den);
  if (twice > den || (twice === den && q % 2n === 1n)) return q + 1n;
  return q;
}

/** A fraction as a percentage with two decimals, e.g. "5.25". */
function percent(num: bigint, den: bigint): string {
  const hundredths = roundHalfEven(num * 10_000n, den);
  return `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, "0")}`;
}

/**
 * The q/4 quantile of sorted ratios (q = 1, 2, 3), by linear interpolation
 * between the closest ranks: position (n - 1) * q / 4. Exact arithmetic,
 * rounded once to a two-decimal percentage.
 */
export function quartile(sorted: readonly Ratio[], q: 1 | 2 | 3): string {
  const n = sorted.length;
  if (n === 0) throw new RangeError("No samples.");
  const at = (n - 1) * q;
  const lo = Math.floor(at / 4);
  const rem = BigInt(at % 4);
  const a = sorted[lo] as Ratio;
  const b = (sorted[Math.min(lo + 1, n - 1)] as Ratio) ?? a;
  // (a * (4 - rem) + b * rem) / 4, over a common denominator.
  const num = a.num * b.den * (4n - rem) + b.num * a.den * rem;
  const den = 4n * a.den * b.den;
  return percent(num, den);
}

export type PriceRange = {
  outcome: Outcome;
  n: number;
  /** Two-decimal percentages; null when n is below MIN_SAMPLE. */
  p25: string | null;
  median: string | null;
  p75: string | null;
};

export function rangeOf(outcome: Outcome, samples: Ratio[]): PriceRange {
  const sorted = [...samples].sort(compare);
  const enough = sorted.length >= MIN_SAMPLE;
  return {
    outcome,
    n: sorted.length,
    p25: enough ? quartile(sorted, 1) : null,
    median: enough ? quartile(sorted, 2) : null,
    p75: enough ? quartile(sorted, 3) : null,
  };
}

type Plain = Record<string, unknown>;
const big = (v: unknown): bigint | null => {
  try {
    return BigInt(String(v));
  } catch {
    return null;
  }
};

/**
 * Interest rates (interest over principal for the whole term) and premium
 * rates (premium paid over the reserve, per protector share) of the
 * agreements in one term bucket, by outcome. Pure: the same documents give
 * the same figures.
 */
export function pricingHistory(
  docs: readonly Document[],
  closes: ReadonlyMap<string, string>,
  bucket: TermBucket,
) {
  const interest = new Map<Outcome, Ratio[]>(OUTCOMES.map((o) => [o, []]));
  const premium = new Map<Outcome, Ratio[]>(OUTCOMES.map((o) => [o, []]));
  let agreements = 0;
  let unclassified = 0;
  let unclassifiedShares = 0;
  for (const d of docs) {
    const v = (d.datumSnapshot as Plain | undefined) ?? {};
    const start = big(v.started_at_ms);
    const end = big(v.maturity_ms);
    if (start === null || end === null) continue;
    if (bucketFor(end - start)?.id !== bucket.id) continue;
    agreements++;
    const outcome: Outcome | undefined =
      d.status === "active"
        ? "open"
        : CLOSE[closes.get(String(d.loanId)) ?? ""];
    const shares = ((v.protectors as Plain[] | undefined) ?? []).flatMap(
      (s) => {
        const reserve = big(s.original_reserve);
        const paid = big(s.premium_paid);
        return reserve !== null && reserve > 0n && paid !== null && paid >= 0n
          ? [{ num: paid, den: reserve }]
          : [];
      },
    );
    if (!outcome) {
      unclassified++;
      unclassifiedShares += shares.length;
      continue;
    }
    const principal = big(v.original_principal);
    const owed = big(v.original_interest);
    if (principal !== null && principal > 0n && owed !== null && owed >= 0n)
      interest.get(outcome)?.push({ num: owed, den: principal });
    premium.get(outcome)?.push(...shares);
  }
  return {
    agreements,
    interest: {
      groups: OUTCOMES.map((o) => rangeOf(o, interest.get(o) ?? [])),
      unclassified,
    },
    premium: {
      groups: OUTCOMES.map((o) => rangeOf(o, premium.get(o) ?? [])),
      unclassified: unclassifiedShares,
    },
  };
}

/** Whole and fractional days as milliseconds, without floating point. */
export function termMsOf(termDays: string): bigint {
  const [whole = "0", frac = ""] = termDays.split(".");
  const micro = BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
  return (micro * DAY_MS) / 1_000_000n;
}

export class PricingService {
  constructor(readonly analytics: AnalyticsService) {}

  async history(unit: string, termDays: string) {
    const { db, scope } = this.analytics;
    const termMs = termMsOf(termDays);
    const bucket = bucketFor(termMs);
    if (!bucket) throw new RangeError("The term is outside every bucket.");
    const policy = unit === "lovelace" ? "" : unit.slice(0, 56);
    const name = unit === "lovelace" ? "" : unit.slice(56);
    const [coverage, docs] = await Promise.all([
      this.analytics.coverage(),
      db
        .collection("agreements")
        .find(
          {
            ...scope,
            "datumSnapshot.principal_asset.policy_id": policy,
            "datumSnapshot.principal_asset.asset_name": name,
          },
          {
            projection: {
              loanId: 1,
              status: 1,
              "datumSnapshot.original_principal": 1,
              "datumSnapshot.original_interest": 1,
              "datumSnapshot.started_at_ms": 1,
              "datumSnapshot.maturity_ms": 1,
              "datumSnapshot.protectors.original_reserve": 1,
              "datumSnapshot.protectors.premium_paid": 1,
            },
          },
        )
        .sort({ position: -1 })
        .limit(MAX_DOCS + 1)
        .maxTimeMS(10_000)
        .toArray(),
    ]);
    const truncated = docs.length > MAX_DOCS;
    const kept = docs.slice(0, MAX_DOCS);
    const closedIds = kept
      .filter((d) => d.status === "closed")
      .map((d) => String(d.loanId));
    const closes = closedIds.length
      ? await db
          .collection("transitions")
          .find(
            {
              ...scope,
              action: "agreement-closed",
              loanId: { $in: closedIds },
            },
            { projection: { loanId: 1, "flows.closeAction": 1 } },
          )
          .limit(MAX_DOCS)
          .maxTimeMS(10_000)
          .toArray()
      : [];
    const closeAction = new Map(
      closes.map((c) => [
        String(c.loanId),
        String((c.flows as Plain | undefined)?.closeAction ?? ""),
      ]),
    );
    return {
      unit,
      termDays,
      bucket: { id: bucket.id, label: bucket.label },
      minSample: MIN_SAMPLE,
      ...pricingHistory(kept, closeAction, bucket),
      truncated,
      coverage,
      basis:
        "Interest rate is the fixed interest over the principal for the whole term. Premium rate is the premium a protector was paid over the reserve it locked. Ranges are the 25th percentile, median and 75th percentile of indexed agreements on this deployment.",
      note: "A record of past agreements, not a quote, a recommendation or a forecast.",
    };
  }
}
