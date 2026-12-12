import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Boxes,
  ChartColumnIncreasing,
  Check,
  ChevronRight,
  Layers,
  Lock,
  type LucideIcon,
  Network,
  ShieldPlus,
  Sparkle,
  TrendingUp,
  Wallet,
  Zap,
} from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { Link } from "react-router";
import { useHealth } from "../../app/health";
import cubesArt from "../../assets/dashboard/cubes.webp";
import heroArt from "../../assets/dashboard/hero.webp";
import riskArt from "../../assets/dashboard/risk-wave.webp";
import sphereArt from "../../assets/dashboard/sphere.webp";
import xrayArt from "../../assets/dashboard/xray.webp";
import { Skeleton } from "../../components/ui/primitives";
import { type Translate, useT } from "../../i18n/context";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { type Credit, useAnalytics, useCredit } from "../analytics/model";
import { GRADE_SCALE, grade } from "../credit/grade";
import { useLoanPositions } from "../loans/model";
import { GetStarted } from "../onboarding/get-started";
import { useWallet } from "../wallet/wallet-context";
import { openWalletPanel } from "../wallet/wallet-panel";
import {
  DAY,
  type Figures,
  InfoTip,
  Panel,
  Performance,
  percent,
  positionDetail,
  RecentActivity,
  ROLE_ICON,
  ref,
  StatCard,
  spans,
  sum,
  Title,
  Trend,
  tokens,
  useFigures,
  ViewAll,
  valueAt,
} from "./parts";

function greeting(now: Date, t: Translate): string {
  const h = now.getHours();
  return h < 12
    ? t("dashboard.morning")
    : h < 18
      ? t("dashboard.afternoon")
      : t("dashboard.evening");
}

function ActivePositions({
  figures,
  pkh,
}: {
  figures: Figures;
  pkh: string | null;
}) {
  // One of each role first, as the overview reads best that way.
  const first = (["Lend", "Borrow", "Protect"] as const)
    .map((r) => figures.active.find((a) => a.role === r))
    .filter((a): a is Figures["active"][number] => a !== undefined);
  const rows = [
    ...first,
    ...figures.active.filter((a) => !first.includes(a)),
  ].slice(0, 3);
  return (
    <Panel aria-labelledby="positions-title" className="2xl:h-[250px]">
      <div className="flex items-center justify-between">
        <Title id="positions-title">Active Positions</Title>
        <ViewAll to="/app/portfolio" label="View all positions" />
      </div>
      <ul className="mt-[11px] flex flex-col gap-[7px]">
        {figures.loading ? (
          [0, 1, 2].map((i) => (
            <li key={i}>
              <Skeleton className="h-[52px] w-full" />
            </li>
          ))
        ) : rows.length ? (
          rows.map(({ role, loan }) => {
            const Icon = ROLE_ICON[role];
            return (
              <li key={`${role}-${loan.loanId}`}>
                <Link
                  to={`/app/loans/${loan.loanId}`}
                  className="dash-tile relative flex h-[52px] items-center gap-[12px] rounded-[12px] pr-[10px] pl-[13px] transition hover:bg-white"
                >
                  <Icon
                    aria-hidden="true"
                    strokeWidth={1.7}
                    className="size-[27px] shrink-0 text-[color:var(--tc-b3123a)]"
                  />
                  <span className="min-w-0 flex-1 leading-[19px]">
                    <span className="block truncate text-[14px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {role} · {ref(role, loan.loanId)}
                    </span>
                    <span className="figures block truncate text-[13px] text-[color:var(--tc-3a2a31)]">
                      {positionDetail(role, loan, pkh)}
                    </span>
                  </span>
                  <span className="rounded-[9px] bg-[#d5f1dc] px-[10px] py-[2px] text-[13.5px] font-semibold text-[#1b6e31]">
                    Active
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    strokeWidth={2}
                    className="size-[18px] shrink-0 text-[color:var(--tc-2a1218)]"
                  />
                </Link>
              </li>
            );
          })
        ) : (
          <li className="rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/40 px-4 py-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
            {figures.connected
              ? "No active positions. Lend, borrow or protect to open one."
              : "Connect a wallet to see your active positions."}
          </li>
        )}
      </ul>
    </Panel>
  );
}

