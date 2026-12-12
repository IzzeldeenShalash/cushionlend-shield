/**
 * Collateral health of an agreement at a price the user assumes, in exact
 * integers. The protocol has no price feed and no price-triggered
 * liquidation: a price move changes nothing on chain. If the debt is not
 * repaid by maturity, from maturity on the lender may claim the remaining
 * collateral and the protectors' remaining reserves in kind; the borrower
 * owes nothing more and gets nothing back (spec/ECONOMICS.md, Default).
 *
 * Prices are tUSDM per ADA. With C lovelace of collateral, D base units of
 * remaining debt and R base units of remaining reserves, in an asset of `d`
 * decimals:
 *
 *   borrower break-even = D × 10^6 ÷ (C × 10^d)
 *   lender break-even   = max(0, D − R) × 10^6 ÷ (C × 10^d)
 *   coverage at price p = (C ÷ 10^6 × p + R ÷ 10^d) ÷ (D ÷ 10^d)
 *
 * with R = 0 for the borrower's view. Below the break-even the collateral
 * (and, for the lender, the reserves) is worth less than the debt.
 */
import type { Notification } from "../activity/notifications.js";

/** An exact nonnegative rational; `den` is positive. */
export type Fraction = { num: bigint; den: bigint };

export type View = "borrower" | "lender";

export type HealthInput = {
  /** Remaining debt, in base units. */
  debt: bigint;
  collateralLovelace: bigint;
  /** Remaining protector reserves, in base units. */
  reserve: bigint;
  /** Decimals of the settlement asset (tUSDM here: 0). */
  decimals?: number;
};

export type HealthState = "healthy" | "thin" | "below" | "settled";

/** Coverage under this, but at or above 1, is thin: a 25% cushion. */
export const THIN_COVERAGE: Fraction = { num: 5n, den: 4n };

const LOVELACE = 1_000_000n;
const PRICE = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,12})?$/;

const pow10 = (n: number) => 10n ** BigInt(n);
const scale = (input: HealthInput) => pow10(input.decimals ?? 0);

/** A plain decimal price ("12", "0.85") as an exact fraction, else null. */
export function parsePrice(text: string): Fraction | null {
  const t = text.trim();
  if (!PRICE.test(t)) return null;
  const [whole = "0", frac = ""] = t.split(".");
  const den = pow10(frac.length);
  return { num: BigInt(whole) * den + BigInt(frac || "0"), den };
}

/** a < b, a = b or a > b, exactly. */
export function compare(a: Fraction, b: Fraction): -1 | 0 | 1 {
  const l = a.num * b.den;
  const r = b.num * a.den;
  return l < r ? -1 : l > r ? 1 : 0;
}

/**
 * The price below which the view's claim no longer covers the debt; zero
 * when it is always covered, null when no price can cover it (no
 * collateral).
 */
export function breakEven(input: HealthInput, view: View): Fraction | null {
  const uncovered =
    view === "lender"
      ? input.debt > input.reserve
        ? input.debt - input.reserve
        : 0n
      : input.debt;
  if (uncovered === 0n) return { num: 0n, den: 1n };
  if (input.collateralLovelace === 0n) return null;
  return {
    num: uncovered * LOVELACE,
    den: input.collateralLovelace * scale(input),
  };
}

/** Claim value over debt at `price`; null without debt. */
export function coverage(
  input: HealthInput,
  view: View,
  price: Fraction,
): Fraction | null {
  if (input.debt === 0n) return null;
  const s = scale(input);
  const reserve = view === "lender" ? input.reserve : 0n;
  return {
    num:
      input.collateralLovelace * price.num * s + reserve * LOVELACE * price.den,
    den: input.debt * LOVELACE * price.den,
  };
}

export function healthState(
  input: HealthInput,
  view: View,
  price: Fraction,
): HealthState {
  const c = coverage(input, view, price);
  if (!c) return "settled";
  if (compare(c, { num: 1n, den: 1n }) < 0) return "below";
  if (compare(c, THIN_COVERAGE) < 0) return "thin";
  return "healthy";
}

