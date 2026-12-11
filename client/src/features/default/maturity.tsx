import type { LoanView } from "../loans/model";
import { when } from "../market/model";

/**
 * Where an agreement stands against its deadline, by ledger time. Before
 * maturity only the borrower may settle; from maturity on only the lender's
 * claim is valid, and the validator enforces both.
 */
export function maturityState(loan: LoanView, nowMs: bigint | null) {
  if (loan.status !== "active") return "closed" as const;
  if (nowMs === null) return "unknown" as const;
  return nowMs >= BigInt(loan.maturityMs)
    ? ("claimable" as const)
    : ("running" as const);
}

export function MaturityStatus({
  loan,
  nowMs,
}: {
  loan: LoanView;
  nowMs: bigint | null;
}) {
  const state = maturityState(loan, nowMs);
  const left = nowMs === null ? 0n : BigInt(loan.maturityMs) - nowMs;
  const text =
    state === "closed"
      ? "Settled: this agreement is closed."
      : state === "unknown"
        ? "Reading ledger time…"
        : state === "claimable"
          ? `Matured at ${when(loan.maturityMs)}. The lender may claim the collateral and remaining reserves.`
          : `Matures ${when(loan.maturityMs)} (about ${countdown(left)} of ledger time left). The borrower may repay until then.`;
  return (
    <p
      data-testid="maturity-status"
      data-state={state}
      className={`rounded-lg px-3 py-2 text-sm ${state === "claimable" ? "bg-warning-soft text-warning" : "bg-canvas"}`}
    >
      {text}
    </p>
  );
}

function countdown(ms: bigint): string {
  const minutes = Number(ms / 60_000n);
  if (minutes < 1) return "under a minute";
  if (minutes < 120) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} days`;
}
