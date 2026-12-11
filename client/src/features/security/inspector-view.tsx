import {
  Activity,
  ArrowRight,
  CircleCheck,
  CircleX,
  CodeXml,
  FileText,
  Info,
  Landmark,
  Layers,
  type LucideIcon,
  Network,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  TriangleAlert,
  Upload,
  Users,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ScrollRegion } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { useAnalytics } from "../analytics/model";
import { ago, DAY, Panel, StatCard, slotMs, smooth } from "../dashboard/parts";
import { useChainNow } from "../loans/model";

/**
 * The designed overview of the security report (design/security-reference.png):
 * every figure is the exported manifest's, the protocol's own rules from the
 * specification, or the index's daily transactions. No audit is claimed.
 */
type Result = "pass" | "fail" | "missing" | "not-run" | "skipped" | string;
export type InspectorReport = {
  generatedAt: string;
  code: {
    contractSourcesUnchangedSinceTested: boolean;
    deploymentBlueprintMatchesTested: boolean;
    deploymentAbiMatchesTested: boolean;
  };
  deployment: { vaultAddress: string; loanAuthPolicy: string };
  sources: Record<string, number>;
  summary: {
    total: number;
    pass: number;
    contractCritical: number;
    contractCriticalRejectionTests?: number;
    contractCriticalWithLedgerRejection: number;
  };
  budgets: { withinLimits: boolean };
  preprodLedgerRun: {
    label?: string;
    attacks: number;
    rejectedInPhase2: number;
  } | null;
  preprodLedgerRuns?: {
    label?: string;
    attacks: number;
    rejectedInPhase2: number;
  }[];
  findings: { test: string; severity: string; summary: string }[];
  tests: { checks: { layer: string; result: Result }[] }[];
};

/* ------------------------------------------------------------------ pieces */

