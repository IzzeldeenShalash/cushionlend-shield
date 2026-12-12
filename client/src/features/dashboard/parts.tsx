import {
  ArrowDownToLine,
  ArrowUp,
  ChevronRight,
  Info,
  Layers,
  type LucideIcon,
  RefreshCw,
  ShieldPlus,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { motion } from "motion/react";
import { type HTMLAttributes, type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";
import totalArt from "../../assets/dashboard/total-wave.webp";
import { Skeleton } from "../../components/ui/primitives";
import { useT } from "../../i18n/context";
import { cn } from "../../lib/cn";
import { SPRING } from "../../lib/motion";
import type { Credit, RoleHistory } from "../analytics/model";
import { type LoanView, useLoanPositions } from "../loans/model";
import { NATIVE_LANE } from "../market/model";

/* Pieces shared by the dashboard and the portfolio (design/*-reference.png). */

/* ------------------------------------------------------------------ helpers */

export const TICKER = NATIVE_LANE.ticker;
export const SLOT_ZERO_MS = 1_655_683_200_000;
export const DAY = 86_400_000;

export type Role = "Lend" | "Borrow" | "Protect";
export const LETTER: Record<Role, string> = {
  Lend: "L",
  Borrow: "B",
  Protect: "P",
};

export const isNative = (unit: string) => unit === NATIVE_LANE.principalUnit;
export const tokens = (n: bigint) => n.toLocaleString("en-US");
export const ref = (role: Role, id: string) =>
  `#${LETTER[role]}-${id.slice(0, 4).toUpperCase()}`;
export const slotMs = (slot: string | null) =>
  slot === null ? null : SLOT_ZERO_MS + Number(slot) * 1000;
export const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);

/** part/whole as a signed percentage with `digits` decimals, exact integers. */
export function percent(
  part: bigint,
  whole: bigint,
  digits = 2,
): string | null {
  if (whole <= 0n) return null;
  const scale = 10n ** BigInt(digits);
  const v = (part * 100n * scale) / whole;
  const abs = v < 0n ? -v : v;
  const sign = v < 0n ? "−" : "+";
  const frac = digits
    ? `.${(abs % scale).toString().padStart(digits, "0")}`
    : "";
  return `${sign}${abs / scale}${frac}%`;
}

export function ago(ms: number, now: number): string {
  const seconds = (ms - now) / 1000;
  const abs = Math.abs(seconds);
  if (abs >= 86_400 && abs < 2 * 86_400)
    return seconds < 0 ? "Yesterday" : "Tomorrow";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["second", 1],
    ["minute", 60],
    ["hour", 3600],
    ["day", 86_400],
    ["week", 604_800],
    ["month", 2_629_800],
    ["year", 31_557_600],
  ];
  let pick: [Intl.RelativeTimeFormatUnit, number] = ["second", 1];
  for (const u of units) if (abs >= u[1]) pick = u;
  return rtf.format(Math.round(seconds / pick[1]), pick[0]);
}

/* ---------------------------------------------------------------- primitives */

export function Panel({
  className,
  children,
  ...rest
}: { className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn(
        "dash-glass relative min-w-0 rounded-[18px] px-[20px] pt-[12px] pb-[14px]",
        className,
      )}
      {...rest}
    >
      {children}
    </section>
  );
}

export function Title({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="flex items-center gap-[9px] text-[18px] leading-[26px] font-semibold text-[color:var(--tc-2a0d14)]"
    >
      {children}
    </h2>
  );
}

export function ViewAll({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      aria-label={label}
      className="rounded-[9px] bg-[color:var(--tc-f9dfe7)] px-[10px] py-[3px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-[color:var(--tc-a3112e)] hover:text-white"
    >
      View All
    </Link>
  );
}

