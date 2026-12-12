import { AlarmClock, CalendarPlus } from "lucide-react";
import { Link } from "react-router";
import { accentAction, quietAction } from "../../components/screen";
import { cn } from "../../lib/cn";
import { units } from "../market/model";
import type { LoanView } from "./model";
import {
  dueIn,
  dueSoon,
  maturityCalendar,
  reminderFileName,
} from "./reminders";

/** Save the agreement's maturity reminder as an .ics file. */
function downloadReminder(loan: LoanView, nowMs: bigint | null) {
  const origin = window.location.origin;
  const text = maturityCalendar({
    loanId: loan.loanId,
    maturityMs: loan.maturityMs,
    amountDue: units(loan.remainingDebt),
    repayUrl: `${origin}/app/loans/${loan.loanId}/repay`,
    stampMs: nowMs ?? Date.now(),
  });
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/calendar;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = reminderFileName(loan.loanId);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Reminders for an active agreement before maturity: a countdown in its
 * last week, by ledger time, and an "Add to calendar" file with alerts
 * 7 days, 1 day and 1 hour before. Nothing is sent anywhere.
 */
export function MaturityReminder({
  loan,
  nowMs,
  borrower,
}: {
  loan: LoanView;
  nowMs: bigint | null;
  /** The connected key is the borrower. */
  borrower: boolean;
}) {
  if (loan.status !== "active") return null;
  const matured = nowMs !== null && nowMs >= BigInt(loan.maturityMs);
  if (matured) return null;
  const soon = dueSoon(loan.status, loan.maturityMs, nowMs);
  const left = nowMs === null ? 0 : Number(BigInt(loan.maturityMs) - nowMs);
  return (
    <div className="flex flex-col gap-[10px]" data-testid="maturity-reminder">
      {soon ? (
        <section
          aria-label="Repayment reminder"
          data-testid="due-banner"
          className="flex flex-wrap items-center gap-x-[14px] gap-y-[8px] rounded-[16px] border border-[color:var(--tc-f5a8bb)] bg-[linear-gradient(180deg,var(--tc-ffe7ed),var(--tc-ffd3de))] px-[16px] py-[12px] text-[color:var(--tc-2a0d14)] shadow-[0_0_20px_color-mix(in_oklab,var(--tc-f03c6e)_22%,transparent)]"
        >
          <AlarmClock
            aria-hidden="true"
            strokeWidth={2}
            className="size-[26px] shrink-0 text-[color:var(--tc-b3123a)]"
          />
          <p className="min-w-0 flex-1 text-[16px] leading-[22px]">
            <strong className="font-bold" data-testid="due-in">
              Due in {dueIn(left)}
            </strong>
            {borrower
              ? " — repay to keep your collateral."
              : " — the borrower may repay until maturity; after it, only the lender's claim on the collateral is valid."}
          </p>
          {borrower ? (
            <Link
              to={`/app/loans/${loan.loanId}/repay`}
              className={cn(accentAction, "h-[40px] max-sm:w-full")}
            >
              Repay now
            </Link>
          ) : null}
        </section>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px]">
        <button
          type="button"
          onClick={() => downloadReminder(loan, nowMs)}
          aria-describedby="calendar-note"
          className={cn(quietAction, "h-[40px]")}
        >
          <CalendarPlus
            aria-hidden="true"
            strokeWidth={2}
            className="size-[19px] text-[color:var(--tc-c4142f)]"
          />
          Add to calendar
        </button>
        <span
          id="calendar-note"
          className="text-[13.5px] text-[color:var(--tc-5a464e)]"
        >
          An .ics file with alerts 7 days, 1 day and 1 hour before maturity.
        </span>
      </div>
    </div>
  );
}
