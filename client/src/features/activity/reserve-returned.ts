import type { Notification } from "./notifications.js";

/**
 * Protector alerts (spec/ECONOMICS.md, Settlement): a reserve comes back to
 * its protector when the borrower repays. A full repayment returns each
 * remaining reserve; a partial payment x releases Rᵢ − R′ᵢ with
 * R′ᵢ = floor(R0ᵢ × D′ ÷ D0), and omits a zero release. Amounts come from
 * the index only: the agreement's recorded reserves and debt changes, and
 * the reserve payouts the validator tagged in the same transaction. When
 * those disagree, or a figure is missing, the alert names no amount.
 */

/** Where a protector commits the returned reserve again. */
export const PROTECTION_MARKET = "/app/protection";

const SLOT_ZERO_MS = 1_655_683_200_000;

/** An indexed agreement the wallet protects, with its transitions. */
export type ProtectedLoan = {
  loanId: string;
  status: "active" | "closed";
  originalPrincipal: string;
  originalInterest: string;
  protectors: {
    protector: string;
    originalReserve: string;
    remainingReserve: string;
  }[];
  transitions: {
    eventId: string;
    action: string;
    txHash: string;
    blockHeight: number;
    slot: string;
    flows?: Record<string, string>;
  }[];
};

const INT = /^-?(0|[1-9]\d{0,39})$/;
const int = (v: string | undefined): bigint | null =>
  v !== undefined && INT.test(v) ? BigInt(v) : null;

export const shortId = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-6)}`;

const grouped = (n: bigint) => n.toLocaleString("en-US");

/** The alert's sentence, with the amount when the index establishes it. */
export function reserveSentence(
  loanId: string,
  amount: bigint | null,
  partial: boolean,
  ticker = "tUSDM",
): string {
  const loan = shortId(loanId);
  if (partial)
    return amount === null
      ? `Part of your reserve on loan ${loan} was returned: the borrower repaid part of the loan.`
      : `${grouped(amount)} ${ticker} of your reserve on loan ${loan} was returned: the borrower repaid part of the loan.`;
  return amount === null
    ? `Your reserve on loan ${loan} was returned: the borrower repaid.`
    : `Your reserve of ${grouped(amount)} ${ticker} on loan ${loan} was returned: the borrower repaid.`;
}

/**
 * One alert per repayment event that returned reserve to `key`, newest
 * first. The ID is the transaction and agreement, so the same event read
 * again (another poll, another page) is one alert.
 */
export function reserveReturned(
  key: string,
  loans: ProtectedLoan[],
  rollback: { toHeight: number } | null = null,
  ticker = "tUSDM",
): Notification[] {
  const byId = new Map<string, Notification>();
  for (const loan of loans) {
    const mine = loan.protectors
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.protector === key);
    if (mine.length === 0) continue;
    const p0 = int(loan.originalPrincipal);
    const i0 = int(loan.originalInterest);
    const d0 = p0 !== null && i0 !== null ? p0 + i0 : null;
    const r0 = loan.protectors.map((p) => int(p.originalReserve));
    const steps = [...loan.transitions].sort(
      (a, b) => a.blockHeight - b.blockHeight,
    );
    // Remaining debt before each step, from D0 and each step's indexed
    // debt change; null once a change is missing.
    let debt: bigint | null = d0 !== null && d0 > 0n ? d0 : null;
    for (const t of steps) {
      const flows = t.flows ?? {};
      const tagged = int(flows["tokens:Reserve"]);
      let amount: bigint | null = null;
      let partial = false;
      if (t.action === "agreement-updated") {
        const delta = int(flows.debtDelta);
        const before = debt;
        if (flows.updateAction !== "PartialTag") {
          // Assignments move rights, never debt.
          if (delta !== null && delta !== 0n) debt = null;
          continue;
        }
        const after = before !== null && delta !== null ? before + delta : null;
        debt = after;
        partial = true;
        const known = r0.every((r): r is bigint => r !== null);
        if (before !== null && after !== null && d0 !== null && known) {
          const release = (r0 as bigint[]).map(
            (r) => (r * before) / d0 - (r * after) / d0,
          );
          const own = mine.reduce((sum, { i }) => sum + (release[i] ?? 0n), 0n);
          const total = release.reduce((sum, x) => sum + x, 0n);
          // Nothing released to this wallet: no payout, so no alert.
          if (own <= 0n) continue;
          // The validator's tagged reserve payouts must agree.
          amount = tagged === null || tagged === total ? own : null;
        } else if (loan.protectors.length === 1) {
          // The sole protector: the tagged reserve payout is its own.
          amount = tagged;
        }
        // A partial payment may release nothing (floor rounding), so it is
        // announced only with an established, positive amount.
        if (amount === null || amount <= 0n) continue;
      } else if (
        t.action === "agreement-closed" &&
        flows.closeAction === "RepayTag"
      ) {
        // The closed agreement keeps its last recorded reserves: each was
        // paid back in full by this repayment.
        const own = mine.reduce(
          (sum, { p }) => sum + (int(p.remainingReserve) ?? 0n),
          0n,
        );
        const total = loan.protectors.reduce(
          (sum, p) => sum + (int(p.remainingReserve) ?? 0n),
          0n,
        );
        if (own === 0n) continue;
        amount = tagged === null || tagged === total ? own : null;
      } else continue;
      const id = `reserve:${t.txHash}:${loan.loanId}`;
      const n: Notification = {
        id,
        kind: "reserve",
        loanId: loan.loanId,
        role: "protector",
        title: partial ? "Reserve partly returned" : "Reserve returned",
        body: reserveSentence(loan.loanId, amount, partial, ticker),
        txHash: t.txHash,
        blockHeight: t.blockHeight,
        atMs: SLOT_ZERO_MS + Number(t.slot) * 1000,
        rolledBack: rollback !== null && t.blockHeight > rollback.toHeight,
        amount: amount === null ? null : amount.toString(),
        href: PROTECTION_MARKET,
      };
      const prior = byId.get(id);
      if (!prior || (n.blockHeight ?? 0) >= (prior.blockHeight ?? 0))
        byId.set(id, n);
    }
  }
  return [...byId.values()].sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0));
}

/** Two notification lists as one, newest first, each ID once. */
export function mergeNotifications(
  a: Notification[],
  b: Notification[],
): Notification[] {
  const seen = new Set(a.map((n) => n.id));
  return [...a, ...b.filter((n) => !seen.has(n.id))].sort(
    (x, y) => (y.atMs ?? 0) - (x.atMs ?? 0),
  );
}
