import {
  Activity,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChartColumn,
  CircleCheck,
  Coins,
  Download,
  Layers,
  Lightbulb,
  LockKeyhole,
  type LucideIcon,
  MonitorPlay,
  ShieldCheck,
  Store,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";
import ribbon from "../../assets/dashboard/ribbon.webp";
import { GlassPanel, StatusPill } from "../../components/screen";
import { RetryPanel } from "../../components/status";
import { ScrollRegion, Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { DAY, slotMs, smooth } from "../dashboard/parts";
import { short } from "../loans/model";
import { units } from "../market/model";
import { CoverageNote } from "./coverage";
import {
  ACTION_LABEL,
  type Analytics,
  explorerLink,
  slotDate,
  useAnalytics,
} from "./model";

const n = (x: number) => x.toLocaleString("en-US");
const assetName = (unit: string) =>
  unit.endsWith("0014df10745553444d") ? "tUSDM" : `${unit.slice(0, 10)}…`;
const dayFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const RANGES = [
  { id: "1D", days: 1 },
  { id: "7D", days: 7 },
  { id: "30D", days: 30 },
  { id: "90D", days: 90 },
  { id: "1Y", days: 365 },
] as const;
type Range = (typeof RANGES)[number]["id"];
const RANGE_IDS = RANGES.map((r) => r.id);

/** A round axis step that puts the top value under five ticks. */
function niceStep(top: number) {
  const raw = Math.max(1, top) / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag);
}

/** Up to eight day labels, always ending on the last day. */
function labelIndexes(len: number) {
  if (!len) return [];
  const every = Math.max(1, Math.ceil((len - 1) / 7));
  const out: number[] = [];
  for (let i = 0; i < len - 1; i += every)
    if (len - 1 - i >= every) out.push(i);
  out.push(len - 1);
  return out;
}

const pillCase = "normal-case";

function Head({
  id,
  sub,
  aside,
  children,
}: {
  id: string;
  sub?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <div className="min-w-[200px] flex-1">
        <h2
          id={id}
          className="text-[18px] leading-[24px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
        >
          {children}
        </h2>
        {sub ? (
          <p className="mt-[2px] text-[13.5px] leading-[18px] text-[color:var(--tc-3a2a31)]">
            {sub}
          </p>
        ) : null}
      </div>
      {aside}
    </div>
  );
}

function Toggle<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="flex gap-[4px] rounded-full bg-white/55 p-[3px]">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={cn(
            "h-[28px] rounded-full px-[13px] text-[13.5px] font-medium",
            value === o
              ? "dash-accent text-white"
              : "text-[color:var(--tc-2a0d14)] hover:bg-white/80",
          )}
        >
          {o}
        </button>
      ))}
    </fieldset>
  );
}

function Change({ value }: { value: number }) {
  const up = value >= 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span
      className={cn(
        "inline-flex h-[24px] items-center gap-[5px] rounded-full px-[10px] text-[13px] font-semibold",
        up
          ? "bg-[#d5f2db] text-[#17702f]"
          : "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-b0102b)]",
      )}
    >
      <Icon aria-hidden className="size-[14px]" strokeWidth={2.4} />
      {up ? "+" : ""}
      {value.toFixed(1)}%
    </span>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  foot,
  art,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  foot: ReactNode;
  art?: boolean;
  testId?: string;
}) {
  return (
    <div
      className="dash-glass relative min-w-0 rounded-[18px] px-[17px] pt-[14px] pb-[14px]"
      data-testid={testId}
    >
      {art ? (
        <img
          src={ribbon}
          alt=""
          aria-hidden="true"
          className="dash-art pointer-events-none absolute -right-[46px] -bottom-[34px] z-[1] w-[190px] rotate-[-28deg] opacity-80"
        />
      ) : null}
      <div className="relative z-[2]">
        <p className="flex items-center gap-[8px] text-[14px] font-medium whitespace-nowrap text-[color:var(--tc-2a0d14)]">
          <Icon
            aria-hidden
            className="size-[20px] shrink-0 text-[color:var(--tc-c4142f)]"
          />
          <span className="truncate">{label}</span>
        </p>
        <p className="figures mt-[6px] truncate text-[26px] leading-[32px] font-bold tracking-[-0.01em] text-[color:var(--tc-1e0a10)]">
          {value}
        </p>
        <div className="mt-[6px] min-h-[24px]">{foot}</div>
      </div>
    </div>
  );
}

