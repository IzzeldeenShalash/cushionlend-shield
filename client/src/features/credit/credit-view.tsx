import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  BadgeDollarSign,
  CalendarCheck,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  Check,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  Globe,
  History,
  IdCard,
  Landmark,
  Layers,
  type LucideIcon,
  Receipt,
  RefreshCw,
  Star,
  User,
  Workflow,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";
import { ScrollRegion } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import {
  type Credit,
  explorerLink,
  type RoleHistory,
} from "../analytics/model";
import {
  DAY,
  Panel,
  ROLE_ICON,
  type Role,
  StatCard,
  slotMs,
  smooth,
  TICKER,
  tokens,
} from "../dashboard/parts";
import { shortAddress } from "../xray/model";
import { GRADE_SCALE, grade } from "./grade";

/**
 * The designed Credit Passport (design/credit-reference.png). Every figure is
 * read from the address's indexed agreements: no score, rating or identity.
 */

/* ------------------------------------------------------------------ pieces */

function Head({
  id,
  children,
  sub,
  icon: Icon,
}: {
  id: string;
  children: ReactNode;
  sub?: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="min-w-0">
      <h2
        id={id}
        className="flex items-center gap-[10px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
        {Icon ? (
          <Icon
            aria-hidden="true"
            strokeWidth={1.9}
            className="size-[26px] shrink-0 text-[color:var(--tc-c4142f)]"
          />
        ) : null}
        {children}
      </h2>
      {sub ? (
        <p className="text-[14px] leading-[20px] text-[color:var(--tc-2a1218)]">
          {sub}
        </p>
      ) : null}
    </div>
  );
}

const GOOD = "bg-[#d5f2db] text-[#17702f]";
const WARN = "bg-[#fdebc9] text-[#8a5200]";
const BAD = "bg-[color:var(--tc-f8d2da)] text-[color:var(--tc-a3112e)]";
const NEUTRAL = "bg-[color:var(--tc-ece6e9)] text-[color:var(--tc-4a3a41)]";

