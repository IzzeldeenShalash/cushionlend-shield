import {
  BookOpenText,
  Briefcase,
  ChartColumnIncreasing,
  CircleDollarSign,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { type CSSProperties, useId, useMemo, useState } from "react";
import { Link } from "react-router";
import { ScrollRegion } from "../../components/ui/primitives";
import {
  BASE_CASE,
  BOUNDS,
  clampInput,
  DISCLAIMER,
  type InputKey,
  MONTHS,
  type Projection,
  type ProjectionInput,
  project,
  STREAM_LABEL,
  STREAMS,
  type Stream,
  streamShare,
  usd,
  usdShort,
} from "../../features/business/projection";
import { niceStep } from "../../features/dashboard/parts";
import { cn } from "../../lib/cn";
import { Card, CardTitle, Eyebrow, HomeFrame, outlineButton } from "./shared";

/**
 * Business model simulator (public): a hypothetical twelve-month projection
 * of protocol revenue by stream, and of what borrowers pay lenders and
 * protectors, from the visitor's assumptions. The protocol charges no fee
 * today; the math is features/business/projection.ts.
 */

type Control = {
  key: InputKey;
  label: string;
  unit: string;
  hint: string;
};

const GROUPS: { legend: string; controls: Control[] }[] = [
  {
    legend: "Lending",
    controls: [
      {
        key: "monthlyVolume",
        label: "New loans a month",
        unit: "USD",
        hint: "Principal lent in month 1. README base case: USD 64.8M a year.",
      },
      {
        key: "averageLoan",
        label: "Average loan",
        unit: "USD",
        hint: "Sets the number of loans.",
      },
      {
        key: "termDays",
        label: "Average term",
        unit: "days",
        hint: "45 days is about 8 turns a year. The protocol allows up to 365.",
      },
      {
        key: "interestApr",
        label: "Interest rate, simple a year",
        unit: "%",
        hint: "Your assumption. Each loan fixes its interest for its term.",
      },
    ],
  },
  {
    legend: "Protection",
    controls: [
      {
        key: "uptake",
        label: "Loans with protection",
        unit: "%",
        hint: "Your assumption. Protection is optional on every loan.",
      },
      {
        key: "premiumRate",
        label: "Average premium",
        unit: "%",
        hint: "Of protected principal, paid upfront by the borrower.",
      },
      {
        key: "reserveRatio",
        label: "Average reserve",
        unit: "%",
        hint: "Of protected principal, locked by protectors.",
      },
    ],
  },
  {
    legend: "Hypothetical protocol fees",
    controls: [
      {
        key: "originationBps",
        label: "Fee on principal",
        unit: "bps",
        hint: "The opt-in V2 plan: 15–30 bps at origination.",
      },
      {
        key: "reserveBps",
        label: "Fee on matched reserves",
        unit: "bps",
        hint: "The opt-in V2 plan: 15–25 bps.",
      },
      {
        key: "interestShare",
        label: "Share of interest",
        unit: "%",
        hint: "Not planned. Here only to compare.",
      },
      {
        key: "premiumShare",
        label: "Share of premiums",
        unit: "%",
        hint: "Not planned. Here only to compare.",
      },
    ],
  },
  {
    legend: "Treasury Desk and growth",
    controls: [
      {
        key: "desks",
        label: "Treasury Desk subscribers",
        unit: "desks",
        hint: "README base case: six desks.",
      },
      {
        key: "deskPrice",
        label: "Treasury Desk price",
        unit: "USD/mo",
        hint: "README range: USD 1,500–5,000 a month.",
      },
      {
        key: "growth",
        label: "Volume growth",
        unit: "%/mo",
        hint: "Compounding each month; may be negative.",
      },
    ],
  },
];

type Texts = Record<InputKey, string>;

const textsOf = (input: ProjectionInput) =>
  Object.fromEntries(
    Object.entries(input).map(([k, v]) => [k, String(v)]),
  ) as Texts;

/** A typed entry as a number, or NaN when it is not a plain number. */
const parse = (text: string) =>
  /^\s*-?\d+(\.\d+)?\s*$/.test(text) ? Number(text) : Number.NaN;

const NUMBER =
  "figures h-[44px] w-full min-w-0 rounded-[12px] border border-white bg-white/85 pr-[64px] pl-[12px] text-[16px] text-[color:var(--tc-1e0a10)] outline-none focus:outline-2 focus:outline-[color:var(--tc-a3112e)] aria-[invalid=true]:border-[#b3123a]";

function Entry({
  control,
  text,
  onChange,
}: {
  control: Control;
  text: string;
  onChange: (v: string) => void;
}) {
  const id = `biz-${control.key}`;
  const bound = BOUNDS[control.key];
  const value = parse(text);
  const valid =
    Number.isFinite(value) && value >= bound.min && value <= bound.max;
  const used = clampInput(control.key, value);
  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        id={`${id}-label`}
        className="block text-[14px] font-semibold text-[color:var(--tc-2a0d14)]"
      >
        {control.label}
      </label>
      <div className="mt-[5px] flex items-center gap-[10px]">
        <input
          type="range"
          aria-labelledby={`${id}-label`}
          aria-valuetext={`${used.toLocaleString("en-US")} ${control.unit}`}
          min={bound.min}
          max={bound.max}
          step={bound.step}
          value={used}
          onChange={(e) => onChange(e.target.value)}
          className="biz-range min-w-0 flex-1 accent-[color:var(--tc-a3112e)]"
          data-range={control.key}
        />
        <div className="relative w-[150px] shrink-0">
          <input
            id={id}
            value={text}
            onChange={(e) => onChange(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={valid ? undefined : true}
            aria-describedby={`${id}-hint`}
            className={NUMBER}
            data-input={control.key}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-[10px] -translate-y-1/2 text-[12.5px] font-semibold text-[color:var(--tc-5a464e)]"
          >
            {control.unit}
          </span>
        </div>
      </div>
      <p
        id={`${id}-hint`}
        className={cn(
          "mt-[3px] text-[13px] leading-[18px]",
          valid
            ? "text-[color:var(--tc-5a464e)]"
            : "font-medium text-[#9b0f2e]",
        )}
      >
        {valid
          ? control.hint
          : `Enter a number from ${bound.min.toLocaleString("en-US")} to ${bound.max.toLocaleString("en-US")}; ${used.toLocaleString("en-US")} is used.`}
      </p>
    </div>
  );
}

/* --------------------------------------------------------------- chart */

/** Colour and texture per stream (the monthly chart's brand ramp). */
const STREAM_FILL: Record<Stream, CSSProperties["background"]> = {
  origination: "var(--tc-a3112e)",
  reserveFee:
    "repeating-linear-gradient(45deg, var(--tc-e07592) 0 4px, rgb(255 255 255 / 0.6) 4px 6px)",
  interestShare:
    "radial-gradient(rgb(255 255 255 / 0.7) 1.1px, transparent 1.5px) 0 0 / 5px 5px, var(--tc-8c145a)",
  premiumShare:
    "repeating-linear-gradient(-45deg, var(--tc-e0466b) 0 4px, rgb(255 255 255 / 0.6) 4px 6px)",
  desk: "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.55) 0 1.5px, transparent 1.5px 5px), repeating-linear-gradient(-45deg, rgb(255 255 255 / 0.55) 0 1.5px, transparent 1.5px 5px), var(--tc-a8197a)",
};
const STREAM_TEXTURE: Record<Stream, string> = {
  origination: "solid",
  reserveFee: "stripes",
  interestShare: "dots",
  premiumShare: "back stripes",
  desk: "cross-hatch",
};

function Swatch({ stream }: { stream: Stream }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-[13px] shrink-0 rounded-[3px] ring-1 ring-[color:var(--tc-2a0d14)]/25"
      style={{ background: STREAM_FILL[stream] }}
    />
  );
}

function monthName(m: number) {
  return `Month ${m}`;
}

function RevenueBars({ p, streams }: { p: Projection; streams: Stream[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...p.months.map((m) => m.totalCents / 100));
  const step = niceStep(max / 4);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = Array.from(
    { length: Math.round(top / step) + 1 },
    (_, k) => top - k * step,
  );
  const y = (usdValue: number) => (usdValue / top) * 100;
  const shown = active === null ? null : p.months[active];
  const n = p.months.length;
  return (
    <div className="mt-[12px]" data-business-chart>
      <div className="flex">
        <div
          aria-hidden="true"
          className="relative h-[230px] w-[64px] shrink-0"
        >
          {ticks.map((t) => (
            <span
              key={t}
              className="figures absolute right-[8px] -translate-y-1/2 text-[11.5px] whitespace-nowrap text-[color:var(--tc-3a2a31)]"
              style={{ top: `${100 - y(t)}%` }}
            >
              {t === 0 ? "0" : usdShort(t * 100).replace("USD ", "")}
            </span>
          ))}
        </div>
        <div className="relative h-[230px] min-w-0 flex-1">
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
              style={{ top: `${100 - y(t)}%` }}
            />
          ))}
          <fieldset className="absolute inset-0 m-0 flex min-w-0 border-0 p-0">
            <legend className="sr-only">Revenue by month and stream</legend>
            {p.months.map((m, i) => {
              let base = 0;
              return (
                <div key={m.month} className="relative h-full min-w-0 flex-1">
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 inset-x-[18%]"
                  >
                    {streams.map((s) => {
                      const v = m.revenueCents[s] / 100;
                      const bottom = y(base);
                      base += v;
                      return v > 0 ? (
                        <div
                          key={s}
                          data-bar={s}
                          className={cn(
                            "absolute inset-x-0",
                            active === i && "brightness-110",
                          )}
                          style={{
                            bottom: `${bottom}%`,
                            height: `${y(v)}%`,
                            minHeight: 1,
                            background: STREAM_FILL[s],
                          }}
                        />
                      ) : null;
                    })}
                  </div>
                  <button
                    type="button"
                    data-month={m.month}
                    aria-label={`${monthName(m.month)}: ${streams
                      .map(
                        (s) => `${STREAM_LABEL[s]} ${usd(m.revenueCents[s])}`,
                      )
                      .join("; ")}; total ${usd(m.totalCents)}.`}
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
              );
            })}
          </fieldset>
          {shown && active !== null ? (
            <div
              data-business-tooltip
              aria-hidden="true"
              className={cn(
                "dash-glass pointer-events-none absolute top-[6px] z-10 w-max max-w-[280px] rounded-[12px] px-[12px] py-[8px] text-[12.5px] text-[color:var(--tc-1e0a10)] shadow-[var(--shadow-lift)]",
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
              <p className="font-semibold">{monthName(shown.month)}</p>
              <ul className="mt-[4px] flex flex-col gap-[3px]">
                {streams.map((s) => (
                  <li key={s} className="flex items-center gap-[7px]">
                    <Swatch stream={s} />
                    <span>{STREAM_LABEL[s]}</span>
                    <span className="figures ml-auto pl-[10px] font-semibold">
                      {usd(shown.revenueCents[s])}
                    </span>
                  </li>
                ))}
                <li className="flex items-center gap-[7px] border-t border-[color:var(--tc-eee3e8)] pt-[3px]">
                  <span>Total</span>
                  <span className="figures ml-auto pl-[10px] font-semibold">
                    {usd(shown.totalCents)}
                  </span>
                </li>
              </ul>
            </div>
          ) : null}
        </div>
      </div>
      <div aria-hidden="true" className="ml-[64px] flex">
        {p.months.map((m) => (
          <div
            key={m.month}
            className="min-w-0 flex-1 pt-[4px] text-center text-[11px] text-[color:var(--tc-3a2a31)] sm:text-[12.5px]"
          >
            M{m.month}
          </div>
        ))}
      </div>
    </div>
  );
}

function RevenueTable({ p, streams }: { p: Projection; streams: Stream[] }) {
  return (
    <ScrollRegion
      className="mt-[12px] max-h-[420px] overflow-auto rounded-[12px] bg-white/40"
      label="Projection by month as a table"
    >
      <table
        className="figures w-full min-w-[760px] text-[13.5px] text-[color:var(--tc-1e0a10)]"
        data-business-table
      >
        <caption className="sr-only">
          Hypothetical revenue by stream, interest and premiums by month, in USD
        </caption>
        <thead>
          <tr className="h-[34px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
            <th scope="col" className="pl-[10px] text-left font-medium">
              Month
            </th>
            {streams.map((s) => (
              <th key={s} scope="col" className="pr-3 text-right font-medium">
                <span className="inline-flex items-center gap-[6px]">
                  <Swatch stream={s} />
                  {STREAM_LABEL[s]}
                </span>
              </th>
            ))}
            <th scope="col" className="pr-3 text-right font-semibold">
              Revenue
            </th>
            <th scope="col" className="pr-3 text-right font-medium">
              Interest to lenders
            </th>
            <th scope="col" className="pr-[10px] text-right font-medium">
              Premiums to protectors
            </th>
          </tr>
        </thead>
        <tbody>
          {p.months.map((m) => (
            <tr
              key={m.month}
              data-row={m.month}
              className="h-[34px] border-t border-[color:var(--tc-eee3e8)]"
            >
              <th scope="row" className="pl-[10px] text-left font-medium">
                {monthName(m.month)}
              </th>
              {streams.map((s) => (
                <td
                  key={s}
                  data-stream={s}
                  data-value={m.revenueCents[s]}
                  className="pr-3 text-right whitespace-nowrap"
                >
                  {usd(m.revenueCents[s])}
                </td>
              ))}
              <td
                data-stream="total"
                data-value={m.totalCents}
                className="pr-3 text-right font-semibold whitespace-nowrap"
              >
                {usd(m.totalCents)}
              </td>
              <td className="pr-3 text-right whitespace-nowrap">
                {usd(m.interestCents)}
              </td>
              <td className="pr-[10px] text-right whitespace-nowrap">
                {usd(m.premiumCents)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="font-semibold">
          <tr
            data-row="year"
            className="h-[36px] border-t-2 border-[color:var(--tc-dcc8d2)]"
          >
            <th scope="row" className="pl-[10px] text-left">
              12 months
            </th>
            {streams.map((s) => (
              <td
                key={s}
                data-stream={s}
                data-value={p.year.revenueCents[s]}
                className="pr-3 text-right whitespace-nowrap"
              >
                {usd(p.year.revenueCents[s])}
              </td>
            ))}
            <td
              data-stream="total"
              data-value={p.year.totalCents}
              className="pr-3 text-right whitespace-nowrap"
            >
              {usd(p.year.totalCents)}
            </td>
            <td className="pr-3 text-right whitespace-nowrap">
              {usd(p.year.interestCents)}
            </td>
            <td className="pr-[10px] text-right whitespace-nowrap">
              {usd(p.year.premiumCents)}
            </td>
          </tr>
        </tfoot>
      </table>
    </ScrollRegion>
  );
}

function Figure({
  label,
  value,
  sub,
  out,
  cents,
}: {
  label: string;
  value: string;
  sub: string;
  out: string;
  cents: number;
}) {
  return (
    <div className="rounded-[16px] bg-white/65 px-[14px] py-[12px]">
      <dt className="text-[14px] text-[color:var(--tc-5a464e)]">{label}</dt>
      <dd
        className="figures mt-[2px] text-[24px] leading-[30px] font-bold text-[color:var(--tc-2a0d14)]"
        data-out={out}
        data-value={cents}
      >
        {value}
      </dd>
      <dd className="mt-[2px] text-[13px] leading-[18px] text-[color:var(--tc-5a464e)]">
        {sub}
      </dd>
    </div>
  );
}

function Segmented<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="dash-tile relative flex min-h-[34px] items-center gap-[2px] rounded-[17px] border-0 px-[5px] py-[3px]">
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "min-h-[30px] rounded-[13px] px-[12px] text-[13.5px] font-medium transition",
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

/* ---------------------------------------------------------------- page */

function Simulator() {
  const [texts, setTexts] = useState<Texts>(() => textsOf(BASE_CASE));
  const [display, setDisplay] = useState<"chart" | "table">("chart");
  const p = useMemo(
    () =>
      project(
        Object.fromEntries(
          Object.entries(texts).map(([k, v]) => [k, parse(v)]),
        ) as Partial<ProjectionInput>,
      ),
    [texts],
  );
  const streams = STREAMS.filter((s) => p.year.revenueCents[s] > 0);
  const shown = streams.length ? streams : (["origination"] as Stream[]);
  const first = p.months[0];
  const last = p.months[MONTHS - 1];
  const summary = useId();
  if (!first || !last) return null;
  const set = (key: InputKey) => (v: string) =>
    setTexts((t) => ({ ...t, [key]: v }));

  return (
    <section
      aria-labelledby="sim-title"
      data-testid="business-simulator"
      className="dash-glass relative rounded-[28px] px-[30px] pt-[26px] pb-[28px] max-sm:px-[16px]"
    >
      <div className="flex flex-wrap items-start gap-x-[18px] gap-y-3">
        <span className="flex size-[56px] shrink-0 items-center justify-center rounded-[16px] bg-[color:var(--tc-fde6ec)]">
          <ChartColumnIncreasing
            aria-hidden
            className="size-[28px] text-[color:var(--tc-c8102e)]"
          />
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id="sim-title"
            className="text-[26px] leading-[32px] font-bold tracking-[-0.02em] text-[color:var(--tc-2a0d14)]"
          >
            Revenue simulator
          </h2>
          <p className="mt-[4px] max-w-[820px] text-[16px] leading-[23px] text-[color:var(--tc-2a0d14)]">
            Move the assumptions and see twelve months of hypothetical revenue
            by stream, next to what borrowers pay lenders and protectors. The
            starting values reproduce the README's base case.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTexts(textsOf(BASE_CASE))}
          className="flex items-center gap-[8px] rounded-[12px] px-[10px] py-[8px] text-[14.5px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70"
        >
          <RotateCcw aria-hidden className="size-[16px]" />
          Reset to the base case
        </button>
      </div>

      <p
        className="mt-[16px] flex gap-[10px] rounded-[14px] border border-[#f1d29b] bg-[#fdf3e3] px-[16px] py-[12px] text-[15px] leading-[21px] font-semibold text-[#8a4a06]"
        data-testid="business-disclaimer"
      >
        <TriangleAlert aria-hidden className="mt-[2px] size-[18px] shrink-0" />
        <span>{DISCLAIMER}</span>
      </p>

      <div className="mt-[20px] grid gap-[24px] xl:grid-cols-[minmax(0,520fr)_minmax(0,1040fr)]">
        <form
          aria-label="Assumptions"
          onSubmit={(e) => e.preventDefault()}
          className="flex flex-col gap-[18px]"
        >
          {GROUPS.map((g) => (
            <fieldset
              key={g.legend}
              className="flex flex-col gap-[12px] rounded-[18px] border border-white/80 bg-white/35 px-[16px] pt-[10px] pb-[14px]"
            >
              <legend className="px-[4px] text-[15px] font-bold text-[color:var(--tc-5c0a1c)]">
                {g.legend}
              </legend>
              {g.controls.map((c) => (
                <Entry
                  key={c.key}
                  control={c}
                  text={texts[c.key]}
                  onChange={set(c.key)}
                />
              ))}
            </fieldset>
          ))}
        </form>

        <div className="min-w-0">
          <p id={summary} className="sr-only" aria-live="polite">
            {`Hypothetical revenue: ${usd(first.totalCents)} in month 1 and ${usd(p.year.totalCents)} over 12 months.`}
          </p>
          <dl className="grid gap-[12px] sm:grid-cols-2 2xl:grid-cols-3">
            <Figure
              label="Revenue, month 1"
              value={usd(first.totalCents)}
              sub={`Month 12: ${usd(last.totalCents)}`}
              out="month-total"
              cents={first.totalCents}
            />
            <Figure
              label="Revenue, 12 months"
              value={usd(p.year.totalCents)}
              sub={`From ${usdShort(p.year.volumeCents)} of loans, ${p.year.loans.toLocaleString("en-US")} loans`}
              out="year-total"
              cents={p.year.totalCents}
            />
            <Figure
              label="Credit outstanding, month 12"
              value={usdShort(last.activeCreditCents)}
              sub="About a month's loans × term ÷ 30.4 days"
              out="active-credit"
              cents={last.activeCreditCents}
            />
            <Figure
              label="Interest borrowers pay lenders, 12 months"
              value={usd(p.year.interestCents)}
              sub={`Month 1: ${usd(first.interestCents)}`}
              out="year-interest"
              cents={p.year.interestCents}
            />
            <Figure
              label="Premiums borrowers pay protectors, 12 months"
              value={usd(p.year.premiumCents)}
              sub={`Against ${usdShort(p.year.reserveCents)} of reserves locked`}
              out="year-premiums"
              cents={p.year.premiumCents}
            />
          </dl>

          <div className="mt-[18px] flex flex-wrap items-center gap-x-3 gap-y-2">
            <h3 className="text-[18px] font-bold text-[color:var(--tc-2a0d14)]">
              Revenue by stream
            </h3>
            <div className="sm:ml-auto">
              <Segmented
                legend="Display"
                options={[
                  { id: "chart", label: "Chart" },
                  { id: "table", label: "Table" },
                ]}
                value={display}
                onChange={setDisplay}
              />
            </div>
          </div>
          <ul
            className="mt-[8px] grid gap-[6px] sm:grid-cols-2"
            data-testid="business-streams"
          >
            {STREAMS.map((s) => (
              <li
                key={s}
                data-stream={s}
                data-value={p.year.revenueCents[s]}
                className="dash-tile flex items-center gap-[8px] rounded-[12px] px-[12px] py-[7px] text-[14px] text-[color:var(--tc-2a0d14)]"
              >
                <Swatch stream={s} />
                <span className="min-w-0 flex-1">
                  {STREAM_LABEL[s]}
                  <span className="sr-only"> ({STREAM_TEXTURE[s]})</span>
                </span>
                <span className="figures font-semibold whitespace-nowrap">
                  {usd(p.year.revenueCents[s])}
                </span>
                <span className="figures w-[40px] text-right text-[12.5px] text-[color:var(--tc-5a464e)]">
                  {streamShare(p, s)}%
                </span>
              </li>
            ))}
          </ul>
          {streams.length === 0 ? (
            <p
              data-business-empty
              className="mt-4 rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 p-6 text-center text-sm text-[color:var(--tc-3a2a31)]"
            >
              With no fee and no Treasury Desk, the protocol earns nothing, as
              today. Lenders and protectors are still paid.
            </p>
          ) : display === "chart" ? (
            <RevenueBars p={p} streams={shown} />
          ) : (
            <RevenueTable p={p} streams={shown} />
          )}
        </div>
      </div>
    </section>
  );
}

export default function BusinessPage() {
  return (
    <HomeFrame>
      <section aria-labelledby="page-title" className="mt-[34px]">
        <div className="grid gap-[30px] xl:grid-cols-[minmax(0,1fr)_520px]">
          <div className="min-w-0 xl:pl-[40px]">
            <Eyebrow icon={Briefcase}>
              Public • Hypothetical • No wallet needed
            </Eyebrow>
            <h1
              id="page-title"
              className="mt-[20px] text-[58px] leading-[62px] font-extrabold tracking-[-0.045em] text-[color:var(--tc-2a0a12)] max-sm:text-[40px] max-sm:leading-[44px]"
            >
              Business model
            </h1>
            <p className="mt-[16px] max-w-[720px] text-[20px] leading-[28px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[17px] max-sm:leading-[24px]">
              How a protocol with no fee today could earn: an opt-in fee fixed
              in each loan, and services institutions pay for. Try your own
              assumptions below.
            </p>
            <div className="mt-[24px] flex flex-wrap gap-[14px]">
              <Link to="/stories" className={outlineButton}>
                <BookOpenText
                  aria-hidden
                  className="size-[18px] text-[color:var(--tc-c8102e)]"
                />
                Read the use-case stories
              </Link>
            </div>
          </div>
          <Card aria-labelledby="today-title" data-testid="business-today">
            <CardTitle id="today-title">
              <span className="inline-flex items-center gap-[8px]">
                <CircleDollarSign
                  aria-hidden
                  className="size-[22px] text-[color:var(--tc-c8102e)]"
                />
                What the protocol charges today
              </span>
            </CardTitle>
            <ul className="mt-[10px] flex list-disc flex-col gap-[6px] pl-[20px] text-[15.5px] leading-[22px] text-[color:var(--tc-2a0d14)]">
              <li>
                <strong>Nothing.</strong> The V1 contracts are permissionless,
                fee-free and token-free; borrowers pay interest to lenders and
                premiums to protectors, plus the network fee.
              </li>
              <li>
                Planned, opt-in V2: a fee fixed in each loan's datum at
                origination, 15–30 bps on principal and 15–25 bps on matched
                reserves, so no admin can change it later.
              </li>
              <li>
                Services: the Treasury Desk (USD 1,500–5,000 a month), a
                protection pricing API (USD 299–1,500 a month) and routing of
                position sales and refinances (5–15 bps). The simulator models
                the Treasury Desk.
              </li>
            </ul>
          </Card>
        </div>
      </section>
      <Simulator />
      <section
        aria-labelledby="formulas-title"
        className="flex flex-col gap-[8px]"
      >
        <h2
          id="formulas-title"
          className="text-[20px] font-bold text-[color:var(--tc-2a0d14)]"
        >
          How it is computed
        </h2>
        <ul className="list-disc pl-[22px] text-[15px] leading-[23px] text-[color:var(--tc-3a2a31)]">
          <li>
            Each month's new loans grow by the growth rate: volume × (1 +
            growth)^(month − 1).
          </li>
          <li>
            Interest to lenders = volume × rate × term ÷ 365. Premiums to
            protectors = volume × protected share × premium. Reserves = volume ×
            protected share × reserve. Both are counted in the month the loan
            starts.
          </li>
          <li>
            Revenue = volume × fee on principal + reserves × fee on reserves +
            interest × share of interest + premiums × share of premiums + desks
            × desk price. Each month is rounded to the cent and the 12 months
            are summed.
          </li>
          <li>
            Figures are in US dollars, as in the README's business model.
            Defaults, prices and ranges come from the README and
            BUSINESS_MODEL.md; the interest rate and protected share are plain
            assumptions. Not financial advice.
          </li>
        </ul>
      </section>
    </HomeFrame>
  );
}