/**
 * A fraction as a decimal with at most `places` places, trailing zeros
 * dropped; rounded up or down as asked, never to nearest.
 */
export function decimalText(
  f: Fraction,
  places: number,
  round: "up" | "down",
): string {
  const s = pow10(places);
  const scaled = f.num * s;
  let q = scaled / f.den;
  if (round === "up" && q * f.den < scaled) q += 1n;
  const whole = (q / s).toLocaleString("en-US");
  if (places === 0) return whole;
  const frac = (q % s).toString().padStart(places, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

/** A break-even for display: rounded up, so the shown price is never below it. */
export const priceText = (f: Fraction) => decimalText(f, 4, "up");

/** A coverage ratio as a percentage, rounded down to one place. */
export const percentText = (f: Fraction) =>
  `${decimalText({ num: f.num * 100n, den: f.den }, 1, "down")}%`;

export type AlertReason = "threshold" | "break-even";

/**
 * Why the user should be alerted at this reference price: it is at or
 * below their saved alert price, or below the break-even.
 */
export function alertReasons(
  input: HealthInput,
  view: View,
  reference: Fraction,
  threshold: Fraction | null,
): AlertReason[] {
  const out: AlertReason[] = [];
  if (threshold && compare(reference, threshold) <= 0) out.push("threshold");
  if (healthState(input, view, reference) === "below") out.push("break-even");
  return out;
}

/**
 * The in-app notification for an alert. The ID carries the prices, so the
 * same alert is raised once and a new assumption raises a new one.
 */
export function healthNotification(a: {
  loanId: string;
  role: View;
  reference: string;
  threshold: string | null;
  breakEven: Fraction | null;
  reasons: AlertReason[];
  atMs: number;
}): Notification {
  const why: string[] = [];
  if (a.reasons.includes("break-even"))
    why.push(
      a.breakEven
        ? `below the break-even of ${priceText(a.breakEven)} tUSDM per ADA, where the ${a.role === "lender" ? "collateral and reserves stop" : "collateral stops"} covering the remaining debt`
        : "where no collateral covers the remaining debt",
    );
  if (a.reasons.includes("threshold") && a.threshold !== null)
    why.push(`at or below your alert price of ${a.threshold} tUSDM per ADA`);
  return {
    id: `alert:${a.loanId}:${a.role}:${a.reasons.join("+")}:${a.reference}:${a.threshold ?? "-"}`,
    kind: "alert",
    loanId: a.loanId,
    role: a.role,
    title: "Collateral health alert",
    body: `At your assumed price of ${a.reference} tUSDM per ADA (an assumption, not a price feed), this agreement is ${why.join(" and ")}.`,
    txHash: null,
    blockHeight: null,
    atMs: a.atMs,
    rolledBack: false,
  };
}

/* Saved alert prices, one per agreement, as stored in this browser. */
export type AlertPrices = Record<string, string>;
const HEX64 = /^[a-f0-9]{64}$/;
const MAX_SAVED = 50;

/** Stored text → valid alert prices; anything malformed is dropped. */
export function readAlertPrices(raw: string | null): AlertPrices {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
    const out: AlertPrices = {};
    for (const [k, p] of Object.entries(v))
      if (HEX64.test(k) && typeof p === "string" && parsePrice(p))
        out[k] = p.trim();
    return out;
  } catch {
    return {};
  }
}

/** Set or clear one agreement's alert price; keeps the newest entries. */
export function withAlertPrice(
  prices: AlertPrices,
  loanId: string,
  price: string | null,
): AlertPrices {
  const { [loanId]: _drop, ...rest } = prices;
  const next = price === null ? rest : { ...rest, [loanId]: price.trim() };
  const keys = Object.keys(next);
  return keys.length > MAX_SAVED
    ? Object.fromEntries(
        keys.slice(-MAX_SAVED).map((k) => [k, next[k] as string]),
      )
    : next;
}
