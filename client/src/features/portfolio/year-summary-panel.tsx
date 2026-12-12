import {
  CalendarDays,
  CalendarRange,
  ChevronDown,
  Download,
  Printer,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { RetryPanel } from "../../components/status";
import { Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { InfoTip, Panel, Title } from "../dashboard/parts";
import type { AccountingRole } from "../report/accounting";
import { useAccountingRows } from "../report/use-accounting";
import {
  amountText,
  FLOW_LABEL,
  FLOW_VIEWS,
  type FlowKey,
  placesOf,
} from "./monthly-flows";
import {
  type AssetYear,
  summaryYears,
  yearChoices,
  yearCsv,
  yearFileName,
  yearSummary,
} from "./year-summary";
import "./year-summary.css";

/*
 * Year summary: one UTC year of the wallet's accounting rows, for a
 * year-end statement. Income (interest and premiums) and principal flows
 * (repayments, released reserves and claims) are shown apart and never
 * added together; loans are counted by role. It reads the same rows as the
 * monthly chart and the CSV, only when asked, prints on its own and exports
 * the year's rows as CSV.
 */

const ROLES: { id: AccountingRole; label: string }[] = [
  { id: "borrower", label: "Borrower" },
  { id: "lender", label: "Lender" },
  { id: "protector", label: "Protector" },
];

const utcYear = () => new Date().getUTCFullYear();

function cell(a: AssetYear, k: FlowKey) {
  const text = `${amountText(a.sums[k], placesOf(a.asset))} ${a.asset}`;
  return a.unstated[k] ? `${text} (+${a.unstated[k]} not stated)` : text;
}

function AssetBlock({ a, year }: { a: AssetYear; year: number }) {
  const places = placesOf(a.asset);
  const income = FLOW_VIEWS.income.filter((k) => a.counts[k] > 0);
  const principal = FLOW_VIEWS.principal.filter((k) => a.counts[k] > 0);
  const rows = (kinds: FlowKey[]) =>
    kinds.map((k) => (
      <tr key={k} className="h-[32px] border-t border-[color:var(--tc-eee3e8)]">
        <th scope="row" className="pl-[10px] text-left font-medium">
          {FLOW_LABEL[k]}
          <span className="text-[12.5px] font-normal text-[color:var(--tc-5a464e)]">
            {" "}
            · {a.counts[k]} {a.counts[k] === 1 ? "event" : "events"}
          </span>
        </th>
        <td
          data-year-flow={`${a.asset}:${k}`}
          data-value={a.sums[k].toString()}
          data-unstated={a.unstated[k]}
          className="pr-[10px] text-right whitespace-nowrap"
        >
          {cell(a, k)}
        </td>
      </tr>
    ));
  return (
    <div
      className="year-block dash-tile rounded-[14px] px-[12px] pt-[10px] pb-[12px]"
      data-year-asset={a.asset}
    >
      <h3 className="text-[16px] font-bold text-[color:var(--tc-2a0d14)]">
        {a.asset}
      </h3>
      <div className="mt-[6px] grid gap-[12px] lg:grid-cols-2">
        <table className="figures w-full text-[13.5px] text-[color:var(--tc-1e0a10)]">
          <caption className="text-left text-[13px] font-semibold text-[color:var(--tc-5c0a1c)]">
            Income in {year}, {a.asset}
          </caption>
          <tbody>
            {income.length ? (
              rows(income)
            ) : (
              <tr className="h-[32px] border-t border-[color:var(--tc-eee3e8)]">
                <td
                  colSpan={2}
                  className="pl-[10px] text-[color:var(--tc-3a2a31)]"
                >
                  No interest or premiums.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="h-[34px] border-t-2 border-[color:var(--tc-dcc8d2)] font-semibold">
              <th scope="row" className="pl-[10px] text-left">
                Net income
              </th>
              <td
                data-year-flow={`${a.asset}:net`}
                data-value={a.netIncome.toString()}
                className="pr-[10px] text-right whitespace-nowrap"
              >
                {amountText(a.netIncome, places)} {a.asset}
              </td>
            </tr>
          </tfoot>
        </table>
        <table className="figures w-full text-[13.5px] text-[color:var(--tc-1e0a10)]">
          <caption className="text-left text-[13px] font-semibold text-[color:var(--tc-5c0a1c)]">
            Principal flows in {year}, {a.asset} (not income)
          </caption>
          <tbody>
            {principal.length ? (
              rows(principal)
            ) : (
              <tr className="h-[32px] border-t border-[color:var(--tc-eee3e8)]">
                <td
                  colSpan={2}
                  className="pl-[10px] text-[color:var(--tc-3a2a31)]"
                >
                  No repayments, released reserves or claims.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "Year Summary": the wallet's figures for one UTC year. */
export function YearSummary({ className }: { className?: string }) {
  const [requested, setRequested] = useState(false);
  const { address, credit, rows } = useAccountingRows(requested);
  const network = useNetworkInfo().data?.network ?? "preprod";
  const open = requested && Boolean(address);
  const data = address ? rows.data : undefined;
  const current = utcYear();
  const years = useMemo(
    () => (data ? yearChoices(data, current) : [current]),
    [data, current],
  );
  const [picked, setPicked] = useState<number | null>(null);
  // The newest year with events, else this year.
  const fallback = (data && summaryYears(data)[0]) ?? current;
  const year = picked !== null && years.includes(picked) ? picked : fallback;
  const summary = useMemo(
    () => (data ? yearSummary(data, year) : null),
    [data, year],
  );
  const [printing, setPrinting] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener("afterprint", done);
    window.print();
    return () => window.removeEventListener("afterprint", done);
  }, [printing]);
  const loading =
    Boolean(address) && !credit.isError && (credit.isPending || rows.isPending);
  const failed = Boolean(address) && (credit.isError || rows.isError);

  const download = () => {
    if (!data || !address) return;
    const blob = new Blob([yearCsv(data, year)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = yearFileName(network, address, year);
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
    const n = summary?.events ?? 0;
    setNote(`Exported ${n} ${n === 1 ? "event" : "events"} of ${year}.`);
  };

  return (
    <Panel
      aria-labelledby="year-title"
      data-testid="year-summary"
      data-loaded={open ? "true" : "false"}
      data-year={open ? year : undefined}
      data-printing={printing ? "true" : undefined}
      className={cn("year-summary pb-[16px]", className)}
    >
      <div className="year-print-only mb-[8px]">
        <p className="text-[11pt] font-bold">
          CushionLend Shield · Year summary {year} (UTC)
        </p>
        <p className="text-[9pt]">
          Wallet {address ?? ""} · {network} · generated{" "}
          {new Date().toISOString().slice(0, 10)} from confirmed chain events
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Title id="year-title">
          Year Summary
          <InfoTip text="One UTC calendar year of your accounting events: income from interest and premiums, principal flows kept apart, and your loans by role. The same rows as the CSV export." />
        </Title>
        {open && data ? (
          <div className="year-toolbar flex flex-wrap items-center gap-2 sm:ml-auto">
            <label className="dash-tile relative flex h-[40px] items-center gap-[8px] rounded-[14px] pr-[12px] pl-[12px] text-[14px] text-[color:var(--tc-1e0a10)]">
              <CalendarDays
                aria-hidden="true"
                strokeWidth={1.8}
                className="size-[18px] text-[color:var(--tc-2a1218)]"
              />
              <span className="sr-only">Year (UTC)</span>
              <select
                value={year}
                onChange={(e) => setPicked(Number(e.target.value))}
                data-year-select
                className="cursor-pointer appearance-none bg-transparent pr-[28px] font-semibold outline-none"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                strokeWidth={2}
                className="pointer-events-none absolute right-[10px] size-[16px]"
              />
            </label>
            <button
              type="button"
              onClick={() => setPrinting(true)}
              className="dash-tile inline-flex min-h-[40px] items-center gap-2 rounded-[12px] px-3 text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70"
            >
              <Printer aria-hidden="true" className="size-[17px]" />
              Print or save as PDF
            </button>
            <button
              type="button"
              onClick={download}
              className="dash-tile inline-flex min-h-[40px] items-center gap-2 rounded-[12px] px-3 text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70"
            >
              <Download aria-hidden="true" className="size-[17px]" />
              CSV of {year}
            </button>
          </div>
        ) : null}
      </div>
      {open && data ? (
        <p
          role="status"
          className="year-toolbar mt-[4px] text-[13px] text-[color:var(--tc-3a2a31)]"
        >
          {note ||
            "Income counts interest earned and premiums only. Repayments, released reserves and claims are principal and are never added to it."}
        </p>
      ) : null}

      {!address ? (
        <p className="mt-4 rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 p-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
          Connect a wallet to see its year summary.
        </p>
      ) : !requested ? (
        <div className="mt-[6px] flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-[13.5px] text-[color:var(--tc-3a2a31)]">
            Interest earned, premiums, repayments, claims and loans by role for
            one year, read from each of your agreements when you ask.
          </p>
          <button
            type="button"
            onClick={() => setRequested(true)}
            className="dash-tile inline-flex min-h-11 items-center gap-2 rounded-[12px] px-4 text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70"
          >
            <CalendarRange
              aria-hidden="true"
              strokeWidth={2}
              className="size-[17px]"
            />
            Show year summary
          </button>
        </div>
      ) : failed ? (
        <div className="mt-4">
          <RetryPanel
            title="Your history could not be read"
            message="The year summary needs your indexed history and agreements."
            onRetry={() =>
              void (credit.isError ? credit.refetch() : rows.refetch())
            }
          />
        </div>
      ) : loading || !summary ? (
        <Skeleton className="mt-4 h-[230px] w-full" />
      ) : (
        <div className="mt-[12px] flex flex-col gap-[12px]">
          <table
            className="year-block figures w-full max-w-[640px] text-[13.5px] text-[color:var(--tc-1e0a10)]"
            data-year-loans
          >
            <caption className="text-left text-[13px] font-semibold text-[color:var(--tc-5c0a1c)]">
              Loans by role in {year}
            </caption>
            <thead>
              <tr className="h-[30px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
                <th scope="col" className="pl-[10px] text-left font-medium">
                  Role
                </th>
                <th scope="col" className="pr-3 text-right font-medium">
                  Started
                </th>
                <th scope="col" className="pr-3 text-right font-medium">
                  Closed
                </th>
                <th scope="col" className="pr-[10px] text-right font-medium">
                  With events
                </th>
              </tr>
            </thead>
            <tbody>
              {ROLES.map((r) => {
                const l = summary.loans[r.id];
                return (
                  <tr
                    key={r.id}
                    data-role={r.id}
                    className="h-[32px] border-t border-[color:var(--tc-eee3e8)]"
                  >
                    <th scope="row" className="pl-[10px] text-left font-medium">
                      {r.label}
                    </th>
                    <td data-count="started" className="pr-3 text-right">
                      {l.started}
                    </td>
                    <td data-count="closed" className="pr-3 text-right">
                      {l.closed}
                    </td>
                    <td data-count="touched" className="pr-[10px] text-right">
                      {l.touched}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {summary.assets.length ? (
            summary.assets.map((a) => (
              <AssetBlock key={a.asset} a={a} year={year} />
            ))
          ) : (
            <p
              data-year-empty
              className="rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 p-6 text-center text-sm text-[color:var(--tc-3a2a31)]"
            >
              No interest, premiums, repayments or claims in {year}.
            </p>
          )}
          <p className="text-[12.5px] text-[color:var(--tc-3a2a31)]">
            {summary.events} accounting{" "}
            {summary.events === 1 ? "event" : "events"} in {year} (UTC). Started
            counts loans you funded, borrowed, protected or bought into; their
            principal is capital, not income. Amounts the index does not state
            are counted, never summed.
          </p>
        </div>
      )}
    </Panel>
  );
}
