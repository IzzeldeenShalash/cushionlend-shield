import docsIndex from "virtual:docs-index";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Box,
  ChartColumn,
  CircleAlert,
  CircleCheck,
  Copy,
  FileText,
  GitBranch,
  Hexagon,
  Layers,
  Lock,
  type LucideIcon,
  Network,
  Repeat,
  Rocket,
  ShieldCheck,
  TriangleAlert,
  Users,
  Workflow,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import heroArt from "../../assets/dashboard/status-hero.webp";
import { ScrollRegion } from "../../components/ui/primitives";
import type { ApiParams } from "../../lib/api";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/preferences";
import { useAnalytics } from "../analytics/model";
import { CONTRACTS, Head, Pill } from "../contracts/contracts-view";
import { DAY, Panel, StatCard, slotMs, smooth } from "../dashboard/parts";
import { type Check, useStatusChecks } from "./checks";

/**
 * Protocol Status (design/status-reference.png): the live health of the
 * services the app depends on, the chain and index, the deployed scripts,
 * safety checks and incidents, all read from the server, the chain index,
 * the security report and the build's deployment registry.
 */

const SECTIONS: { id: string; label: string; icon?: LucideIcon }[] = [
  { id: "status-overview", label: "Overview" },
  { id: "status-health", label: "System Health", icon: Activity },
  { id: "status-contracts", label: "Contracts", icon: Box },
  { id: "status-network", label: "Network", icon: Network },
  { id: "status-metrics", label: "Metrics", icon: ChartColumn },
  { id: "status-incidents", label: "Incidents", icon: TriangleAlert },
  { id: "status-changelog", label: "Change Log", icon: FileText },
];

const GREEN = "bg-[#d5f2db] text-[#17702f]";
const AMBER = "bg-[#fdebc9] text-[#8a5200]";
const RED = "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-c4142f)]";
const GREY = "bg-[color:var(--tc-efe6ea)] text-[color:var(--tc-5a464e)]";

const n = (x: number) => x.toLocaleString("en-US");
const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});
/** Whole ADA, shortened past six digits so it fits its card. */
const compactAda = (ada: bigint) =>
  ada >= 100_000n
    ? `${(Number(ada) / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })}K ADA`
    : `${n(Number(ada))} ADA`;
const fmtDate = (ms: number | null | undefined) =>
  ms ? dateFmt.format(ms) : "—";

const CHECK_PILL: Record<Check, [string, string]> = {
  healthy: ["Healthy", GREEN],
  degraded: ["Degraded", AMBER],
  down: ["Down", RED],
  checking: ["Checking", GREY],
};

/* ------------------------------------------------------------- the page */

