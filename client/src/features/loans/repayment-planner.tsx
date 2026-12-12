import { readAbi } from "@cushionlend/shared/xray";
import { CalendarPlus, CalendarRange } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router";
import {
  accentAction,
  GlassPanel,
  PanelHead,
  quietAction,
  StatusPill,
} from "../../components/screen";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { units, when } from "../market/model";
import type { LoanView } from "./model";
import { dueIn } from "./reminders";
import {
  type Instalment,
  instalmentPath,
  MAX_PAYMENTS,
  MIN_PAYMENTS,
  planRepayments,
  scheduleCalendar,
  scheduleFileName,
} from "./repayment-plan";

const COUNTS = Array.from(
  { length: MAX_PAYMENTS - MIN_PAYMENTS + 1 },
  (_, i) => MIN_PAYMENTS + i,
);

/**
 * C0 and D0 = P0 + I0 from the live datum, the validator's own inputs, or
 * null if it cannot be read.
 */
function originals(loan: LoanView): { c0: bigint; d0: bigint } | null {
  try {
    const { value } = readAbi("datum", loan.datumCbor) as unknown as {
      value: Record<string, unknown>;
    };
    const c0 = value.original_collateral_ada;
    const p0 = value.original_principal;
    const i0 = value.original_interest;
    if (
      typeof c0 !== "bigint" ||
      typeof p0 !== "bigint" ||
      typeof i0 !== "bigint"
    )
      return null;
    return { c0, d0: p0 + i0 };
  } catch {
    return null;
  }
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/calendar;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * "Plan repayments": the borrower's remaining debt split into 2 to 6
 * payments before maturity, by ledger time, with a calendar file and a
 * link that opens the repay screen for each payment. A plan only: every
 * payment is its own reviewed and signed transaction.
 */
export function RepaymentPlanner({
  loan,
  nowMs,
  borrower,
}: {
  loan: LoanView;
  nowMs: bigint | null;
  /** The connected key is the borrower. */
  borrower: boolean;
}) {
  const [count, setCount] = useState(3);
  const name = useId();
  const known = useMemo(() => originals(loan), [loan]);
  if (!borrower || loan.status !== "active") return null;
  const plan =
    nowMs === null
      ? null
      : planRepayments({
          remainingDebt: BigInt(loan.remainingDebt),
          nowMs: Number(nowMs),
          maturityMs: Number(loan.maturityMs),
          payments: count,
          originalDebt: known?.d0 ?? null,
          originalCollateral: known?.c0 ?? null,
        });
  const items = plan?.ok ? plan.instalments : [];
  const last = items[items.length - 1];
  const addToCalendar = () => {
    if (!plan?.ok) return;
    download(
      scheduleFileName(loan.loanId),
      scheduleCalendar({
        loanId: loan.loanId,
        instalments: plan.instalments,
        maturityMs: Number(loan.maturityMs),
        amount: (n) => units(n.toString()),
        origin: window.location.origin,
        stampMs: Number(nowMs ?? Date.now()),
      }),
    );
  };

  return (
    <GlassPanel aria-labelledby="plan-title" data-testid="repayment-plan">
      <PanelHead
        id="plan-title"
        icon={CalendarRange}
        sub="Split the remaining debt into payments before maturity. A plan only: each payment is its own transaction that you review and sign."
      >
        Plan repayments
      </PanelHead>

      <fieldset className="mt-[12px]">
        <legend className="text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
          Number of payments
        </legend>
        <div className="mt-[6px] flex flex-wrap gap-[8px]">
          {COUNTS.map((n) => (
            <label key={n} className="relative">
              <input
                type="radio"
                name={name}
                value={n}
                checked={count === n}
                onChange={() => setCount(n)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  "figures flex h-[40px] min-w-[48px] cursor-pointer items-center justify-center rounded-[12px] px-[14px] text-[15.5px] font-semibold peer-focus-visible:ring-2 peer-focus-visible:ring-[color:var(--tc-c4142f)] peer-focus-visible:ring-offset-2",
                  count === n
                    ? "dash-accent text-white"
                    : "dash-tile text-[color:var(--tc-1e0a10)]",
                )}
              >
                {n}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {plan === null ? (
        <p className="mt-[12px] text-[14.5px] text-[color:var(--tc-5a464e)]">
          Waiting for ledger time.
        </p>
      ) : !plan.ok ? (
        <p
          role="status"
          data-testid="plan-problem"
          className="mt-[12px] rounded-[12px] bg-[color:var(--tc-fde8ec)] px-[12px] py-[8px] text-[14.5px] text-[color:var(--tc-8a0f2a)]"
        >
          {plan.reason}
        </p>
      ) : (
        <>
          <ol
            aria-label="Proposed payments"
            className="figures mt-[12px] flex flex-col gap-[10px]"
          >
            {items.map((i) => (
              <Row key={i.index} loanId={loan.loanId} i={i} of={items.length} />
            ))}
          </ol>
          <p
            data-testid="plan-total"
            className="mt-[10px] text-[14.5px] text-[color:var(--tc-2a0d14)]"
          >
            {items.length} payments totalling{" "}
            <strong>{units(loan.remainingDebt)}</strong>, the whole remaining
            debt. The last is due {dueIn(plan.leadMs)} before maturity (
            {when(loan.maturityMs)}).
          </p>
          <div className="mt-[12px] flex flex-wrap items-center gap-x-[14px] gap-y-[6px]">
            <button
              type="button"
              onClick={addToCalendar}
              aria-describedby="plan-calendar-note"
              className={cn(quietAction, "h-[40px]")}
            >
              <CalendarPlus
                aria-hidden="true"
                strokeWidth={2}
                className="size-[19px] text-[color:var(--tc-c4142f)]"
              />
              Add schedule to calendar
            </button>
            <span
              id="plan-calendar-note"
              className="text-[13.5px] text-[color:var(--tc-5a464e)]"
            >
              An .ics file with one event per payment, each with an alert a day
              before.
            </span>
          </div>
          {last ? (
            <ul className="mt-[12px] flex list-disc flex-col gap-[3px] pl-[18px] text-[13.5px] leading-[18px] text-[color:var(--tc-5a464e)]">
              <li>
                Payments 1 to {items.length - 1} are partial repayments: each at
                least 1 unit and below the debt then outstanding.
              </li>
              <li>
                The last pays what remains in full; a partial payment cannot
                close an agreement.
              </li>
              <li>
                Every repayment must be confirmed before maturity by ledger
                time. Collateral is released in proportion, by the validator's
                formula; premiums are not refunded.
              </li>
            </ul>
          ) : null}
        </>
      )}
    </GlassPanel>
  );
}

function Row({ loanId, i, of }: { loanId: string; i: Instalment; of: number }) {
  return (
    <li
      data-instalment={i.index}
      data-kind={i.kind}
      className="dash-tile grid gap-x-[16px] gap-y-[8px] rounded-[14px] px-[14px] py-[12px] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
    >
      <div className="flex min-w-0 flex-col gap-[6px]">
        <p className="flex flex-wrap items-center gap-[8px] text-[15px] font-bold text-[color:var(--tc-2a0d14)]">
          Payment {i.index} of {of}
          <StatusPill
            tone={i.kind === "full" ? "green" : "rose"}
            className="normal-case"
          >
            {i.kind === "full" ? "Final, in full" : "Partial"}
          </StatusPill>
        </p>
        <dl className="grid grid-cols-2 gap-x-[16px] gap-y-[4px] text-[14px] sm:grid-cols-4">
          <div>
            <dt className="text-[12.5px] text-[color:var(--tc-5a464e)]">Due</dt>
            <dd
              className="font-semibold text-[color:var(--tc-2a0d14)]"
              data-field="due"
            >
              {when(String(i.dueMs))}
            </dd>
          </div>
          <div>
            <dt className="text-[12.5px] text-[color:var(--tc-5a464e)]">Pay</dt>
            <dd
              className="font-semibold text-[color:var(--tc-2a0d14)]"
              data-field="amount"
            >
              {units(i.amount.toString())}
            </dd>
          </div>
          <div>
            <dt className="text-[12.5px] text-[color:var(--tc-5a464e)]">
              Debt after
            </dt>
            <dd
              className="font-semibold text-[color:var(--tc-2a0d14)]"
              data-field="debt-after"
            >
              {units(i.debtAfter.toString())}
            </dd>
          </div>
          {i.collateralAfter !== null ? (
            <div>
              <dt className="text-[12.5px] text-[color:var(--tc-5a464e)]">
                Collateral after
              </dt>
              <dd
                className="font-semibold text-[color:var(--tc-2a0d14)]"
                data-field="collateral-after"
              >
                {ada(i.collateralAfter.toString())}
              </dd>
            </div>
          ) : null}
        </dl>
      </div>
      <Link
        to={instalmentPath(loanId, i)}
        className={cn(
          i.index === 1 ? accentAction : quietAction,
          "h-[40px] max-sm:w-full",
        )}
      >
        Pay this instalment
        <span className="sr-only">
          {" "}
          {i.index} of {of}
        </span>
      </Link>
    </li>
  );
}
