/**
 * The loan coach: when someone asks to borrow an amount, the Shield
 * Assistant puts the cheapest open offers that lend at least that much side
 * by side. Every figure here is exact integer maths on the live offer's own
 * fields; nothing comes from the model. The coach never signs: each choice
 * opens the borrow screen, where the user reviews the transaction and signs
 * in their wallet.
 *
 * Self-contained (no app imports) so the unit tests can run the compiled
 * file directly.
 */

/** The offer fields the comparison reads (a subset of the market's view). */
export type CoachOffer = {
  ref: string;
  principal: string;
  interest: string;
  collateralLovelace: string;
  durationMs: string;
  maxProtection: string;
};

export type CoachPick = {
  ref: string;
  principal: bigint;
  interest: bigint;
  /** Principal plus interest: what repaying in full costs. */
  total: bigint;
  /** Interest as a share of principal ("2.00%"). */
  rate: string;
  durationMs: bigint;
  /** The term in days ("7 days", "2.5 days"), or minutes/hours under a day. */
  term: string;
  /** When the loan would mature if it started at the given time. */
  maturityMs: bigint;
  collateralLovelace: bigint;
  maxProtection: bigint;
  /** Lowest interest for each tUSDM among the picks (ties share it). */
  cheapest: boolean;
};

export const COACH_SIZE = 3;
const DAY_MS = 86_400_000n;

/** Interest as a share of principal, two places, exact rounding half-up. */
export function ratePercent(interest: string, principal: string): string {
  const p = BigInt(principal);
  if (p === 0n) return "–";
  const bps = (BigInt(interest) * 1_000_000n + p / 2n) / p; // 1e-4 %
  const whole = bps / 10_000n;
  const frac = ((bps % 10_000n) / 100n).toString().padStart(2, "0");
  return `${whole}.${frac}%`;
}

/**
 * A term in days to at most two places (rounded half-up, trailing zeros
 * dropped); a term under one day is shown in minutes or hours instead.
 */
export function termText(durationMs: string | bigint): string {
  const ms = BigInt(durationMs);
  if (ms < DAY_MS) {
    const minutes = ms / 60_000n;
    if (minutes < 120n) return `${minutes} min`;
    return `${(ms + 1_800_000n) / 3_600_000n} h`;
  }
  const hundredths = (ms * 100n + DAY_MS / 2n) / DAY_MS;
  const whole = hundredths / 100n;
  const frac = (hundredths % 100n)
    .toString()
    .padStart(2, "0")
    .replace(/0+$/, "");
  const days = frac ? `${whole}.${frac}` : `${whole}`;
  return `${days} ${days === "1" ? "day" : "days"}`;
}

/** Lovelace as ADA, exact: "20", "20.5", "0.000001". */
export function adaText(lovelace: string | bigint): string {
  const l = BigInt(lovelace);
  const whole = (l / 1_000_000n).toLocaleString("en-US");
  const frac = (l % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

/** A ledger time as "YYYY-MM-DD hh:mm UTC". */
export function utcMinute(ms: bigint): string {
  return `${new Date(Number(ms)).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/**
 * The first `size` offers of a list already ranked cheapest first, with the
 * figures a borrower compares. `nowMs` is the ledger time the maturity is
 * counted from (the loan starts when the borrower signs).
 */
export function coachPicks(
  ranked: CoachOffer[],
  nowMs: bigint,
  size = COACH_SIZE,
): CoachPick[] {
  const top = ranked.slice(0, size);
  const first = top[0];
  return top.map((o) => {
    const principal = BigInt(o.principal);
    const interest = BigInt(o.interest);
    const durationMs = BigInt(o.durationMs);
    return {
      ref: o.ref,
      principal,
      interest,
      total: principal + interest,
      rate: ratePercent(o.interest, o.principal),
      durationMs,
      term: termText(durationMs),
      maturityMs: nowMs + durationMs,
      collateralLovelace: BigInt(o.collateralLovelace),
      maxProtection: BigInt(o.maxProtection),
      // interest/principal equal to the first's, compared exactly.
      cheapest:
        first !== undefined &&
        interest * BigInt(first.principal) ===
          BigInt(first.interest) * principal,
    };
  });
}

/** The sentence above the comparison: how many offers qualify. */
export function coachSummary(
  shown: number,
  matched: number,
  amount: string,
  ticker: string,
): string {
  const amt = `${BigInt(amount.split(".")[0] || "0").toLocaleString("en-US")} ${ticker}`;
  if (matched === 0) return `No open offer lends at least ${amt} right now.`;
  if (matched === 1)
    return `Only 1 open offer lends at least ${amt} right now; here it is.`;
  if (matched < COACH_SIZE)
    return `Only ${matched} open offers lend at least ${amt} right now; all are shown.`;
  return `The ${shown} cheapest of ${matched} open offers that lend at least ${amt}, side by side.`;
}
