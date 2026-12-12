/**
 * Year summary: the wallet's accounting rows (report/accounting.ts) for one
 * UTC calendar year, per asset, with the loans it took part in by role.
 *
 * Income and principal are kept apart exactly as in the monthly chart
 * (monthly-flows.ts): only interest earned, premiums received and premiums
 * paid make income. Repayments, released reserves and default claims are
 * principal flows; a lender's repayment already holds the interest that
 * income counts, so no figure ever adds the two. Originations and position
 * purchases are capital deployed and are only counted as loans started.
 * Rows with no stated amount are counted, never summed, and assets are never
 * mixed.
 *
 * Imports only the sibling pure modules, so it compiles on its own for tests.
 */
import {
  type AccountingRole,
  type AccountingRow,
  toCsv,
} from "../report/accounting.js";
import { FLOW_KEYS, type FlowKey, flowOf } from "./monthly-flows.js";

/** The UTC calendar year of a POSIX millisecond time. */
export const yearOf = (atMs: number) => new Date(atMs).getUTCFullYear();

/** The rows dated in `year` (UTC), in their original order. */
export function rowsInYear(
  rows: readonly AccountingRow[],
  year: number,
): AccountingRow[] {
  return rows.filter((r) => Number.isFinite(r.atMs) && yearOf(r.atMs) === year);
}

/** Years with at least one row, newest first. */
export function summaryYears(rows: readonly AccountingRow[]): number[] {
  const out = new Set<number>();
  for (const r of rows) if (Number.isFinite(r.atMs)) out.add(yearOf(r.atMs));
  return [...out].sort((a, b) => b - a);
}

/**
 * The years to offer: every year with rows plus `current`, newest first,
 * so a wallet can always pick this year even before it has events in it.
 */
export function yearChoices(
  rows: readonly AccountingRow[],
  current: number,
): number[] {
  return [...new Set([current, ...summaryYears(rows)])].sort((a, b) => b - a);
}

export type AssetYear = {
  asset: string;
  /** Signed base units per kind: positive into the wallet, negative out. */
  sums: Record<FlowKey, bigint>;
  /** Rows per kind, stated or not. */
  counts: Record<FlowKey, number>;
  /** Rows per kind whose amount the index does not state (not in sums). */
  unstated: Record<FlowKey, number>;
  /** Interest earned + premiums received + premiums paid (signed). */
  netIncome: bigint;
};

export type RoleLoans = {
  /** Loans the wallet started in this role this year (funded or bought). */
  started: number;
  /** Loans that closed this year: repaid, refinanced or defaulted. */
  closed: number;
  /** Distinct loans with any event this year in this role. */
  touched: number;
};

export type YearSummary = {
  year: number;
  /** Accounting rows dated in the year, every asset and event. */
  events: number;
  /** One entry per asset with a charted row, in order of first appearance. */
  assets: AssetYear[];
  loans: Record<AccountingRole, RoleLoans>;
};

const zeros = <T>(v: T) =>
  Object.fromEntries(FLOW_KEYS.map((k) => [k, v])) as Record<FlowKey, T>;

const STARTS = new Set(["origination", "position sale"]);
const CLOSES = new Set(["full repayment", "refinance", "default claim"]);

/** The year's figures from the wallet's rows. */
export function yearSummary(
  rows: readonly AccountingRow[],
  year: number,
): YearSummary {
  const inYear = rowsInYear(rows, year);
  const byAsset = new Map<string, AssetYear>();
  const fresh = (): Record<keyof RoleLoans, Set<string>> => ({
    started: new Set(),
    closed: new Set(),
    touched: new Set(),
  });
  const sets: Record<AccountingRole, Record<keyof RoleLoans, Set<string>>> = {
    borrower: fresh(),
    lender: fresh(),
    protector: fresh(),
  };
  for (const r of inYear) {
    const s = sets[r.role];
    s.touched.add(r.loanId);
    if (STARTS.has(r.event)) s.started.add(r.loanId);
    if (CLOSES.has(r.event)) s.closed.add(r.loanId);
    const kind = flowOf(r);
    if (kind === null) continue;
    const a = byAsset.get(r.asset) ?? {
      asset: r.asset,
      sums: zeros(0n),
      counts: zeros(0),
      unstated: zeros(0),
      netIncome: 0n,
    };
    a.counts[kind] += 1;
    if (r.amount === null) a.unstated[kind] += 1;
    else a.sums[kind] += r.amount;
    byAsset.set(r.asset, a);
  }
  const assets = [...byAsset.values()].map((a) => ({
    ...a,
    netIncome: a.sums.interest + a.sums.premiumIn + a.sums.premiumOut,
  }));
  const count = (role: AccountingRole): RoleLoans => ({
    started: sets[role].started.size,
    closed: sets[role].closed.size,
    touched: sets[role].touched.size,
  });
  return {
    year,
    events: inYear.length,
    assets,
    loans: {
      borrower: count("borrower"),
      lender: count("lender"),
      protector: count("protector"),
    },
  };
}

/** The year's rows as the accounting CSV (same header and format). */
export const yearCsv = (rows: readonly AccountingRow[], year: number) =>
  toCsv(rowsInYear(rows, year));

/** "cushionlend-preprod-2026-summary-1a2b3c4d.csv" */
export const yearFileName = (network: string, address: string, year: number) =>
  `cushionlend-${network}-${year}-summary-${address.slice(-8)}.csv`;