type Point = { at: number; total: number; flagged: number };
/** Points an hour apart (the 1D view) rather than a day apart. */
const hourly = (points: Point[]) =>
  points.length > 1 && (points[1]?.at ?? 0) - (points[0]?.at ?? 0) < 86_400_000;
const hourFmt = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

function Axis({ step, height }: { step: number; height: number }) {
  return (
    <div
      aria-hidden="true"
      className="relative text-[12px] text-[color:var(--tc-2a0d14)]"
      style={{ height }}
    >
      {[5, 4, 3, 2, 1, 0].map((k) => (
        <span
          key={k}
          className="absolute right-0 -translate-y-1/2"
          style={{ top: `${((5 - k) / 5) * 100}%` }}
        >
          {n(k * step)}
        </span>
      ))}
    </div>
  );
}

function Days({ points, at }: { points: Point[]; at: (i: number) => number }) {
  return (
    <div
      aria-hidden="true"
      className="relative mt-[6px] h-[16px] text-[12px] text-[color:var(--tc-2a0d14)]"
    >
      {labelIndexes(points.length).map((i) => (
        <span
          key={i}
          className="absolute -translate-x-1/2 whitespace-nowrap"
          style={{ left: `${at(i)}%` }}
        >
          {hourly(points)
            ? hourFmt.format(points[i]?.at ?? 0)
            : dayFmt.format(points[i]?.at ?? 0)}
        </span>
      ))}
    </div>
  );
}

function Bubble({ x, y, text }: { x: number; y: number; text: string }) {
  return (
    <>
      <span
        aria-hidden="true"
        className="absolute z-[3] size-[13px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[color:var(--tc-e0164a)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--tc-e0164a)_25%,transparent)]"
        style={{ left: `${x}%`, top: `${y}%` }}
      />
      <span
        aria-hidden="true"
        className="dash-accent figures absolute z-[3] -translate-x-[85%] -translate-y-[calc(100%+12px)] rounded-[8px] px-[9px] py-[3px] text-[13px] font-semibold whitespace-nowrap text-white"
        style={{ left: `${x}%`, top: `${y}%` }}
      >
        {text}
      </span>
    </>
  );
}

