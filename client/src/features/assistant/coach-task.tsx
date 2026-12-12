import { ArrowRight, BadgeCheck } from "lucide-react";
import { type ReactNode, useId } from "react";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import { TICKER, tokens } from "../dashboard/parts";
import type { OfferView } from "../market/model";
import {
  adaText,
  type CoachPick,
  coachPicks,
  coachSummary,
  utcMinute,
} from "./coach";

const amountOf = (x: bigint) => tokens(x);

type Row = {
  label: string;
  unit?: string;
  cell: (p: CoachPick) => ReactNode;
  strong?: boolean;
};

const ROWS: Row[] = [
  { label: "You receive", unit: TICKER, cell: (p) => amountOf(p.principal) },
  { label: "Interest", unit: TICKER, cell: (p) => amountOf(p.interest) },
  {
    label: "Total to repay",
    unit: TICKER,
    cell: (p) => amountOf(p.total),
    strong: true,
  },
  { label: "Rate for the term", cell: (p) => p.rate, strong: true },
  { label: "Term", cell: (p) => p.term },
  {
    label: "Matures about",
    unit: "UTC",
    cell: (p) => {
      const [day, time] = utcMinute(p.maturityMs).split(" ");
      return (
        <>
          <span className="block">{day}</span>
          <span className="block text-[11px] font-normal text-[color:var(--tc-5a464e)]">
            {time}
          </span>
        </>
      );
    },
  },
  {
    label: "Collateral",
    unit: "ADA",
    cell: (p) => adaText(p.collateralLovelace),
  },
  {
    label: "Protection allowed",
    unit: TICKER,
    cell: (p) =>
      p.maxProtection > 0n ? `up to ${amountOf(p.maxProtection)}` : "none",
  },
];

/**
 * The loan coach's side-by-side comparison: the three cheapest open offers
 * that lend at least the amount asked for. A table with column and row
 * headers, so a screen reader announces each figure with its offer and
 * label. "Borrow this" opens the borrow screen; the user reviews the
 * transaction there and signs in their own wallet.
 */
export function LoanCoach({
  ranked,
  amount,
  nowMs,
  total,
}: {
  /** Open offers lending at least the amount, cheapest first. */
  ranked: OfferView[];
  amount: string;
  nowMs: bigint;
  /** All live offers read, before the amount filter. */
  total: number;
}) {
  const noteId = useId();
  const picks = coachPicks(ranked, nowMs);
  const summary = coachSummary(picks.length, ranked.length, amount, TICKER);
  if (picks.length === 0)
    return (
      <div data-testid="loan-coach" data-count="0">
        <p>
          {summary} Each offer lends a fixed amount; the market lists every open
          offer, smaller ones included.
        </p>
        <p className="mt-[4px]">
          <CoachLink to="/app/market">Browse the market</CoachLink>
        </p>
      </div>
    );
  return (
    <div data-testid="loan-coach" data-count={picks.length}>
      <p data-testid="loan-coach-summary">{summary}</p>
      <div className="mt-[6px] overflow-x-auto rounded-[12px] bg-[color:var(--tc-f7eef2)]">
        <table
          aria-describedby={noteId}
          className="w-full border-separate border-spacing-0 text-left text-[12.5px] tabular-nums"
        >
          <caption className="sr-only">
            Offers to borrow, cheapest first: principal, interest, total to
            repay, rate, term, maturity, collateral and protection.
          </caption>
          <thead>
            <tr>
              <td className="w-[26%] px-[7px] pt-[7px]" />
              {picks.map((p, i) => (
                <th
                  key={p.ref}
                  scope="col"
                  data-ref={p.ref}
                  data-cheapest={p.cheapest ? "true" : "false"}
                  className={cn(
                    "px-[6px] pt-[7px] pb-[4px] align-bottom text-[12px] font-bold text-[color:var(--tc-2a0d14)]",
                    p.cheapest && "rounded-t-[10px] bg-[#e3f5e8]",
                  )}
                >
                  Offer {i + 1}
                  {p.cheapest ? (
                    <span className="mt-[2px] flex items-center gap-[3px] text-[11px] font-semibold text-[#17692f]">
                      <BadgeCheck aria-hidden className="size-[12px]" />
                      Cheapest
                    </span>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.label} data-row={r.label}>
                <th
                  scope="row"
                  className="border-t border-white/70 px-[7px] py-[5px] align-top text-[11.5px] font-medium text-[color:var(--tc-5a464e)]"
                >
                  {r.label}
                  {r.unit ? (
                    <span className="block text-[10.5px] font-normal">
                      {r.unit}
                    </span>
                  ) : null}
                </th>
                {picks.map((p) => (
                  <td
                    key={p.ref}
                    data-ref={p.ref}
                    className={cn(
                      "border-t border-white/70 px-[6px] py-[5px] align-top text-[color:var(--tc-1e0a10)]",
                      r.strong ? "font-bold" : "font-semibold",
                      p.cheapest && "bg-[#e3f5e8]",
                    )}
                  >
                    {r.cell(p)}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td className="px-[7px] pb-[7px]" />
              {picks.map((p, i) => (
                <td
                  key={p.ref}
                  className={cn(
                    "px-[6px] pt-[4px] pb-[7px] align-top",
                    p.cheapest && "rounded-b-[10px] bg-[#e3f5e8]",
                  )}
                >
                  <Link
                    to={`/app/borrow/${encodeURIComponent(p.ref)}`}
                    data-testid="coach-borrow"
                    data-ref={p.ref}
                    aria-label={`Borrow this: offer ${i + 1}`}
                    className="dash-accent flex min-h-[30px] w-full items-center justify-center rounded-full px-[8px] py-[3px] text-center text-[12px] leading-[14px] font-semibold text-white"
                  >
                    Borrow this
                  </Link>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p
        id={noteId}
        className="mt-[6px] text-[11.5px] text-[color:var(--tc-5a464e)]"
      >
        Sorted by lowest interest per {TICKER} from{" "}
        {total.toLocaleString("en-US")} live offers, with each offer's own
        figures: a comparison, not advice. An offer lends its whole principal.
        Borrow this opens the borrow screen, where you review the transaction in
        the Transaction X-Ray and sign in your wallet; the assistant never
        signs.
      </p>
    </div>
  );
}

function CoachLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-[4px] font-semibold text-[color:var(--tc-a3112e)] hover:underline"
    >
      {children}
      <ArrowRight aria-hidden className="size-[13px]" />
    </Link>
  );
}
