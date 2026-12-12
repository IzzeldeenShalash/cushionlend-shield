/**
 * Milestones in a wallet's own record: the Nth loan repaid, the first loan
 * protected, total reserves committed as a protector crossing 1,000 and
 * 10,000 tokens, and the first lending offer funded. Every milestone is
 * read from the indexed history and, where they were read, the accounting
 * rows (report/accounting.ts); nothing is estimated or invented. Pure: no
 * clock and no browser.
 */
import type { AccountingRow } from "../report/accounting.js";

/** Preprod slot zero in POSIX milliseconds; one slot per second. */
export const SLOT_ZERO_MS = 1_655_683_200_000;
/** Counts of loans repaid that make a milestone. */
export const REPAID_STEPS = [1, 3, 5, 10, 25, 50, 100] as const;
/** Total protected (whole tokens) that makes a milestone when crossed. */
export const PROTECTED_STEPS = [1_000n, 10_000n] as const;

export type MilestoneLoan = {
  loanId: string;
  outcome: string;
  createdSlot: string | null;
  closedSlot: string | null;
};

export type MilestoneHistory = {
  borrower: { loans: MilestoneLoan[] };
  lender: { loans: MilestoneLoan[] };
  protector: { loans: MilestoneLoan[] };
};

export type MilestoneKind =
  | "repaid"
  | "first-protected"
  | "protected-total"
  | "first-funded";

export type Milestone = {
  id: string;
  kind: MilestoneKind;
  /** e.g. "5 loans repaid". */
  title: string;
  /** One sentence on what it is, from the record. */
  detail: string;
  /** Short text for the card's badge, e.g. "5" or "1K". */
  badge: string;
  /** Ledger time it was reached, POSIX ms; null when the index lacks it. */
  atMs: number | null;
  /** The agreement that reached it. */
  loanId: string;
};

const slotMs = (slot: string | null) =>
  slot === null || !/^\d+$/.test(slot)
    ? null
    : SLOT_ZERO_MS + Number(slot) * 1000;

/** Ascending by time; unknown times last, then by loan ID for stability. */
function byTime<T extends { atMs: number | null; loanId: string }>(a: T, b: T) {
  if (a.atMs !== b.atMs) {
    if (a.atMs === null) return 1;
    if (b.atMs === null) return -1;
    return a.atMs - b.atMs;
  }
  return a.loanId < b.loanId ? -1 : a.loanId > b.loanId ? 1 : 0;
}

const grouped = (n: bigint) =>
  n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const compact = (n: bigint) =>
  n % 1_000n === 0n ? `${n / 1_000n}K` : grouped(n);

/**
 * Every milestone the record shows, latest first.
 *
 * `rows` are the wallet's accounting rows when read (null otherwise): with
 * them, "first protected" and "first funded" count only agreements the
 * wallet opened (not positions it bought), and the protected total sums
 * the reserves it committed, in whole `ticker` tokens of `scale` base units.
 */
export function milestones(
  history: MilestoneHistory,
  rows: readonly AccountingRow[] | null,
  ticker: string,
  scale = 1n,
): Milestone[] {
  const out: Milestone[] = [];

  // Loans repaid as borrower, in the order they closed.
  const repaid = history.borrower.loans
    .filter((l) => l.outcome === "repaid")
    .map((l) => ({ loanId: l.loanId, atMs: slotMs(l.closedSlot) }))
    .sort(byTime);
  for (const n of REPAID_STEPS) {
    const l = repaid[n - 1];
    if (!l) break;
    out.push({
      id: `repaid-${n}`,
      kind: "repaid",
      title: n === 1 ? "First loan repaid" : `${n} loans repaid`,
      detail:
        n === 1
          ? "Repaid a loan in full as the borrower, recorded on chain."
          : `${n} loans repaid in full as the borrower, recorded on chain.`,
      badge: String(n),
      atMs: l.atMs,
      loanId: l.loanId,
    });
  }

  const originations = (role: "protector" | "lender") =>
    (rows ?? [])
      .filter((r) => r.role === role && r.event === "origination")
      .sort(byTime);
  const firstOpened = (role: "protector" | "lender") => {
    if (rows) return originations(role)[0] ?? null;
    return (
      history[role].loans
        .map((l) => ({ loanId: l.loanId, atMs: slotMs(l.createdSlot) }))
        .sort(byTime)[0] ?? null
    );
  };

  const protectedFirst = firstOpened("protector");
  if (protectedFirst)
    out.push({
      id: "first-protected",
      kind: "first-protected",
      title: "First loan protected",
      detail: "Committed a reserve that a borrower took into a loan.",
      badge: "1st",
      atMs: protectedFirst.atMs,
      loanId: protectedFirst.loanId,
    });

  // Reserves committed, in the order committed; only stated amounts count.
  if (rows) {
    let total = 0n;
    let next = 0;
    for (const r of originations("protector")) {
      if (r.asset !== ticker || r.amount === null || r.amount >= 0n) continue;
      total += -r.amount;
      while (
        next < PROTECTED_STEPS.length &&
        total >= (PROTECTED_STEPS[next] as bigint) * scale
      ) {
        const step = PROTECTED_STEPS[next] as bigint;
        out.push({
          id: `protected-${step}`,
          kind: "protected-total",
          title: `${grouped(step)} ${ticker} protected`,
          detail: `Reserves committed as a protector passed ${grouped(step)} ${ticker}.`,
          badge: compact(step),
          atMs: r.atMs,
          loanId: r.loanId,
        });
        next++;
      }
    }
  }

  const fundedFirst = firstOpened("lender");
  if (fundedFirst)
    out.push({
      id: "first-funded",
      kind: "first-funded",
      title: "First offer funded",
      detail: "A borrower took one of your lending offers.",
      badge: "1st",
      atMs: fundedFirst.atMs,
      loanId: fundedFirst.loanId,
    });

  // Latest first, unknown times last; at the same time, the one reached
  // later in the record (a bigger step) first.
  return out
    .map((m, i) => ({ m, i }))
    .sort((a, b) => {
      if (a.m.atMs !== b.m.atMs) {
        if (a.m.atMs === null) return 1;
        if (b.m.atMs === null) return -1;
        return b.m.atMs - a.m.atMs;
      }
      return b.i - a.i;
    })
    .map(({ m }) => m);
}

/** "Dec 12, 2026": the UTC date of a milestone. */
export function milestoneDate(atMs: number | null): string {
  if (atMs === null) return "Date not recorded";
  return new Date(atMs).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** The download name and share text of a milestone card. */
export function milestoneShare(m: Milestone, address: string) {
  return {
    file: `cushionlend-milestone-${m.id}-${address.slice(-8) || "record"}.png`,
    text: `CushionLend Shield milestone: ${m.title}. Read from confirmed chain events on Cardano's Preprod testnet.`,
  };
}