export function InfoTip({ text }: { text: string }) {
  return (
    <span title={text} className="inline-flex">
      <Info
        aria-hidden="true"
        strokeWidth={1.8}
        className="size-[18px] text-[color:var(--tc-2a1218)]"
      />
      <span className="sr-only">{text}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ figures */

export type Figures = {
  loading: boolean;
  connected: boolean;
  total: bigint;
  lending: { amount: bigint; count: number };
  borrowing: { amount: bigint; count: number };
  protecting: { amount: bigint; count: number };
  earnings: bigint;
  capital: bigint;
  active: { role: Role; loan: LoanView }[];
};

export function useFigures(address: string | null): Figures {
  const positions = useLoanPositions(address);
  return useMemo(() => {
    const empty = { amount: 0n, count: 0 };
    const p = positions.data;
    if (!address || !p)
      return {
        loading: Boolean(address) && positions.isPending,
        connected: Boolean(address),
        total: 0n,
        lending: empty,
        borrowing: empty,
        protecting: empty,
        earnings: 0n,
        capital: 0n,
        active: [],
      };
    const live = (xs: LoanView[]) => xs.filter((l) => l.status === "active");
    const lending = live(p.lending);
    const borrowing = live(p.borrowing);
    const protecting = live(p.protecting);
    const native = (xs: LoanView[]) =>
      xs.filter((l) => isNative(l.principalAsset));
    const mine = (l: LoanView) =>
      l.protectors.filter((x) => x.protector === p.paymentKeyHash);
    const reserves = sum(
      native(protecting).flatMap((l) =>
        mine(l).map((x) => BigInt(x.remainingReserve)),
      ),
    );
    const premiums = sum(
      native(protecting).flatMap((l) =>
        mine(l).map((x) => BigInt(x.premiumPaid)),
      ),
    );
    const unique = new Map<string, LoanView>();
    for (const l of [...lending, ...borrowing, ...protecting])
      unique.set(l.loanId, l);
    return {
      loading: false,
      connected: true,
      total: sum(
        native([...unique.values()]).map((l) => BigInt(l.originalPrincipal)),
      ),
      lending: {
        amount: sum(native(lending).map((l) => BigInt(l.remainingDebt))),
        count: lending.length,
      },
      borrowing: {
        amount: sum(native(borrowing).map((l) => BigInt(l.remainingDebt))),
        count: borrowing.length,
      },
      protecting: { amount: reserves, count: protecting.length },
      earnings:
        sum(native(lending).map((l) => BigInt(l.originalInterest))) + premiums,
      capital:
        sum(native(lending).map((l) => BigInt(l.originalPrincipal))) + reserves,
      active: [
        ...lending.map((loan) => ({ role: "Lend" as const, loan })),
        ...borrowing.map((loan) => ({ role: "Borrow" as const, loan })),
        ...protecting.map((loan) => ({ role: "Protect" as const, loan })),
      ],
    };
  }, [address, positions.data, positions.isPending]);
}

/** Principal of the wallet's native-lane agreements over time, from history. */
export type Span = { start: number; end: number; principal: bigint };

export function spans(credit: Credit | undefined): Span[] {
  if (!credit) return [];
  const seen = new Map<string, Span>();
  for (const role of [credit.borrower, credit.lender, credit.protector])
    for (const l of role.loans) {
      const start = slotMs(l.createdSlot);
      if (start === null || !isNative(l.asset)) continue;
      seen.set(l.loanId, {
        start,
        end: slotMs(l.closedSlot) ?? Number.POSITIVE_INFINITY,
        principal: BigInt(l.principal),
      });
    }
  return [...seen.values()];
}

export const valueAt = (xs: Span[], t: number) =>
  sum(xs.filter((s) => s.start <= t && t < s.end).map((s) => s.principal));

/* ---------------------------------------------------------------- stat cards */

export function StatCard({
  icon: Icon,
  className,
  compact,
  label,
  to,
  value,
  sub,
  extra,
  wide = false,
  loading,
  variant = "dashboard",
  unit = TICKER,
}: {
  icon: LucideIcon;
  /** Size overrides for one page's design. */
  className?: string;
  /** A smaller title, for a row of narrow cards. */
  compact?: boolean;
  label: string;
  to?: string;
  value: string | null;
  sub: ReactNode;
  /** A second line under `sub` (the portfolio's weekly change). */
  extra?: ReactNode;
  wide?: boolean;
  loading: boolean;
  /** Spacing of the dashboard or the portfolio design. */
  variant?: "dashboard" | "portfolio" | "activity";
  /** The value's unit; null for plain counts. */
  unit?: string | null;
}) {
  const big = variant === "activity";
  const folio = variant === "portfolio" || big;
  const body = (
    <>
      {wide ? (
        <img
          src={totalArt}
          alt=""
          className="dash-art-edge absolute top-0 right-0 h-full w-[44%] object-cover object-left"
        />
      ) : null}
      <div className="relative flex h-[22px] items-center gap-[clamp(5px,5cqi,8px)]">
        <Icon
          aria-hidden="true"
          strokeWidth={1.7}
          className={cn(
            "shrink-0 text-[color:var(--tc-b3123a)]",
            big ? "size-[26px]" : "size-[clamp(18px,17cqi,24px)]",
          )}
        />
        <h2
          className={cn(
            "truncate font-medium text-[color:var(--tc-2a1218)] max-sm:text-[13px]",
            big
              ? compact
                ? "text-[14px] tracking-[-0.01em]"
                : "text-[15.5px]"
              : // Narrow tiles shrink the title to fit, not truncate it.
                "text-[clamp(11px,10.5cqi,13.5px)]",
          )}
        >
          {label}
        </h2>
        {to ? (
          <ChevronRight
            aria-hidden="true"
            strokeWidth={2}
            className="ml-auto size-[17px] shrink-0 text-[color:var(--tc-2a1218)]"
          />
        ) : null}
      </div>
      <div
        className={cn(
          "relative",
          folio ? (wide ? "mt-[16px]" : "mt-[12px]") : "mt-[14px]",
        )}
      >
        {loading ? (
          <Skeleton className="h-[30px] w-32" />
        ) : (
          <p
            className={cn(
              "figures flex h-[30px] items-baseline leading-[30px] tracking-[-0.01em] whitespace-nowrap",
              folio && (wide || big) && "h-[36px] text-[34px] leading-[36px]",
              wide
                ? "text-[30px] font-bold text-[color:var(--tc-1e0a10)]"
                : folio
                  ? // Sized to the tile, so a narrow tile keeps its padding.
                    "text-[clamp(18px,18.5cqi,24px)] font-bold text-[color:var(--tc-1e0a10)]"
                  : "text-[24px] font-semibold text-[color:var(--tc-3a2b32)]",
              big && !wide && "text-[32px]",
              "max-sm:h-[28px] max-sm:text-[22px] max-sm:leading-[28px]",
            )}
          >
            {value ?? "—"}
            {value !== null && unit ? (
              <span className="ml-[5px] text-[clamp(11px,10cqi,13px)] font-medium tracking-normal text-[color:var(--tc-3a2a31)]">
                {unit}
              </span>
            ) : null}
          </p>
        )}
        <p
          className={cn(
            // Two lines where tiles are narrow; one line in the wide layout.
            "line-clamp-2 min-h-[17px] text-[14px] leading-[17px] max-sm:text-[12.5px] max-sm:leading-[16px] text-[color:var(--tc-3a2a31)] 2xl:line-clamp-1 2xl:flex 2xl:h-[17px] 2xl:items-center 2xl:overflow-hidden 2xl:whitespace-nowrap",
            wide && "max-w-[66%] 2xl:max-w-none",
            folio ? (wide ? "mt-[12px]" : "mt-[6px]") : "mt-[9px]",
          )}
        >
          {sub}
        </p>
        {extra ? (
          <p className="mt-[7px] flex h-[17px] items-center overflow-hidden text-[14px] leading-[17px] whitespace-nowrap">
            {extra}
          </p>
        ) : null}
      </div>
    </>
  );
  const style = cn(
    "dash-glass @container relative block h-full min-w-0 overflow-hidden rounded-[18px] px-[20px] pb-[14px] hover:shadow-[var(--shadow-lift)] max-sm:px-[13px] max-sm:pb-[12px]",
    big
      ? "pt-[22px] 2xl:h-[138px]"
      : folio
        ? "pt-[17px] 2xl:h-[138px]"
        : "pt-[19px] 2xl:h-[128px]",
    className,
  );
  return to ? (
    <MotionLink
      to={to}
      className={cn(style, "motion-lift")}
      whileHover={{ y: -4 }}
      whileTap={{ scale: 0.985 }}
      transition={SPRING}
    >
      {body}
    </MotionLink>
  ) : (
    <div className={style}>{body}</div>
  );
}

/** A router link that lifts on a damped spring under the pointer. */
const MotionLink = motion.create(Link);

export function Trend({
  change,
  against,
}: {
  change: string | null;
  against?: string;
}) {
  const t = useT();
  if (change === null) return <span>{t("trend.none")}</span>;
  const down = change.startsWith("−");
  const Icon = down ? TrendingDown : ArrowUp;
  return (
    <span className="inline-flex items-center gap-[6px]">
      <span
        className={cn(
          "inline-flex items-center gap-[3px] font-semibold",
          down ? "text-danger" : "text-[#1b6e31]",
        )}
      >
        <Icon aria-hidden="true" strokeWidth={2.4} className="size-[15px]" />
        {change}
      </span>
      {t("trend.vs", { period: against ?? t("trend.lastWeek") })}
    </span>
  );
}

/* -------------------------------------------------------------- performance */

export const RANGES = [
  { id: "1D", ms: DAY },
  { id: "7D", ms: 7 * DAY },
  { id: "30D", ms: 30 * DAY },
  { id: "90D", ms: 90 * DAY },
  { id: "1Y", ms: 365 * DAY },
  { id: "All", ms: 0 },
] as const;
export type RangeId = (typeof RANGES)[number]["id"];

/**
 * A smooth line through the points that never overshoots them (monotone
 * cubic, Fritsch–Carlson), so the curve never shows a value the data lacks.
 */
export function smooth(points: [number, number][]): string {
  const n = points.length;
  if (n < 2) return "";
  const at = (i: number): [number, number] => points[i] ?? [0, 0];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = at(i);
    const [x1, y1] = at(i + 1);
    slope.push(x1 === x0 ? 0 : (y1 - y0) / (x1 - x0));
  }
  const m = (i: number) => slope[i] ?? 0;
  const tangent = Array.from({ length: n }, (_, i) => {
    if (i === 0) return m(0);
    if (i === n - 1) return m(n - 2);
    return m(i - 1) * m(i) <= 0 ? 0 : (m(i - 1) + m(i)) / 2;
  });
  for (let i = 0; i < n - 1; i++) {
    if (m(i) === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = (tangent[i] ?? 0) / m(i);
    const b = (tangent[i + 1] ?? 0) / m(i);
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      tangent[i] = k * a * m(i);
      tangent[i + 1] = k * b * m(i);
    }
  }
  let d = `M${at(0)[0]},${at(0)[1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = at(i);
    const [x1, y1] = at(i + 1);
    const third = (x1 - x0) / 3;
    d += ` C${x0 + third},${y0 + (tangent[i] ?? 0) * third} ${x1 - third},${y1 - (tangent[i + 1] ?? 0) * third} ${x1},${y1}`;
  }
  return d;
}

export function tickLabel(t: number, range: RangeId): string {
  const d = new Date(t);
  if (range === "1D") return d.toLocaleTimeString("en-US", { hour: "numeric" });
  if (range === "7D")
    return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}

export function Performance({
  credit,
  connected,
  loading,
  ranges = ["1D", "7D", "30D", "90D", "All"],
  initial = "7D",
  className = "2xl:h-[250px]",
  title = "Portfolio Performance",
}: {
  title?: string;
  credit: Credit | undefined;
  connected: boolean;
  loading: boolean;
  ranges?: RangeId[];
  initial?: RangeId;
  className?: string;
}) {
  const [range, setRange] = useState<RangeId>(initial);
  const now = Date.now();
  const history = useMemo(() => spans(credit), [credit]);
  const series = useMemo(() => {
    const r = RANGES.find((x) => x.id === range) ?? RANGES[1];
    const earliest = history.length
      ? Math.min(...history.map((s) => s.start))
      : now - 7 * DAY;
    const from = r.ms ? now - r.ms : Math.min(earliest, now - DAY);
    const n = 42;
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = from + ((now - from) * i) / n;
      return { t, v: valueAt(history, t) };
    });
  }, [history, range, now]);

  const W = 580;
  const H = 182;
  const pad = { l: 62, r: 14, t: 10, b: 26 };
  const values = series.map((p) => Number(p.v));
  const max = Math.max(...values, 0);
  const min = Math.min(...values, max);
  // The top half of the plot stays empty for the value label, as in the
  // design, so the label never covers the line.
  const floor = Math.max(0, min - Math.max(max - min, max * 0.1, 1) * 0.15);
  const ceiling = max + Math.max(max - floor, 1) * 1.15;
  const step = niceStep((ceiling - floor) / 4);
  const lo = Math.floor(floor / step) * step;
  const hi = Math.max(lo + step * 4, Math.ceil(ceiling / step) * step);
  const x = (i: number) =>
    pad.l + ((W - pad.l - pad.r) * i) / (series.length - 1);
  const y = (v: number) =>
    pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / (hi - lo));
  const pts = series.map((p, i) => [x(i), y(Number(p.v))] as [number, number]);
  const line = smooth(pts);
  const area = `${line} L${x(series.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z`;
  const last = series[series.length - 1] ?? { t: now, v: 0n };
  const firstV = series[0]?.v ?? 0n;
  const change = percent(last.v - firstV, firstV);
  const ticks = Array.from(
    { length: Math.round((hi - lo) / step) + 1 },
    (_, k) => lo + k * step,
  );
  const xTicks = [0, 1, 2, 3, 4, 5, 6].map((k) =>
    Math.round(((series.length - 1) * k) / 6),
  );
  const end = pts[pts.length - 1] ?? [0, 0];
  const hasData = history.length > 0;

  return (
    <Panel aria-labelledby="perf-title" className={className}>
      <div className="flex flex-wrap items-center gap-3">
        <Title id="perf-title">
          {title}
          <InfoTip text="Principal of your tUSDM agreements over time, from the chain index" />
        </Title>
        <fieldset className="dash-tile relative ml-auto flex h-[34px] items-center gap-[2px] rounded-[17px] border-0 px-[5px]">
          <legend className="sr-only">Time range</legend>
          {RANGES.filter((r) => ranges.includes(r.id)).map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={range === r.id}
              onClick={() => setRange(r.id)}
              className={cn(
                "h-[25px] rounded-[13px] px-[10px] text-[14px] font-medium transition",
                range === r.id
                  ? "dash-accent"
                  : "text-[color:var(--tc-2a1218)] hover:bg-white",
              )}
            >
              {r.id}
            </button>
          ))}
        </fieldset>
      </div>
      {loading ? (
        <Skeleton className="mt-4 h-[170px] w-full" />
      ) : !connected || !hasData ? (
        <div className="mt-4 grid h-[170px] place-items-center rounded-[14px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/40 p-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
          {connected
            ? "No agreements yet. Your principal over time appears here once you lend, borrow or protect."
            : "Connect a wallet to chart the principal of your agreements over time."}
        </div>
      ) : (
        <div className="relative mt-[8px]">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={`Principal in your agreements over ${range}: ${tokens(last.v)} ${TICKER} now${change ? `, ${change} over the period` : ""}.`}
          >
            <defs>
              <linearGradient id="perf-fill" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0"
                  stopColor="var(--tc-c42a4c)"
                  stopOpacity="0.42"
                />
                <stop
                  offset="0.7"
                  stopColor="var(--tc-e9a6b8)"
                  stopOpacity="0.14"
                />
                <stop offset="1" stopColor="var(--tc-f3d3dd)" stopOpacity="0" />
              </linearGradient>
              <filter
                id="perf-glow"
                x="-5%"
                y="-20%"
                width="110%"
                height="140%"
              >
                <feGaussianBlur stdDeviation="2.2" />
              </filter>
            </defs>
            {ticks.map((t) => (
              <text
                key={t}
                x={0}
                y={y(t) + 4.5}
                className="fill-[color:var(--tc-2a1218)] text-[13px]"
              >
                {Math.round(t).toLocaleString("en-US")}
              </text>
            ))}
            {xTicks.map((i) => (
              <text
                key={i}
                x={x(i)}
                y={H - 4}
                textAnchor="middle"
                className="fill-[color:var(--tc-2a1218)] text-[13px]"
              >
                {tickLabel(series[i]?.t ?? now, range)}
              </text>
            ))}
            <path d={area} fill="url(#perf-fill)" />
            <path
              d={line}
              fill="none"
              stroke="var(--tc-a3112e)"
              strokeOpacity="0.35"
              strokeWidth="6"
              filter="url(#perf-glow)"
            />
            <path
              d={line}
              fill="none"
              stroke="var(--tc-9e0f2c)"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <line
              x1={end[0]}
              x2={end[0]}
              y1={pad.t + 50}
              y2={end[1] - 8}
              stroke="var(--tc-9e0f2c)"
              strokeOpacity="0.45"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
            <circle
              cx={end[0]}
              cy={end[1]}
              r="5.5"
              fill="var(--tc-9e0f2c)"
              stroke="#fff"
              strokeWidth="2.5"
            />
          </svg>
          <div
            aria-hidden="true"
            className="dash-tile absolute rounded-[12px] px-[13px] py-[7px] text-center"
            style={{
              right: `${Math.max(0, ((W - end[0] - 64) / W) * 100)}%`,
              top: `${(pad.t / H) * 100 - 4}%`,
            }}
          >
            <p className="figures text-[15.5px] font-bold text-[color:var(--tc-1e0a10)]">
              {tokens(last.v)} {TICKER}
            </p>
            {change ? (
              <p
                className={cn(
                  "figures text-[13px] font-semibold",
                  change.startsWith("−") ? "text-danger" : "text-[#1b6e31]",
                )}
              >
                {change.replace(/^([+−])/, "$1 ")}
              </p>
            ) : null}
          </div>
        </div>
      )}
    </Panel>
  );
}

/* --------------------------------------------------------- active positions */

export const ROLE_ICON: Record<Role, LucideIcon> = {
  Lend: Layers,
  Borrow: Wallet,
  Protect: ShieldPlus,
};

export function positionDetail(role: Role, loan: LoanView, pkh: string | null) {
  const u = isNative(loan.principalAsset) ? TICKER : "CIP-113";
  if (role === "Protect") {
    const mine = loan.protectors.filter((p) => p.protector === pkh);
    const reserve = sum(mine.map((p) => BigInt(p.remainingReserve)));
    const premium = sum(mine.map((p) => BigInt(p.premiumPaid)));
    const pct = percent(premium, reserve, 1)?.replace("+", "") ?? "—";
    return `${tokens(reserve)} ${u} · ${pct} Premium`;
  }
  if (role === "Borrow") {
    const days = Math.max(
      1,
      Math.round((Number(loan.maturityMs) - Number(loan.startedAtMs)) / DAY),
    );
    return `${tokens(BigInt(loan.remainingDebt))} ${u} · ${days} ${days === 1 ? "day" : "days"}`;
  }
  const principal = BigInt(loan.originalPrincipal);
  const rate =
    percent(BigInt(loan.originalInterest), principal, 1)?.replace("+", "") ??
    "—";
  return `${tokens(principal)} ${u} · ${rate} yield`;
}

/* ---------------------------------------------------------- recent activity */

export type Event = {
  key: string;
  icon: LucideIcon;
  title: string;
  id: string;
  amount: bigint | null;
  sign: 1 | -1 | 0;
  ms: number;
};

export function events(credit: Credit | undefined): Event[] {
  if (!credit) return [];
  const out: Event[] = [];
  const add = (
    role: "borrower" | "lender" | "protector",
    history: RoleHistory,
  ) => {
    const r: Role =
      role === "lender" ? "Lend" : role === "borrower" ? "Borrow" : "Protect";
    for (const l of history.loans) {
      const native = isNative(l.asset);
      const principal = BigInt(l.principal);
      const owed = principal + BigInt(l.interest);
      const opened = slotMs(l.createdSlot);
      if (opened !== null)
        out.push({
          key: `${role}-${l.loanId}-open`,
          icon: ROLE_ICON[r],
          title:
            role === "borrower"
              ? "Loan Received"
              : role === "lender"
                ? "Lending Position Opened"
                : "Protection Provided",
          id: ref(r, l.loanId),
          amount: native && role !== "protector" ? principal : null,
          sign: role === "borrower" ? 1 : role === "lender" ? -1 : 0,
          ms: opened,
        });
      const closed = slotMs(l.closedSlot);
      if (closed === null) continue;
      const titles: Record<string, string> = {
        repaid: role === "protector" ? "Cover Released" : "Loan Repaid",
        defaulted:
          role === "protector"
            ? "Reserve Paid Out"
            : role === "lender"
              ? "Default Claimed"
              : "Loan Defaulted",
        refinanced: "Loan Refinanced",
      };
      out.push({
        key: `${role}-${l.loanId}-close`,
        icon:
          l.outcome === "repaid"
            ? ArrowDownToLine
            : l.outcome === "refinanced"
              ? RefreshCw
              : ShieldPlus,
        title: titles[l.outcome] ?? "Agreement Closed",
        id: ref(r, l.loanId),
        amount:
          native && l.outcome === "repaid" && role !== "protector"
            ? owed
            : null,
        sign: role === "lender" ? 1 : role === "borrower" ? -1 : 0,
        ms: closed,
      });
    }
  };
  add("borrower", credit.borrower);
  add("lender", credit.lender);
  add("protector", credit.protector);
  return out.sort((a, b) => b.ms - a.ms);
}

export function RecentActivity({
  credit,
  connected,
  loading,
  reserves,
  count = 3,
  rowClass = "h-[40px]",
  className = "2xl:h-[190px]",
}: {
  credit: Credit | undefined;
  connected: boolean;
  loading: boolean;
  count?: number;
  rowClass?: string;
  className?: string;
  /** A protector's committed reserve per position, from live positions. */
  reserves: Map<string, bigint>;
}) {
  const rows = events(credit).slice(0, count);
  const now = Date.now();
  return (
    <Panel aria-labelledby="recent-title" className={className}>
      <div className="flex items-center justify-between">
        <Title id="recent-title">Recent Activity</Title>
        <ViewAll to="/app/activity" label="View all activity" />
      </div>
      <ul className="mt-[6px] divide-y divide-[color:var(--tc-eee3e8)]">
        {loading ? (
          [0, 1, 2].map((i) => (
            <li key={i} className="py-[6px]">
              <Skeleton className="h-7 w-full" />
            </li>
          ))
        ) : rows.length ? (
          rows.map((e) => {
            const provided = e.title === "Protection Provided";
            const amount =
              e.amount ?? (provided ? (reserves.get(e.id) ?? null) : null);
            const sign = provided ? -1 : e.sign;
            return (
              <li
                key={e.key}
                className={cn("flex items-center gap-[8px]", rowClass)}
              >
                <span className="mr-[4px] grid size-[30px] shrink-0 place-items-center rounded-full bg-[color:var(--tc-fbe3ea)]">
                  <e.icon
                    aria-hidden="true"
                    strokeWidth={1.8}
                    className="size-[19px] text-[color:var(--tc-b3123a)]"
                  />
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px] text-[color:var(--tc-2a0d14)]">
                  {e.title} · {e.id}
                </span>
                <span
                  className={cn(
                    "figures shrink-0 text-[14px] font-semibold",
                    sign === 1
                      ? "text-[#1b6e31]"
                      : "text-[color:var(--tc-2a0d14)]",
                  )}
                >
                  {amount === null
                    ? ""
                    : `${sign === 1 ? "+" : sign === -1 ? "−" : ""}${tokens(amount)} ${TICKER}`}
                </span>
                <span className="w-[76px] shrink-0 text-right text-[13.5px] whitespace-nowrap text-[color:var(--tc-3a2a31)]">
                  {ago(e.ms, now)}
                </span>
              </li>
            );
          })
        ) : (
          <li className="py-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
            {connected
              ? "No confirmed activity for this wallet yet."
              : "Connect a wallet to see your confirmed activity."}
          </li>
        )}
      </ul>
    </Panel>
  );
}
