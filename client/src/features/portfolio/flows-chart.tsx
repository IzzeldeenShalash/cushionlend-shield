import { ChartColumnIncreasing } from "lucide-react";
import { type CSSProperties, useMemo, useState } from "react";
import { RetryPanel } from "../../components/status";
import { ScrollRegion, Skeleton } from "../../components/ui/primitives";
import { cn } from "../../lib/cn";
import { InfoTip, niceStep, Panel, TICKER, Title } from "../dashboard/parts";
import { useAccountingRows } from "../report/use-accounting";
import {
  amountText,
  FLOW_LABEL,
  FLOW_VIEWS,
  type FlowKey,
  type FlowView,
  flowAssets,
  flowTotals,
  type MonthFlows,
  monthLabel,
  monthlyFlows,
  netIncome,
  placesOf,
  plotValue,
  presentKinds,
} from "./monthly-flows";

/*
 * Portfolio over time: the wallet's income and principal flows per UTC
 * month, from the same accounting rows as the CSV export. Each kind of flow
 * has a colour and a texture, a legend names them, and the table view holds
 * the exact figures.
 */

/** Months drawn at once; the table lists every month. */
const CHART_MONTHS = 12;

/**
 * Texture and colour per slot of a view (validated categorical steps of the
 * brand ramp; the textures keep each kind apart without colour).
 */
const SLOT_FILL: CSSProperties["background"][] = [
  "var(--tc-a3112e)",
  "repeating-linear-gradient(45deg, var(--tc-e07592) 0 4px, rgb(255 255 255 / 0.6) 4px 6px)",
  "radial-gradient(rgb(255 255 255 / 0.7) 1.1px, transparent 1.5px) 0 0 / 5px 5px, var(--tc-8c145a)",
  "repeating-linear-gradient(-45deg, var(--tc-e0466b) 0 4px, rgb(255 255 255 / 0.6) 4px 6px)",
  "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.55) 0 1.5px, transparent 1.5px 5px), repeating-linear-gradient(-45deg, rgb(255 255 255 / 0.55) 0 1.5px, transparent 1.5px 5px), var(--tc-a8197a)",
];
const SLOT_TEXTURE = [
  "solid",
  "stripes",
  "dots",
  "back stripes",
  "cross-hatch",
];

const fillOf = (view: FlowView, k: FlowKey) =>
  SLOT_FILL[FLOW_VIEWS[view].indexOf(k)] ?? SLOT_FILL[0];

function Swatch({ view, kind }: { view: FlowView; kind: FlowKey }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-[13px] shrink-0 rounded-[3px] ring-1 ring-[color:var(--tc-2a0d14)]/25"
      style={{ background: fillOf(view, kind) }}
    />
  );
}

const VIEWS: { id: FlowView; label: string }[] = [
  { id: "income", label: "Income" },
  { id: "principal", label: "Principal flows" },
];

const NOTE: Record<FlowView, string> = {
  income:
    "Interest earned and premiums per UTC month. Net income is interest plus premiums received less premiums paid.",
  principal:
    "Principal coming back to you or paid out, per UTC month. A lender's repayment includes the interest Income already counts, so the two views are never added together.",
};

