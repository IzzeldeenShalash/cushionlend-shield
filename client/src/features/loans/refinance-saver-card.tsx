import { PiggyBank, Repeat, ScanSearch } from "lucide-react";
import { Link } from "react-router";
import {
  accentAction,
  Facts,
  GlassPanel,
  PanelHead,
  quietAction,
} from "../../components/screen";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { duration, units, useOffers, when } from "../market/model";
import { WINDOW_MS } from "../repayment/model";
import type { LoanView } from "./model";
import {
  bestRefinance,
  EXPIRY_MARGIN_MS,
  type RefinanceQuote,
  reviewLink,
  saves,
} from "./refinance-saver";

const tokens = (n: bigint) => units(n.toString());

function collateralLine(q: RefinanceQuote): string {
  if (q.collateralChange === 0n) return "Unchanged";
  return q.collateralChange > 0n
    ? `${ada(q.collateralChange.toString())} more to lock`
    : `${ada((-q.collateralChange).toString())} released to you`;
}

/** The new agreement's terms, shared by both outcomes. */
function terms(q: RefinanceQuote) {
  return [
    {
      label: "New term",
      value: `${duration(q.durationMs.toString())} · matures about ${when(q.newMaturityMs.toString())}`,
      testId: "saver-new-term",
    },
    {
      label: "Paid to your current lender",
      value: tokens(q.keepTotal),
    },
    { label: "Paid to you now", value: tokens(q.cashOut) },
    { label: "Collateral", value: collateralLine(q) },
  ];
}

/**
 * The refinance saver for the borrower's own active agreement: the cheapest
 * open offer the refinance flow would accept, against what is still owed
 * here (see refinance-saver.ts for the comparison). "Refinance and save"
 * appears only for a strictly positive saving; otherwise the panel states
 * what refinancing would cost instead.
 */
export function RefinanceSaver({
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
  const all = offers.data.pages.flatMap((p) => p.items);
  const result = bestRefinance(loan, all, me, nowMs, {
    windowMs: WINDOW_MS,
    expiryMarginMs: EXPIRY_MARGIN_MS,
  });
  if (result.kind === "unavailable") return null;

  if (result.kind === "none")
    return (
      <GlassPanel
        aria-labelledby="saver-title"
        data-testid="refi-saver"
        data-state="none"
      >
        <PanelHead id="saver-title" icon={Repeat}>
          Refinance check
        </PanelHead>
        <p className="mt-[8px] text-[14.5px] text-[color:var(--tc-2a0d14)]">
          None of the {result.considered} open{" "}
          {result.considered === 1 ? "offer" : "offers"} can refinance this
          agreement now: each must lend the same asset, cover the remaining{" "}
          {units(loan.remainingDebt)}, be open to you and outlive the signing
          window.
        </p>
      </GlassPanel>
    );

  const q = result.best;
  const link = reviewLink(loan.loanId, q.ref);
  const premiums = q.needsProtection
    ? ` and up to ${tokens(q.premiumCap)} of premiums (the offer requires protection)`
    : "";

  if (saves(result))
    return (
      <GlassPanel
        aria-labelledby="saver-title"
        data-testid="refi-saver"
        data-state="saving"
      >
        <PanelHead
          id="saver-title"
          icon={PiggyBank}
          sub="What you still pay here against the net total after refinancing, before network fees."
        >
          Refinance and save {tokens(q.saving)}
        </PanelHead>
        <Facts
          className="mt-[8px]"
          rows={[
            {
              label: "Still owed here",
              value: tokens(q.keepTotal),
              testId: "saver-old-total",
            },
            {
              label: "Net total after refinancing",
              value: tokens(q.refinanceTotal),
              testId: "saver-new-total",
            },
            ...terms(q),
          ]}
        />
        <Link
          to={link}
          className={cn(accentAction, "mt-[12px] w-full")}
          data-testid="saver-review"
        >
          <ScanSearch aria-hidden="true" className="size-[19px]" />
          Review refinance
        </Link>
        <p className="mt-[6px] text-[13.5px] text-[color:var(--tc-5a464e)]">
          You check every output in the X-Ray and sign there.
        </p>
      </GlassPanel>
    );

  // Interest is fixed and inside the remaining debt, which refinancing pays
  // in full: the honest outcome is a cost, stated as one.
  return (
    <GlassPanel
      aria-labelledby="saver-title"
      data-testid="refi-saver"
      data-state="no-saving"
    >
      <PanelHead
        id="saver-title"
        icon={Repeat}
        sub={`The cheapest of ${result.eligible} compatible ${result.eligible === 1 ? "offer" : "offers"}, before network fees.`}
      >
        Refinance check
      </PanelHead>
      <p
        className="mt-[8px] text-[14.5px] text-[color:var(--tc-2a0d14)]"
        data-testid="saver-verdict"
      >
        No saving: refinancing would add {tokens(q.newInterest)} of interest
        {premiums}. This agreement's interest is fixed and already in the
        remaining debt, which refinancing pays to your current lender in full.
        Refinancing buys time and cash, not a lower total.
      </p>
      <Facts
        className="mt-[6px]"
        rows={[
          {
            label: "Still owed here",
            value: tokens(q.keepTotal),
            testId: "saver-old-total",
          },
          {
            label: "Net total if you refinance",
            value: tokens(q.refinanceTotal),
            testId: "saver-new-total",
          },
          ...terms(q),
        ]}
      />
      <Link
        to={link}
        className={cn(quietAction, "mt-[12px] w-full")}
        data-testid="saver-review"
      >
        <ScanSearch
          aria-hidden="true"
          className="size-[19px] text-[color:var(--tc-c4142f)]"
        />
        Review refinance
      </Link>
    </GlassPanel>
  );
}