function Grid({ W, H }: { W: number; H: number }) {
  return (
    <>
      {[1, 2, 3, 4].map((k) => (
        <line
          key={k}
          x1="0"
          x2={W}
          y1={(k / 5) * H}
          y2={(k / 5) * H}
          stroke="var(--tc-ecd5de)"
          strokeDasharray="3 4"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </>
  );
}

function NoSeries() {
  return (
    <p className="mt-[18px] rounded-[12px] bg-white/55 px-[14px] py-[12px] text-[14px] text-[color:var(--tc-3a2a31)]">
      The daily series appears once the chain index has counted protocol
      transactions. No figures are drawn without it.
    </p>
  );
}

const LINES = ["Total", "Flagged", "Both"] as const;
const CW = 520;
const CH = 160;

function OverviewChart({ points, range }: { points: Point[]; range: Range }) {
  const [mode, setMode] = useState<(typeof LINES)[number]>("Total");
  const series = useMemo(() => {
    let t = 0;
    let f = 0;
    return points.map((p) => {
      t += p.total;
      f += p.flagged;
      return { at: p.at, total: t, flagged: f };
    });
  }, [points]);
  const last = series.at(-1);
  const lead = mode === "Flagged" ? "flagged" : "total";
  const shown: ("total" | "flagged")[] =
    mode === "Both" ? ["total", "flagged"] : [lead];
  const step = niceStep(last?.[lead] ?? 0);
  const x = (i: number) =>
    series.length > 1 ? 6 + (i / (series.length - 1)) * (CW - 12) : CW / 2;
  const y = (v: number) => CH - (v / (step * 5)) * CH;
  return (
    <GlassPanel aria-labelledby="overview-title" className="pb-[14px]">
      <Head
        id="overview-title"
        sub="Cumulative protocol transactions, in total and flagged."
        aside={
          <Toggle
            label="Series"
            options={LINES}
            value={mode}
            onChange={setMode}
          />
        }
      >
        Transactions Overview
      </Head>
      {series.length ? (
        <div
          data-testid="analytics-overview"
          data-range={range}
          data-total={last?.total ?? 0}
        >
          <div className="mt-[24px] grid grid-cols-[40px_1fr] gap-x-[8px]">
            <Axis step={step} height={CH} />
            <div className="relative">
              <svg
                viewBox={`0 0 ${CW} ${CH}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={`${n(last?.total ?? 0)} protocol transactions, ${n(last?.flagged ?? 0)} flagged, over ${series.length} days.`}
                className="w-full overflow-visible"
                style={{ height: CH }}
              >
                <defs>
                  <linearGradient id="an-area" x1="0" x2="0" y1="0" y2="1">
                    <stop
                      offset="0"
                      stopColor="var(--tc-f2385f)"
                      stopOpacity="0.45"
                    />
                    <stop
                      offset="1"
                      stopColor="var(--tc-f2385f)"
                      stopOpacity="0.03"
                    />
                  </linearGradient>
                </defs>
                <Grid W={CW} H={CH} />
                {shown.map((key) => {
                  const d = smooth(series.map((p, i) => [x(i), y(p[key])]));
                  if (!d) return null;
                  const total = key === "total";
                  return (
                    <g key={key}>
                      {key === lead ? (
                        <path
                          d={`${d} L ${x(series.length - 1)} ${CH} L ${x(0)} ${CH} Z`}
                          fill="url(#an-area)"
                        />
                      ) : null}
                      <path
                        d={d}
                        fill="none"
                        stroke={total ? "var(--tc-e0164a)" : "var(--tc-8f0f2a)"}
                        strokeWidth="2.4"
                        strokeDasharray={
                          total || mode !== "Both" ? undefined : "6 4"
                        }
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  );
                })}
              </svg>
              {last ? (
                <Bubble
                  x={(x(series.length - 1) / CW) * 100}
                  y={(y(last[lead]) / CH) * 100}
                  text={n(last[lead])}
                />
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-[40px_1fr] gap-x-[8px]">
            <span />
            <Days points={points} at={(i) => (x(i) / CW) * 100} />
          </div>
        </div>
      ) : (
        <NoSeries />
      )}
    </GlassPanel>
  );
}

const BARS = ["Daily", "Cumulative"] as const;

function DailyChart({ points, range }: { points: Point[]; range: Range }) {
  const [mode, setMode] = useState<(typeof BARS)[number]>("Daily");
  const values = useMemo(() => {
    let run = 0;
    return points.map((p) => {
      run += p.total;
      return mode === "Daily" ? p.total : run;
    });
  }, [points, mode]);
  const step = niceStep(Math.max(0, ...values));
  const slot = (CW - 4) / Math.max(1, values.length);
  const bw = Math.max(1, Math.min(20, slot * 0.62));
  const cx = (i: number) => 2 + slot * (i + 0.5);
  const y = (v: number) => CH - (v / (step * 5)) * CH;
  const lastIx = values.length - 1;
  const last = values[lastIx] ?? 0;
  return (
    <GlassPanel aria-labelledby="daily-title" className="pb-[14px]">
      <Head
        id="daily-title"
        sub={`Protocol transactions per ${hourly(points) ? "hour" : "day"} of chain time.`}
        aside={
          <Toggle label="View" options={BARS} value={mode} onChange={setMode} />
        }
      >
        Daily Transactions
      </Head>
      {values.length ? (
        <div data-testid="analytics-daily" data-range={range} data-mode={mode}>
          <div className="mt-[24px] grid grid-cols-[40px_1fr] gap-x-[8px]">
            <Axis step={step} height={CH} />
            <div className="relative">
              <svg
                viewBox={`0 0 ${CW} ${CH}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={`${mode} protocol transactions over ${values.length} days; the last day shows ${n(last)}.`}
                className="w-full overflow-visible"
                style={{ height: CH }}
              >
                <defs>
                  <linearGradient id="an-bar" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="var(--tc-f07fa2)" />
                    <stop
                      offset="1"
                      stopColor="var(--tc-fbd3e0)"
                      stopOpacity="0.7"
                    />
                  </linearGradient>
                  <linearGradient id="an-bar-last" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="var(--tc-d0123f)" />
                    <stop offset="1" stopColor="var(--tc-f07fa2)" />
                  </linearGradient>
                </defs>
                <Grid W={CW} H={CH} />
                {values.map((v, i) => (
                  <rect
                    key={points[i]?.at ?? i}
                    x={cx(i) - bw / 2}
                    y={y(v)}
                    width={bw}
                    height={Math.max(0, CH - y(v))}
                    rx="2.5"
                    fill={i === lastIx ? "url(#an-bar-last)" : "url(#an-bar)"}
                  />
                ))}
              </svg>
              <Bubble
                x={(cx(lastIx) / CW) * 100}
                y={(y(last) / CH) * 100}
                text={n(last)}
              />
            </div>
          </div>
          <div className="grid grid-cols-[40px_1fr] gap-x-[8px]">
            <span />
            <Days points={points} at={(i) => (cx(i) / CW) * 100} />
          </div>
        </div>
      ) : (
        <NoSeries />
      )}
    </GlassPanel>
  );
}

const OUTCOMES = [
  ["active", "Active", "var(--tc-8f0f2a)"],
  ["repaid", "Repaid", "var(--tc-c4142f)"],
  ["refinanced", "Refinanced", "var(--tc-e2557a)"],
  ["defaulted", "Defaulted (claimed)", "var(--tc-f19ab3)"],
  ["unclassified", "Closed, unclassified", "var(--tc-f6c6d5)"],
] as const;

function Outcomes({ a }: { a: Analytics }) {
  const g = a.agreements;
  const total = OUTCOMES.reduce((s, [k]) => s + g[k], 0);
  const R = 52;
  const C = 2 * Math.PI * R;
  const arcs = OUTCOMES.reduce<{ k: string; len: number; at: number }[]>(
    (out, [k]) => {
      const prev = out.at(-1);
      out.push({
        k,
        len: total ? (g[k] / total) * C : 0,
        at: prev ? prev.at + prev.len : 0,
      });
      return out;
    },
    [],
  );
  return (
    <GlassPanel aria-labelledby="agreements-title">
      <Head
        id="agreements-title"
        sub="How every indexed agreement stands or ended."
      >
        Agreement Outcomes
      </Head>
      <div className="mt-[14px] flex flex-wrap items-center gap-x-[22px] gap-y-4">
        <div className="relative size-[150px] shrink-0">
          <svg
            viewBox="0 0 128 128"
            aria-hidden="true"
            className="size-full -rotate-90"
          >
            <circle
              cx="64"
              cy="64"
              r={R}
              fill="none"
              stroke="var(--tc-f6e3ea)"
              strokeWidth="22"
            />
            {arcs.map((s, i) => (
              <circle
                key={s.k}
                cx="64"
                cy="64"
                r={R}
                fill="none"
                stroke={OUTCOMES[i]?.[2]}
                strokeWidth="22"
                strokeDasharray={`${s.len} ${C - s.len}`}
                strokeDashoffset={-s.at}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              className="figures text-[26px] leading-[30px] font-bold text-[color:var(--tc-1e0a10)]"
              data-figure="originated"
            >
              {g.originated}
            </span>
            <span className="text-[13px] text-[color:var(--tc-3a2a31)]">
              Opened
            </span>
          </div>
        </div>
        <dl className="flex min-w-[200px] flex-1 flex-col gap-[7px] text-[14px]">
          {OUTCOMES.map(([k, label, color]) => (
            <div key={k} className="flex items-center gap-[9px]">
              <dt className="flex flex-1 items-center gap-[9px] text-[color:var(--tc-2a0d14)]">
                <span
                  className="size-[11px] shrink-0 rounded-full"
                  style={{ background: color }}
                />
                {label}
              </dt>
              <dd
                className="figures w-[26px] text-right font-semibold"
                data-figure={k}
              >
                {g[k]}
              </dd>
              <dd className="figures w-[50px] text-right text-[color:var(--tc-5a464e)]">
                {total ? `${((g[k] / total) * 100).toFixed(1)}%` : "—"}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <dl className="mt-[14px] grid grid-cols-2 gap-[10px]">
        <div className="dash-tile relative rounded-[12px] px-[12px] py-[8px]">
          <dt className="text-[13px] text-[color:var(--tc-5a464e)]">
            Partial repayments
          </dt>
          <dd className="figures text-[18px] font-bold" data-figure="partial">
            {g.partialRepayments}
          </dd>
        </div>
        <div className="dash-tile relative rounded-[12px] px-[12px] py-[8px]">
          <dt className="text-[13px] text-[color:var(--tc-5a464e)]">
            Position sales
          </dt>
          <dd
            className="figures text-[18px] font-bold"
            data-figure="assignments"
          >
            {g.assignments}
          </dd>
        </div>
      </dl>
    </GlassPanel>
  );
}

type Asset = Analytics["assets"][number];

function mainAsset(a: Analytics): Asset | undefined {
  return a.assets.find((x) => assetName(x.unit) === "tUSDM") ?? a.assets[0];
}

const coverageOf = (asset: Asset | undefined) =>
  asset?.reserveCoverageBps == null
    ? null
    : Number(asset.reserveCoverageBps) / 100;

function Coverage({ a }: { a: Analytics }) {
  const asset = mainAsset(a);
  const pct = coverageOf(asset);
  const frac = pct === null ? 0 : Math.min(1, pct / 100);
  const arc = Math.PI * 80;
  return (
    <GlassPanel aria-labelledby="coverage-title" className="flex flex-col">
      <Head
        id="coverage-title"
        sub="Protection reserves locked against outstanding debt."
      >
        Reserve Coverage
      </Head>
      <div className="relative mx-auto mt-[18px] w-full max-w-[250px]">
        <svg viewBox="0 0 200 112" aria-hidden="true" className="w-full">
          <defs>
            <linearGradient id="an-gauge" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="var(--tc-8f0f2a)" />
              <stop offset="1" stopColor="var(--tc-f0507a)" />
            </linearGradient>
          </defs>
          <path
            d="M 20 100 A 80 80 0 0 1 180 100"
            fill="none"
            stroke="var(--tc-f3dbe3)"
            strokeWidth="20"
            strokeLinecap="round"
          />
          {frac > 0 ? (
            <path
              d="M 20 100 A 80 80 0 0 1 180 100"
              fill="none"
              stroke="url(#an-gauge)"
              strokeWidth="20"
              strokeLinecap="round"
              strokeDasharray={`${frac * arc} ${arc}`}
            />
          ) : null}
        </svg>
        <p className="figures absolute inset-x-0 bottom-[2px] text-center text-[30px] leading-[34px] font-bold text-[color:var(--tc-1e0a10)]">
          {pct === null ? "—" : `${pct.toFixed(1)}%`}
        </p>
      </div>
      <div className="mt-[12px] flex justify-center">
        <StatusPill tone={pct === null ? "grey" : "rose"} className={pillCase}>
          {asset
            ? `${units(asset.activeReserves)} in reserves`
            : "No loan asset indexed"}
        </StatusPill>
      </div>
      <p className="mt-auto pt-[12px] text-center text-[13px] text-[color:var(--tc-5a464e)]">
        {pct === null || !asset
          ? "No debt is outstanding."
          : `Against ${units(asset.outstandingDebt)} of outstanding debt.`}
      </p>
    </GlassPanel>
  );
}

const th = "py-[7px] pr-3 font-semibold";
const td = "py-[9px] pr-3";

function Markets({ a }: { a: Analytics }) {
  return (
    <GlassPanel
      aria-labelledby="assets-title"
      className="lg:col-span-2 2xl:col-span-1"
    >
      <Head
        id="assets-title"
        sub="Lending per loan asset, from indexed agreements."
      >
        Markets by Asset
      </Head>
      <ScrollRegion
        className="mt-[8px] overflow-x-auto"
        label="Figures by asset"
      >
        <table
          className="figures w-full min-w-[520px] text-[14px] text-[color:var(--tc-2a0d14)]"
          data-testid="asset-table"
        >
          <thead>
            <tr className="border-b border-[color:var(--tc-ead3dc)] text-left text-[13px] text-[color:var(--tc-5a464e)]">
              <th scope="col" className={th}>
                Asset
              </th>
              <th scope="col" className={th}>
                Opened
              </th>
              <th scope="col" className={th}>
                Principal lent
              </th>
              <th scope="col" className={th}>
                Outstanding debt
              </th>
              <th scope="col" className={th}>
                Reserves locked
              </th>
              <th scope="col" className="py-[7px] font-semibold">
                Reserve coverage
              </th>
            </tr>
          </thead>
          <tbody>
            {a.assets.map((x) => (
              <tr
                key={x.unit}
                data-asset={x.unit}
                className="border-b border-[color:var(--tc-f0e2e8)] last:border-0"
              >
                <th scope="row" className={cn(td, "text-left font-semibold")}>
                  <span className="flex items-center gap-[8px]">
                    <span className="grid size-[24px] place-items-center rounded-full bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-c4142f)]">
                      <Coins aria-hidden className="size-[14px]" />
                    </span>
                    {assetName(x.unit)}
                  </span>
                </th>
                <td className={td}>{x.originated}</td>
                <td className={td}>{units(x.originatedPrincipal)}</td>
                <td className={td}>{units(x.outstandingDebt)}</td>
                <td className={td}>{units(x.activeReserves)}</td>
                <td className="py-[9px]">
                  <span
                    className="inline-block rounded-[10px] bg-[#d5f2db] px-[9px] py-[3px] text-center text-[13px] leading-[15px] font-semibold text-[#17702f]"
                    data-testid="reserve-coverage"
                  >
                    {x.reserveCoverageBps === null ? (
                      "no debt outstanding"
                    ) : (
                      <>
                        {(Number(x.reserveCoverageBps) / 100).toFixed(2)}%{" "}
                        <span className="block font-medium">of debt</span>
                      </>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <dl className="mt-[12px] grid gap-[10px] sm:grid-cols-3">
        <div className="dash-tile relative rounded-[12px] px-[12px] py-[8px]">
          <dt className="text-[13px] text-[color:var(--tc-5a464e)]">
            Collateral locked
          </dt>
          <dd
            className="figures text-[15px] font-bold whitespace-nowrap"
            data-figure="collateral"
          >
            {ada(a.activeCollateralLovelace)}
          </dd>
        </div>
        <div className="dash-tile relative rounded-[12px] px-[12px] py-[8px]">
          <dt className="text-[13px] text-[color:var(--tc-5a464e)]">
            Open lending offers
          </dt>
          <dd className="figures text-[15px] font-bold">{a.openOffers}</dd>
        </div>
        <div className="dash-tile relative rounded-[12px] px-[12px] py-[8px]">
          <dt className="text-[13px] text-[color:var(--tc-5a464e)]">
            Protection commitments
          </dt>
          <dd className="figures text-[15px] font-bold">{a.openProtection}</dd>
        </div>
      </dl>
    </GlassPanel>
  );
}

function Insight({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-center gap-[12px] py-[4px] lg:border-l lg:border-[color:var(--tc-ead3dc)] lg:pl-[20px]">
      <Icon
        aria-hidden
        className="size-[30px] shrink-0 text-[color:var(--tc-c4142f)]"
        strokeWidth={1.8}
      />
      <div className="min-w-0">
        <p className="text-[15px] leading-[20px] font-bold text-[color:var(--tc-1e0a10)]">
          {title}
        </p>
        <p className="text-[13px] leading-[18px] text-[color:var(--tc-3a2a31)]">
          {children}
        </p>
      </div>
    </li>
  );
}

function Recent({ a, network }: { a: Analytics; network?: string }) {
  return (
    <GlassPanel aria-labelledby="recent-title">
      <Head id="recent-title" sub="The newest confirmed protocol transactions.">
        Recent Confirmations
      </Head>
      {a.recent.length ? (
        <ul className="mt-[8px] flex flex-col" data-testid="recent">
          {a.recent.map((t) => {
            const external = explorerLink(network, "transaction", t.txHash);
            return (
              <li
                key={`${t.txHash}-${t.action}-${t.loanId}`}
                data-recent={t.txHash}
                className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-1 border-b border-[color:var(--tc-f0e2e8)] py-[10px] text-[14px] text-[color:var(--tc-2a0d14)] last:border-0"
              >
                <span>
                  <StatusPill tone="rose" className={pillCase}>
                    {ACTION_LABEL[t.action] ?? t.action}
                  </StatusPill>
                  {t.detail ? (
                    <span className="text-[color:var(--tc-5a464e)]">
                      {` (${ACTION_LABEL[t.detail] ?? t.detail})`}
                    </span>
                  ) : null}
                </span>
                <span className="figures text-[13px] text-[color:var(--tc-5a464e)]">
                  block {t.blockHeight} · {slotDate(t.slot)} ·{" "}
                  <Link
                    to={`/app/explorer?q=${t.txHash}`}
                    className="font-semibold text-[color:var(--tc-a3112e)] underline"
                  >
                    {short(t.txHash)}
                  </Link>
                  {external ? (
                    <>
                      {" "}
                      ·{" "}
                      <a
                        href={external}
                        target="_blank"
                        rel="noreferrer"
                        className="underline"
                      >
                        Cardanoscan (Preprod)
                      </a>
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-[8px] text-[14px]" data-testid="recent">
          No protocol transactions are indexed yet.
        </p>
      )}
    </GlassPanel>
  );
}

/** Downloads the figures exactly as the server returned them. */
function exportReport(a: Analytics) {
  const blob = new Blob([JSON.stringify(a, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `cushionlend-analytics-block-${a.coverage.indexedHeight ?? "unknown"}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Title() {
  return (
    <div className="min-w-[280px] flex-1">
      <h1 className="flex items-center gap-[10px] text-[32px] leading-[40px] font-bold tracking-[-0.02em] text-[color:var(--tc-1e0a10)]">
        Analytics
        <ChartColumn
          aria-hidden
          className="size-[30px] text-[color:var(--tc-c4142f)]"
          strokeWidth={2.2}
        />
      </h1>
      <p className="mt-[2px] text-[15px] text-[color:var(--tc-3a2a31)]">
        On-chain analytics for protocol usage and health, from confirmed and
        indexed agreements. Nothing here is estimated.
      </p>
    </div>
  );
}

/** Indexed protocol aggregates with their coverage; never estimated. */
export default function AnalyticsPage() {
  const analytics = useAnalytics();
  const network = useNetworkInfo().data?.network;
  const [range, setRange] = useState<Range>("30D");
  const days = RANGES.find((r) => r.id === range)?.days ?? 30;
  const tx = analytics.data?.transactions ?? null;
  const all = useMemo<Point[]>(() => {
    if (!tx?.daily?.length) return [];
    const end = slotMs(tx.endSlot) ?? 0;
    return tx.daily.map((d, i) => ({
      at: end - (tx.daily.length - 1 - i) * DAY,
      total: d.total,
      flagged: d.flagged,
    }));
  }, [tx]);
  // The last day comes by hour; longer ranges by day.
  const hours = useMemo<Point[]>(() => {
    if (!tx?.hourly?.length) return [];
    const end = slotMs(tx.endSlot) ?? 0;
    return tx.hourly.map((h, i) => ({
      at: end - ((tx.hourly?.length ?? 0) - 1 - i) * 3_600_000,
      total: h.total,
      flagged: h.flagged,
    }));
  }, [tx]);
  const points = useMemo(
    () => (days === 1 && hours.length ? hours : all.slice(-days)),
    [all, hours, days],
  );
  const inRange = points.reduce((s, p) => s + p.total, 0);
  const before =
    all.length >= days * 2
      ? all.slice(-days * 2, -days).reduce((s, p) => s + p.total, 0)
      : null;
  const change =
    before === null || before === 0
      ? null
      : ((inRange - before) / before) * 100;

  if (analytics.isPending)
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Title />
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  if (analytics.isError)
    return (
      <div className="flex flex-col gap-[16px]">
        <Title />
        <RetryPanel
          title="Analytics are unavailable"
          message={`${analytics.error.message} No figures are shown without the chain index.`}
          onRetry={() => void analytics.refetch()}
        />
      </div>
    );
  const a = analytics.data;
  const g = a.agreements;
  const c = a.coverage;
  const healthy = c.complete && !c.stale;
  const indexedPct =
    c.indexedHeight != null && c.tipHeight
      ? Math.min(100, (c.indexedHeight / c.tipHeight) * 100)
      : null;
  const asset = mainAsset(a);
  const coveragePct = coverageOf(asset);
  const collateral = (Number(a.activeCollateralLovelace) / 1e6).toLocaleString(
    "en-US",
    { maximumFractionDigits: 2 },
  );
  return (
    <div className="flex flex-col gap-[16px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Title />
        <div className="flex shrink-0 flex-wrap items-center gap-[12px] pt-[4px]">
          <Toggle
            label="Range"
            options={RANGE_IDS}
            value={range}
            onChange={setRange}
          />
          <button
            type="button"
            onClick={() => exportReport(a)}
            className="inline-flex h-[40px] items-center gap-[8px] rounded-full border border-[color:var(--tc-e36a86)] bg-white/70 px-[16px] text-[14.5px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white"
          >
            <Download aria-hidden className="size-[17px]" />
            Export Report
          </button>
          <Link
            to="/app/present"
            data-testid="open-presenter"
            className="dash-accent inline-flex h-[40px] items-center gap-[8px] rounded-full px-[16px] text-[14.5px] font-semibold"
          >
            <MonitorPlay aria-hidden className="size-[17px]" />
            Presenter screen
          </Link>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <CoverageNote coverage={c} />
        {a.truncated ? (
          <p role="alert" className="text-sm text-warning">
            More records exist than one page reads; figures are partial.
          </p>
        ) : null}
      </div>

      <div className="grid gap-[14px] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Kpi
          art
          icon={LockKeyhole}
          label="Collateral Locked"
          value={`${collateral} ADA`}
          foot={
            <StatusPill tone="rose" className={pillCase}>
              {g.active} active loans
            </StatusPill>
          }
        />
        <Kpi
          icon={Layers}
          label="Agreements"
          value={n(g.originated)}
          foot={
            <StatusPill tone="grey" className={pillCase}>
              {g.closed} closed
            </StatusPill>
          }
        />
        <Kpi
          icon={ArrowLeftRight}
          label="Transactions"
          value={tx ? n(inRange) : "—"}
          testId="analytics-transactions"
          foot={
            change !== null ? (
              <span className="flex items-center gap-[6px]">
                <Change value={change} />
                <span className="text-[13px] text-[color:var(--tc-5a464e)]">
                  {range}
                </span>
              </span>
            ) : (
              <span className="text-[13px] text-[color:var(--tc-5a464e)]">
                {tx
                  ? hourly(points)
                    ? `${points.length} hours of chain time`
                    : `${points.length} days of chain time`
                  : "Not indexed yet"}
              </span>
            )
          }
        />
        <Kpi
          icon={Store}
          label="Open Offers"
          value={n(a.openOffers)}
          foot={
            <StatusPill tone="grey" className={pillCase}>
              {a.openProtection} protection
            </StatusPill>
          }
        />
        <Kpi
          icon={ShieldCheck}
          label="Index Health"
          value={indexedPct === null ? "—" : `${indexedPct.toFixed(2)}%`}
          foot={
            <StatusPill tone={healthy ? "green" : "amber"} className={pillCase}>
              {healthy ? (
                <CircleCheck aria-hidden className="size-[14px]" />
              ) : (
                <TriangleAlert aria-hidden className="size-[14px]" />
              )}
              {healthy ? "Operational" : c.stale ? "Stale" : "Partial"}
            </StatusPill>
          }
        />
      </div>

      <div className="grid gap-[16px] xl:grid-cols-2">
        <OverviewChart points={points} range={range} />
        <DailyChart points={points} range={range} />
      </div>

      <div className="grid gap-[16px] lg:grid-cols-2 2xl:grid-cols-[1.05fr_0.8fr_1.4fr]">
        <Outcomes a={a} />
        <Coverage a={a} />
        <Markets a={a} />
      </div>

      <GlassPanel aria-labelledby="insights-title" className="py-[14px]">
        <div className="flex flex-col gap-[14px] lg:flex-row lg:items-center">
          <h2
            id="insights-title"
            className="flex shrink-0 items-center gap-[10px] text-[20px] font-bold text-[color:var(--tc-5c0a1c)] lg:pr-[8px]"
          >
            <Lightbulb
              aria-hidden
              className="size-[28px] text-[color:var(--tc-c4142f)]"
              strokeWidth={1.8}
            />
            Key Insights
          </h2>
          <ul className="grid flex-1 gap-[12px] lg:grid-cols-3">
            <Insight
              icon={Activity}
              title={
                change !== null
                  ? `Transactions ${change >= 0 ? "up" : "down"} ${Math.abs(change).toFixed(1)}% (${range})`
                  : `${tx ? n(inRange) : "No"} transactions (${range})`
              }
            >
              {change !== null
                ? days === 1
                  ? "Against the day of chain time before."
                  : `Against the ${days} days of chain time before.`
                : "Counted from the chain index."}
            </Insight>
            <Insight
              icon={Layers}
              title={`${g.active} of ${g.originated} agreements active`}
            >
              {g.repaid} repaid, {g.refinanced} refinanced, {g.defaulted}{" "}
              claimed after default.
            </Insight>
            <Insight
              icon={ShieldCheck}
              title={
                coveragePct === null
                  ? "No debt outstanding"
                  : `Reserve coverage at ${coveragePct.toFixed(1)}%`
              }
            >
              Protection reserves against outstanding{" "}
              {asset ? assetName(asset.unit) : "loan"} debt.
            </Insight>
          </ul>
        </div>
      </GlassPanel>

      <Recent a={a} network={network} />
    </div>
  );
}
