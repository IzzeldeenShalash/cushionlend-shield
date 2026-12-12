/**
 * In-app notifications (MCP F22): confirmed transitions of the agreements
 * the user is party to or watches, and maturity reminders by ledger time.
 * Everything is derived from the index; only read/dismiss marks, the watch
 * list, preferences and the user's own price alerts (kind "alert", raised
 * in the app at a price the user assumed) are stored locally. Nothing is
 * sent by email; phone push, where the user turns it on, is sent by the
 * server from the same indexed events (server/src/push/messages.ts).
 * Delivery is not guaranteed.
 */
export type Role = "borrower" | "lender" | "protector" | "watching";

export type ActivityLoan = {
  loanId: string;
  role: Role;
  status: "active" | "closed";
  maturityMs: string;
  transitions: {
    eventId: string;
    action: string;
    txHash: string;
    blockHeight: number;
    slot: string;
    newVersion: string | null;
    detail: string | null;
  }[];
};

export type Notification = {
  id: string;
  /**
   * "offer": a new open offer matched one of the wallet's offer watches.
   * "alert": a collateral health alert the wallet set on an agreement.
   * "reserve": a repayment returned (part of) the wallet's protector reserve.
   * "request": a new loan request matched one of the wallet's request alerts
   * (loanId then holds the request ID).
   */
  kind: "confirmed" | "maturity" | "offer" | "alert" | "reserve" | "request";
  loanId: string;
  role: Role;
  title: string;
  body: string;
  txHash: string | null;
  blockHeight: number | null;
  /** Ledger time in ms, for ordering; null when unknown. */
  atMs: number | null;
  rolledBack: boolean;
  /** Base units the step paid this wallet, where the index states it. */
  amount?: string | null;
  /** Where the notification leads, when not the agreement page. */
  href?: string;
};

const SLOT_ZERO_MS = 1_655_683_200_000;
const HOUR = 3_600_000;

const TITLES: Record<string, string> = {
  PartialTag: "Partial repayment confirmed",
  RepayTag: "Repaid in full",
  DefaultTag: "Collateral and reserves claimed after maturity",
  RefinanceTag: "Refinanced into a new agreement",
  AssignLenderTag: "Lender position assigned",
};

function title(action: string, detail: string | null) {
  if (detail && TITLES[detail]) return TITLES[detail] as string;
  if (detail?.startsWith("Assign")) return "Position assigned";
  if (action === "agreement-created") return "Agreement opened";
  if (action === "agreement-closed") return "Agreement closed";
  if (action === "agreement-updated") return "Agreement updated";
  return "Confirmed transaction";
}

/**
 * Maturity reminders at 24 hours, 1 hour and at maturity, by ledger time.
 * Only the most urgent reached threshold is kept per agreement, so a
 * reminder is never repeated for the same step.
 */
function reminder(loan: ActivityLoan, nowMs: number): Notification | null {
  if (loan.status !== "active") return null;
  const maturity = Number(loan.maturityMs);
  const left = maturity - nowMs;
  const step =
    left <= 0
      ? "matured"
      : left <= HOUR
        ? "1h"
        : left <= 24 * HOUR
          ? "24h"
          : null;
  if (!step) return null;
  const lender = loan.role === "lender";
  const body =
    step === "matured"
      ? lender
        ? "The agreement has matured unpaid. You can claim the collateral and reserves."
        : "The agreement has matured. Repayment is closed; the lender may claim."
      : `The agreement matures within ${step === "1h" ? "1 hour" : "24 hours"}${
          loan.role === "borrower"
            ? ". Repay before maturity to keep your collateral."
            : "."
        }`;
  return {
    id: `maturity:${loan.loanId}:${step}`,
    kind: "maturity",
    loanId: loan.loanId,
    role: loan.role,
    title: step === "matured" ? "Matured" : "Maturity reminder",
    body,
    txHash: null,
    blockHeight: null,
    atMs: step === "matured" ? maturity : nowMs,
    rolledBack: false,
  };
}

/**
 * Notifications from the agreements' confirmed transitions and reminders.
 * Deduplicated by transaction and action, so the same confirmation seen in
 * the index and on the live stream (or again after it re-confirms in
 * another block) appears once. Transitions above a rollback point are
 * flagged until the index shows where they landed.
 */
export function buildNotifications(
  loans: ActivityLoan[],
  nowMs: number | null,
  rollback: { toHeight: number } | null,
  live: ActivityLoan["transitions"][number][] = [],
  liveLoan: Record<string, string> = {},
  reminders = true,
): Notification[] {
  const byKey = new Map<string, Notification>();
  const roles = new Map(loans.map((l) => [l.loanId, l.role]));
  const add = (loanId: string, t: ActivityLoan["transitions"][number]) => {
    const role = roles.get(loanId);
    if (!role) return;
    const n: Notification = {
      id: `tx:${t.txHash}:${t.action}`,
      kind: "confirmed",
      loanId,
      role,
      title: title(t.action, t.detail),
      body: `${t.newVersion !== null ? `Version ${t.newVersion}. ` : ""}Confirmed in block ${t.blockHeight.toLocaleString("en-US")}.`,
      txHash: t.txHash,
      blockHeight: t.blockHeight,
      atMs: SLOT_ZERO_MS + Number(t.slot) * 1000,
      rolledBack: rollback !== null && t.blockHeight > rollback.toHeight,
    };
    const prior = byKey.get(n.id);
    // Keep the newest placement of the same transaction.
    if (!prior || (n.blockHeight ?? 0) >= (prior.blockHeight ?? 0))
      byKey.set(n.id, n);
  };
  for (const l of loans) for (const t of l.transitions) add(l.loanId, t);
  for (const t of live) {
    const loanId = liveLoan[t.eventId];
    if (loanId) add(loanId, t);
  }
  const out = [...byKey.values()];
  if (reminders && nowMs !== null)
    for (const l of loans) {
      const r = reminder(l, nowMs);
      if (r) out.push(r);
    }
  return out.sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0));
}