export default function StatusPage() {
  const [active, setActive] = useState(SECTIONS[0]?.id);
  const jump = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({
      block: "start",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };
  const {
    health,
    info,
    tip,
    report,
    fresh,
    lag,
    verified,
    checks,
    issues,
    checking,
  } = useStatusChecks();
  const analytics = useAnalytics();
  const a = analytics.data;
  const s = report.data?.summary;

  const tx = a?.transactions ?? null;
  const change = tx?.previous.total
    ? ((tx.current.total - tx.previous.total) / tx.previous.total) * 100
    : null;
  const collateral = a ? BigInt(a.activeCollateralLovelace) / 1_000_000n : null;

  const stat = "px-[16px] pt-[12px] 2xl:h-[130px]";
  return (
    <div className="flex flex-col">
      <div
        id="status-overview"
        className="grid scroll-mt-[20px] gap-x-[16px] 2xl:grid-cols-[1040fr_316fr]"
      >
        <div className="min-w-0">
          <header className="pt-[14px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              Protocol Status
              <span className="grid size-[34px] place-items-center rounded-[9px] border-[2.5px] border-[color:var(--tc-c4142f)]">
                <Activity
                  aria-hidden="true"
                  strokeWidth={2.2}
                  className="size-[22px] text-[color:var(--tc-c4142f)]"
                />
              </span>
            </h1>
            <p className="mt-[2px] text-[16px] text-[color:var(--tc-3a2a31)]">
              Real-time health, activity, and operational status of the
              CushionLend protocol.
            </p>
          </header>
          <div className="stat-grid mt-[14px] grid gap-[16px] sm:grid-cols-2 2xl:grid-cols-[265fr_152fr_203fr_178fr_180fr] lg:grid-cols-6 five-tiles">
            <StatCard
              icon={Layers}
              label="Overall Status"
              variant="activity"
              className={stat}
              compact
              wide
              unit={null}
              loading={false}
              value={
                checking ? "Checking" : issues ? "Degraded" : "Operational"
              }
              sub={
                <Pill
                  className={cn(
                    "gap-[6px]",
                    checking ? GREY : issues ? AMBER : GREEN,
                  )}
                >
                  {issues ? (
                    <CircleAlert
                      aria-hidden="true"
                      strokeWidth={2.2}
                      className="size-[15px]"
                    />
                  ) : (
                    <CircleCheck
                      aria-hidden="true"
                      strokeWidth={2.2}
                      className="size-[15px]"
                    />
                  )}
                  {checking
                    ? "Running checks"
                    : issues
                      ? `${issues} check${issues === 1 ? "" : "s"} need attention`
                      : "All Systems Healthy"}
                </Pill>
              }
            />
            <StatCard
              icon={Repeat}
              label="Index Lag"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={info.isPending}
              value={lag == null ? "—" : `${n(lag)}`}
              sub={
                <Pill className={fresh?.stale ? AMBER : GREEN}>
                  {fresh?.stale ? "Behind" : "In sync"}
                </Pill>
              }
            />
            <StatCard
              icon={Lock}
              label="Collateral Locked"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={analytics.isPending}
              value={collateral == null ? "—" : compactAda(collateral)}
              sub={
                <span>
                  in {a ? n(a.agreements.active) : "—"} active agreements
                </span>
              }
            />
            <StatCard
              icon={Users}
              label="Active Loans"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={analytics.isPending}
              value={a ? n(a.agreements.active) : "—"}
              sub={
                <span>
                  of {a ? n(a.agreements.originated) : "—"} originated
                </span>
              }
            />
            <StatCard
              icon={Workflow}
              label="Transactions"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={analytics.isPending}
              value={tx ? n(tx.current.total) : "—"}
              sub={
                change == null ? (
                  <span>last {tx?.days ?? 30} days</span>
                ) : (
                  <Pill className={change >= 0 ? GREEN : RED}>
                    {change >= 0 ? (
                      <ArrowUp
                        aria-hidden="true"
                        strokeWidth={2.4}
                        className="mr-[3px] size-[14px]"
                      />
                    ) : (
                      <ArrowDown
                        aria-hidden="true"
                        strokeWidth={2.4}
                        className="mr-[3px] size-[14px]"
                      />
                    )}
                    {change >= 0 ? "+" : ""}
                    {change.toFixed(1)}%
                    <span className="sr-only">
                      {" "}
                      versus the prior {tx?.days} days
                    </span>
                  </Pill>
                )
              }
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute -top-[22px] right-[14px] h-[262px] w-[322px] max-w-none object-contain"
          />
        </div>
      </div>

      <nav
        aria-label="Status sections"
        className="mt-[16px] flex max-w-full flex-wrap gap-[10px] pb-[2px] 2xl:flex-nowrap 2xl:gap-[12px]"
      >
        {SECTIONS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={active === t.id ? "true" : undefined}
            onClick={() => jump(t.id)}
            className={cn(
              "relative flex h-[36px] shrink-0 items-center gap-[10px] rounded-[16px] px-[20px] text-[15px] font-medium whitespace-nowrap shadow-[0_3px_12px_color-mix(in_oklab,var(--tc-a0143c)_8%,transparent)]",
              active === t.id
                ? "dash-accent px-[34px] text-white"
                : "dash-glass text-[color:var(--tc-1e0a10)] hover:bg-white/80",
            )}
          >
            {t.icon && active !== t.id ? (
              <t.icon
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[21px] text-[color:var(--tc-c4142f)]"
              />
            ) : null}
            {t.label}
          </button>
        ))}
      </nav>

      <div className="mt-[12px] grid gap-[14px] 2xl:grid-cols-[366fr_576fr_410fr]">
        <Panel
          id="status-health"
          aria-labelledby="health-title"
          data-testid="status-health"
          className="scroll-mt-[20px] px-[17px] pt-[12px] pb-[10px] 2xl:h-[255px]"
        >
          <Head
            id="health-title"
            sub="Live checks of the services the app runs on."
          >
            System Health
          </Head>
          <ul className="mt-[8px] flex flex-col gap-[3px]">
            {checks.map((c) => {
              const [label, tone] = CHECK_PILL[c.state];
              return (
                <li
                  key={c.id}
                  data-check={c.id}
                  data-state={c.state}
                  className="flex h-[26px] items-center gap-[12px] text-[14.5px] text-[color:var(--tc-1e0a10)]"
                >
                  {c.state === "healthy" ? (
                    <CircleCheck
                      aria-hidden="true"
                      strokeWidth={2}
                      className="size-[21px] shrink-0 text-[#1b8a3a]"
                    />
                  ) : (
                    <CircleAlert
                      aria-hidden="true"
                      strokeWidth={2}
                      className={cn(
                        "size-[21px] shrink-0",
                        c.state === "checking"
                          ? "text-[color:var(--tc-b9a5ad)]"
                          : "text-[color:var(--tc-c4142f)]",
                      )}
                    />
                  )}
                  <span className="flex-1 truncate" title={c.detail}>
                    {c.label}
                    <span className="sr-only">: {c.detail}</span>
                  </span>
                  <Pill className={cn("w-[82px] px-0", tone)}>{label}</Pill>
                </li>
              );
            })}
          </ul>
        </Panel>
        <Metrics />
        <NetworkPanel
          tip={tip.data ?? null}
          online={Boolean(health.data && tip.data)}
          lag={lag}
          stale={fresh?.stale ?? null}
          indexed={fresh?.indexedHeight ?? null}
        />
      </div>

      <div className="mt-[12px] grid gap-[14px] 2xl:grid-cols-[419fr_428fr_504fr]">
        <ContractStatus />
        <RiskSafety
          checks={[
            ["No critical issues", s ? s.unresolvedCriticalOrHigh === 0 : null],
            ["All contracts verified", verified === CONTRACTS.length],
            ["Index in sync", fresh ? !fresh.stale : null],
            ["All requirements pass", s ? s.fail === 0 : null],
            [
              "All attacks rejected",
              report.data?.preprodLedgerRun
                ? report.data.preprodLedgerRun.rejectedInPhase2 ===
                  report.data.preprodLedgerRun.attacks
                : null,
            ],
          ]}
        />
        <Incidents
          stale={
            fresh?.stale
              ? (fresh.staleReason ?? "The index is behind the chain tip.")
              : null
          }
          failing={s?.fail ?? 0}
        />
      </div>

      <ChangeLog />
    </div>
  );
}

