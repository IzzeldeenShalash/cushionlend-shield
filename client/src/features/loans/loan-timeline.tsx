import {
  ArrowUpRight,
  Banknote,
  CircleCheck,
  Download,
  Gavel,
  GitBranch,
  Handshake,
  Printer,
  RefreshCw,
  ShieldCheck,
  Tag,
  X,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { GlassPanel, PanelHead, quietAction } from "../../components/screen";
import { ScrollRegion } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { isDemo } from "../demo/demo-mode";
import { units, when } from "../market/model";
import type { LoanDetail } from "./model";
import {
  loanTimeline,
  originalCollateral,
  receiptTotals,
  type TimelineAmount,
  type TimelineEntry,
  type TimelineKind,
  utcText,
} from "./timeline";
import "./receipt.css";

/**
 * The agreement's timeline (every indexed transition, with its time,
 * amounts and transaction) and its receipt: a print-ready statement the
 * browser saves as a PDF.
 */

const ICON: Record<TimelineKind, typeof Handshake> = {
  origination: Handshake,
  protection: ShieldCheck,
  partial: Banknote,
  sale: Tag,
  refinance: RefreshCw,
  repayment: CircleCheck,
  claim: Gavel,
  update: GitBranch,
  close: GitBranch,
};

const SCAN = "https://preprod.cardanoscan.io/transaction/";
const shortHash = (h: string) => `${h.slice(0, 8)}…${h.slice(-6)}`;

export const amountText = (a: TimelineAmount) =>
  a.unit === "lovelace" ? ada(a.value.toString()) : units(a.value.toString());

function Receipt({
  detail,
  entries,
  onClose,
  onPrint,
}: {
  detail: LoanDetail;
  entries: TimelineEntry[];
  onClose: () => void;
  onPrint: () => void;
}) {
  const { loan, transitions } = detail;
  const network = useNetworkInfo().data?.network ?? "preprod";
  const [generated] = useState(() => utcText(Date.now()));
  const totals = receiptTotals(entries);
  const collateral = originalCollateral(loan, transitions);
  const reserve = loan.protectors.reduce(
    (n, p) => n + BigInt(p.remainingReserve),
    0n,
  );
  const facts: [string, string][] = [
    ["Agreement ID", loan.loanId],
    ["Network", network === "preprod" ? "Cardano Preprod" : network],
    ["Status", loan.status],
    ["State version", loan.version],
    ["Borrower key", loan.borrower],
    ["Lender key", loan.lender],
    ["Principal", units(loan.originalPrincipal)],
    ["Interest", units(loan.originalInterest)],
    [
      "Collateral at opening",
      collateral === null ? "—" : ada(collateral.toString()),
    ],
    ["Started", when(loan.startedAtMs)],
    ["Matures", when(loan.maturityMs)],
    ["Remaining debt", units(loan.remainingDebt)],
    ["Collateral locked now", ada(loan.remainingCollateralLovelace)],
    ["Reserves remaining", units(reserve.toString())],
    ["Repaid in total", units(totals.repaid.toString())],
    ["Collateral returned", ada(totals.collateralReturned.toString())],
    ...(totals.collateralClaimed > 0n
      ? ([["Collateral claimed", ada(totals.collateralClaimed.toString())]] as [
          string,
          string,
        ][])
      : []),
    ["Premiums paid", units(totals.premiums.toString())],
  ];
  return (
    <div className="flex flex-col gap-[10px]" data-testid="receipt-panel">
      <div className="flex flex-wrap items-center gap-[10px]">
        <button type="button" onClick={onPrint} className={quietAction}>
          <Printer aria-hidden className="size-[18px]" />
          Print or save as PDF
        </button>
        <button type="button" onClick={onClose} className={quietAction}>
          <X aria-hidden className="size-[18px]" />
          Close receipt
        </button>
      </div>
      <article
        aria-labelledby="receipt-title"
        data-testid="loan-receipt"
        className="loan-receipt rounded-[16px] bg-white px-[22px] py-[18px] text-[14px] text-[color:var(--tc-2a0d14)] shadow-[0_2px_12px_rgb(0_0_0/0.06)] max-sm:px-[12px]"
      >
        <header className="receipt-head flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold tracking-[0.04em] text-[color:var(--tc-a3112e)] uppercase">
              CushionLend Shield
            </p>
            <h3
              id="receipt-title"
              className="text-[22px] leading-[28px] font-extrabold tracking-[-0.02em]"
            >
              Agreement receipt
            </h3>
          </div>
          <p className="figures text-right text-[13px] text-[color:var(--tc-3a2a31)]">
            Generated {generated}
            <br />
            {detail.freshness.indexedHeight !== null
              ? `As of block ${detail.freshness.indexedHeight.toLocaleString("en-US")}`
              : "Index height unknown"}
            {isDemo() ? (
              <>
                <br />
                <strong>Demo data: not a real agreement</strong>
              </>
            ) : null}
          </p>
        </header>
        <dl className="receipt-block figures mt-[12px] grid gap-x-[24px] sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div
              key={label}
              className="flex gap-3 border-b border-[#eee3e7] py-[5px]"
            >
              <dt className="shrink-0 text-[color:var(--tc-5a464e)]">
                {label}
              </dt>
              <dd className="ml-auto min-w-0 text-right font-semibold break-all">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <h4 className="mt-[14px] text-[15px] font-bold">
          Every confirmed step
        </h4>
        <ScrollRegion
          label="Receipt steps"
          className="mt-[6px] overflow-x-auto"
        >
          <table className="figures w-full min-w-[620px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#d9c6ce]">
                <th scope="col" className="py-[5px] pr-3 font-semibold">
                  Time (UTC)
                </th>
                <th scope="col" className="py-[5px] pr-3 font-semibold">
                  Step
                </th>
                <th scope="col" className="py-[5px] pr-3 font-semibold">
                  Amounts
                </th>
                <th scope="col" className="py-[5px] font-semibold">
                  Transaction
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr
                  key={e.id}
                  data-receipt-step={e.kind}
                  className="border-b border-[#eee3e7] align-top"
                >
                  <td className="py-[5px] pr-3 whitespace-nowrap">
                    {utcText(e.atMs).replace(" UTC", "")}
                  </td>
                  <td className="py-[5px] pr-3">{e.title}</td>
                  <td className="py-[5px] pr-3">
                    {e.amounts.length
                      ? e.amounts
                          .map((a) => `${a.label} ${amountText(a)}`)
                          .join("; ")
                      : "—"}
                  </td>
                  <td className="py-[5px] break-all">{e.txHash}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
        <footer className="mt-[12px] text-[12.5px] leading-[18px] text-[color:var(--tc-3a2a31)]">
          Preprod testnet; read from confirmed chain events by the app's index.
          The ledger is authoritative: check each transaction on Cardanoscan.
          Not a tax or financial statement.
        </footer>
      </article>
    </div>
  );
}

export function LoanTimeline({ detail }: { detail: LoanDetail }) {
  const network = useNetworkInfo().data?.network ?? "preprod";
  const entries = loanTimeline(
    detail.loan,
    detail.transitions,
    detail.successor,
  );
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(0);
  const hint = useId();
  // Print once the receipt is on the page, so the dialog captures it.
  useEffect(() => {
    if (!printing) return;
    const id = window.requestAnimationFrame(() => window.print());
    return () => window.cancelAnimationFrame(id);
  }, [printing]);
  const download = () => {
    setOpen(true);
    setPrinting((n) => n + 1);
  };
  return (
    <GlassPanel aria-labelledby="timeline-title" data-testid="loan-timeline">
      <PanelHead
        id="timeline-title"
        icon={GitBranch}
        sub="Every confirmed step of this agreement, with its time and amounts."
        aside={
          <button
            type="button"
            onClick={download}
            aria-describedby={hint}
            className={cn(quietAction, "h-[40px] px-[14px] text-[14.5px]")}
          >
            <Download aria-hidden className="size-[17px]" />
            Download receipt
          </button>
        }
      >
        Timeline
      </PanelHead>
      <p id={hint} className="sr-only">
        Opens a printable receipt and the print dialog; choose Save as PDF.
      </p>
      {entries.length === 0 ? (
        <p className="mt-[10px] text-[14.5px] text-[color:var(--tc-5a464e)]">
          The index holds no step of this agreement yet.
        </p>
      ) : (
        <ol className="mt-[12px] flex flex-col" aria-label="Agreement timeline">
          {entries.map((e, i) => {
            const Icon = ICON[e.kind];
            const lastOne = i === entries.length - 1;
            return (
              <li
                key={e.id}
                data-step={e.kind}
                className="relative flex gap-[14px] pb-[16px] last:pb-0"
              >
                {lastOne ? null : (
                  <span
                    aria-hidden="true"
                    className="absolute top-[34px] bottom-0 left-[16px] w-[2px] bg-[color:var(--tc-f0d3dc)]"
                  />
                )}
                <span className="relative z-[1] flex size-[34px] shrink-0 items-center justify-center rounded-full bg-[color:var(--tc-fde6ec)]">
                  <Icon
                    aria-hidden
                    className="size-[17px] text-[color:var(--tc-c8102e)]"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-[10px]">
                    <span className="text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {e.title}
                    </span>
                    <time
                      dateTime={new Date(e.atMs).toISOString()}
                      className="figures text-[13.5px] text-[color:var(--tc-5a464e)]"
                    >
                      {utcText(e.atMs)}
                    </time>
                  </p>
                  {e.amounts.length ? (
                    <ul className="figures mt-[3px] flex flex-wrap gap-x-[14px] gap-y-[2px] text-[14px] text-[color:var(--tc-2a0d14)]">
                      {e.amounts.map((a) => (
                        <li key={a.label}>
                          <span className="text-[color:var(--tc-5a464e)]">
                            {a.label}
                          </span>{" "}
                          <span className="font-semibold">{amountText(a)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {e.detail ? (
                    <p className="mt-[2px] text-[13.5px] text-[color:var(--tc-5a464e)]">
                      {e.detail}
                    </p>
                  ) : null}
                  <p className="figures mt-[3px] flex flex-wrap gap-x-[12px] text-[13.5px] text-[color:var(--tc-5a464e)]">
                    <span>Block {e.blockHeight.toLocaleString("en-US")}</span>
                    {e.version ? <span>Version {e.version}</span> : null}
                    {e.kind === "protection" ? null : (
                      <>
                        <Link
                          to={`/app/xray?tx=${e.txHash}`}
                          className="font-semibold text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
                        >
                          tx {shortHash(e.txHash)}
                          <span className="sr-only">, open in the X-Ray</span>
                        </Link>
                        {network === "preprod" ? (
                          <a
                            href={`${SCAN}${e.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-[3px] font-semibold text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
                          >
                            Cardanoscan
                            <ArrowUpRight aria-hidden className="size-[13px]" />
                            <span className="sr-only">
                              {" "}
                              for {shortHash(e.txHash)} (opens a new tab)
                            </span>
                          </a>
                        ) : null}
                      </>
                    )}
                    {e.link ? (
                      <Link
                        to={`/app/loans/${e.link.loanId}`}
                        className="font-semibold text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
                      >
                        {e.link.label} {shortHash(e.link.loanId)}
                      </Link>
                    ) : null}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {open ? (
        <div className="mt-[16px]">
          <Receipt
            detail={detail}
            entries={entries}
            onClose={() => setOpen(false)}
            onPrint={() => setPrinting((n) => n + 1)}
          />
        </div>
      ) : null}
    </GlassPanel>
  );
}
