/**
 * The market's rate curve: each open offer placed by its term against the
 * interest it charges over that term, with the best (lowest) rate of each
 * term range. Rates are exact integer basis points of principal, rounded
 * down like the rest of the market's figures; nothing is annualized.
 *
 * Self-contained (no imports), so it compiles on its own for unit tests.
 */

export const DAY_MS = 86_400_000n;

export type BucketId = "week" | "month" | "quarter" | "long";

export type TermBucket = {
  id: BucketId;
  /** Full name, for tables and screen readers. */
  label: string;
  /** Short name, for the chart's axis. */
  short: string;
  /** Inclusive upper bound in days; null for the open-ended last range. */
  maxDays: bigint | null;
};

/** Up to 7 days, 8 to 30, 31 to 90, and over 90 days. */
export const TERM_BUCKETS: readonly TermBucket[] = [
  { id: "week", label: "Up to 7 days", short: "≤ 7 days", maxDays: 7n },
  { id: "month", label: "8 to 30 days", short: "8–30 days", maxDays: 30n },
  { id: "quarter", label: "31 to 90 days", short: "31–90 days", maxDays: 90n },
  { id: "long", label: "Over 90 days", short: "> 90 days", maxDays: null },
];

/** The fields of an open offer the curve reads. */
export type CurveOffer = {
  ref: string;
  lane: string;
  principal: string;
  interest: string;
  durationMs: string;
  minProtection: string;
  maxProtection: string;
  allowedBorrower: string | null;
};

export type Protection = "required" | "optional" | "none";

export type CurvePoint = {
  ref: string;
  lane: string;
  principal: bigint;
  interest: bigint;
  durationMs: bigint;
  /** Interest over principal, basis points, rounded down. */
  rateBps: bigint;
  bucket: BucketId;
  protection: Protection;
  minProtection: bigint;
  maxProtection: bigint;
  private: boolean;
  /** Private to another borrower: shown, but never the best rate. */
  restricted: boolean;
};

/** Interest as basis points of principal, rounded down; null without principal. */
export function rateBps(interest: string, principal: string): bigint | null {
  const p = BigInt(principal);
  if (p <= 0n) return null;
  return (BigInt(interest) * 10_000n) / p;
}