function Head({
  id,
  children,
  sub,
}: {
  id: string;
  children: ReactNode;
  sub?: string;
}) {
  return (
    <div className="min-w-0">
      <h2
        id={id}
        className="text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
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
const VIOLET = "bg-[#eee0fb] text-[#55248f]";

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

function Tone({ ok, warn }: { ok: boolean; warn?: boolean }) {
  const Icon = ok ? CircleCheck : warn ? Info : CircleX;
  return (
    <Icon
      aria-hidden="true"
      strokeWidth={2}
      className={cn(
        "size-[21px] shrink-0",
        ok
          ? "text-[#1f8a3c]"
          : warn
            ? "text-[#e59a12]"
            : "text-[color:var(--tc-c4142f)]",
      )}
    />
  );
}

/* ----------------------------------------------------------------- scoring */

/** The report's check layers, grouped into the design's five areas. */
const AREAS: { label: string; layers: string[] }[] = [
  { label: "Smart Contracts", layers: ["aiken-context"] },
  {
    label: "Ledger Enforcement",
    layers: [
      "preprod-ledger",
      "devnet-ledger",
      "devnet-evaluation",
      "devnet-acceptance",
    ],
  },
  {
    label: "Off-chain Builders",
    layers: ["offchain-builder", "offchain-test", "offchain-identity"],
  },
  { label: "Execution Budgets", layers: ["devnet-budget"] },
  {
    label: "Deployment",
    layers: ["verified-evidence", "devnet-observation"],
  },
];

export function scores(r: InspectorReport) {
  const checks = r.tests.flatMap((t) => t.checks);
  const areas = AREAS.map((a) => {
    const mine = checks.filter((c) => a.layers.includes(c.layer));
    let pass = mine.filter((c) => c.result === "pass").length;
    let total = mine.length;
    if (a.label === "Execution Budgets") {
      total++;
      if (r.budgets.withinLimits) pass++;
    }
    if (a.label === "Deployment") {
      const matches = [
        r.code.contractSourcesUnchangedSinceTested,
        r.code.deploymentBlueprintMatchesTested,
        r.code.deploymentAbiMatchesTested,
      ];
      total += matches.length;
      pass += matches.filter(Boolean).length;
    }
    return {
      label: a.label,
      score: total ? Math.floor((100 * pass) / total) : 0,
      checks: total,
    };
  });
  const overall = Math.round(
    areas.reduce((s, a) => s + a.score, 0) / areas.length,
  );
  const layers = new Map<string, boolean>();
  for (const c of checks)
    layers.set(c.layer, (layers.get(c.layer) ?? true) && c.result === "pass");
  return {
    areas,
    overall,
    layers: layers.size,
    layersPassed: [...layers.values()].filter(Boolean).length,
  };
}

const verdict = (n: number) =>
  n >= 90 ? "Excellent" : n >= 75 ? "Good" : n >= 50 ? "Fair" : "Poor";

const SEVERITIES = [
  { id: "critical", label: "Critical", color: "var(--tc-9c0a2c)" },
  { id: "high", label: "High", color: "#f07a1a" },
  { id: "medium", label: "Medium", color: "#f6b730" },
  { id: "low", label: "Low", color: "#c79af5" },
  { id: "info", label: "Informational", color: "#b9b2b6" },
] as const;

/* -------------------------------------------------------------------- stats */

export function InspectorStats({ r }: { r: InspectorReport }) {
  const info = useNetworkInfo().data;
  const s = scores(r);
  const scripts = new Set(
    (info?.lanes ?? []).flatMap((l) => [l.vaultAddress, l.loanAuthPolicy]),
  ).size;
  const native = info?.lanes.find((l) => l.lane === "native");
  const live =
    native === undefined
      ? null
      : native.vaultAddress === r.deployment.vaultAddress &&
        native.loanAuthPolicy === r.deployment.loanAuthPolicy;
  const matching =
    r.code.contractSourcesUnchangedSinceTested &&
    r.code.deploymentBlueprintMatchesTested &&
    r.code.deploymentAbiMatchesTested &&
    live !== false;
  const rejections =
    r.summary.contractCriticalRejectionTests ?? r.summary.contractCritical;
  const open = r.findings.length;
  const card = "px-[16px] pt-[12px] 2xl:h-[132px]";
  return (
    <div className="stat-grid mt-[14px] grid gap-[19px] sm:grid-cols-2 2xl:grid-cols-[226fr_170fr_204fr_210fr_203fr] lg:grid-cols-6 five-tiles">
      <StatCard
        icon={Layers}
        label="Protocol Security Score"
        variant="activity"
        className={card}
        compact
        wide
        unit={null}
        loading={false}
        value={`${s.overall} / 100`}
        sub={
          <span>
            <span className="font-bold text-[#1b6e31]">
              {r.summary.pass} / {r.summary.total}
            </span>{" "}
            attack tests pass
          </span>
        }
      />
      <StatCard
        icon={Shield}
        label="Layers Passed"
        variant="activity"
        className={card}
        compact
        unit={null}
        loading={false}
        value={`${s.layersPassed} / ${s.layers}`}
        sub={
          <Pill className={s.layersPassed === s.layers ? GOOD : WARN}>
            {s.layers
              ? `${Math.floor((100 * s.layersPassed) / s.layers)}%`
              : "—"}
          </Pill>
        }
      />
      <StatCard
        icon={TriangleAlert}
        label="Open Vulnerabilities"
        variant="activity"
        className={card}
        compact
        unit={null}
        loading={false}
        value={String(open)}
        sub={
          <Pill className={open ? BAD : GOOD}>
            {open ? `${open} open` : "No Issues"}
          </Pill>
        }
      />
      <StatCard
        icon={Network}
        label="Monitored Contracts"
        variant="activity"
        className={card}
        compact
        unit={null}
        loading={!info}
        value={info ? String(scripts) : null}
        sub={
          <Pill className={matching ? GOOD : BAD}>
            {matching ? "All Matching" : "Mismatch"}
          </Pill>
        }
      />
      <StatCard
        icon={Timer}
        label="Ledger Rejections"
        variant="activity"
        className={card}
        compact
        unit={null}
        loading={false}
        value={`${r.summary.contractCriticalWithLedgerRejection} / ${rejections}`}
        sub={<span className="font-bold text-[#1b6e31]">Refused on chain</span>}
      />
    </div>
  );
}

/* --------------------------------------------------------------------- tabs */

export const SECTIONS: { id: string; label: string; icon?: LucideIcon }[] = [
  { id: "security-overview", label: "Overview" },
  { id: "security-reports", label: "Test Reports", icon: FileText },
  {
    id: "security-vulnerabilities",
    label: "Vulnerabilities",
    icon: TriangleAlert,
  },
  { id: "security-access", label: "Access Control", icon: Users },
  { id: "identity-title", label: "Contract Check", icon: CodeXml },
  { id: "security-monitoring", label: "Monitoring", icon: Activity },
];

/* ------------------------------------------------------------------- donuts */

function ScoreRing({ score }: { score: number }) {
  const r = 82;
  const c = 2 * Math.PI * r;
  const filled = (c * Math.max(0, Math.min(100, score))) / 100;
  return (
    <div className="relative size-[188px] shrink-0">
      <svg viewBox="0 0 196 196" aria-hidden="true" className="size-full">
        <defs>
          <linearGradient id="sec-ring" x1="0" x2="1" y1="1" y2="0">
            <stop offset="0" stopColor="var(--tc-9c0a2c)" />
            <stop offset="0.7" stopColor="var(--tc-d81b4a)" />
            <stop offset="1" stopColor="var(--tc-ff8fab)" />
          </linearGradient>
        </defs>
        <circle
          cx="98"
          cy="98"
          r={r}
          fill="none"
          stroke="var(--tc-f6dbe2)"
          strokeWidth="28"
        />
        <circle
          cx="98"
          cy="98"
          r={r}
          fill="none"
          stroke="url(#sec-ring)"
          strokeWidth="28"
          strokeLinecap={score < 100 ? "round" : "butt"}
          strokeDasharray={`${filled} ${c}`}
          transform="rotate(-80 98 98)"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-[8px]">
        <p
          className={cn(
            "figures leading-[32px] font-bold tracking-[-0.01em] text-[color:var(--tc-1e0a10)]",
            score >= 100 ? "text-[27px]" : "text-[30px]",
          )}
        >
          {score}/100
        </p>
        <Pill
          className={cn(
            "h-[28px] px-[18px] text-[15px]",
            score >= 75 ? GOOD : WARN,
          )}
        >
          {verdict(score)}
        </Pill>
      </div>
    </div>
  );
}

function SeverityRing({ counts }: { counts: number[] }) {
  const total = counts.reduce((a, b) => a + b, 0);
  const r = 70;
  const c = 2 * Math.PI * r;
  let at = 0;
  return (
    <div className="relative size-[170px] shrink-0">
      <svg viewBox="0 0 170 170" aria-hidden="true" className="size-full">
        <circle
          cx="85"
          cy="85"
          r={r}
          fill="none"
          stroke="#dcd6da"
          strokeWidth="22"
        />
        {total
          ? counts.map((n, i) => {
              const len = (c * n) / total;
              const seg = (
                <circle
                  key={SEVERITIES[i]?.id}
                  cx="85"
                  cy="85"
                  r={r}
                  fill="none"
                  stroke={SEVERITIES[i]?.color}
                  strokeWidth="22"
                  strokeDasharray={`${len} ${c}`}
                  strokeDashoffset={-at}
                  transform="rotate(-90 85 85)"
                />
              );
              at += len;
              return n ? seg : null;
            })
          : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p className="figures text-[30px] leading-[34px] font-bold text-[color:var(--tc-1e0a10)]">
          {total}
        </p>
        <p className="text-[17px] font-medium text-[color:var(--tc-1e0a10)]">
          Open
        </p>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- monitoring */

const RANGES = [
  { id: "1D", days: 2 },
  { id: "7D", days: 7 },
  { id: "30D", days: 30 },
  { id: "90D", days: 90 },
] as const;

const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function Monitoring() {
  const analytics = useAnalytics().data;
  const series = analytics?.transactions ?? null;
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30D");
  const days = RANGES.find((x) => x.id === range)?.days ?? 30;
  const points = useMemo(() => {
    if (!series?.daily?.length) return [];
    const end = slotMs(series.endSlot) ?? 0;
    const all = series.daily.map((d, i) => ({
      ...d,
      at: end - (series.daily.length - 1 - i) * DAY,
    }));
    return all.slice(-days);
  }, [series, days]);
  const W = 470;
  const H = 130;
  const top = Math.max(4, ...points.map((p) => p.total));
  const step = Math.max(1, Math.ceil(top / 4));
  const max = step * 4;
  const x = (i: number) =>
    points.length > 1 ? (i / (points.length - 1)) * W : W / 2;
  const y = (v: number) => H - (v / max) * H;
  const line = smooth(points.map((p, i) => [x(i), y(p.total)]));
  const alerts = points.reduce((n, p) => n + p.flagged, 0);
  const total = points.reduce((n, p) => n + p.total, 0);
  // About seven evenly spaced dates, the last always shown.
  const every = Math.max(1, Math.ceil((points.length - 1) / 7));
  const labels = points.length
    ? [
        ...Array.from(
          { length: Math.floor((points.length - 1) / every) + 1 },
          (_, k) => k * every,
        ).filter((i) => points.length - 1 - i >= every * 0.6),
        points.length - 1,
      ]
    : [];
  const last = points.at(-1);
  return (
    <Panel
      id="security-monitoring"
      aria-labelledby="monitoring-title"
      className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[268px]"
    >
      <div className="relative">
        <Head
          id="monitoring-title"
          sub="Daily protocol transactions and flagged activity."
        >
          Threat Monitoring
        </Head>
        <fieldset className="mt-[8px] flex gap-[6px] sm:absolute sm:top-[4px] sm:right-0 sm:mt-0">
          <legend className="sr-only">Range</legend>
          {RANGES.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={range === o.id}
              onClick={() => setRange(o.id)}
              className={cn(
                "h-[28px] rounded-full px-[12px] text-[14px] font-medium",
                range === o.id
                  ? "dash-accent text-white"
                  : "bg-white/75 text-[color:var(--tc-1e0a10)] hover:bg-white",
              )}
            >
              {o.id}
            </button>
          ))}
        </fieldset>
      </div>
      {points.length ? (
        <div
          data-testid="threat-chart"
          data-days={points.length}
          data-alerts={alerts}
          className="mt-[8px] grid grid-cols-[24px_1fr] gap-x-[8px]"
        >
          <div
            aria-hidden="true"
            className="relative h-[130px] text-[13px] text-[color:var(--tc-1e0a10)]"
          >
            {[4, 3, 2, 1, 0].map((k) => (
              <span
                key={k}
                className="absolute right-0 -translate-y-1/2"
                style={{ top: `${((4 - k) / 4) * 100}%` }}
              >
                {k * step}
              </span>
            ))}
          </div>
          <div className="relative">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`${total} protocol transactions over ${points.length} days, ${alerts} flagged.`}
              className="h-[130px] w-full overflow-visible"
            >
              <defs>
                <linearGradient id="sec-area" x1="0" x2="0" y1="0" y2="1">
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
              {line ? (
                <>
                  <path
                    d={`${line} L ${W} ${H} L 0 ${H} Z`}
                    fill="url(#sec-area)"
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
              {points.map((p, i) =>
                p.flagged ? (
                  <circle
                    key={p.at}
                    cx={x(i)}
                    cy={y(p.total)}
                    r="3.5"
                    fill="var(--tc-9c0a2c)"
                  />
                ) : null,
              )}
            </svg>
            {last ? (
              <>
                <span
                  aria-hidden="true"
                  className="absolute size-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[color:var(--tc-e0164a)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--tc-e0164a)_25%,transparent)]"
                  style={{
                    left: `${(x(points.length - 1) / W) * 100}%`,
                    top: `${(y(last.total) / H) * 100}%`,
                  }}
                />
                <span
                  className="absolute -translate-x-full rounded-[8px] bg-[color:var(--tc-9c0a2c)] px-[9px] py-[3px] text-[14px] font-medium whitespace-nowrap text-white shadow-[0_4px_10px_color-mix(in_oklab,var(--tc-a0143c)_30%,transparent)]"
                  style={{
                    left: `${(x(points.length - 1) / W) * 100 + 4}%`,
                    top: `${Math.max(0, (y(last.total) / H) * 100 - 38)}%`,
                  }}
                >
                  {alerts} Alert{alerts === 1 ? "" : "s"}
                </span>
              </>
            ) : null}
            <div
              aria-hidden="true"
              className="relative mt-[6px] h-[18px] text-[12.5px] text-[color:var(--tc-1e0a10)]"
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
                  {day.format(points[i]?.at ?? 0)}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-[12px] text-[14px] text-[color:var(--tc-3a2a31)]">
          {analytics
            ? "The index holds no protocol transactions yet."
            : "Loading the protocol's daily transactions…"}
        </p>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------- panels */

export function InspectorPanels({ r }: { r: InspectorReport }) {
  const s = scores(r);
  const analytics = useAnalytics().data;
  const now = useChainNow().data;
  const nowMs = now === undefined ? null : Number(now);
  const counts = SEVERITIES.map(
    (v) =>
      r.findings.filter((f) =>
        v.id === "info"
          ? f.severity === "info" || f.severity === "informational"
          : f.severity === v.id,
      ).length,
  );
  const runs =
    r.preprodLedgerRuns ?? (r.preprodLedgerRun ? [r.preprodLedgerRun] : []);
  const passed = (layers: string[]) =>
    r.tests
      .flatMap((t) => t.checks)
      .filter((c) => layers.includes(c.layer))
      .every((c) => c.result === "pass");
  const reports = [
    ...[...runs].reverse().map((run, i) => ({
      name: run.label?.split(":")[0] ?? `Preprod ledger run ${runs.length - i}`,
      source: "Preprod ledger",
      ok: run.rejectedInPhase2 === run.attacks,
      checks: `${run.rejectedInPhase2} / ${run.attacks}`,
    })),
    {
      name: "Devnet lifecycles",
      source: "Yaci devnet",
      ok: passed(["devnet-ledger", "devnet-acceptance", "devnet-observation"]),
      checks: String(r.sources.devnetSections ?? 0),
    },
    {
      name: "Validator tests",
      source: "Aiken",
      ok: passed(["aiken-context"]),
      checks: String(r.sources.aikenTests ?? 0),
    },
    {
      name: "Off-chain tests",
      source: "Node and Vitest",
      ok: passed(["offchain-builder", "offchain-test", "offchain-identity"]),
      checks: String((r.sources.nodeTests ?? 0) + (r.sources.vitestFiles ?? 0)),
    },
  ].slice(0, 5);
  const generated = Date.parse(r.generatedAt);
  const window = analytics?.transactions ?? null;
  const flagged = window?.current.flagged ?? null;
  const endMs = window ? slotMs(window.endSlot) : null;
  const matching =
    r.code.contractSourcesUnchangedSinceTested &&
    r.code.deploymentBlueprintMatchesTested &&
    r.code.deploymentAbiMatchesTested;
  const latest = runs.at(-1);
  const events: {
    label: string;
    ok: boolean;
    warn?: boolean;
    at: number | null;
  }[] = [
    { label: "Security report generated", ok: true, at: generated },
    flagged === null
      ? {
          label: "Transaction checks waiting for the index",
          ok: false,
          warn: true,
          at: null,
        }
      : flagged
        ? {
            label: `${flagged} flagged transaction${flagged === 1 ? "" : "s"} (30 days)`,
            ok: false,
            warn: true,
            at: endMs,
          }
        : { label: "No anomalous transaction pattern", ok: true, at: endMs },
    matching
      ? {
          label: "Deployment matches the tested build",
          ok: true,
          at: generated,
        }
      : {
          label: "Deployment differs from the tested build",
          ok: false,
          at: generated,
        },
    latest
      ? {
          label: `Preprod ledger run: ${latest.rejectedInPhase2} / ${latest.attacks} refused`,
          ok: latest.rejectedInPhase2 === latest.attacks,
          at: generated,
        }
      : { label: "No Preprod ledger run yet", ok: false, warn: true, at: null },
    r.findings.length
      ? {
          label: `Security scan completed (${r.findings.length} finding${r.findings.length === 1 ? "" : "s"})`,
          ok: false,
          at: generated,
        }
      : {
          label: "Security scan completed (no issues)",
          ok: true,
          at: generated,
        },
  ];
  const access: {
    icon: LucideIcon;
    label: string;
    value: string;
    tone: string;
  }[] = [
    { icon: Users, label: "Admin Key", value: "None", tone: GOOD },
    { icon: Upload, label: "Contract Upgrade", value: "Immutable", tone: GOOD },
    {
      icon: SlidersHorizontal,
      label: "Parameter Change",
      value: "Fixed at deploy",
      tone: VIOLET,
    },
    {
      icon: Landmark,
      label: "Treasury Control",
      value: "Non-custodial",
      tone: VIOLET,
    },
    {
      icon: ShieldCheck,
      label: "Emergency Pause",
      value: "None: exits open",
      tone: GOOD,
    },
  ];

  return (
    <>
      <div
        id="security-overview"
        className="mt-[14px] grid scroll-mt-[20px] gap-[17px] 2xl:grid-cols-[467fr_393fr_482fr]"
      >
        <Panel
          aria-labelledby="score-title"
          data-testid="security-score"
          data-score={s.overall}
          className="px-[17px] pt-[13px] pb-[12px] 2xl:h-[272px]"
        >
          <Head
            id="score-title"
            sub="Overall security posture of the protocol."
          >
            Security Score
          </Head>
          <div className="mt-[8px] flex flex-wrap items-center gap-x-[20px] gap-y-[10px]">
            <ScoreRing score={s.overall} />
            <ul className="flex min-w-[200px] flex-1 flex-col">
              {s.areas.map((a) => (
                <li
                  key={a.label}
                  data-area={a.label}
                  title={`${a.checks} checks`}
                  className="flex h-[35.5px] items-center gap-[10px] text-[14.5px] text-[color:var(--tc-1e0a10)]"
                >
                  <Tone ok={a.score === 100} warn={a.score >= 75} />
                  <span className="flex-1">{a.label}</span>
                  <span className="figures font-bold">{a.score}</span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        <Panel
          id="security-vulnerabilities"
          aria-labelledby="vuln-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[272px]"
        >
          <Head id="vuln-title" sub="Detected issues by severity.">
            Vulnerabilities
          </Head>
          <div className="mt-[14px] flex flex-wrap items-center gap-x-[30px] gap-y-[10px] pl-[8px]">
            <SeverityRing counts={counts} />
            <ul
              className="flex min-w-[150px] flex-1 flex-col"
              data-testid="severities"
            >
              {SEVERITIES.map((v, i) => (
                <li
                  key={v.id}
                  className="flex h-[35.5px] items-center gap-[12px] text-[14.5px] text-[color:var(--tc-1e0a10)]"
                >
                  <span
                    aria-hidden="true"
                    className="size-[12px] shrink-0 rounded-full"
                    style={{ background: v.color }}
                  />
                  <span
                    className={cn(
                      "flex-1",
                      i === 0 && "text-[color:var(--tc-9c0a2c)]",
                    )}
                  >
                    {v.label}
                  </span>
                  <span className="figures font-bold">{counts[i]}</span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        <Panel
          id="security-reports"
          aria-labelledby="reports-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[272px]"
        >
          <div className="flex items-start justify-between gap-[10px]">
            <Head id="reports-title">Recent Test Reports</Head>
            <ViewAll href="#matrix-title" label="View all tests" />
          </div>
          <ScrollRegion
            label="Recent test reports"
            className="mt-[6px] overflow-x-auto"
          >
            <table className="w-full min-w-[420px] text-[14.5px] text-[color:var(--tc-1e0a10)]">
              <thead>
                <tr className="h-[28px] text-left text-[14px]">
                  <th className="font-medium">Report</th>
                  <th className="font-medium">Source</th>
                  <th className="text-center font-medium">Result</th>
                  <th className="text-right font-medium">Checks</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((t) => (
                  <tr key={t.name} className="h-[36px]">
                    <td>
                      <span className="inline-flex items-center gap-[9px]">
                        <FileText
                          aria-hidden="true"
                          strokeWidth={1.9}
                          className="size-[20px] shrink-0 text-[color:var(--tc-b3123a)]"
                        />
                        <span className="whitespace-nowrap">{t.name}</span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap">{t.source}</td>
                    <td className="text-center">
                      <Pill className={t.ok ? GOOD : BAD}>
                        {t.ok ? "Passed" : "Failed"}
                      </Pill>
                    </td>
                    <td className="figures text-right whitespace-nowrap">
                      {t.checks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </Panel>
      </div>

      <div className="mt-[15px] grid gap-[17px] 2xl:grid-cols-[352fr_535fr_455fr]">
        <Panel
          id="security-access"
          aria-labelledby="access-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[268px]"
        >
          <Head id="access-title" sub="Key permissions and privileged roles.">
            Access Control
          </Head>
          <ul className="mt-[10px] flex flex-col" data-testid="access">
            {access.map((a) => (
              <li
                key={a.label}
                className="flex h-[36px] items-center gap-[12px] text-[15px] text-[color:var(--tc-1e0a10)]"
              >
                <a.icon
                  aria-hidden="true"
                  strokeWidth={1.9}
                  className="size-[22px] shrink-0 text-[color:var(--tc-b3123a)]"
                />
                <span className="flex-1">{a.label}</span>
                <Pill className={a.tone}>{a.value}</Pill>
              </li>
            ))}
          </ul>
        </Panel>

        <Monitoring />

        <Panel
          aria-labelledby="events-title"
          className="px-[17px] pt-[13px] pb-[12px] 2xl:h-[268px]"
        >
          <div className="flex items-start justify-between gap-[10px]">
            <Head id="events-title">Recent Security Events</Head>
            <ViewAll href="#ledger-title-0" label="View all ledger runs" />
          </div>
          <ul className="mt-[10px] flex flex-col" data-testid="security-events">
            {events.map((e) => (
              <li
                key={e.label}
                className="flex min-h-[36.5px] items-center gap-[12px] text-[14.5px] text-[color:var(--tc-1e0a10)]"
              >
                <Tone ok={e.ok} warn={e.warn} />
                <span className="flex-1">{e.label}</span>
                <span className="shrink-0 text-[14px] whitespace-nowrap text-[color:var(--tc-2a1218)]">
                  {e.at !== null && nowMs !== null ? ago(e.at, nowMs) : "—"}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