/* ---------------------------------------------------------------- metrics */

const RANGES = [
  { id: "1D", days: 2 },
  { id: "7D", days: 7 },
  { id: "30D", days: 30 },
  { id: "90D", days: 90 },
] as const;
const dayFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function Metrics() {
  const series = useAnalytics().data?.transactions ?? null;
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30D");
  const days = RANGES.find((r) => r.id === range)?.days ?? 30;
  const points = useMemo(() => {
    if (!series?.daily?.length) return [];
    const end = slotMs(series.endSlot) ?? 0;
    let run = 0;
    return series.daily
      .map((d, i) => ({ ...d, at: end - (series.daily.length - 1 - i) * DAY }))
      .slice(-days)
      .map((p) => {
        run += p.total;
        return { ...p, cumulative: run };
      });
  }, [series, days]);
  const W = 450;
  const H = 120;
  const step = (top: number) => Math.max(1, Math.ceil(Math.max(4, top) / 5));
  const lStep = step(points.at(-1)?.cumulative ?? 0);
  const rStep = step(Math.max(0, ...points.map((p) => p.total)));
  const x = (i: number) =>
    points.length > 1 ? 8 + (i / (points.length - 1)) * (W - 16) : W / 2;
  const yl = (v: number) => H - (v / (lStep * 5)) * H;
  const yr = (v: number) => H - (v / (rStep * 5)) * H;
  const line = smooth(points.map((p, i) => [x(i), yl(p.cumulative)]));
  const last = points.at(-1);
  const every = Math.max(1, Math.ceil((points.length - 1) / 7));
  const labels = points.length
    ? [
        ...Array.from(
          { length: Math.floor((points.length - 1) / every) + 1 },
          (_, k) => k * every,
        ).filter((i) => points.length - 1 - i >= every),
        points.length - 1,
      ]
    : [];
  const bw = Math.max(
    3,
    Math.min(14, ((W - 16) / Math.max(1, points.length)) * 0.55),
  );
  return (
    <Panel
      id="status-metrics"
      aria-labelledby="metrics-title"
      className="scroll-mt-[20px] px-[17px] pt-[12px] pb-[8px] 2xl:h-[255px]"
    >
      <div className="relative">
        <Head
          id="metrics-title"
          sub="Protocol transactions on chain, per day and in total."
        >
          Protocol Metrics
        </Head>
        <fieldset className="mt-[8px] flex gap-[6px] sm:absolute sm:top-0 sm:right-0 sm:mt-0">
          <legend className="sr-only">Range</legend>
          {RANGES.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={range === o.id}
              onClick={() => setRange(o.id)}
              className={cn(
                "h-[26px] rounded-full px-[11px] text-[13.5px] font-medium",
                range === o.id
                  ? "dash-accent text-white"
                  : "text-[color:var(--tc-1e0a10)] hover:bg-white/70",
              )}
            >
              {o.id}
            </button>
          ))}
        </fieldset>
      </div>
      {points.length ? (
        <div
          data-testid="status-chart"
          data-range={range}
          data-total={last?.cumulative ?? 0}
        >
          <div className="mt-[8px] grid grid-cols-[34px_1fr_28px] gap-x-[6px]">
            <div
              aria-hidden="true"
              className="relative h-[120px] text-[12px] text-[color:var(--tc-1e0a10)]"
            >
              {[5, 4, 3, 2, 1, 0].map((k) => (
                <span
                  key={k}
                  className="absolute right-0 -translate-y-1/2"
                  style={{ top: `${((5 - k) / 5) * 100}%` }}
                >
                  {n(k * lStep)}
                </span>
              ))}
            </div>
            <div className="relative">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={`${last?.cumulative ?? 0} protocol transactions over ${points.length} days.`}
                className="h-[120px] w-full overflow-visible"
              >
                <defs>
                  <linearGradient id="status-area" x1="0" x2="0" y1="0" y2="1">
                    <stop
                      offset="0"
                      stopColor="var(--tc-f2385f)"
                      stopOpacity="0.42"
                    />
                    <stop
                      offset="1"
                      stopColor="var(--tc-f2385f)"
                      stopOpacity="0.03"
                    />
                  </linearGradient>
                  <linearGradient id="status-bar" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="var(--tc-f7a3bf)" />
                    <stop
                      offset="1"
                      stopColor="var(--tc-fbd3e0)"
                      stopOpacity="0.6"
                    />
                  </linearGradient>
                </defs>
                {points.map((p, i) => (
                  <rect
                    key={p.at}
                    x={x(i) - bw / 2}
                    y={yr(p.total)}
                    width={bw}
                    height={H - yr(p.total)}
                    rx="2"
                    fill="url(#status-bar)"
                  />
                ))}
                {line ? (
                  <>
                    <path
                      d={`${line} L ${x(points.length - 1)} ${H} L ${x(0)} ${H} Z`}
                      fill="url(#status-area)"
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
              {last ? (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute size-[13px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[color:var(--tc-e0164a)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--tc-e0164a)_25%,transparent)]"
                    style={{
                      left: `${(x(points.length - 1) / W) * 100}%`,
                      top: `${(yl(last.cumulative) / H) * 100}%`,
                    }}
                  />
                  <span
                    className="pointer-events-none absolute -translate-x-[70%] rounded-[8px] bg-[color:var(--tc-9c0a2c)] px-[9px] py-[2px] text-[13.5px] font-medium whitespace-nowrap text-white shadow-[0_4px_10px_color-mix(in_oklab,var(--tc-a0143c)_30%,transparent)]"
                    style={{
                      left: `${(x(points.length - 1) / W) * 100}%`,
                      top: `${Math.max(-14, (yl(last.cumulative) / H) * 100 - 32)}%`,
                    }}
                  >
                    {n(last.cumulative)}
                    <span className="sr-only"> transactions in the range</span>
                  </span>
                </>
              ) : null}
            </div>
            <div
              aria-hidden="true"
              className="relative h-[120px] text-[12px] text-[color:var(--tc-1e0a10)]"
            >
              {[5, 4, 3, 2, 1, 0].map((k) => (
                <span
                  key={k}
                  className="absolute left-0 -translate-y-1/2"
                  style={{ top: `${((5 - k) / 5) * 100}%` }}
                >
                  {k * rStep}
                </span>
              ))}
            </div>
          </div>
          <div
            aria-hidden="true"
            className="relative mx-[40px] mt-[5px] mr-[34px] h-[16px] text-[12px] text-[color:var(--tc-1e0a10)]"
          >
            {labels.map((i) => (
              <span
                key={i}
                className={cn(
                  "absolute whitespace-nowrap",
                  i === 0
                    ? ""
                    : i === points.length - 1
                      ? "-translate-x-full"
                      : "-translate-x-1/2",
                )}
                style={{ left: `${(x(i) / W) * 100}%` }}
              >
                {dayFmt.format(points[i]?.at ?? 0)}
              </span>
            ))}
          </div>
          <div className="mt-[4px] flex justify-center gap-[34px] text-[13px] text-[color:var(--tc-1e0a10)]">
            <span className="flex items-center gap-[7px]">
              <span
                aria-hidden="true"
                className="size-[10px] rounded-full bg-[color:var(--tc-c4142f)]"
              />
              Transactions (total)
            </span>
            <span className="flex items-center gap-[7px]">
              <span
                aria-hidden="true"
                className="size-[10px] rounded-[2px] bg-[color:var(--tc-f7a3bf)]"
              />
              Transactions per day
            </span>
          </div>
        </div>
      ) : (
        <p className="mt-[14px] text-[14px] text-[color:var(--tc-3a2a31)]">
          The chain index has not counted protocol transactions yet.
        </p>
      )}
    </Panel>
  );
}

