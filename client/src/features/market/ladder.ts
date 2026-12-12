/**
 * An offer ladder: one lending total split into several offers with
 * staggered terms. Pure and exact (bigint): the rungs' principals sum to
 * the total, each rung stays inside the offer form's bounds, and nothing
 * here signs or posts. Each rung opens in the offer form for its own review
 * and signature.
 */

export const DAY_MS = 86_400_000;
export const MIN_RUNGS = 2;
export const MAX_RUNGS = 6;
/** The offer form's bounds (new-offer-page validate()), whole units. */
export const MIN_RUNG_PRINCIPAL = 1n;
export const MAX_RUNG_PRINCIPAL = 1_000_000_000_000n;
export const MAX_RUNG_INTEREST = 1_000_000_000_000n;
export const MIN_RUNG_COLLATERAL_ADA = 2n;
export const MAX_RUNG_COLLATERAL_ADA = 1_000_000n;
/** Whole-day terms the form accepts: up to the deployment's 365 days. */
export const MAX_TERM_DAYS = 365;
/** Basis points: 1% is 100. */
export const BP = 10_000n;

/** "term": the rate is interest over principal for each rung's own term.
 * "annual": a simple 365-day rate, scaled to each rung's term. */
export type RateBasis = "term" | "annual";
export type Weighting = "even" | "shorter" | "longer";

export const PRESETS = [
  { id: "7-30-90", label: "7 / 30 / 90 days", days: [7, 30, 90] },
  { id: "weekly", label: "Weekly × 4", days: [7, 14, 21, 28] },
  { id: "monthly", label: "Monthly × 3", days: [30, 60, 90] },
  { id: "quarterly", label: "Quarterly × 4", days: [90, 180, 270, 360] },
] as const;

export type LadderInput = {
  /** Total principal to lend, in whole settlement-asset units. */
  total: bigint;
  /** Each rung's term in whole days, shortest first. */
  termsDays: number[];
  /** The target rate in basis points. */
  rateBp: bigint;
  basis: RateBasis;
  /** Per-rung rates in basis points; null keeps the target rate. */
  rungRatesBp?: (bigint | null)[];
  weighting?: Weighting;
  /** Total collateral to ask for, in whole ADA, split like the principal. */
  collateralAda?: bigint | null;
  minPrincipal?: bigint;
  /** When the rungs would be accepted, for the illustrative maturity. */
  startMs: number;
};

export type Rung = {
  /** 1-based. */
  index: number;
  termDays: number;
  principal: bigint;
  interest: bigint;
  rateBp: bigint;
  collateralAda: bigint | null;
  /** Maturity if accepted at startMs (terms run from acceptance). */
  maturityMs: number;
  /** What the borrower repays in full. */
  repay: bigint;
};

export type Ladder =
  | {
      ok: true;
      rungs: Rung[];
      totals: {
        principal: bigint;
        interest: bigint;
        repay: bigint;
        collateralAda: bigint | null;
      };
    }
  | { ok: false; error: string };

/**
 * Split `total` by `weights` with the largest-remainder method: each share
 * is floor(total × w ÷ W), and the units left over go one each to the
 * largest remainders, earlier rungs first on ties. The shares sum exactly
 * to the total.
 */
export function splitExact(total: bigint, weights: bigint[]): bigint[] {
  if (total < 0n) throw new RangeError("The total cannot be negative.");
  if (weights.length === 0 || weights.some((w) => w <= 0n))
    throw new RangeError("Every weight must be positive.");
  const sum = weights.reduce((a, b) => a + b, 0n);
  const shares = weights.map((w) => (total * w) / sum);
  let left = total - shares.reduce((a, b) => a + b, 0n);
  const order = weights
    .map((w, i) => ({ i, rem: (total * w) % sum }))
    .sort((a, b) => (a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1));
  for (const { i } of order) {
    if (left === 0n) break;
    shares[i] = (shares[i] as bigint) + 1n;
    left -= 1n;
  }
  return shares;
}

/** Weights for n rungs: even, more on the shorter, or more on the longer. */
export function weightsFor(n: number, weighting: Weighting = "even"): bigint[] {
  return Array.from({ length: n }, (_, i) =>
    weighting === "shorter"
      ? BigInt(n - i)
      : weighting === "longer"
        ? BigInt(i + 1)
        : 1n,
  );
}

/** a × b ÷ c rounded half up (nonnegative integers). */
export function mulDivRound(a: bigint, b: bigint, c: bigint): bigint {
  return (2n * a * b + c) / (2n * c);
}

/**
 * Interest for one rung, rounded to the nearest whole unit (halves up):
 * principal × rate for the term, or principal × annual rate × days ÷ 365.
 */
export function rungInterest(
  principal: bigint,
  rateBp: bigint,
  termDays: number,
  basis: RateBasis,
): bigint {
  return basis === "annual"
    ? mulDivRound(principal, rateBp * BigInt(termDays), BP * 365n)
    : mulDivRound(principal, rateBp, BP);
}

/** Terms from a count, the first term and the spacing, all in days. */
export function spacedTerms(
  count: number,
  firstDays: number,
  spacingDays: number,
): number[] {
  return Array.from({ length: count }, (_, i) => firstDays + i * spacingDays);
}

/**
 * A percentage with at most two decimals ("7", "7.5", "12.25") as basis
 * points; anything else is null.
 */
export function parseRateBp(text: string): bigint | null {
  const m = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  return BigInt(m[1] as string) * 100n + BigInt((m[2] ?? "").padEnd(2, "0"));
}