/* ------------------------------------------------------------ quick actions */

const ACTIONS: { label: string; to: string; icon: LucideIcon }[] = [
  { label: "Lend Funds", to: "/app/market/new", icon: Layers },
  { label: "Borrow Funds", to: "/app/market", icon: Wallet },
  { label: "Provide Protection", to: "/app/protection", icon: ShieldPlus },
  {
    label: "Run Risk Simulation",
    to: "/app/risk",
    icon: ChartColumnIncreasing,
  },
];

function QuickActions() {
  return (
    <Panel
      aria-labelledby="actions-title"
      className="px-[16px] 2xl:mt-[28px] 2xl:h-[222px]"
    >
      <Title id="actions-title">Quick Actions</Title>
      <ul className="mt-[9px] grid grid-cols-2 gap-[10px]">
        {ACTIONS.map((a) => (
          <li key={a.label}>
            <Link
              to={a.to}
              className="dash-tile relative flex h-[73px] flex-col items-center justify-center gap-[6px] rounded-[12px] px-2 text-center text-[13.5px] font-medium text-[color:var(--tc-2a0d14)] transition hover:bg-white hover:shadow-[var(--shadow-lift)]"
            >
              <a.icon
                aria-hidden="true"
                strokeWidth={1.7}
                className="size-[27px] text-[color:var(--tc-b3123a)]"
              />
              {a.label}
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ------------------------------------------------------------ feature cards */

const FEATURES: {
  title: string;
  body: string;
  icon: LucideIcon;
  art: string;
  to?: string;
}[] = [
  {
    title: "Risk Lab",
    body: "Simulate scenarios, analyze risk and potential returns.",
    icon: TrendingUp,
    art: riskArt,
    to: "/app/risk",
  },
  {
    title: "3D Explorer",
    body: "Visualize contracts, fund flows and positions in 3D.",
    icon: Boxes,
    art: cubesArt,
    to: "/app/explorer",
  },
  {
    title: "AI Risk Assistant",
    body: "Ask about risks, repayments, strategies and more.",
    icon: Sparkle,
    art: sphereArt,
    to: "/app/risk",
  },
  {
    title: "Transaction X-Ray",
    body: "Inspect and understand transactions before signing.",
    icon: Layers,
    art: xrayArt,
  },
];

function FeatureCards() {
  return (
    <ul className="grid gap-[15px] sm:grid-cols-2 2xl:grid-cols-[317fr_336fr_335fr_345fr]">
      {FEATURES.map((f) => {
        const go = `Open ${f.title}`;
        const arrow =
          "absolute right-[11px] bottom-[8px] grid size-[37px] place-items-center rounded-full bg-white/90 text-[color:var(--tc-2a0d14)] shadow-[0_3px_10px_color-mix(in_oklab,var(--tc-6e1432)_14%,transparent)] transition hover:bg-white hover:text-[color:var(--tc-a3112e)]";
        return (
          <li
            key={f.title}
            className="dash-glass relative h-[117px] overflow-hidden rounded-[18px] px-[20px] pt-[16px]"
          >
            <img
              src={f.art}
              alt=""
              className="dash-art-edge absolute top-0 right-0 h-full w-[42%] object-cover object-left"
            />
            <h2 className="relative flex items-center gap-[11px] text-[17px] font-semibold text-[color:var(--tc-2a0d14)]">
              <f.icon
                aria-hidden="true"
                strokeWidth={1.8}
                className="size-[25px] text-[color:var(--tc-b3123a)]"
              />
              {f.title}
            </h2>
            <p className="relative mt-[8px] max-w-[74%] text-[13.5px] leading-[21px] text-[color:var(--tc-3d2c33)]">
              {f.body}
            </p>
            {f.to ? (
              <Link to={f.to} aria-label={go} className={arrow}>
                <ArrowRight
                  aria-hidden="true"
                  strokeWidth={2}
                  className="size-[18px]"
                />
              </Link>
            ) : (
              <button
                type="button"
                aria-label={go}
                onClick={openWalletPanel}
                className={arrow}
              >
                <ArrowRight
                  aria-hidden="true"
                  strokeWidth={2}
                  className="size-[18px]"
                />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------------------------------------------------------- protocol status */

function ProtocolStatus() {
  const info = useNetworkInfo();
  const health = useHealth();
  const analytics = useAnalytics();
  const f = info.data?.freshness;
  const state = health.isError
    ? { label: "Unavailable", tone: "danger" as const }
    : f?.stale
      ? { label: "Degraded", tone: "warning" as const }
      : health.data
        ? { label: "Operational", tone: "success" as const }
        : { label: "Checking", tone: "neutral" as const };
  const lag =
    f && f.tipHeight !== null && f.indexedHeight !== null
      ? Math.max(0, f.tipHeight - f.indexedHeight)
      : null;
  const rows: { icon: LucideIcon; label: string; value: ReactNode }[] = [
    {
      icon: Network,
      label: "Network",
      value:
        info.data?.network === "devnet" ? "Local devnet" : "Cardano Preprod",
    },
    {
      icon: Box,
      label: "Block Height",
      value: f?.tipHeight != null ? f.tipHeight.toLocaleString("en-US") : null,
    },
    {
      icon: Zap,
      label: "Index lag",
      value: lag !== null ? `${lag} ${lag === 1 ? "block" : "blocks"}` : null,
    },
    {
      icon: Lock,
      label: "Collateral locked",
      value: analytics.data
        ? `${tokens(BigInt(analytics.data.activeCollateralLovelace) / 1_000_000n)} ADA`
        : null,
    },
  ];
  const tone = {
    success: "bg-[#d8f2e0] text-[#1b6e31]",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    neutral: "bg-white text-[color:var(--tc-3a2a31)]",
  }[state.tone];
  const dot = {
    success: "bg-[#1f9d45]",
    warning: "bg-warning",
    danger: "bg-danger",
    neutral: "bg-[color:var(--tc-dcc8d2)]",
  }[state.tone];
  return (
    <Panel aria-labelledby="status-title" className="2xl:h-[190px]">
      <div className="flex items-center justify-between gap-2">
        <Title id="status-title">Protocol Status</Title>
        <span
          className={cn(
            "inline-flex items-center gap-[7px] rounded-[9px] px-[10px] py-[2px] text-[14px] font-medium",
            tone,
          )}
          data-testid="protocol-state"
        >
          <span
            aria-hidden="true"
            className={cn("size-[10px] rounded-full", dot)}
          />
          {state.label}
        </span>
      </div>
      <dl className="mt-[10px] divide-y divide-[color:var(--tc-eee3e8)]">
        {rows.map((r) => (
          <div
            key={r.label}
            className="flex h-[31.5px] items-center gap-[16px]"
          >
            <r.icon
              aria-hidden="true"
              strokeWidth={1.6}
              className="size-[21px] text-[color:var(--tc-3a2a31)]"
            />
            <dt className="text-[14.5px] text-[color:var(--tc-2a0d14)]">
              {r.label}
            </dt>
            <dd className="figures ml-auto text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
              {r.value ?? <Skeleton className="h-4 w-20" />}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/* ---------------------------------------------------------- credit passport */

function CreditPassport({
  credit,
  address,
  loading,
}: {
  credit: Credit | undefined;
  address: string | null;
  loading: boolean;
}) {
  const b = credit?.borrower;
  const closed = b ? b.repaid + b.defaulted : 0;
  const score = !b ? "—" : grade(b.repaid, b.defaulted);
  const rows = [
    { label: "Successful Repayments", value: b ? String(b.repaid) : "—" },
    { label: "Total Loans", value: b ? String(b.agreements) : "—" },
    { label: "Defaults", value: b ? String(b.defaulted) : "—" },
  ];
  return (
    <Panel aria-labelledby="credit-title" className="px-[24px] 2xl:h-[190px]">
      <Title id="credit-title">
        Credit Passport
        <InfoTip text={GRADE_SCALE} />
      </Title>
      <div className="mt-[4px] flex flex-col items-center gap-[24px] sm:flex-row">
        <div className="relative grid size-[122px] shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_50%_35%,#fff_0%,#fdf2f5_45%,#f6cfdb_100%)] shadow-[0_8px_24px_color-mix(in_oklab,var(--tc-a3112e)_20%,transparent),inset_0_0_0_7px_rgb(255_255_255/0.85),inset_0_0_0_9px_color-mix(in_oklab,var(--tc-f0becd)_60%,transparent)]">
          <div className="text-center leading-tight">
            <Sparkle
              aria-hidden="true"
              strokeWidth={1.6}
              className="mx-auto size-[36px] text-[color:var(--tc-b3123a)]"
            />
            <p className="mt-[3px] text-[14px] text-[color:var(--tc-2a0d14)]">
              Repayment
            </p>
            {loading ? (
              <Skeleton className="mx-auto h-7 w-12" />
            ) : (
              <p className="text-[27px] leading-[30px] font-bold text-[color:var(--tc-b3123a)]">
                <span aria-hidden="true">{score}</span>
                <span className="sr-only">
                  {b && closed > 0
                    ? `Repayment grade ${score}: ${b.repaid} of ${closed} closed loans repaid.`
                    : "No closed loans yet, so no repayment grade."}
                </span>
              </p>
            )}
          </div>
        </div>
        <dl className="w-full min-w-0 divide-y divide-[color:var(--tc-eee3e8)]">
          {rows.map((r) => (
            <div
              key={r.label}
              className="flex h-[31px] items-center gap-[10px]"
            >
              <Check
                aria-hidden="true"
                strokeWidth={2.4}
                className="size-[16px] text-[#1b6e31]"
              />
              <dt className="text-[14px] text-[color:var(--tc-2a0d14)]">
                {r.label}
              </dt>
              <dd className="figures ml-auto text-[14px] font-semibold text-[color:var(--tc-2a0d14)]">
                {r.value}
              </dd>
            </div>
          ))}
          <div className="flex h-[31px] items-center gap-[10px]">
            <Check
              aria-hidden="true"
              strokeWidth={2.4}
              className="size-[16px] text-[#1b6e31]"
            />
            <dt className="text-[14px] text-[color:var(--tc-2a0d14)]">
              On-Chain Record
            </dt>
            <dd className="ml-auto">
              <Link
                to={address ? `/app/credit/${address}` : "/app/explorer"}
                className="inline-flex items-center gap-[4px] text-[14.5px] font-semibold text-[color:var(--tc-b3123a)] hover:underline"
                aria-label="View your on-chain credit record"
              >
                View
                <ArrowUpRight
                  aria-hidden="true"
                  strokeWidth={2.2}
                  className="size-[16px]"
                />
              </Link>
            </dd>
          </div>
        </dl>
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------------------- page */

/** The dashboard: the connected wallet's agreements, read from the chain index. */
export default function DashboardPage() {
  const t = useT();
  const { state } = useWallet();
  const address =
    state.status === "connected" ? state.snapshot.changeAddress : null;
  const figures = useFigures(address);
  const positions = useLoanPositions(address);
  const credit = useCredit(address ?? undefined);
  const creditData = address ? credit.data : undefined;
  const creditLoading = Boolean(address) && credit.isPending;
  const pkh = positions.data?.paymentKeyHash ?? null;
  const show = (n: bigint) => (figures.connected ? tokens(n) : null);

  const weekAgo = useMemo(
    () => valueAt(spans(creditData), Date.now() - 7 * DAY),
    [creditData],
  );
  const totalChange = figures.connected
    ? percent(figures.total - weekAgo, weekAgo)
    : null;
  const yieldPct = percent(figures.earnings, figures.capital, 1);
  const reserves = useMemo(() => {
    const m = new Map<string, bigint>();
    for (const { role, loan } of figures.active)
      if (role === "Protect")
        m.set(
          ref("Protect", loan.loanId),
          sum(
            loan.protectors
              .filter((p) => p.protector === pkh)
              .map((p) => BigInt(p.remainingReserve)),
          ),
        );
    return m;
  }, [figures.active, pkh]);

  return (
    <div className="flex flex-col pt-[20px]">
      <div className="relative grid gap-[10px] 2xl:grid-cols-[minmax(0,1012fr)_355fr]">
        <div className="flex min-w-0 flex-col">
          <header>
            <h1 className="mt-[4px] text-[32px] leading-[40px] font-bold tracking-[-0.015em] text-[color:var(--tc-2a0a10)]">
              {greeting(new Date(), t)}
            </h1>
            <p className="mt-[-1px] text-[15px] text-[color:var(--tc-2f1d24)]">
              {t("dashboard.lead")}
            </p>
            {!address ? (
              <p className="mt-3 inline-flex flex-wrap items-center gap-2 rounded-full bg-white/70 px-4 py-2 text-sm text-[color:var(--tc-2a0d14)] shadow-sm">
                <Wallet
                  aria-hidden="true"
                  className="size-4 text-[color:var(--tc-b3123a)]"
                />
                {t("portfolio.readOnly")}
                <button
                  type="button"
                  onClick={openWalletPanel}
                  className="font-semibold text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
                >
                  {t("common.connectWallet")}
                </button>
                {t("portfolio.toSee")}
              </p>
            ) : null}
          </header>
          <GetStarted />
          <div className="stat-grid mt-[20px] grid gap-[14px] sm:grid-cols-2 2xl:grid-cols-[279fr_166fr_170fr_169fr_169fr] lg:grid-cols-6 five-tiles">
            <div className="sm:col-span-2 lg:col-span-1">
              <StatCard
                icon={Layers}
                label={t("portfolio.total")}
                value={show(figures.total)}
                loading={figures.loading}
                wide
                sub={
                  figures.connected ? (
                    <Trend change={totalChange} />
                  ) : (
                    t("portfolio.totalSub")
                  )
                }
              />
            </div>
            <StatCard
              icon={Layers}
              label={t("portfolio.lending")}
              to="/app/portfolio"
              value={show(figures.lending.amount)}
              loading={figures.loading}
              sub={t("dashboard.activePositions", {
                count: figures.lending.count,
              })}
            />
            <StatCard
              icon={Wallet}
              label={t("portfolio.borrowing")}
              to="/app/portfolio"
              value={show(figures.borrowing.amount)}
              loading={figures.loading}
              sub={t("dashboard.activeLoans", {
                count: figures.borrowing.count,
              })}
            />
            <StatCard
              icon={ShieldPlus}
              label={t("nav.protection")}
              to="/app/portfolio"
              value={show(figures.protecting.amount)}
              loading={figures.loading}
              sub={t("dashboard.activeCovers", {
                count: figures.protecting.count,
              })}
            />
            <StatCard
              icon={ChartColumnIncreasing}
              label={t("portfolio.earnings")}
              value={show(figures.earnings)}
              loading={figures.loading}
              sub={
                figures.connected && yieldPct ? (
                  <span className="inline-flex items-center gap-[5px] font-semibold text-[#1b6e31]">
                    <TrendingUp
                      aria-hidden="true"
                      strokeWidth={2.4}
                      className="size-[15px]"
                    />
                    {yieldPct}
                  </span>
                ) : (
                  t("dashboard.earningsSub")
                )
              }
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="dash-art absolute -top-[22px] -right-[14px] h-[272px] w-[372px] max-w-none object-contain"
          />
        </div>
      </div>

      <div className="mt-[20px] grid items-start gap-[17px] lg:grid-cols-2 2xl:grid-cols-[614fr_387fr_341fr]">
        <div className="lg:col-span-2 2xl:col-span-1">
          <Performance
            credit={creditData}
            connected={figures.connected}
            loading={creditLoading}
          />
        </div>
        <ActivePositions figures={figures} pkh={pkh} />
        <QuickActions />
      </div>

      <div className="mt-[16px]">
        <FeatureCards />
      </div>

      <div className="mt-[15px] grid gap-[19px] lg:grid-cols-2 2xl:grid-cols-[407fr_419fr_513fr]">
        <ProtocolStatus />
        <CreditPassport
          credit={creditData}
          address={address}
          loading={creditLoading}
        />
        <div className="lg:col-span-2 2xl:col-span-1">
          <RecentActivity
            credit={creditData}
            connected={figures.connected}
            loading={creditLoading}
            reserves={reserves}
          />
        </div>
      </div>
    </div>
  );
}
