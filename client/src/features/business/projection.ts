/**
 * Business model simulator: a hypothetical twelve-month projection of what
 * the protocol could earn from the visitor's own assumptions.
 *
 * The V1 contracts charge no protocol fee (README "How Shield makes money",
 * BUSINESS_MODEL.md §3, MCP.md §3): every fee below is hypothetical. The
 * planned opt-in V2 fee is a basis-point fee on principal and on matched
 * protection reserves; a share of interest or premiums is not planned and
 * is offered only to compare.
 *
 * For month m = 1 … 12 (growth g per month, compounding):
 *   volume(m)    = V × (1 + g)^(m − 1)                     new principal
 *   loans(m)     = volume(m) ÷ average loan                 (rounded)
 *   interest(m)  = volume(m) × APR × term ÷ 365             borrowers → lenders
 *   protected(m) = volume(m) × uptake
 *   premiums(m)  = protected(m) × premium rate              borrowers → protectors
 *   reserves(m)  = protected(m) × reserve ratio             locked by protectors
 *   revenue streams:
 *     origination fee   = volume(m)   × origination bps ÷ 10,000
 *     reserve fee       = reserves(m) × reserve bps ÷ 10,000
 *     interest share    = interest(m) × interest share
 *     premium share     = premiums(m) × premium share
 *     Treasury Desk     = desks × monthly price
 *   active credit(m) ≈ volume(m) × term ÷ (365 ÷ 12)        loans outstanding
 *
 * Interest and premiums are counted in the month the loan starts (premiums
 * are paid then; interest is fixed then and paid at repayment). Every money
 * figure is rounded to whole cents per month and summed as integers, so the
 * twelve-month totals are exact sums of the monthly figures.
 *
 * Self-contained (no imports), so it compiles on its own for unit tests.
 */

/** Shown with every projection. */
export const DISCLAIMER =
  "Hypothetical illustration — not a forecast; the protocol charges no fee today.";

export type ProjectionInput = {
  /** New principal lent in month 1, USD. */
  monthlyVolume: number;
  /** Average principal per loan, USD. */
  averageLoan: number;
  /** Average term, days. */
  termDays: number;
  /** Simple annual interest rate, percent. */
  interestApr: number;
  /** Share of principal lent with protection, percent. */
  uptake: number;
  /** Premium paid upfront, percent of the protected principal. */
  premiumRate: number;
  /** Protector reserve, percent of the protected principal. */
  reserveRatio: number;
  /** Hypothetical fee on principal at origination, basis points. */
  originationBps: number;
  /** Hypothetical fee on matched reserves, basis points. */
  reserveBps: number;
  /** Hypothetical share of interest, percent. */
  interestShare: number;
  /** Hypothetical share of premiums, percent. */
  premiumShare: number;
  /** Treasury Desk subscriptions. */
  desks: number;
  /** Treasury Desk price, USD a month. */
  deskPrice: number;
  /** Change in volume each month, percent (compounding). */
  growth: number;
};

export type InputKey = keyof ProjectionInput;

export type Bound = { min: number; max: number; step: number };

/** Each input's range: entries outside it are clamped. */
export const BOUNDS: Record<InputKey, Bound> = {
  monthlyVolume: { min: 0, max: 500_000_000, step: 100_000 },
  averageLoan: { min: 10, max: 1_000_000, step: 10 },
  // The protocol's term limit (MCP.md §3.1): at most 365 days.
  termDays: { min: 1, max: 365, step: 1 },
  interestApr: { min: 0, max: 100, step: 0.5 },
  uptake: { min: 0, max: 100, step: 1 },
  premiumRate: { min: 0, max: 20, step: 0.1 },
  // A loan's total reserve cannot exceed its debt; principal is the floor.
  reserveRatio: { min: 0, max: 100, step: 1 },
  originationBps: { min: 0, max: 100, step: 1 },
  reserveBps: { min: 0, max: 100, step: 1 },
  interestShare: { min: 0, max: 50, step: 0.5 },
  premiumShare: { min: 0, max: 50, step: 0.5 },
  desks: { min: 0, max: 200, step: 1 },
  deskPrice: { min: 0, max: 20_000, step: 50 },
  growth: { min: -20, max: 30, step: 0.5 },
};

/**
 * The starting assumptions. With zero growth they reproduce the README's
 * base case: USD 64.8M a year of volume (5.4M a month), eight turns a year
 * (about 45 days), about 25 bps (the V2 range is 15–30 bps on principal and
 * 15–25 bps on matched reserves) and six Treasury Desks at the bottom of the
 * USD 1,500–5,000 range. Premium 1.5% is BUSINESS_MODEL.md's example; the
 * 20% reserve and 5,000 average loan are the home page calculator's example.
 * Interest rate and uptake are plain assumptions to change.
 */
export const BASE_CASE: ProjectionInput = {
  monthlyVolume: 5_400_000,
  averageLoan: 5_000,
  termDays: 45,
  interestApr: 12,
  uptake: 50,
  premiumRate: 1.5,
  reserveRatio: 20,
  originationBps: 25,
  reserveBps: 20,
  interestShare: 0,
  premiumShare: 0,
  desks: 6,
  deskPrice: 1_500,
  growth: 0,
};

export type Stream =
  | "origination"
  | "reserveFee"
  | "interestShare"
  | "premiumShare"
  | "desk";

/** Streams in a fixed order (their chart slots). */
export const STREAMS: readonly Stream[] = [
  "origination",
  "reserveFee",
  "interestShare",
  "premiumShare",
  "desk",
];