/** Basis points as a percentage: 750n → "7.5%", 1225n → "12.25%". */
export function formatBp(bp: bigint): string {
  const whole = bp / 100n;
  const frac = (bp % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return `${whole}${frac ? `.${frac}` : ""}%`;
}

/** Propose the ladder, or say plainly why it cannot be built. */
export function planLadder(input: LadderInput): Ladder {
  const n = input.termsDays.length;
  const min = input.minPrincipal ?? MIN_RUNG_PRINCIPAL;
  if (n < MIN_RUNGS || n > MAX_RUNGS)
    return {
      ok: false,
      error: `A ladder has ${MIN_RUNGS} to ${MAX_RUNGS} rungs.`,
    };
  for (const [i, d] of input.termsDays.entries()) {
    if (!Number.isInteger(d) || d < 1 || d > MAX_TERM_DAYS)
      return {
        ok: false,
        error: `Rung ${i + 1}: a term is 1 to ${MAX_TERM_DAYS} whole days.`,
      };
    if (i > 0 && d <= (input.termsDays[i - 1] as number))
      return {
        ok: false,
        error: "Each rung's term must be longer than the one before.",
      };
  }
  if (input.total <= 0n)
    return { ok: false, error: "Enter a total above zero." };
  if (input.total < min * BigInt(n))
    return {
      ok: false,
      error: `A total of ${input.total} cannot give ${n} offers of at least ${min} each.`,
    };
  if (input.rateBp < 0n)
    return { ok: false, error: "A rate cannot be negative." };
  const principals = splitExact(
    input.total,
    weightsFor(n, input.weighting ?? "even"),
  );
  for (const [i, p] of principals.entries()) {
    if (p < min)
      return {
        ok: false,
        error: `Rung ${i + 1} would lend ${p}, below the minimum of ${min}; raise the total or weight it evenly.`,
      };
    if (p > MAX_RUNG_PRINCIPAL)
      return {
        ok: false,
        error: `Rung ${i + 1} would lend more than ${MAX_RUNG_PRINCIPAL.toLocaleString("en-US")}, the most one offer holds.`,
      };
  }
  let collateral: bigint[] | null = null;
  if (input.collateralAda != null) {
    if (input.collateralAda < MIN_RUNG_COLLATERAL_ADA * BigInt(n))
      return {
        ok: false,
        error: `Collateral of ${input.collateralAda} ADA cannot give ${n} offers at least ${MIN_RUNG_COLLATERAL_ADA} ADA each.`,
      };
    // Split in proportion to each rung's principal, exactly.
    collateral = splitExact(input.collateralAda, principals);
    const low = collateral.findIndex((c) => c < MIN_RUNG_COLLATERAL_ADA);
    if (low >= 0)
      return {
        ok: false,
        error: `Rung ${low + 1} would ask under ${MIN_RUNG_COLLATERAL_ADA} ADA of collateral; raise the collateral total.`,
      };
    if (collateral.some((c) => c > MAX_RUNG_COLLATERAL_ADA))
      return {
        ok: false,
        error: `One offer asks at most ${MAX_RUNG_COLLATERAL_ADA.toLocaleString("en-US")} ADA of collateral.`,
      };
  }
  const rungs: Rung[] = [];
  for (const [i, principal] of principals.entries()) {
    const termDays = input.termsDays[i] as number;
    const own = input.rungRatesBp?.[i];
    const rateBp = own ?? input.rateBp;
    if (rateBp < 0n)
      return { ok: false, error: `Rung ${i + 1}: a rate cannot be negative.` };
    const interest = rungInterest(principal, rateBp, termDays, input.basis);
    if (interest > MAX_RUNG_INTEREST)
      return {
        ok: false,
        error: `Rung ${i + 1}: the interest is above what one offer holds.`,
      };
    rungs.push({
      index: i + 1,
      termDays,
      principal,
      interest,
      rateBp,
      collateralAda: collateral ? (collateral[i] as bigint) : null,
      maturityMs: input.startMs + termDays * DAY_MS,
      repay: principal + interest,
    });
  }
  const add = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
  return {
    ok: true,
    rungs,
    totals: {
      principal: add(rungs.map((r) => r.principal)),
      interest: add(rungs.map((r) => r.interest)),
      repay: add(rungs.map((r) => r.repay)),
      collateralAda: collateral ? add(collateral) : null,
    },
  };
}

/**
 * The offer form, prefilled with one rung for review: the same plain
 * parameters the form already reads (principal, interest, collateral,
 * days), marked as a ladder rung.
 */
export function rungHref(rung: Rung, of: number): string {
  const q: [string, string][] = [
    ["principal", rung.principal.toString()],
    ["interest", rung.interest.toString()],
    ["days", String(rung.termDays)],
  ];
  if (rung.collateralAda !== null)
    q.push(["collateral", rung.collateralAda.toString()]);
  q.push(["from", "ladder"], ["rung", `${rung.index}-of-${of}`]);
  return `/app/market/new?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** The part of URLSearchParams read here (this module has no DOM types). */
export type Params = { get(name: string): string | null };

/** "2-of-3" from the form's address, or null. */
export function rungFromParams(
  params: Params,
): { index: number; of: number } | null {
  if (params.get("from") !== "ladder") return null;
  const m = /^(\d)-of-(\d)$/.exec(params.get("rung") ?? "");
  if (!m) return null;
  const index = Number(m[1]);
  const of = Number(m[2]);
  return index >= 1 && index <= of && of <= MAX_RUNGS ? { index, of } : null;
}