function Pill({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[24px] items-center justify-center rounded-[9px] px-[12px] text-[14px] leading-none font-medium whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

function ViewAll({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      aria-label={label}
      className="inline-flex shrink-0 items-center gap-[5px] rounded-[10px] bg-white/80 px-[11px] py-[3px] text-[14px] font-semibold text-[color:var(--tc-c4142f)] shadow-[0_2px_8px_color-mix(in_oklab,var(--tc-a0143c)_10%,transparent)] hover:bg-[color:var(--tc-a3112e)] hover:text-white"
    >
      View All
      <ArrowRight
        aria-hidden="true"
        strokeWidth={2.2}
        className="size-[15px]"
      />
    </a>
  );
}

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/* ----------------------------------------------------------------- figures */

type Loan = RoleHistory["loans"][number] & { role: Role };

const ROLES: { id: "borrower" | "lender" | "protector"; role: Role }[] = [
  { id: "borrower", role: "Borrow" },
  { id: "lender", role: "Lend" },
  { id: "protector", role: "Protect" },
];

export function passport(c: Credit, nowMs: number) {
  const b = c.borrower;
  const closed = b.repaid + b.defaulted;
  const loans: Loan[] = ROLES.flatMap(({ id, role }) =>
    c[id].loans.map((l) => ({ ...l, role })),
  );
  const since = nowMs - 30 * DAY;
  const at = (slot: string | null) => slotMs(slot) ?? null;
  const repaidRecently = b.loans.filter(
    (l) => l.outcome === "repaid" && (at(l.closedSlot) ?? 0) > since,
  ).length;
  const openedRecently = loans.filter(
    (l) => (at(l.createdSlot) ?? 0) > since,
  ).length;
  const starts = ROLES.map(({ id }) => at(c[id].firstSlot)).filter(
    (x): x is number => x !== null,
  );
  const ends = ROLES.flatMap(({ id }) => [
    at(c[id].lastSlot),
    ...c[id].loans.map((l) => at(l.closedSlot)),
  ]).filter((x): x is number => x !== null);
  const first = starts.length ? Math.min(...starts) : null;
  const last = ends.length ? Math.max(...ends) : null;
  const roles = ROLES.filter(({ id }) => c[id].agreements > 0).length;
  return {
    closed,
    grade: grade(b.repaid, b.defaulted),
    rate: closed ? b.repaid / closed : null,
    repaidRecently,
    openedRecently,
    agreements: loans.length,
    roles,
    first,
    last,
    loans,
  };
}

function age(first: number | null, now: number): string {
  if (first === null) return "—";
  const days = Math.max(0, Math.floor((now - first) / DAY));
  if (days < 31) return `${days} day${days === 1 ? "" : "s"}`;
  const months = Math.floor(days / 30.44);
  return `${months} month${months === 1 ? "" : "s"}`;
}

/* -------------------------------------------------------------------- stats */

export function PassportStats({ c, nowMs }: { c: Credit; nowMs: number }) {
  const p = passport(c, nowMs);
  const card = "px-[16px] pt-[12px] 2xl:h-[128px]";
  const established = p.first !== null && nowMs - p.first >= 180 * DAY;
  const up = (n: number, what: string) => (
    <span className="inline-flex items-center gap-[4px]">
      {n ? (
        <ArrowUp
          aria-hidden="true"
          strokeWidth={2.4}
          className="size-[15px] text-[#1b6e31]"
        />
      ) : null}
      <span className="font-bold text-[#1b6e31]">+{n}</span>
      <span>{what}</span>
    </span>
  );
  return (
    <div className="stat-grid mt-[14px] grid gap-[19px] sm:grid-cols-2 2xl:grid-cols-[218fr_188fr_194fr_194fr_164fr] lg:grid-cols-6 five-tiles">
      <StatCard
        icon={Layers}
        label="Repayment Record"
        variant="activity"
        className={card}
        compact
        wide
        unit={null}
        loading={false}
        value={`${c.borrower.repaid} / ${p.closed}`}
        sub={up(p.repaidRecently, "repaid in 30 days")}
      />
      <StatCard
        icon={Star}
        label="Repayment Grade"
        variant="activity"
        className={card}
        compact
        unit={null}
        loading={false}
        value={p.grade}
        sub={
          <Pill
            className={
              p.rate === null
                ? NEUTRAL
                : p.rate >= 0.95
                  ? GOOD
                  : p.rate >= 0.7
                    ? WARN
                    : BAD
            }
          >
            {p.rate === null
              ? "No closed loans"
              : p.rate === 1
                ? "All repaid"
                : `${(p.rate * 100).toFixed(0)}% repaid`}
          </Pill>
        }
      />
      <StatCard
        icon={ChartNoAxesColumnIncreasing}
        label="On-Chain Activity"
        variant="activity"
        className={card}
        compact
        unit={null}
        loading={false}
        value={String(p.agreements)}
        sub={up(p.openedRecently, "in 30 days")}
      />
      <StatCard
        icon={Workflow}
        label="Protocol Footprint"
        variant="activity"
        className={card}
        compact
        unit={null}
        loading={false}
        value={`${p.roles} / 3`}
        sub="Active roles"
      />
      <StatCard
        icon={CalendarDays}
        label="Record Age"
        variant="activity"
        className={card}
        compact
        unit={null}
        loading={false}
        value={age(p.first, nowMs)}
        sub={
          <Pill className={established ? GOOD : NEUTRAL}>
            {p.first === null
              ? "No record"
              : established
                ? "Established"
                : "New"}
          </Pill>
        }
      />
    </div>
  );
}

/* --------------------------------------------------------------------- tabs */

export const SECTIONS: { id: string; label: string; icon?: LucideIcon }[] = [
  { id: "credit-overview", label: "Overview" },
  { id: "credit-profile", label: "Repayment Profile", icon: BadgeDollarSign },
  { id: "credit-records", label: "Records", icon: BadgeCheck },
  { id: "credit-history", label: "History", icon: History },
  { id: "credit-roles", label: "Roles", icon: Star },
  { id: "credit-record", label: "Passport Record", icon: IdCard },
];

/* ---------------------------------------------------------------- the ring */

function GradeRing({
  repaid,
  closed,
  letter,
}: {
  repaid: number;
  closed: number;
  letter: string;
}) {
  const r = 74;
  const c = 2 * Math.PI * r;
  const share = closed ? repaid / closed : 0;
  return (
    <div className="relative size-[178px] shrink-0">
      <svg viewBox="0 0 178 178" aria-hidden="true" className="size-full">
        <defs>
          <linearGradient id="credit-ring" x1="0" x2="1" y1="1" y2="0">
            <stop offset="0" stopColor="var(--tc-9c0a2c)" />
            <stop offset="0.7" stopColor="var(--tc-d81b4a)" />
            <stop offset="1" stopColor="var(--tc-ff8fab)" />
          </linearGradient>
        </defs>
        <circle
          cx="89"
          cy="89"
          r={r}
          fill="none"
          stroke="var(--tc-f6dbe2)"
          strokeWidth="24"
        />
        {share ? (
          <circle
            cx="89"
            cy="89"
            r={r}
            fill="none"
            stroke="url(#credit-ring)"
            strokeWidth="24"
            strokeLinecap={share < 1 ? "round" : "butt"}
            strokeDasharray={`${c * share} ${c}`}
            transform="rotate(-80 89 89)"
          />
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-[8px]">
        <p className="figures text-[27px] leading-[32px] font-bold tracking-[-0.01em] text-[color:var(--tc-1e0a10)]">
          {repaid} / {closed}
        </p>
        <Pill className={cn("h-[28px] px-[18px] text-[15px]", GOOD)}>
          {letter}
        </Pill>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ history */

const RANGES = ["1D", "7D", "30D", "90D", "1Y"] as const;
type Range = (typeof RANGES)[number];

const monthFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});
const dayFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const hourFmt = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

/** The range's buckets, oldest first, each ending at `end`. */
function buckets(range: Range, now: number) {
  if (range === "1Y") {
    const d = new Date(now);
    return Array.from({ length: 12 }, (_, k) => {
      const m = 11 - k;
      const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m, 1);
      const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m + 1, 1);
      return { start, end: Math.min(next, now), label: monthFmt.format(start) };
    });
  }
  const [count, size, fmt] =
    range === "1D"
      ? [12, DAY / 12, hourFmt]
      : range === "7D"
        ? [7, DAY, dayFmt]
        : range === "30D"
          ? [10, 3 * DAY, dayFmt]
          : [13, 7 * DAY, dayFmt];
  return Array.from({ length: count }, (_, k) => {
    const end = now - (count - 1 - k) * size;
    return { start: end - size, end, label: fmt.format(end) };
  });
}

function RepaymentHistory({ c, nowMs }: { c: Credit; nowMs: number }) {
  const [range, setRange] = useState<Range>("1Y");
  const points = useMemo(() => {
    const loans = c.borrower.loans;
    return buckets(range, nowMs).map((b) => {
      const closedBy = loans.filter((l) => {
        const t = slotMs(l.closedSlot);
        return (
          t !== null &&
          t <= b.end &&
          (l.outcome === "repaid" || l.outcome === "defaulted")
        );
      });
      const repaid = closedBy.filter((l) => l.outcome === "repaid").length;
      const volume = loans
        .filter((l) => {
          const t = slotMs(l.createdSlot);
          return t !== null && t > b.start && t <= b.end;
        })
        .reduce((s, l) => s + BigInt(l.principal), 0n);
      return {
        ...b,
        rate: closedBy.length ? (100 * repaid) / closedBy.length : null,
        volume,
      };
    });
  }, [c, range, nowMs]);
  const rates = points
    .map((p) => p.rate)
    .filter((x): x is number => x !== null);
  const lo = Math.min(80, Math.floor(Math.min(100, ...rates) / 10) * 10);
  const W = 430;
  const H = 120;
  const n = points.length;
  const x = (i: number) => (n > 1 ? 12 + (i / (n - 1)) * (W - 24) : W / 2);
  const y = (v: number) => H - ((v - lo) / (100 - lo)) * H;
  // biome-ignore lint/complexity/useMathMinMax: bigint volumes
  const maxVol = points.reduce((m, p) => (p.volume > m ? p.volume : m), 0n);
  const line = smooth(
    points.flatMap((p, i) =>
      p.rate === null ? [] : [[x(i), y(p.rate)] as [number, number]],
    ),
  );
  const lastIndex = points.reduce((k, p, i) => (p.rate === null ? k : i), -1);
  const last = lastIndex >= 0 ? points[lastIndex] : undefined;
  const total = points.reduce((s, p) => s + p.volume, 0n);
  const ticks = [0, 1, 2, 3, 4].map((k) => 100 - (k * (100 - lo)) / 4);
  return (
    <Panel
      id="credit-history"
      aria-labelledby="credit-history-title"
      className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[280px]"
    >
      <div className="relative">
        <Head
          id="credit-history-title"
          sub="Your borrowing and repayment performance over time."
        >
          Repayment History
        </Head>
        <fieldset className="mt-[8px] flex gap-[4px] sm:absolute sm:top-[2px] sm:right-0 sm:mt-0">
          <legend className="sr-only">Range</legend>
          {RANGES.map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={range === o}
              onClick={() => setRange(o)}
              className={cn(
                "h-[28px] rounded-full px-[11px] text-[14px] font-medium",
                range === o
                  ? "dash-accent text-white"
                  : "bg-white/75 text-[color:var(--tc-1e0a10)] hover:bg-white",
              )}
            >
              {o}
            </button>
          ))}
        </fieldset>
      </div>
      <div
        data-testid="credit-chart"
        data-range={range}
        data-rate={
          last?.rate === undefined || last?.rate === null
            ? ""
            : last.rate.toFixed(1)
        }
        data-volume={String(total)}
        className="mt-[16px] grid grid-cols-[38px_1fr] gap-x-[8px]"
      >
        <div
          aria-hidden="true"
          className="relative h-[112px] text-[13px] text-[color:var(--tc-1e0a10)]"
        >
          {ticks.map((t, k) => (
            <span
              key={t}
              className="absolute right-0 -translate-y-1/2"
              style={{ top: `${(k / 4) * 100}%` }}
            >
              {Math.round(t)}%
            </span>
          ))}
        </div>
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={
              rates.length
                ? `Repayment rate ${last?.rate?.toFixed(1)}% at the end of the ${range} range; ${tokens(total)} ${TICKER} borrowed in it.`
                : `No closed loans in the ${range} range; ${tokens(total)} ${TICKER} borrowed in it.`
            }
            className="h-[112px] w-full overflow-visible"
          >
            <defs>
              <linearGradient id="credit-area" x1="0" x2="0" y1="0" y2="1">
                <stop
                  offset="0"
                  stopColor="var(--tc-f2385f)"
                  stopOpacity="0.3"
                />
                <stop
                  offset="1"
                  stopColor="var(--tc-f2385f)"
                  stopOpacity="0.02"
                />
              </linearGradient>
              <linearGradient id="credit-bar" x1="0" x2="0" y1="0" y2="1">
                <stop
                  offset="0"
                  stopColor="var(--tc-f7a9bd)"
                  stopOpacity="0.85"
                />
                <stop
                  offset="1"
                  stopColor="var(--tc-fbd3dd)"
                  stopOpacity="0.5"
                />
              </linearGradient>
            </defs>
            {points.map((p, i) =>
              p.volume > 0n && maxVol > 0n ? (
                <rect
                  key={p.start}
                  x={x(i) - 9}
                  width="18"
                  y={H - (Number(p.volume) / Number(maxVol)) * H * 0.82}
                  height={(Number(p.volume) / Number(maxVol)) * H * 0.82}
                  rx="2"
                  fill="url(#credit-bar)"
                />
              ) : null,
            )}
            {line ? (
              <>
                <path
                  d={`${line} L ${x(lastIndex)} ${H} L ${x(points.findIndex((p) => p.rate !== null))} ${H} Z`}
                  fill="url(#credit-area)"
                />
                <path
                  d={line}
                  fill="none"
                  stroke="var(--tc-e0164a)"
                  strokeWidth="2.4"
                  vectorEffect="non-scaling-stroke"
                />
              </>
            ) : null}
          </svg>
          {last && last.rate !== null ? (
            <>
              <span
                aria-hidden="true"
                className="absolute size-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[color:var(--tc-e0164a)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--tc-e0164a)_25%,transparent)]"
                style={{
                  left: `${(x(lastIndex) / W) * 100}%`,
                  top: `${(y(last.rate) / H) * 100}%`,
                }}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -translate-x-[88%] rounded-[8px] bg-[color:var(--tc-9c0a2c)] px-[9px] py-[3px] text-[14px] font-medium whitespace-nowrap text-white shadow-[0_4px_10px_color-mix(in_oklab,var(--tc-a0143c)_30%,transparent)]"
                style={{
                  left: `${(x(lastIndex) / W) * 100}%`,
                  top: `max(-6px, calc(${(y(last.rate) / H) * 100}% - 40px))`,
                }}
              >
                {last.rate.toFixed(1)}%
              </span>
            </>
          ) : null}
          <div
            aria-hidden="true"
            className="relative mt-[6px] h-[18px] text-[12.5px] text-[color:var(--tc-1e0a10)]"
          >
            {points.map((p, i) =>
              n <= 7 || i % Math.ceil(n / 12) === 0 || i === n - 1 ? (
                <span
                  key={p.start}
                  className="absolute -translate-x-1/2 whitespace-nowrap"
                  style={{ left: `${(x(i) / W) * 100}%` }}
                >
                  {p.label}
                </span>
              ) : null,
            )}
          </div>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="mt-[6px] flex justify-center gap-[30px] text-[14px] text-[color:var(--tc-1e0a10)]"
      >
        <span className="inline-flex items-center gap-[8px]">
          <span className="size-[12px] rounded-full bg-[color:var(--tc-c4142f)]" />
          Repayment Rate
        </span>
        <span className="inline-flex items-center gap-[8px]">
          <span className="size-[12px] rounded-[3px] bg-[color:var(--tc-f7b9c8)]" />
          Loan Volume ({TICKER})
        </span>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------- card art */

/** Laurel leaves up the left of the wreath: [x, y, rotation], outer and inner. */
const R = 44;
const LEAVES = Array.from({ length: 8 }, (_, k) => {
  const t = 204 + k * 14;
  const rad = (t * Math.PI) / 180;
  const x = 74 + R * Math.sin(rad);
  const y = 76 - R * Math.cos(rad);
  return [
    [x, y, t + 90 - 38],
    [x, y, t + 90 + 38],
  ] as const;
}).flat();
const LEAF = "M0 0 C3.2 -3 3.2 -8 0 -11 C-3.2 -8 -3.2 -3 0 0Z";
const STEM = (() => {
  const at = (t: number) => {
    const rad = (t * Math.PI) / 180;
    return `${(74 + R * Math.sin(rad)).toFixed(1)} ${(76 - R * Math.cos(rad)).toFixed(1)}`;
  };
  return `M${at(198)} A${R} ${R} 0 0 1 ${at(304)}`;
})();

function Sparkle({ x, y, r }: { x: number; y: number; r: number }) {
  const pts = Array.from({ length: 10 }, (_, k) => {
    const a = (k * Math.PI) / 5 - Math.PI / 2;
    const d = k % 2 ? r * 0.45 : r;
    return `${(x + d * Math.cos(a)).toFixed(2)},${(y + d * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
  return <polygon points={pts} fill="var(--tc-ffd9e8)" />;
}

/** The passport record's card, drawn as vectors (design/credit-reference.png). */
function PassportArt() {
  return (
    <svg
      viewBox="0 0 148 170"
      aria-hidden="true"
      className="h-[170px] w-[148px] shrink-0 drop-shadow-[0_10px_18px_color-mix(in_oklab,var(--tc-8c145a)_35%,transparent)]"
    >
      <defs>
        <linearGradient id="pp-card" x1="0" x2="0.35" y1="0" y2="1">
          <stop offset="0" stopColor="var(--tc-e0246a)" />
          <stop offset="0.55" stopColor="var(--tc-a8197a)" />
          <stop offset="1" stopColor="#6d1a8c" />
        </linearGradient>
        <radialGradient id="pp-shine" cx="0.3" cy="0.12" r="0.75">
          <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <filter id="pp-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect x="2" y="2" width="144" height="166" rx="18" fill="url(#pp-card)" />
      <rect
        x="2"
        y="2"
        width="144"
        height="166"
        rx="18"
        fill="url(#pp-shine)"
      />
      <rect
        x="9"
        y="9"
        width="130"
        height="152"
        rx="12"
        fill="none"
        stroke="var(--tc-ffc2da)"
        strokeOpacity="0.55"
        strokeWidth="1.2"
      />
      <g filter="url(#pp-glow)" stroke="var(--tc-fff3f8)" fill="none">
        <g strokeWidth="2.6">
          <circle cx="74" cy="72" r="25" />
          <ellipse cx="74" cy="72" rx="11" ry="25" />
          <path d="M49 72h50M53 59h42M53 85h42M74 47v50" />
        </g>
        <g fill="var(--tc-ffd0e3)" stroke="none">
          {[false, true].map((mirror) => (
            <g
              key={String(mirror)}
              transform={mirror ? "translate(148 0) scale(-1 1)" : undefined}
            >
              <path
                d={STEM}
                fill="none"
                stroke="var(--tc-ffd0e3)"
                strokeWidth="1.4"
              />
              {LEAVES.map(([x, y, a]) => (
                <path
                  key={`${x}-${a}`}
                  d={LEAF}
                  transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a})`}
                />
              ))}
            </g>
          ))}
        </g>
        <Sparkle x={74} y={124} r={6} />
        <Sparkle x={58} y={145} r={5} />
        <Sparkle x={74} y={145} r={6.5} />
        <Sparkle x={90} y={145} r={5} />
        <g strokeWidth="1.4" strokeOpacity="0.85">
          <rect x="18" y="134" width="17" height="21" rx="3" />
          <path d="M18 141h6v7h-6M35 141h-6v7h6M24 134v7M29 134v7M24 148v7M29 148v7" />
          <path d="M19 26v-7h7M129 19h-7M129 19v7" strokeWidth="1.8" />
        </g>
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------- panels */