/* ---------------------------------------------------------------- network */

function NetworkPanel({
  tip,
  online,
  lag,
  stale,
  indexed,
}: {
  tip: ApiParams["tip"] | null;
  online: boolean;
  lag: number | null;
  stale: boolean | null;
  indexed: number | null;
}) {
  const [copied, setCopied] = useState(false);
  const row = "flex h-[25px] items-center justify-between gap-[10px]";
  return (
    <Panel
      id="status-network"
      aria-labelledby="network-title"
      data-testid="status-network"
      className="scroll-mt-[20px] px-[20px] pt-[12px] pb-[10px] 2xl:h-[255px]"
    >
      <Head
        id="network-title"
        sub="Cardano network and protocol synchronization."
      >
        Network Status
      </Head>
      <div className="mt-[8px] flex items-center gap-[12px]">
        <Hexagon
          aria-hidden="true"
          strokeWidth={2}
          className="size-[24px] text-[#2a4fd6]"
        />
        <span className="flex-1 text-[16px] font-bold text-[color:var(--tc-1e0a10)]">
          Cardano Preprod
        </span>
        <Pill className={cn("w-[78px] px-0", online ? GREEN : RED)}>
          {online ? "Online" : "Offline"}
        </Pill>
      </div>
      <dl className="mt-[6px] text-[14.5px] text-[color:var(--tc-1e0a10)]">
        <div className={row}>
          <dt>Block Height</dt>
          <dd className="flex items-center gap-[6px] font-bold">
            {tip ? n(tip.height) : "—"}
            {tip ? (
              <button
                type="button"
                aria-label={
                  copied ? "Block hash copied" : "Copy the tip block hash"
                }
                title={tip.hash}
                onClick={() =>
                  void navigator.clipboard?.writeText(tip.hash).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  })
                }
                className="grid size-[22px] place-items-center rounded-[6px] hover:bg-white/70"
              >
                {copied ? (
                  <CircleCheck
                    aria-hidden="true"
                    className="size-[15px] text-[#1b6e31]"
                  />
                ) : (
                  <Copy
                    aria-hidden="true"
                    strokeWidth={2}
                    className="size-[15px]"
                  />
                )}
              </button>
            ) : null}
          </dd>
        </div>
        <div className={row}>
          <dt>Indexed Height</dt>
          <dd className="font-bold">{indexed == null ? "—" : n(indexed)}</dd>
        </div>
        <div className={row}>
          <dt>Slot</dt>
          <dd className="font-bold">{tip ? n(Number(tip.slot)) : "—"}</dd>
        </div>
        <div className={row}>
          <dt>Sync Status</dt>
          <dd
            className={cn(
              "flex items-center gap-[6px] font-bold",
              stale ? "text-[#8a5200]" : "text-[#17702f]",
            )}
          >
            <CircleCheck
              aria-hidden="true"
              strokeWidth={2.2}
              className="size-[18px]"
            />
            {stale == null
              ? "—"
              : stale
                ? `${n(lag ?? 0)} blocks behind`
                : "In Sync"}
          </dd>
        </div>
        <div className={row}>
          <dt>Network Health</dt>
          <dd>
            <Pill
              className={cn("w-[78px] px-0", online && !stale ? GREEN : AMBER)}
            >
              {online && !stale ? "Healthy" : "Degraded"}
            </Pill>
          </dd>
        </div>
      </dl>
    </Panel>
  );
}

