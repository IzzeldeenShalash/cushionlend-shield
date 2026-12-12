/**
 * A listed position read like a bond: what the buyer pays, what the
 * position pays out if the loan is repaid, and what it pays if the borrower
 * defaults. Every amount is an exact integer in the units the agreement
 * records (principal-asset units, lovelace for collateral); shares are basis
 * points. Nothing here is a forecast: the repaid figures assume full
 * repayment by maturity, which is not guaranteed.
 *
 * What a buyer takes over (spec/ECONOMICS.md, MCP.md "Position sale"):
 * - Lender position: every remaining repayment, D in total, on full or
 *   partial repayment. On default the lender receives the remaining
 *   collateral C (ADA) and the remaining reserves of every protector in kind.
 * - Protector slot i: the remaining reserve R[i], returned on full repayment
 *   or released in steps by partial repayments (the steps telescope to R[i]).
 *   On default the whole remaining reserve goes to the lender. The premium
 *   was paid to the original protector at origination and stays there.
 */

export const DAY_MS = 86_400_000n;
/** The simple annualization basis the protocol uses: 365 days, no compounding. */
export const YEAR_MS = 365n * DAY_MS;

export type YieldLoan = {
  remainingDebt: string;
  remainingCollateralLovelace: string;
  maturityMs: string;
  protectors: readonly { remainingReserve: string }[];
};

export type YieldListing = {
  role: "lender" | "protector";
  index: number | null;
  price: string;
};

export type PositionYield = {
  role: "lender" | "protector";
  price: bigint;
  /** What the position pays in total if the loan is repaid by maturity. */
  payoff: bigint;
  /** payoff − price; negative when the asking price is above the payoff. */
  gain: bigint;
  /** gain ÷ price in basis points, rounded down; null at a zero price. */
  gainBps: bigint | null;
  /** Ledger milliseconds to maturity; zero or less once it has passed. */
  leftMs: bigint;
  /** Whole days to maturity, rounded to nearest and at least one; 0 once matured. */
  daysLeft: bigint;
  /** Past maturity: the loan can no longer be repaid, only settled on default. */
  matured: boolean;
  /**
   * Simple annualized return if repaid, in basis points, rounded down:
   * gain ÷ price × 365 days ÷ time left. Null when matured or at a zero price.
   */
  annualBps: bigint | null;
  /** What the buyer receives if the borrower defaults. */
  atDefault: {
    /** Principal-asset units: the reserves for a lender, nothing for a protector. */
    tokens: bigint;
    /** Collateral lovelace: the remaining collateral for a lender, nothing for a protector. */
    lovelace: bigint;
    /** tokens − price: the principal-asset result against the price paid. */
    tokenGain: bigint;
  };
  /** The reserve a protector slot loses on default; zero for a lender. */
  reserveAtRisk: bigint;
};

/** Floor division for a positive divisor (BigInt `/` truncates toward zero). */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n ? q - 1n : q;
}

/**
 * The listing's figures against the agreement it sells, at ledger time
 * `nowMs`. Null when the listing names a protector slot the agreement lacks.
 */
export function positionYield(
  listing: YieldListing,
  loan: YieldLoan,
  nowMs: bigint,
): PositionYield | null {
  const reserves = loan.protectors.map((p) => BigInt(p.remainingReserve));
  const totalReserve = reserves.reduce((a, b) => a + b, 0n);
  let payoff: bigint;
  let atDefault: { tokens: bigint; lovelace: bigint };
  let reserveAtRisk = 0n;
  if (listing.role === "lender") {
    payoff = BigInt(loan.remainingDebt);
    atDefault = {
      tokens: totalReserve,
      lovelace: BigInt(loan.remainingCollateralLovelace),
    };
  } else {
    const slot = listing.index === null ? undefined : reserves[listing.index];
    if (slot === undefined) return null;
    payoff = slot;
    atDefault = { tokens: 0n, lovelace: 0n };
    reserveAtRisk = slot;
  }
  const price = BigInt(listing.price);
  const gain = payoff - price;
  const leftMs = BigInt(loan.maturityMs) - nowMs;
  const matured = leftMs <= 0n;
  let daysLeft = 0n;
  if (!matured) {
    daysLeft = (leftMs + DAY_MS / 2n) / DAY_MS;
    if (daysLeft < 1n) daysLeft = 1n;
  }
  const gainBps = price > 0n ? floorDiv(gain * 10_000n, price) : null;
  const annualBps =
    price > 0n && !matured
      ? floorDiv(gain * 10_000n * YEAR_MS, price * leftMs)
      : null;
  return {
    role: listing.role,
    price,
    payoff,
    gain,
    gainBps,
    leftMs,
    daysLeft,
    matured,
    annualBps,
    atDefault: { ...atDefault, tokenGain: atDefault.tokens - price },
    reserveAtRisk,
  };
}

/** Basis points as a signed percentage with two decimals, e.g. "+5.26%". */
export function bpsText(bps: bigint | null): string {
  if (bps === null) return "—";
  const abs = bps < 0n ? -bps : bps;
  const sign = bps < 0n ? "−" : bps > 0n ? "+" : "";
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}%`;
}

/** A signed whole amount, e.g. "+120" or "−137", grouped for reading. */
export function signedText(n: bigint): string {
  const abs = n < 0n ? -n : n;
  const sign = n < 0n ? "−" : n > 0n ? "+" : "";
  return `${sign}${abs.toLocaleString("en-US")}`;
}

/**
 * Order for "highest first" by a figure that may be missing: larger first,
 * missing last, then by `tie` so the order is total and stable.
 */
export function highestFirst(
  a: bigint | null,
  b: bigint | null,
  tie: number,
): number {
  if (a === b) return tie;
  if (a === null) return 1;
  if (b === null) return -1;
  return a > b ? -1 : 1;
}

/** Highest return if repaid first (return as a share of price). */
export function compareReturn(
  a: PositionYield | null,
  b: PositionYield | null,
  tie = 0,
): number {
  return highestFirst(a?.gainBps ?? null, b?.gainBps ?? null, tie);
}

/** Highest simple annualized return first; matured positions last. */
export function compareAnnualized(
  a: PositionYield | null,
  b: PositionYield | null,
  tie = 0,
): number {
  return highestFirst(a?.annualBps ?? null, b?.annualBps ?? null, tie);
}