export function PassportPanels({
  c,
  address,
  nowMs,
}: {
  c: Credit;
  address: string;
  nowMs: number;
}) {
  const p = passport(c, nowMs);
  const network = useNetworkInfo().data?.network;
  const [copied, setCopied] = useState(false);
  const explorer = explorerLink(network, "address", address);
  const b = c.borrower;
  const share = (k: number) =>
    b.agreements ? Math.round((100 * k) / b.agreements) : 0;
  const partly = b.loans.filter((l) => l.partialRepayments > 0).length;
  const factors: {
    icon: LucideIcon;
    label: string;
    count: number;
    tone: string;
  }[] = [
    { icon: CalendarCheck, label: "Repaid", count: b.repaid, tone: "#22a04b" },
    { icon: Clock, label: "Active", count: b.active, tone: "#22a04b" },
    {
      icon: RefreshCw,
      label: "Refinanced",
      count: b.refinanced,
      tone: "#22a04b",
    },
    { icon: Coins, label: "Partly Repaid", count: partly, tone: "#22a04b" },
    {
      icon: CircleAlert,
      label: "Defaulted",
      count: b.defaulted,
      tone: "var(--tc-c4142f)",
    },
    {
      icon: CircleHelp,
      label: "Unclassified",
      count: b.unclassified,
      tone: "var(--tc-c4142f)",
    },
  ];
  const records: {
    icon: LucideIcon;
    label: string;
    ok: boolean;
  }[] = [
    { icon: User, label: "Payment Key (Preprod)", ok: true },
    {
      icon: ChartNoAxesColumnIncreasing,
      label: "Repayment Record",
      ok: p.closed > 0,
    },
    { icon: Receipt, label: "Lending Record", ok: c.lender.agreements > 0 },
    {
      icon: Landmark,
      label: "Protection Record",
      ok: c.protector.agreements > 0,
    },
  ];
  const roleRows = ROLES.map(({ id, role }) => {
    const h = c[id];
    const done = h.repaid + h.defaulted;
    return {
      role,
      label:
        id === "borrower"
          ? "Borrower"
          : id === "lender"
            ? "Lender"
            : "Protector",
      activity: h.agreements,
      volume: h.loans.reduce((s, l) => s + BigInt(l.principal), 0n),
      rate: done ? (100 * h.repaid) / done : null,
    };
  });
  const summary: { label: string; value: ReactNode }[] = [
    {
      label: "Address",
      value: (
        <span className="inline-flex items-center gap-[8px]">
          <span className="figures" title={address}>
            {shortAddress(address)}
          </span>
          <button
            type="button"
            aria-label={copied ? "Address copied" : "Copy address"}
            onClick={() => {
              void navigator.clipboard?.writeText(address).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="rounded-[6px] p-[2px] text-[color:var(--tc-3a2a31)] hover:bg-white/80"
          >
            {copied ? (
              <Check aria-hidden="true" className="size-[17px]" />
            ) : (
              <Copy aria-hidden="true" className="size-[17px]" />
            )}
          </button>
        </span>
      ),
    },
    {
      label: "Network",
      value: (
        <span className="inline-flex items-center gap-[8px]">
          <Globe
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[20px] text-[#2f5bd8]"
          />
          Cardano ({network === "preprod" ? "Preprod" : (network ?? "—")})
        </span>
      ),
    },
    {
      label: "First Activity",
      value: p.first === null ? "—" : dateFmt.format(p.first),
    },
    {
      label: "Last Activity",
      value: p.last === null ? "—" : dateFmt.format(p.last),
    },
  ];
  const record: { label: string; value: ReactNode }[] = [
    {
      label: "Payment Key",
      value: (
        <span title={c.paymentKeyHash}>
          {c.paymentKeyHash.slice(0, 6)}…{c.paymentKeyHash.slice(-4)}
        </span>
      ),
    },
    { label: "Standard", value: "CIP-19 key" },
    { label: "Owner", value: shortAddress(address) },
    {
      label: "Status",
      value: (
        <Pill className={p.agreements ? GOOD : NEUTRAL}>
          {p.agreements ? "Active" : "No record"}
        </Pill>
      ),
    },
  ];

  return (
    <>
      <div
        id="credit-overview"
        className="mt-[14px] grid scroll-mt-[20px] gap-[19px] 2xl:grid-cols-[480fr_538fr_316fr]"
      >
        <Panel
          id="credit-profile"
          aria-labelledby="credit-grade-title"
          data-testid="credit-grade"
          data-grade={p.grade}
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[280px]"
        >
          <Head
            id="credit-grade-title"
            sub="A direct reading of this address's closed loans as a borrower."
          >
            Repayment Grade
          </Head>
          <div className="mt-[14px] flex flex-wrap items-center gap-x-[22px] gap-y-[10px]">
            <GradeRing repaid={b.repaid} closed={p.closed} letter={p.grade} />
            <ul
              className="flex min-w-[220px] flex-1 flex-col"
              title={GRADE_SCALE}
            >
              {factors.map((f) => (
                <li
                  key={f.label}
                  data-factor={f.label}
                  className="flex h-[32px] items-center gap-[10px] text-[13.5px] text-[color:var(--tc-1e0a10)]"
                >
                  <f.icon
                    aria-hidden="true"
                    strokeWidth={1.9}
                    className="size-[19px] shrink-0 text-[color:var(--tc-c4142f)]"
                  />
                  <span className="w-[100px] shrink-0">{f.label}</span>
                  <span
                    aria-hidden="true"
                    className="h-[7px] flex-1 overflow-hidden rounded-full bg-[color:var(--tc-ece6e9)]"
                  >
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: `${share(f.count)}%`,
                        background: f.tone,
                      }}
                    />
                  </span>
                  <span className="figures w-[40px] text-right font-bold">
                    {f.count}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        <RepaymentHistory c={c} nowMs={nowMs} />

        <Panel
          id="credit-summary"
          aria-labelledby="credit-summary-title"
          className="px-[17px] pt-[13px] pb-[14px] 2xl:h-[280px]"
        >
          <Head id="credit-summary-title" icon={IdCard}>
            Passport Summary
          </Head>
          <dl className="mt-[10px] flex flex-col" data-testid="credit-summary">
            {summary.map((s) => (
              <div
                key={s.label}
                className="flex h-[36px] items-center justify-between gap-[10px] text-[15px] text-[color:var(--tc-1e0a10)]"
              >
                <dt>{s.label}</dt>
                <dd className="font-medium">{s.value}</dd>
              </div>
            ))}
          </dl>
          {explorer ? (
            <a
              href={explorer}
              target="_blank"
              rel="noreferrer"
              className="dash-accent mt-[18px] flex h-[44px] items-center justify-center gap-[10px] rounded-[14px] text-[16px] font-medium text-white"
            >
              View On-Chain Record
              <ExternalLink aria-hidden="true" className="size-[17px]" />
            </a>
          ) : (
            <Link
              to={`/app/explorer?q=${encodeURIComponent(address)}`}
              className="dash-accent mt-[18px] flex h-[44px] items-center justify-center gap-[10px] rounded-[14px] text-[16px] font-medium text-white"
            >
              View On-Chain Record
              <ArrowRight aria-hidden="true" className="size-[17px]" />
            </Link>
          )}
        </Panel>
      </div>

      <div className="mt-[17px] grid gap-[19px] 2xl:grid-cols-[421fr_481fr_435fr]">
        <Panel
          id="credit-records"
          aria-labelledby="credit-records-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[268px]"
        >
          <div className="flex items-start justify-between gap-[10px]">
            <Head id="credit-records-title" icon={BadgeCheck}>
              Verified Records
            </Head>
            <ViewAll href="#borrower-title" label="View all agreements" />
          </div>
          <ul
            className="mt-[12px] flex flex-col gap-[8px]"
            data-testid="credit-records"
          >
            {records.map((r) => (
              <li
                key={r.label}
                data-record={r.label}
                data-verified={r.ok}
                className="flex h-[40px] items-center gap-[12px] rounded-[12px] bg-white/55 px-[10px] text-[15px] text-[color:var(--tc-1e0a10)]"
              >
                <CircleCheck
                  aria-hidden="true"
                  strokeWidth={2}
                  className={cn(
                    "size-[20px] shrink-0",
                    r.ok ? "text-[#1f8a3c]" : "text-[#b9b2b6]",
                  )}
                />
                <r.icon
                  aria-hidden="true"
                  strokeWidth={1.8}
                  className="size-[22px] shrink-0 text-[color:var(--tc-c4142f)]"
                />
                <span className="flex-1">{r.label}</span>
                <Pill className={r.ok ? GOOD : NEUTRAL}>
                  {r.ok ? "Verified" : "None yet"}
                </Pill>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel
          id="credit-roles"
          aria-labelledby="credit-roles-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[268px]"
        >
          <Head
            id="credit-roles-title"
            icon={Workflow}
            sub="Your credit footprint across the protocol's roles."
          >
            Activity by Role
          </Head>
          <ScrollRegion
            label="Activity by role"
            className="mt-[8px] overflow-x-auto"
          >
            <table className="w-full min-w-[400px] text-[14.5px] text-[color:var(--tc-1e0a10)]">
              <thead>
                <tr className="h-[30px] text-left text-[14px]">
                  <th className="font-medium">Role</th>
                  <th className="font-medium">Activity</th>
                  <th className="text-right font-medium">Volume ({TICKER})</th>
                  <th className="text-right font-medium">Repayment Rate</th>
                </tr>
              </thead>
              <tbody data-testid="credit-roles">
                {roleRows.map((r) => {
                  const Icon = ROLE_ICON[r.role];
                  return (
                    <tr key={r.role} data-role={r.label} className="h-[37px]">
                      <td>
                        <span className="inline-flex items-center gap-[9px] pr-[10px] font-medium whitespace-nowrap">
                          <Icon
                            aria-hidden="true"
                            strokeWidth={1.9}
                            className="size-[20px] shrink-0 text-[color:var(--tc-c4142f)]"
                          />
                          {r.label}
                        </span>
                      </td>
                      <td className="figures whitespace-nowrap">
                        {r.activity} agreement{r.activity === 1 ? "" : "s"}
                      </td>
                      <td className="figures text-right font-semibold">
                        {tokens(r.volume)}
                      </td>
                      <td className="text-right">
                        {r.rate === null ? (
                          <span className="pr-[14px]">—</span>
                        ) : (
                          <Pill className={r.rate >= 95 ? GOOD : WARN}>
                            {r.rate.toFixed(1)}%
                          </Pill>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        </Panel>

        <Panel
          id="credit-record"
          aria-labelledby="credit-record-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[14px] 2xl:h-[268px]"
        >
          <Head
            id="credit-record-title"
            icon={IdCard}
            sub="A public record keyed to this payment key. Not a token."
          >
            Passport Record
          </Head>
          <div className="mt-[12px] flex flex-wrap items-start gap-[16px]">
            <PassportArt />
            <div className="flex min-w-[180px] flex-1 flex-col">
              <dl data-testid="credit-record">
                {record.map((r) => (
                  <div
                    key={r.label}
                    className="flex h-[30px] items-center justify-between gap-[10px] text-[15px] text-[color:var(--tc-1e0a10)]"
                  >
                    <dt className="whitespace-nowrap">{r.label}</dt>
                    <dd className="figures font-semibold whitespace-nowrap">
                      {r.value}
                    </dd>
                  </div>
                ))}
              </dl>
              <a
                href={
                  explorer ?? `/app/explorer?q=${encodeURIComponent(address)}`
                }
                {...(explorer ? { target: "_blank", rel: "noreferrer" } : {})}
                className="mt-[14px] flex h-[38px] items-center justify-center gap-[8px] rounded-[12px] border border-[color:var(--tc-e0164a)] bg-white/70 text-[15px] font-medium text-[color:var(--tc-c4142f)] hover:bg-white"
              >
                View on Explorer
                <ExternalLink aria-hidden="true" className="size-[16px]" />
              </a>
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}