/* --------------------------------------------------------- contract status */

function ContractStatus() {
  return (
    <Panel
      id="status-contracts"
      aria-labelledby="contract-status-title"
      data-testid="status-contracts"
      className="flex scroll-mt-[20px] flex-col px-[17px] pt-[12px] pb-[8px] 2xl:h-[228px]"
    >
      <Head
        id="contract-status-title"
        sub="Deployment and verification of the protocol's scripts."
      >
        Smart Contract Status
      </Head>
      <ScrollRegion
        label="Contract status"
        className="mt-[6px] max-h-[300px] min-h-0 flex-1 overflow-y-auto 2xl:max-h-none"
      >
        <table className="w-full table-fixed text-[14px] text-[color:var(--tc-1e0a10)]">
          <colgroup>
            <col />
            <col className="w-[80px]" />
            <col className="w-[110px]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-[color:var(--tc-f7eef2)]/90 text-left text-[13.5px] backdrop-blur-sm">
            <tr>
              <th scope="col" className="py-[3px] font-medium">
                Contract
              </th>
              <th scope="col" className="font-medium">
                Version
              </th>
              <th scope="col" className="font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {CONTRACTS.map((c) => (
              <tr key={c.id} data-contract={c.id} className="h-[28px]">
                <td className="pr-[8px]">
                  <Link
                    to={
                      c.id === "shield"
                        ? "/app/contracts"
                        : `/app/contracts?contract=${c.id}`
                    }
                    className="flex items-center gap-[10px] font-medium hover:text-[color:var(--tc-c4142f)]"
                  >
                    <Hexagon
                      aria-hidden="true"
                      strokeWidth={2}
                      className="size-[17px] shrink-0 text-[color:var(--tc-c4142f)]"
                    />
                    <span className="truncate">{c.name}</span>
                  </Link>
                </td>
                <td className="truncate" title={c.version}>
                  {c.version.startsWith("CIP") ? "CIP-113" : c.version}
                </td>
                <td>
                  <Pill
                    className={cn(
                      "gap-[5px] px-[8px]",
                      c.verified ? GREEN : AMBER,
                    )}
                  >
                    <CircleCheck
                      aria-hidden="true"
                      strokeWidth={2.2}
                      className="size-[14px]"
                    />
                    {c.verified ? "Deployed" : "Unverified"}
                  </Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </Panel>
  );
}

