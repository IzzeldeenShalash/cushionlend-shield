/**
 * The wallet's accounting rows (report/accounting.ts) grouped by UTC month
 * and by kind of flow, for the Portfolio's month-by-month chart.
 *
 * Two views that are never added together:
 * - income: interest earned, premiums received and premiums paid. Only these
 *   rows make income; their sum is the month's net income.
 * - principal: repayments, reserves released and default claims. A lender's
 *   repayment carries the interest the income view already shows as
 *   "interest earned", so no total ever spans both views.
 *
 * Originations and position purchases are capital deployed, not flows back,
 * and stay in the CSV only. Rows with no stated amount are counted per month
 * and kind but never summed. Sums are exact BigInt base units, one asset at a
 * time: amounts of different assets are never mixed.
 *
 * Self-contained (type imports only), so it compiles on its own for tests.
 */
import type { AccountingRow } from "../report/accounting.js";

export type FlowKey =
  | "interest"
  | "premiumIn"
  | "premiumOut"
  | "repaidIn"
  | "repaidOut"
  | "reserveBack"
  | "claimIn"
  | "claimOut";

export type FlowView = "income" | "principal";

/** Each view's kinds, in fixed order (their colour and texture slots). */
export const FLOW_VIEWS: Record<FlowView, readonly FlowKey[]> = {
  income: ["interest", "premiumIn", "premiumOut"],
  principal: ["repaidIn", "repaidOut", "reserveBack", "claimIn", "claimOut"],
};

export const FLOW_KEYS: readonly FlowKey[] = [
  ...FLOW_VIEWS.income,
  ...FLOW_VIEWS.principal,
];

export const FLOW_LABEL: Record<FlowKey, string> = {
  interest: "Interest earned",
  premiumIn: "Premiums received",
  premiumOut: "Premiums paid",
  repaidIn: "Repayments received",
  repaidOut: "Repayments made",
  reserveBack: "Reserves released",
  claimIn: "Claims received",
  claimOut: "Claims paid",
};

/** The kind of flow an accounting row is, or null when it is not charted. */
export function flowOf(
  row: Pick<AccountingRow, "event" | "role">,
): FlowKey | null {
  switch (row.event) {
    case "interest earned":
      return "interest";
    case "premium received":
      return "premiumIn";
    case "premium paid":
      return "premiumOut";
    case "partial repayment":
    case "full repayment":
    case "refinance":
      // A protector's closing row is its own reserve coming back.
      return row.role === "borrower"
        ? "repaidOut"
        : row.role === "lender"
          ? "repaidIn"
          : "reserveBack";
    case "default claim":
      return row.role === "lender" ? "claimIn" : "claimOut";
    default:
      return null;
  }
}

/** "YYYY-MM" of a POSIX millisecond time, in UTC. */
export function monthKey(atMs: number): string {
  const d = new Date(atMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function nextMonth(key: string): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "September 2026", or "Sep" when short. */
export function monthLabel(key: string, short = false): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const name = MONTHS[m - 1] ?? "";
  return short ? name.slice(0, 3) : `${name} ${y}`;
}

export type MonthFlows = {
  /** "YYYY-MM", UTC. */
  month: string;
  /** Signed base units per kind: positive into the wallet, negative out. */
  sums: Record<FlowKey, bigint>;
  /** Rows per kind, stated or not. */
  counts: Record<FlowKey, number>;
  /** Rows per kind whose amount the index does not state (not in sums). */
  unstated: Record<FlowKey, number>;
};

const zeros = <T>(v: T) =>
  Object.fromEntries(FLOW_KEYS.map((k) => [k, v])) as Record<FlowKey, T>;

function empty(month: string): MonthFlows {
  return { month, sums: zeros(0n), counts: zeros(0), unstated: zeros(0) };
}

/** The assets of the charted rows, in order of first appearance. */
export function flowAssets(rows: readonly AccountingRow[]): string[] {
  const out: string[] = [];
  for (const r of rows)
    if (flowOf(r) !== null && !out.includes(r.asset)) out.push(r.asset);
  return out;
}

/** Upper bound on the months between the first and last event. */
const MAX_MONTHS = 1200;

/**
 * One entry per UTC month from the asset's first charted event to its last,
 * oldest first, with months without events at zero. Empty when the asset
 * has no charted rows.
 */
export function monthlyFlows(
  rows: readonly AccountingRow[],
  asset: string,
): MonthFlows[] {
  const byMonth = new Map<string, MonthFlows>();
  for (const r of rows) {
    if (r.asset !== asset) continue;
    const kind = flowOf(r);
    if (kind === null || !Number.isFinite(r.atMs)) continue;
    const key = monthKey(r.atMs);
    const m = byMonth.get(key) ?? empty(key);
    m.counts[kind] += 1;
    if (r.amount === null) m.unstated[kind] += 1;
    else m.sums[kind] += r.amount;
    byMonth.set(key, m);
  }
  if (!byMonth.size) return [];
  const keys = [...byMonth.keys()].sort();
  const last = keys[keys.length - 1] as string;
  const out: MonthFlows[] = [];
  for (
    let key = keys[0] as string;
    out.length < MAX_MONTHS;
    key = nextMonth(key)
  ) {
    out.push(byMonth.get(key) ?? empty(key));
    if (key === last) break;
  }
  return out;
}

/** Interest earned plus premiums received less premiums paid. */
export function netIncome(m: Pick<MonthFlows, "sums">): bigint {
  return m.sums.interest + m.sums.premiumIn + m.sums.premiumOut;
}

/** Each kind summed over the months (a kind with itself only). */
export function flowTotals(months: readonly MonthFlows[]): MonthFlows {
  const t = empty("total");
  for (const m of months)
    for (const k of FLOW_KEYS) {
      t.sums[k] += m.sums[k];
      t.counts[k] += m.counts[k];
      t.unstated[k] += m.unstated[k];
    }
  return t;
}

/** The view's kinds that have at least one row in these months. */
export function presentKinds(
  months: readonly MonthFlows[],
  view: FlowView,
): FlowKey[] {
  const t = flowTotals(months);
  return FLOW_VIEWS[view].filter((k) => t.counts[k] > 0);
}

/** Decimal places of an asset's base units ("ADA" is in lovelace). */
export const placesOf = (asset: string) => (asset === "ADA" ? 6 : 0);

/**
 * Exact signed display text of base units: thousands separated, trailing
 * fraction zeros dropped, "+" or "−" (U+2212) unless zero or unsigned.
 */
export function amountText(
  value: bigint,
  places: number,
  signed = true,
): string {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const scale = 10n ** BigInt(places);
  const whole = (abs / scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac =
    places > 0
      ? (abs % scale).toString().padStart(places, "0").replace(/0+$/, "")
      : "";
  const body = frac ? `${whole}.${frac}` : whole;
  if (!signed || value === 0n) return body;
  return `${neg ? "−" : "+"}${body}`;
}

/** Base units as a plotting number in display units (never for sums). */
export const plotValue = (value: bigint, places: number) =>
  Number(value) / 10 ** places;
