import { CalendarPlus, ScanSearch } from "lucide-react";
import { Link } from "react-router";
import {
  accentAction,
  Facts,
  GlassPanel,
  PanelHead,
} from "../../components/screen";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { duration, units, useOffers, when } from "../market/model";
import { WINDOW_MS } from "../repayment/model";
import {
  bestExtension,
  EXPIRY_MARGIN_MS,
  type ExtendQuote,
  perDayText,
  reviewLink,
} from "./extend";
import type { LoanView } from "./model";

const tokens = (n: bigint) => units(n.toString());
const day = (ms: bigint) => when(ms.toString()).slice(0, 10);

function collateralLine(q: ExtendQuote): string {
  if (q.collateralChange === 0n) return "Unchanged";
  return q.collateralChange > 0n
    ? `${ada(q.collateralChange.toString())} more to lock`
    : `${ada((-q.collateralChange).toString())} released to you`;
}

/**
 * "Extend your loan" on the borrower's own active agreement: the open offer
 * the refinance flow accepts with the lowest extra cost per extra day, what
 * it gives (time, cash, collateral) and what it costs (see extend.ts).
 * Shown only when such an offer exists.
 */
export function ExtendLoan({
  loan,
  nowMs,
  me,
}: {
  loan: LoanView;
  nowMs: bigint | null;
  me: string | null;
}) {
  const offers = useOffers({ lane: "native" });
  if (loan.status !== "active" || nowMs === null || !offers.data) return null;
  const result = bestExtension(
    loan,
    offers.data.pages.flatMap((p) => p.items),
    me,
    nowMs,
    { windowMs: WINDOW_MS, expiryMarginMs: EXPIRY_MARGIN_MS },
  );
  if (result.kind !== "candidate") return null;
  const q = result.best;
  const premiums = q.needsProtection
    ? ` plus up to ${tokens(q.premiumCap)} of premiums (the offer requires protection)`
    : "";

  return (
    <GlassPanel
      aria-labelledby="extend-title"
      data-testid="extend-loan"
      data-offer={q.ref}
    >
      <PanelHead
        id="extend-title"
        icon={CalendarPlus}
        sub={`Of ${result.eligible} compatible ${result.eligible === 1 ? "offer" : "offers"} that move your maturity later, the lowest extra cost per extra day. Before network fees.`}
      >
        Extend your loan
      </PanelHead>
      <p
        className="mt-[8px] text-[14.5px] text-[color:var(--tc-2a0d14)]"
        data-testid="extend-summary"
      >
        {duration(q.extraTimeMs.toString())} more time for {tokens(q.extraCost)}{" "}
        ({perDayText(q)} tUSDM per extra day): the new interest{premiums}. Your
        current interest is fixed and is paid to your lender in full either way,
        so extending costs more in total than keeping this loan.
      </p>
      <Facts
        className="mt-[6px]"
        rows={[
          {
            label: "Matures",
            value: `${day(q.currentMaturityMs)} → about ${day(q.newMaturityMs)}`,
            testId: "extend-maturity",
          },
          {
            label: "Cash to you now",
            value: tokens(q.cashOut),
            testId: "extend-cash",
          },
          {
            label: "Collateral",
            value: collateralLine(q),
            testId: "extend-collateral",
          },
          {
            label: "Total if you keep this loan",
            value: tokens(q.keepTotal),
            testId: "extend-keep-total",
          },
          {
            label: "Net total if you extend",
            value: tokens(q.newTotal),
            testId: "extend-new-total",
          },
          {
            label: "Extra cost",
            value: tokens(q.extraCost),
            testId: "extend-extra-cost",
          },
        ]}
      />
      <p className="mt-[6px] text-[13.5px] text-[color:var(--tc-5a464e)]">
        Net total: the new debt of {tokens(q.newDebt)}
        {q.needsProtection ? " and premiums" : ""}, less the {tokens(q.cashOut)}{" "}
        paid to you now. Network fees are extra.
      </p>
      <Link
        to={reviewLink(loan.loanId, q.ref)}
        className={cn(accentAction, "mt-[12px] w-full")}
        data-testid="extend-review"
      >
        <ScanSearch aria-hidden="true" className="size-[19px]" />
        Review refinance
      </Link>
      <p className="mt-[6px] text-[13.5px] text-[color:var(--tc-5a464e)]">
        You check every output in the X-Ray and sign there.
      </p>
    </GlassPanel>
  );
}