/* ------------------------------------------------------------ risk & safety */

function RiskSafety({ checks }: { checks: [string, boolean | null][] }) {
  const pass = checks.filter(([, ok]) => ok).length;
  const known = checks.every(([, ok]) => ok != null);
  const total = checks.length;
  const share = pass / total;
  // A half ring from 180° to 0°.
  const R = 66;
  const arc = (t: number) => {
    const a = Math.PI * (1 - t);
    return [80 + R * Math.cos(a), 80 - R * Math.sin(a)];
  };
  const [ex, ey] = arc(share);
  return (
    <Panel
      aria-labelledby="risk-title"
      data-testid="status-risk"
      className="px-[17px] pt-[12px] pb-[10px] 2xl:h-[228px]"
    >
      <Head id="risk-title" sub="Safety checks across the protocol right now.">
        Risk &amp; Safety
      </Head>
      <div className="mt-[8px] flex flex-col items-center gap-[12px] sm:flex-row">
        <div className="relative w-[176px] shrink-0">
          <svg aria-hidden="true" viewBox="0 0 160 92" className="w-full">
            <path
              d={`M14 80 A${R} ${R} 0 0 1 146 80`}
              fill="none"
              stroke="var(--tc-f1e4ea)"
              strokeWidth="16"
              strokeLinecap="round"
            />
            {pass ? (
              <path
                d={`M14 80 A${R} ${R} 0 0 1 ${ex?.toFixed(2)} ${ey?.toFixed(2)}`}
                fill="none"
                stroke="url(#risk-arc)"
                strokeWidth="16"
                strokeLinecap="round"
              />
            ) : null}
            <defs>
              <linearGradient id="risk-arc" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor="var(--tc-9c0a2c)" />
                <stop offset="1" stopColor="var(--tc-f2385f)" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-x-0 bottom-[-6px] flex flex-col items-center">
            <span className="figures text-[28px] leading-[32px] font-bold text-[color:var(--tc-1e0a10)]">
              {pass} / {total}
            </span>
            <Pill
              className={cn(
                "mt-[4px]",
                !known ? GREY : pass === total ? GREEN : AMBER,
              )}
            >
              {!known ? "Checking" : pass === total ? "Low Risk" : "Review"}
            </Pill>
          </div>
        </div>
        <ul className="flex flex-1 flex-col gap-[6px] text-[14px] text-[color:var(--tc-1e0a10)]">
          {checks.map(([label, ok]) => (
            <li key={label} className="flex items-center gap-[9px]">
              {ok === false ? (
                <CircleAlert
                  aria-hidden="true"
                  strokeWidth={2}
                  className="size-[20px] shrink-0 text-[color:var(--tc-c4142f)]"
                />
              ) : (
                <CircleCheck
                  aria-hidden="true"
                  strokeWidth={2}
                  className={cn(
                    "size-[20px] shrink-0",
                    ok ? "text-[#1b8a3a]" : "text-[color:var(--tc-b9a5ad)]",
                  )}
                />
              )}
              {label}
              <span className="sr-only">
                : {ok == null ? "checking" : ok ? "yes" : "no"}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------------- incidents */

type Incident = {
  at: number | null;
  when: string;
  what: string;
  impact: "Low" | "Medium" | "High";
  status: string;
};
const IMPACT: Record<Incident["impact"], string> = {
  Low: GREEN,
  Medium: AMBER,
  High: RED,
};

function Incidents({
  stale,
  failing,
}: {
  stale: string | null;
  failing: number;
}) {
  const a = useAnalytics().data;
  const rows = useMemo(() => {
    const out: Incident[] = [];
    const now = Date.now();
    if (stale)
      out.push({
        at: now,
        when: "Now",
        what: stale,
        impact: "Medium",
        status: "Ongoing",
      });
    if (failing)
      out.push({
        at: now,
        when: "Now",
        what: `${failing} security requirement${failing === 1 ? "" : "s"} failing`,
        impact: "High",
        status: "Ongoing",
      });
    const series = a?.transactions;
    if (series?.daily.length) {
      const end = slotMs(series.endSlot) ?? 0;
      series.daily.forEach((d, i) => {
        if (!d.flagged) return;
        const at = end - (series.daily.length - 1 - i) * DAY;
        out.push({
          at,
          when: fmtDate(at),
          what: `${d.flagged} flagged protocol transaction${d.flagged === 1 ? "" : "s"}`,
          impact: d.highRisk ? "High" : "Medium",
          status: "Flagged",
        });
      });
    }
    const rb = a?.coverage.lastRollback;
    if (rb)
      out.push({
        at: null,
        when: `Block ${n(rb.height)}`,
        what: `Chain rollback; index rejoined at ${n(rb.rejoinHeight)}`,
        impact: "Low",
        status: "Resolved",
      });
    return out.sort((x, y) => (y.at ?? 0) - (x.at ?? 0));
  }, [a, stale, failing]);
  const rollbacks = a?.coverage.rollbacks ?? 0;
  return (
    <Panel
      id="status-incidents"
      aria-labelledby="incidents-title"
      data-testid="status-incidents"
      className="flex scroll-mt-[20px] flex-col px-[17px] pt-[12px] pb-[8px] 2xl:h-[228px]"
    >
      <div className="flex items-start justify-between gap-[10px]">
        <Head
          id="incidents-title"
          sub="Rollbacks, flagged activity and service problems."
        >
          Recent Incidents
        </Head>
        <Link
          to="/app/security"
          className="dash-tile relative flex h-[26px] shrink-0 items-center gap-[6px] rounded-full px-[12px] text-[13.5px] font-medium text-[color:var(--tc-c4142f)]"
        >
          View All
          <ArrowRight
            aria-hidden="true"
            strokeWidth={2.2}
            className="size-[14px]"
          />
        </Link>
      </div>
      {rows.length ? (
        <ScrollRegion
          label="Recent incidents"
          className="mt-[6px] max-h-[240px] min-h-0 flex-1 overflow-y-auto 2xl:max-h-none"
        >
          <table className="w-full text-[14px] text-[color:var(--tc-1e0a10)]">
            <thead className="text-left text-[13.5px]">
              <tr>
                <th scope="col" className="py-[3px] font-medium">
                  Time
                </th>
                <th scope="col" className="font-medium">
                  Incident
                </th>
                <th scope="col" className="text-center font-medium">
                  Impact
                </th>
                <th scope="col" className="text-center font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={`${r.when}-${r.what}`}
                  data-incident={r.status}
                  className="h-[34px]"
                >
                  <td className="pr-[8px] whitespace-nowrap">{r.when}</td>
                  <td className="pr-[8px]">{r.what}</td>
                  <td className="text-center">
                    <Pill className={cn("w-[64px] px-0", IMPACT[r.impact])}>
                      {r.impact}
                    </Pill>
                  </td>
                  <td className="text-center">
                    <Pill
                      className={cn(
                        "w-[78px] px-0",
                        r.status === "Resolved"
                          ? GREEN
                          : r.status === "Flagged"
                            ? AMBER
                            : RED,
                      )}
                    >
                      {r.status}
                    </Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      ) : (
        <p className="mt-[16px] flex items-center gap-[10px] text-[14.5px] text-[color:var(--tc-1e0a10)]">
          <ShieldCheck
            aria-hidden="true"
            strokeWidth={2}
            className="size-[22px] text-[#1b8a3a]"
          />
          No incidents in the indexed history
          {rollbacks ? ` (${rollbacks} chain rollbacks handled)` : ""}.
        </p>
      )}
    </Panel>
  );
}

/* --------------------------------------------------------------- change log */

function ChangeLog() {
  const latest = docsIndex.commits[0];
  const item = "flex min-w-0 items-center gap-[14px]";
  const label = "text-[14px] text-[color:var(--tc-1e0a10)]";
  const sep = (
    <span
      aria-hidden="true"
      className="hidden h-[40px] w-px bg-[color:var(--tc-e6d3dc)] lg:block"
    />
  );
  const icon = "size-[26px] shrink-0 text-[color:var(--tc-c4142f)]";
  return (
    <Panel
      id="status-changelog"
      aria-label="Release"
      data-testid="status-changelog"
      className="mt-[12px] flex scroll-mt-[20px] flex-wrap items-center justify-between gap-x-[20px] gap-y-[12px] px-[24px] py-[12px]"
    >
      <div className={item}>
        <Layers aria-hidden="true" strokeWidth={1.9} className={icon} />
        <div>
          <p className={label}>Protocol Version</p>
          <p className="flex items-center gap-[10px] text-[19px] font-bold text-[color:var(--tc-1e0a10)]">
            v1 <Pill className={GREEN}>Current</Pill>
          </p>
        </div>
      </div>
      {sep}
      <div className={item}>
        <Rocket aria-hidden="true" strokeWidth={1.9} className={icon} />
        <div>
          <p className={label}>Deployment</p>
          <Pill className="mt-[2px] bg-[#eee0fb] text-[#55248f]">Preprod</Pill>
        </div>
      </div>
      {sep}
      <div className={item}>
        <GitBranch aria-hidden="true" strokeWidth={1.9} className={icon} />
        <div>
          <p className={label}>Latest Commit</p>
          <p className="text-[17px] font-bold text-[color:var(--tc-1e0a10)]">
            {latest ? latest.commit : "—"}
          </p>
        </div>
      </div>
      {sep}
      <div className={item}>
        <FileText aria-hidden="true" strokeWidth={1.9} className={icon} />
        <div>
          <p className={label}>Documents</p>
          <p className="text-[17px] font-bold text-[color:var(--tc-1e0a10)]">
            {docsIndex.docs.length} published
          </p>
        </div>
      </div>
      {sep}
      <div className={item}>
        <FileText aria-hidden="true" strokeWidth={1.9} className={icon} />
        <div>
          <p className={label}>Change Log</p>
          <Link
            to="/docs?doc=spec%2Frelease"
            className="mt-[2px] inline-flex h-[30px] items-center gap-[6px] rounded-[10px] border-[1.5px] border-[color:var(--tc-c4142f)] bg-white/60 px-[16px] text-[14px] font-medium text-[color:var(--tc-c4142f)] hover:bg-white"
          >
            View Changes
            <ArrowRight
              aria-hidden="true"
              strokeWidth={2.2}
              className="size-[14px] -rotate-45"
            />
          </Link>
        </div>
      </div>
    </Panel>
  );
}