export const STREAM_LABEL: Record<Stream, string> = {
  origination: "Origination fee",
  reserveFee: "Reserve matching fee",
  interestShare: "Share of interest",
  premiumShare: "Share of premiums",
  desk: "Treasury Desk",
};

/** One month of the projection; money in whole US cents. */
export type ProjectionMonth = {
  /** 1 … 12. */
  month: number;
  volumeCents: number;
  loans: number;
  interestCents: number;
  premiumCents: number;
  reserveCents: number;
  activeCreditCents: number;
  revenueCents: Record<Stream, number>;
  totalCents: number;
};

export type Projection = {
  input: ProjectionInput;
  months: ProjectionMonth[];
  /** Twelve-month sums of the monthly figures (active credit excluded). */
  year: {
    volumeCents: number;
    loans: number;
    interestCents: number;
    premiumCents: number;
    reserveCents: number;
    revenueCents: Record<Stream, number>;
    totalCents: number;
  };
};

export const MONTHS = 12;
const DAYS_PER_MONTH = 365 / 12;

/** A finite number inside its bound; anything else falls back to `fallback`. */
export function clampInput(
  key: InputKey,
  value: number,
  fallback = BASE_CASE[key],
): number {
  const b = BOUNDS[key];
  if (!Number.isFinite(value)) return fallback;
  const v = Math.min(b.max, Math.max(b.min, value));
  // Counts are whole.
  return key === "desks" || key === "termDays" ? Math.round(v) : v;
}

/** Every input clamped to its bound. */
export function normalize(input: Partial<ProjectionInput>): ProjectionInput {
  const out = { ...BASE_CASE };
  for (const key of Object.keys(BASE_CASE) as InputKey[]) {
    const v = input[key];
    out[key] = clampInput(key, typeof v === "number" ? v : Number.NaN);
  }
  return out;
}

const cents = (usd: number) => Math.round(usd * 100);

const zeroStreams = (): Record<Stream, number> => ({
  origination: 0,
  reserveFee: 0,
  interestShare: 0,
  premiumShare: 0,
  desk: 0,
});

/** The twelve-month projection of `input` (clamped first). */
export function project(raw: Partial<ProjectionInput>): Projection {
  const input = normalize(raw);
  const months: ProjectionMonth[] = [];
  const g = 1 + input.growth / 100;
  for (let m = 1; m <= MONTHS; m++) {
    const volume = input.monthlyVolume * g ** (m - 1);
    const interest =
      (volume * (input.interestApr / 100) * input.termDays) / 365;
    const protectedVolume = volume * (input.uptake / 100);
    const premiums = protectedVolume * (input.premiumRate / 100);
    const reserves = protectedVolume * (input.reserveRatio / 100);
    const revenueCents: Record<Stream, number> = {
      origination: cents((volume * input.originationBps) / 10_000),
      reserveFee: cents((reserves * input.reserveBps) / 10_000),
      interestShare: cents(interest * (input.interestShare / 100)),
      premiumShare: cents(premiums * (input.premiumShare / 100)),
      desk: cents(input.desks * input.deskPrice),
    };
    months.push({
      month: m,
      volumeCents: cents(volume),
      loans: Math.round(volume / input.averageLoan),
      interestCents: cents(interest),
      premiumCents: cents(premiums),
      reserveCents: cents(reserves),
      activeCreditCents: cents((volume * input.termDays) / DAYS_PER_MONTH),
      revenueCents,
      totalCents: STREAMS.reduce((a, s) => a + revenueCents[s], 0),
    });
  }
  const year = {
    volumeCents: 0,
    loans: 0,
    interestCents: 0,
    premiumCents: 0,
    reserveCents: 0,
    revenueCents: zeroStreams(),
    totalCents: 0,
  };
  for (const m of months) {
    year.volumeCents += m.volumeCents;
    year.loans += m.loans;
    year.interestCents += m.interestCents;
    year.premiumCents += m.premiumCents;
    year.reserveCents += m.reserveCents;
    for (const s of STREAMS) year.revenueCents[s] += m.revenueCents[s];
    year.totalCents += m.totalCents;
  }
  return { input, months, year };
}

/** Streams that earn anything over the year, in their fixed order. */
export function activeStreams(p: Projection): Stream[] {
  return STREAMS.filter((s) => p.year.revenueCents[s] > 0);
}

/** "USD 1,234,567" (whole dollars) or "USD 1,234.56" with `exact`. */
export function usd(centsValue: number, exact = false): string {
  const v = centsValue / 100;
  return `USD ${v.toLocaleString("en-US", {
    minimumFractionDigits: exact ? 2 : 0,
    maximumFractionDigits: exact ? 2 : 0,
  })}`;
}

/** "USD 1.2M", "USD 283K" or "USD 950" for tiles and axis ticks. */
export function usdShort(centsValue: number): string {
  const v = centsValue / 100;
  const abs = Math.abs(v);
  const fmt = (x: number, unit: string) =>
    `USD ${x.toLocaleString("en-US", { maximumFractionDigits: 1 })}${unit}`;
  if (abs >= 1_000_000_000) return fmt(v / 1_000_000_000, "B");
  if (abs >= 1_000_000) return fmt(v / 1_000_000, "M");
  if (abs >= 10_000) return fmt(v / 1_000, "K");
  return `USD ${Math.round(v).toLocaleString("en-US")}`;
}

/** The share of the year's revenue a stream makes, whole percent. */
export function streamShare(p: Projection, s: Stream): number {
  return p.year.totalCents > 0
    ? Math.round((p.year.revenueCents[s] * 100) / p.year.totalCents)
    : 0;
}