function Segmented<T extends string>({
  legend,
  options,
  value,
  onChange,
  name,
}: {
  legend: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  name: string;
}) {
  return (
    <fieldset className="dash-tile relative flex min-h-[34px] items-center gap-[2px] rounded-[17px] border-0 px-[5px] py-[3px]">
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          data-flows-control={`${name}:${o.id}`}
          onClick={() => onChange(o.id)}
          className={cn(
            "min-h-[26px] rounded-[13px] px-[11px] text-[13.5px] font-medium transition",
            value === o.id
              ? "dash-accent"
              : "text-[color:var(--tc-2a1218)] hover:bg-white",
          )}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

/** One cell's text: the exact sum, plus events whose amount is not stated. */
function cellText(m: MonthFlows, k: FlowKey, places: number, unit: string) {
  const sum = `${amountText(m.sums[k], places)} ${unit}`;
  return m.unstated[k] ? `${sum} (+${m.unstated[k]} not stated)` : sum;
}

function Bars({
  months,
  view,
  kinds,
  asset,
}: {
  months: MonthFlows[];
  view: FlowView;
  kinds: FlowKey[];
  asset: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const places = placesOf(asset);
  const values = months.flatMap((m) =>
    kinds.map((k) => plotValue(m.sums[k], places)),
  );
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const step = niceStep(Math.max(max - min, 1) / 4);
  // Whole steps, so the zero tick is exactly zero.
  const loN = Math.floor(min / step);
  const hiN = Math.max(loN + 1, Math.ceil(max / step));
  const lo = loN * step;
  const hi = hiN * step;
  const y = (v: number) => ((hi - v) / (hi - lo)) * 100;
  const ticks = Array.from(
    { length: hiN - loN + 1 },
    (_, k) => (hiN - k) * step,
  );
  const tick = (v: number) =>
    Math.abs(v) >= 1_000_000
      ? `${(v / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 1 })}M`
      : Math.abs(v) >= 10_000
        ? `${(v / 1_000).toLocaleString("en-US", { maximumFractionDigits: 1 })}k`
        : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const shown = active === null ? null : months[active];
  const n = months.length;

  return (
    <div className="mt-[12px]" data-flows-chart={view}>
      <div className="flex">
        <div
          aria-hidden="true"
          className="relative h-[210px] w-[52px] shrink-0"
        >
          {ticks.map((t) => (
            <span
              key={t}
              className="figures absolute right-[8px] -translate-y-1/2 text-[11.5px] text-[color:var(--tc-3a2a31)]"
              style={{ top: `${y(t)}%` }}
            >
              {t === 0 ? "0" : t > 0 ? tick(t) : `−${tick(-t)}`}
            </span>
          ))}
        </div>
        <div className="relative h-[210px] min-w-0 flex-1">
          {ticks.map((t) => (
            <div
              key={t}
              aria-hidden="true"
              className={cn(
                "absolute inset-x-0 border-t",
                t === 0
                  ? "border-[color:var(--tc-3a2a31)]/60"
                  : "border-dashed border-[color:var(--tc-dcc8d2)]",
              )}
              style={{ top: `${y(t)}%` }}
            />
          ))}
          <fieldset className="absolute inset-0 m-0 flex min-w-0 border-0 p-0">
            <legend className="sr-only">
              {VIEWS.find((v) => v.id === view)?.label} by month, {asset}
            </legend>
            {months.map((m, i) => (
              <div key={m.month} className="relative h-full min-w-0 flex-1">
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 inset-x-[14%] flex justify-center gap-[2px]"
                >
                  {kinds.map((k) => {
                    const v = plotValue(m.sums[k], places);
                    const top = y(Math.max(v, 0));
                    const height = Math.abs(y(v) - y(0));
                    return (
                      <div
                        key={k}
                        className="relative h-full max-w-[18px] min-w-0 flex-1"
                      >
                        {v !== 0 ? (
                          <div
                            data-bar={k}
                            className={cn(
                              "absolute inset-x-0",
                              v > 0 ? "rounded-t-[4px]" : "rounded-b-[4px]",
                              active === i && "brightness-110",
                            )}
                            style={{
                              top: `${top}%`,
                              height: `${height}%`,
                              minHeight: 2,
                              background: fillOf(view, k),
                            }}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  data-flow-month={m.month}
                  aria-label={`${monthLabel(m.month)}: ${kinds
                    .map(
                      (k) =>
                        `${FLOW_LABEL[k]} ${cellText(m, k, places, asset)}`,
                    )
                    .join("; ")}${
                    view === "income"
                      ? `; net income ${amountText(netIncome(m), places)} ${asset}`
                      : ""
                  }.`}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setActive(null);
                  }}
                  className={cn(
                    "absolute inset-0 rounded-[8px] outline-offset-[-2px]",
                    active === i && "bg-white/25",
                  )}
                />
              </div>
            ))}
          </fieldset>
          {shown && active !== null ? (
            <div
              data-flows-tooltip
              aria-hidden="true"
              className={cn(
                "dash-glass pointer-events-none absolute top-[6px] z-10 w-max max-w-[260px] rounded-[12px] px-[12px] py-[8px] text-[12.5px] text-[color:var(--tc-1e0a10)] shadow-[var(--shadow-lift)]",
                active < n / 3
                  ? ""
                  : active >= (2 * n) / 3
                    ? "-translate-x-full"
                    : "-translate-x-1/2",
              )}
              style={{
                left: `${
                  active < n / 3
                    ? (active / n) * 100
                    : active >= (2 * n) / 3
                      ? ((active + 1) / n) * 100
                      : ((active + 0.5) / n) * 100
                }%`,
              }}
            >
              <p className="font-semibold">{monthLabel(shown.month)}</p>
              <ul className="mt-[4px] flex flex-col gap-[3px]">
                {kinds.map((k) => (
                  <li key={k} className="flex items-center gap-[7px]">
                    <Swatch view={view} kind={k} />
                    <span>{FLOW_LABEL[k]}</span>
                    <span className="figures ml-auto pl-[10px] font-semibold">
                      {cellText(shown, k, places, asset)}
                    </span>
                  </li>
                ))}
                {view === "income" ? (
                  <li className="flex items-center gap-[7px] border-t border-[color:var(--tc-eee3e8)] pt-[3px]">
                    <span>Net income</span>
                    <span className="figures ml-auto pl-[10px] font-semibold">
                      {amountText(netIncome(shown), places)} {asset}
                    </span>
                  </li>
                ) : null}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
      <div aria-hidden="true" className="ml-[52px] flex">
        {months.map((m, i) => (
          <div
            key={m.month}
            className="min-w-0 flex-1 pt-[4px] text-center text-[11px] leading-[14px] text-[color:var(--tc-3a2a31)] sm:text-[12.5px]"
          >
            <span className="block">{monthLabel(m.month, true)}</span>
            {i === 0 || m.month.endsWith("-01") ? (
              <span className="block text-[10.5px]">{m.month.slice(0, 4)}</span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function FlowsTable({
  months,
  view,
  kinds,
  asset,
}: {
  months: MonthFlows[];
  view: FlowView;
  kinds: FlowKey[];
  asset: string;
}) {
  const places = placesOf(asset);
  const total = flowTotals(months);
  const row = (m: MonthFlows, head: string) => (
    <tr
      key={m.month}
      data-month={m.month}
      className="h-[34px] border-t border-[color:var(--tc-eee3e8)]"
    >
      <th scope="row" className="pr-3 pl-[10px] text-left font-medium">
        {head}
      </th>
      {kinds.map((k) => (
        <td
          key={k}
          data-flow={k}
          data-value={m.sums[k].toString()}
          data-unstated={m.unstated[k]}
          className="pr-3 text-right whitespace-nowrap"
        >
          {cellText(m, k, places, asset)}
        </td>
      ))}
      {view === "income" ? (
        <td
          data-flow="net"
          data-value={netIncome(m).toString()}
          className="pr-[10px] text-right font-semibold whitespace-nowrap"
        >
          {amountText(netIncome(m), places)} {asset}
        </td>
      ) : null}
    </tr>
  );
  return (
    <ScrollRegion
      className="mt-[12px] max-h-[340px] overflow-auto rounded-[12px] bg-white/30"
      label={`${VIEWS.find((v) => v.id === view)?.label} by month as a table`}
    >
      <table
        className="figures w-full min-w-[520px] text-[13.5px] text-[color:var(--tc-1e0a10)]"
        data-flows-table={view}
      >
        <caption className="sr-only">
          {VIEWS.find((v) => v.id === view)?.label} by UTC month, in {asset}
        </caption>
        <thead>
          <tr className="h-[32px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
            <th scope="col" className="pl-[10px] text-left font-medium">
              Month
            </th>
            {kinds.map((k) => (
              <th key={k} scope="col" className="pr-3 text-right font-medium">
                <span className="inline-flex items-center gap-[6px]">
                  <Swatch view={view} kind={k} />
                  {FLOW_LABEL[k]}
                </span>
              </th>
            ))}
            {view === "income" ? (
              <th scope="col" className="pr-[10px] text-right font-medium">
                Net income
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>{months.map((m) => row(m, monthLabel(m.month)))}</tbody>
        <tfoot className="font-semibold">
          {row({ ...total, month: "total" }, "Total")}
        </tfoot>
      </table>
    </ScrollRegion>
  );
}

/** "Portfolio over time": income and flows per month for the wallet. */
export function MonthlyFlows({ className }: { className?: string }) {
  // Reading the rows fetches every agreement's detail, so it waits for a
  // click; the CSV export shares the cache, so a later download is free.
  const [requested, setRequested] = useState(false);
  const { address, credit, rows } = useAccountingRows(requested);
  const open = requested && Boolean(address);
  const [view, setView] = useState<FlowView>("income");
  const [display, setDisplay] = useState<"chart" | "table">("chart");
  const [picked, setPicked] = useState<string | null>(null);
  const data = address ? rows.data : undefined;
  const assets = useMemo(() => (data ? flowAssets(data) : []), [data]);
  const asset =
    picked && assets.includes(picked)
      ? picked
      : assets.includes(TICKER)
        ? TICKER
        : (assets[0] ?? TICKER);
  const months = useMemo(
    () => (data ? monthlyFlows(data, asset) : []),
    [data, asset],
  );
  const kinds = presentKinds(months, view);
  const unstated = flowTotals(months).unstated;
  const missing = kinds.filter((k) => unstated[k] > 0);
  const loading =
    Boolean(address) && !credit.isError && (credit.isPending || rows.isPending);
  const failed = Boolean(address) && (credit.isError || rows.isError);
  const chartMonths = months.slice(-CHART_MONTHS);

  return (
    <Panel
      aria-labelledby="flows-title"
      data-testid="monthly-flows"
      data-view={view}
      data-asset={asset}
      data-loaded={open ? "true" : "false"}
      className={cn("pb-[16px]", className)}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Title id="flows-title">
          Income and Flows by Month
          <InfoTip text="From your accounting events (the same rows as the CSV), grouped by UTC month. Originations and position purchases are left out: they are capital you put in, not flows back." />
        </Title>
        {open ? (
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <Segmented
              legend="Flows to show"
              name="view"
              options={VIEWS}
              value={view}
              onChange={setView}
            />
            {assets.length > 1 ? (
              <Segmented
                legend="Asset"
                name="asset"
                options={assets.map((a) => ({ id: a, label: a }))}
                value={asset}
                onChange={setPicked}
              />
            ) : null}
            <Segmented
              legend="Display"
              name="display"
              options={[
                { id: "chart", label: "Chart" },
                { id: "table", label: "Table" },
              ]}
              value={display}
              onChange={setDisplay}
            />
          </div>
        ) : null}
      </div>
      {open ? (
        <p className="mt-[4px] text-[13px] text-[color:var(--tc-3a2a31)]">
          {NOTE[view]} Amounts in {asset}.
        </p>
      ) : null}

      {!address ? (
        <p className="mt-4 rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 p-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
          Connect a wallet to chart your income and flows by month.
        </p>
      ) : !requested ? (
        <div className="mt-[6px] flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-[13.5px] text-[color:var(--tc-3a2a31)]">
            Interest, premiums, repayments and claims per month, read from each
            of your agreements when you ask.
          </p>
          <button
            type="button"
            onClick={() => setRequested(true)}
            className="dash-tile inline-flex min-h-11 items-center gap-2 rounded-[12px] px-4 text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70"
          >
            <ChartColumnIncreasing
              aria-hidden="true"
              strokeWidth={2}
              className="size-[17px]"
            />
            Show monthly chart
          </button>
        </div>
      ) : failed ? (
        <div className="mt-4">
          <RetryPanel
            title="Your history could not be read"
            message="The monthly flows need your indexed history and agreements."
            onRetry={() =>
              void (credit.isError ? credit.refetch() : rows.refetch())
            }
          />
        </div>
      ) : loading ? (
        <Skeleton className="mt-4 h-[230px] w-full" />
      ) : kinds.length === 0 ? (
        <p
          data-flows-empty
          className="mt-4 rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 p-6 text-center text-sm text-[color:var(--tc-3a2a31)]"
        >
          {view === "income"
            ? "No interest or premiums yet. Income appears here once a loan you fund is repaid or a premium is paid."
            : "No repayments, released reserves or claims yet."}
        </p>
      ) : (
        <>
          {display === "chart" ? (
            <Bars
              months={chartMonths}
              view={view}
              kinds={kinds}
              asset={asset}
            />
          ) : (
            <FlowsTable
              months={months}
              view={view}
              kinds={kinds}
              asset={asset}
            />
          )}
          <ul
            aria-label="Legend"
            className="mt-[10px] flex flex-wrap gap-x-[16px] gap-y-[6px] text-[13px] text-[color:var(--tc-2a0d14)]"
          >
            {kinds.map((k) => (
              <li
                key={k}
                data-legend={k}
                className="flex items-center gap-[7px]"
              >
                <Swatch view={view} kind={k} />
                {FLOW_LABEL[k]}
                <span className="sr-only">
                  {" "}
                  ({SLOT_TEXTURE[FLOW_VIEWS[view].indexOf(k)]})
                </span>
              </li>
            ))}
          </ul>
          {display === "chart" && months.length > CHART_MONTHS ? (
            <p className="mt-[6px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
              The last {CHART_MONTHS} months are drawn; the table lists all{" "}
              {months.length}.
            </p>
          ) : null}
          {missing.length ? (
            <p
              data-flows-unstated
              className="mt-[6px] text-[12.5px] text-[color:var(--tc-3a2a31)]"
            >
              Events the index records without an amount are counted, never
              summed:{" "}
              {missing.map((k) => `${FLOW_LABEL[k]} ${unstated[k]}`).join(", ")}
              .
            </p>
          ) : null}
        </>
      )}
    </Panel>
  );
}