/** "12.50%" from 1250 basis points. */
export function bpsText(bps: bigint): string {
  const sign = bps < 0n ? "-" : "";
  const abs = bps < 0n ? -bps : bps;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}%`;
}

/** The term range of a duration: a range holds terms up to its bound. */
export function bucketOf(durationMs: bigint): BucketId {
  for (const b of TERM_BUCKETS)
    if (b.maxDays !== null && durationMs <= b.maxDays * DAY_MS) return b.id;
  return "long";
}

export function protectionOf(
  minProtection: bigint,
  maxProtection: bigint,
): Protection {
  if (minProtection > 0n) return "required";
  return maxProtection > 0n ? "optional" : "none";
}

/**
 * Offers with a principal and a positive term become points; others are left
 * out. `viewer` is the connected wallet's payment key hash, if any: a private
 * offer to anyone else is marked restricted.
 */
export function curvePoints(
  offers: readonly CurveOffer[],
  viewer: string | null = null,
): CurvePoint[] {
  const out: CurvePoint[] = [];
  for (const o of offers) {
    const bps = rateBps(o.interest, o.principal);
    const durationMs = BigInt(o.durationMs);
    if (bps === null || durationMs <= 0n) continue;
    const minProtection = BigInt(o.minProtection);
    const maxProtection = BigInt(o.maxProtection);
    out.push({
      ref: o.ref,
      lane: o.lane,
      principal: BigInt(o.principal),
      interest: BigInt(o.interest),
      durationMs,
      rateBps: bps,
      bucket: bucketOf(durationMs),
      protection: protectionOf(minProtection, maxProtection),
      minProtection,
      maxProtection,
      private: o.allowedBorrower !== null,
      restricted: o.allowedBorrower !== null && o.allowedBorrower !== viewer,
    });
  }
  return out;
}

/**
 * Lower rate first; at the same rate the larger principal, then the shorter
 * term, then the reference, so the order never depends on the input's.
 */
export function compareOffers(a: CurvePoint, b: CurvePoint): number {
  if (a.rateBps !== b.rateBps) return a.rateBps < b.rateBps ? -1 : 1;
  if (a.principal !== b.principal) return a.principal > b.principal ? -1 : 1;
  if (a.durationMs !== b.durationMs)
    return a.durationMs < b.durationMs ? -1 : 1;
  return a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0;
}

export type BucketSummary = {
  bucket: TermBucket;
  count: number;
  /** The lowest-rate offer the viewer can accept; null when there is none. */
  best: CurvePoint | null;
};

/**
 * Every term range, in order, with its offer count and best rate. Offers
 * private to another borrower count, but cannot be the best rate.
 */
export function bestRates(points: readonly CurvePoint[]): BucketSummary[] {
  return TERM_BUCKETS.map((bucket) => {
    const inside = points.filter((p) => p.bucket === bucket.id);
    const best = inside.reduce<CurvePoint | null>(
      (m, p) =>
        !p.restricted && (m === null || compareOffers(p, m) < 0) ? p : m,
      null,
    );
    return { bucket, count: inside.length, best };
  });
}

/** Points by term range, then best rate first: the table's order. */
export function tableOrder(points: readonly CurvePoint[]): CurvePoint[] {
  const index = (id: BucketId) => TERM_BUCKETS.findIndex((b) => b.id === id);
  return [...points].sort(
    (a, b) => index(a.bucket) - index(b.bucket) || compareOffers(a, b),
  );
}

/** Share of each range's band that pads its edges, so no dot sits on a border. */
const PAD = 0.1;

/**
 * Horizontal position, 0 to 1. Each term range takes a quarter of the axis
 * (a week and a year would not both be readable on one linear scale); within
 * its quarter a term sits linearly between the range's bounds. The last
 * range ends at `longestDays`.
 */
export function termX(durationMs: bigint, longestDays: bigint): number {
  const bucket = bucketOf(durationMs);
  const i = TERM_BUCKETS.findIndex((b) => b.id === bucket);
  const lo = i === 0 ? 0n : (TERM_BUCKETS[i - 1]?.maxDays ?? 0n);
  const hi = TERM_BUCKETS[i]?.maxDays ?? (longestDays > lo ? longestDays : lo);
  const span = (hi - lo) * DAY_MS;
  const into = durationMs - lo * DAY_MS;
  // Exact to a millionth, then a plain number for drawing.
  const frac =
    span > 0n
      ? Number(((into < span ? into : span) * 1_000_000n) / span) / 1_000_000
      : 1;
  const n = TERM_BUCKETS.length;
  return (i + PAD + (1 - 2 * PAD) * frac) / n;
}

/** The last range's end: the longest term in days, rounded up to 30, at least 180. */
export function longestDays(points: readonly CurvePoint[]): bigint {
  let top = 180n;
  for (const p of points) {
    const days = (p.durationMs + DAY_MS - 1n) / DAY_MS;
    const rounded = ((days + 29n) / 30n) * 30n;
    if (rounded > top) top = rounded;
  }
  return top;
}

/** A round step putting the highest rate under four or five ticks, and the axis top. */
export function rateAxis(maxBps: bigint): { step: bigint; top: bigint } {
  if (maxBps <= 0n) return { step: 100n, top: 100n };
  const raw = (maxBps + 3n) / 4n;
  let mag = 1n;
  while (mag * 10n <= raw) mag *= 10n;
  // Candidate steps 1, 2, 2.5, 5 and 10 times the magnitude (2.5 only from 10).
  const candidates = [
    mag,
    2n * mag,
    ...(mag >= 10n ? [(5n * mag) / 2n] : []),
    5n * mag,
    10n * mag,
  ];
  const step = candidates.find((c) => c >= raw) ?? 10n * mag;
  // A little headroom above the highest dot.
  const want = maxBps + maxBps / 20n;
  const top = ((want + step - 1n) / step) * step;
  return { step, top: top > maxBps ? top : top + step };
}

/** Vertical position, 0 (axis top) to 1 (zero). */
export function rateY(bps: bigint, top: bigint): number {
  if (top <= 0n) return 1;
  const clamped = bps < 0n ? 0n : bps > top ? top : bps;
  return 1 - Number((clamped * 1_000_000n) / top) / 1_000_000;
}

/** Dot diameter in pixels: area grows with principal, between min and max. */
export function dotSize(
  principal: bigint,
  largest: bigint,
  min = 12,
  max = 30,
): number {
  if (largest <= 0n || principal <= 0n) return min;
  const share = Number((principal * 1_000_000n) / largest) / 1_000_000;
  return Math.round(min + (max - min) * Math.sqrt(Math.min(1, share)));
}
