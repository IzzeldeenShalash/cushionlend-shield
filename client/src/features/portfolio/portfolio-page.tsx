import {
  ArrowUp,
  ChartColumnIncreasing,
  ChevronRight,
  FileText,
  Layers,
  type LucideIcon,
  Percent,
  ShieldPlus,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";
import walletArt from "../../assets/dashboard/wallet-hero.webp";
import { RetryPanel } from "../../components/status";
import { Skeleton } from "../../components/ui/primitives";
import { useT } from "../../i18n/context";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { type RoleHistory, useCredit } from "../analytics/model";
import {
  DAY,
  InfoTip,
  isNative,
  Panel,
  Performance,
  percent,
  RecentActivity,
  ROLE_ICON,
  type Role,
  ref,
  StatCard,
  slotMs,
  sum,
  TICKER,
  Title,
  Trend,
  tokens,
  useFigures,
  valueAt,
} from "../dashboard/parts";
import {
  type LoanView,
  short,
  useChainNow,
  useLoanPositions,
} from "../loans/model";
import { FreshnessNote, lapsed } from "../market/market-page";
import { NATIVE_LANE, units } from "../market/model";
import { AccountingExport } from "../report/export-button";
import { ConsolidatePayouts } from "../transactions/consolidate";
import { useWallet } from "../wallet/wallet-context";
import { openWalletPanel } from "../wallet/wallet-panel";
import { MonthlyFlows } from "./flows-chart";
import { YearSummary } from "./year-summary-panel";

/*
 * Portfolio (design/portfolio-reference.png): the connected key's agreements,
 * allocation and history, read from the chain index; never a custody balance.
 */

type Positions = NonNullable<ReturnType<typeof useLoanPositions>["data"]>;

/** Principal of one role's native-lane agreements over time. */
function roleSpans(history: RoleHistory | undefined) {
  return (history?.loans ?? []).flatMap((l) => {
    const start = slotMs(l.createdSlot);
    if (start === null || !isNative(l.asset)) return [];
    return [
      {
        start,
        end: slotMs(l.closedSlot) ?? Number.POSITIVE_INFINITY,
        principal: BigInt(l.principal),
      },
    ];
  });
}

/** Change of a role's principal over the last week; null without history. */
function weekly(history: RoleHistory | undefined): string | null {
  const xs = roleSpans(history);
  const now = Date.now();
  const before = valueAt(xs, now - 7 * DAY);
  const today = valueAt(xs, now);
  if (before === 0n) return today > 0n ? "new" : null;
  return percent(today - before, before);
}

function Weekly({ change }: { change: string | null }) {
  const hint = "Change in this role's principal over the last week";
  if (change === null)
    return (
      <span className="text-[color:var(--tc-3a2a31)]">No change this week</span>
    );
  if (change === "new")
    return (
      <span title={hint} className="font-semibold text-[#1b6e31]">
        New this week
      </span>
    );
  const down = change.startsWith("−");
  const Icon = down ? TrendingDown : ArrowUp;
  return (
    <span
      title={hint}
      className={cn(
        "inline-flex items-center gap-[4px] font-semibold",
        down ? "text-danger" : "text-[#1b6e31]",
      )}
    >
      <Icon aria-hidden="true" strokeWidth={2.4} className="size-[15px]" />
      {change}
      <span className="sr-only"> over the last week</span>
    </span>
  );
}

function rate(part: bigint, whole: bigint): string {
  return percent(part, whole, 1)?.replace("+", "") ?? "—";
}

/** The connected key's own reserve and premium in a protected agreement. */
function mine(loan: LoanView, pkh: string) {
  const own = loan.protectors.filter((p) => p.protector === pkh);
  return {
    reserve: sum(own.map((p) => BigInt(p.remainingReserve))),
    premium: sum(own.map((p) => BigInt(p.premiumPaid))),
  };
}

/** tUSDM held in the wallet itself, not locked in any agreement. */
function liquid(
  utxos: { output: { assets: { unit: string; quantity: string }[] } }[],
) {
  let total = 0n;
  for (const u of utxos)
    for (const a of u.output.assets)
      if (a.unit === NATIVE_LANE.principalUnit) total += BigInt(a.quantity);
  return total;
}

/* ---------------------------------------------------------- asset allocation */

const SLICES = [
  { key: "lending", label: "Lending", color: "var(--tc-a3112e)" },
  { key: "borrowing", label: "Borrowing", color: "var(--tc-e07592)" },
  { key: "protection", label: "Protection", color: "var(--tc-efa3b8)" },
  { key: "liquid", label: "Liquid Assets", color: "var(--tc-f7cfdb)" },
] as const;
type SliceKey = (typeof SLICES)[number]["key"];

function Allocation({
  amounts,
  connected,
}: {
  amounts: Record<SliceKey, bigint> | null;
  connected: boolean;
}) {
  const total = amounts ? sum(Object.values(amounts)) : 0n;
  const R = 62;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const arcs = SLICES.map((s) => {
    const share =
      amounts && total > 0n ? Number(amounts[s.key]) / Number(total) : 0;
    const arc = { ...s, share, start: offset };
    offset += share;
    return arc;
  });
  return (
    <Panel aria-labelledby="alloc-title" className="2xl:h-[247px]">
      <Title id="alloc-title">
        Asset Allocation
        <InfoTip text="Your tUSDM by where it sits: owed to you as a lender, owed by you as a borrower, committed as protection reserves, and held in the wallet." />
      </Title>
      {!amounts || total === 0n ? (
        <p className="mt-6 rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 p-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
          {connected
            ? "Nothing to allocate yet."
            : "Connect a wallet to see where your tUSDM sits."}
        </p>
      ) : (
        <div className="mt-[18px] flex items-center gap-[14px]">
          <div className="relative size-[142px] shrink-0">
            <svg
              viewBox="0 0 168 168"
              className="size-full -rotate-90"
              role="img"
              aria-label={`Allocation of ${tokens(total)} ${TICKER}: ${arcs.map((a) => `${a.label} ${(a.share * 100).toFixed(1)}%`).join(", ")}.`}
            >
              <defs>
                <filter
                  id="alloc-shade"
                  x="-10%"
                  y="-10%"
                  width="120%"
                  height="120%"
                >
                  <feDropShadow
                    dx="0"
                    dy="3"
                    stdDeviation="4"
                    floodColor="var(--tc-8a0c2a)"
                    floodOpacity="0.18"
                  />
                </filter>
              </defs>
              <circle
                cx="84"
                cy="84"
                r={R}
                fill="none"
                stroke="rgb(255 255 255 / 0.5)"
                strokeWidth="30"
              />
              <g filter="url(#alloc-shade)">
                {arcs
                  .filter((a) => a.share > 0)
                  .map((a) => (
                    <circle
                      key={a.key}
                      cx="84"
                      cy="84"
                      r={R}
                      fill="none"
                      stroke={a.color}
                      strokeWidth="30"
                      strokeDasharray={`${Math.max(0, a.share * C - 2)} ${C}`}
                      strokeDashoffset={-a.start * C}
                    />
                  ))}
              </g>
            </svg>
            <div className="dash-tile absolute inset-[29px] grid place-items-center rounded-full text-center">
              <div>
                <p className="figures text-[16px] leading-[19px] font-bold text-[color:var(--tc-1e0a10)]">
                  {tokens(total)}
                </p>
                <p className="text-[12px] text-[color:var(--tc-3a2a31)]">
                  {TICKER} total
                </p>
              </div>
            </div>
          </div>
          <dl className="flex min-w-0 flex-1 flex-col gap-[14px]">
            {arcs.map((a) => (
              <div key={a.key} className="flex items-center gap-[10px]">
                <dt className="flex min-w-0 flex-1 items-center gap-[9px] text-[13.5px] text-[color:var(--tc-2a0d14)]">
                  <span
                    aria-hidden="true"
                    className="size-[13px] shrink-0 rounded-[4px]"
                    style={{ background: a.color }}
                  />
                  <span className="truncate">{a.label}</span>
                </dt>
                <dd className="figures text-[13.5px] font-medium text-[color:var(--tc-2a0d14)]">
                  {(a.share * 100).toFixed(1)}%
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Panel>
  );
}

/* --------------------------------------------------------- portfolio metrics */

function Metrics({
  tiles,
}: {
  tiles: { icon: LucideIcon; value: ReactNode; label: string; hint: string }[];
}) {
  return (
    <Panel aria-labelledby="metrics-title" className="px-[18px] 2xl:h-[247px]">
      <Title id="metrics-title">Portfolio Metrics</Title>
      <dl className="mt-[12px] grid grid-cols-2 gap-[12px]">
        {tiles.map((t) => (
          <div
            key={t.label}
            title={t.hint}
            className="dash-tile relative flex h-[74px] flex-col-reverse justify-center rounded-[14px] pr-[10px] pl-[44px]"
          >
            <dt className="line-clamp-2 text-[12px] leading-[14px] tracking-[-0.01em] text-[color:var(--tc-3a2a31)]">
              <t.icon
                aria-hidden="true"
                strokeWidth={1.7}
                className="absolute top-1/2 left-[11px] size-[25px] -translate-y-1/2 text-[color:var(--tc-b3123a)]"
              />
              {t.label}
            </dt>
            <dd className="figures text-[20px] leading-[25px] font-bold text-[color:var(--tc-1e0a10)]">
              {t.value}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/* ---------------------------------------------------------- active positions */

const TABS = [
  { id: "all", label: "All" },
  { id: "lending", label: "Lending" },
  { id: "borrowing", label: "Borrowing" },
  { id: "protecting", label: "Protection" },
  { id: "offers", label: "Open Offers" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const ROLE_OF: Record<"lending" | "borrowing" | "protecting", Role> = {
  lending: "Lend",
  borrowing: "Borrow",
  protecting: "Protect",
};
const ROLE_NAME: Record<Role, string> = {
  Lend: "Lending",
  Borrow: "Borrowing",
  Protect: "Protection",
};
const EMPTY: Record<Tab, string> = {
  all: "No agreements yet. Lend, borrow or protect to open one.",
  borrowing:
    "No borrowing agreements. Accept an offer in the market to borrow tUSDM against ADA.",
  lending:
    "No lending agreements. Post an offer in the market; it becomes an agreement when a borrower accepts it.",
  protecting:
    "No protection agreements. Commit a reserve to an offer; it is locked into the agreement on acceptance.",
  offers: "",
};

function PositionsTable({ p, nowMs }: { p: Positions; nowMs: bigint | null }) {
  const [tab, setTab] = useState<Tab>("all");
  const [expanded, setExpanded] = useState(false);
  const rows = (["lending", "borrowing", "protecting"] as const).flatMap((k) =>
    p[k].map((loan) => ({ role: ROLE_OF[k], kind: k, loan })),
  );
  const counts: Record<Tab, number> = {
    all: rows.length,
    lending: p.lending.length,
    borrowing: p.borrowing.length,
    protecting: p.protecting.length,
    offers: p.openOffers.length + p.openProtection.length,
  };
  const shown = rows.filter((r) => tab === "all" || r.kind === tab);
  const visible = expanded ? shown : shown.slice(0, 4);
  return (
    <Panel
      aria-labelledby="table-title"
      className={cn(!expanded && "2xl:h-[300px]")}
    >
      <div className="flex items-center justify-between">
        <Title id="table-title">Active Positions</Title>
        {shown.length > 4 || expanded ? (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="rounded-[9px] bg-[color:var(--tc-f9dfe7)] px-[10px] py-[3px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-[color:var(--tc-a3112e)] hover:text-white"
          >
            {expanded ? "Show Fewer" : "View All →"}
          </button>
        ) : null}
      </div>
      <div
        role="tablist"
        aria-label="Roles"
        className="mt-[12px] flex flex-wrap gap-[10px]"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls="positions-panel"
            data-tab={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "relative h-[31px] rounded-[16px] px-[18px] text-[14px] font-medium transition",
              tab === t.id
                ? "dash-accent"
                : "dash-tile text-[color:var(--tc-2a0d14)] hover:bg-white/60",
            )}
          >
            {t.label} ({counts[t.id]})
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="positions-panel"
        data-testid={`panel-${tab}`}
        className="mt-[10px]"
      >
        {tab === "offers" ? (
          <OpenCommitments p={p} />
        ) : shown.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 px-4 py-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
            {EMPTY[tab]}
          </p>
        ) : (
          <table className="w-full table-fixed text-left">
            <thead>
              <tr className="h-[30px] text-[13.5px] text-[color:var(--tc-3a2a31)]">
                <th scope="col" className="w-[24%] pl-[12px] font-normal">
                  Position
                </th>
                <th scope="col" className="w-[17%] font-normal">
                  Role
                </th>
                <th scope="col" className="w-[19%] font-normal">
                  Amount
                </th>
                <th scope="col" className="w-[20%] font-normal">
                  Rate / Premium
                </th>
                <th scope="col" className="w-[13%] font-normal">
                  Status
                </th>
                <th scope="col" className="w-[7%]">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--tc-eee3e8)] border-t border-[color:var(--tc-eee3e8)]">
              {visible.map(({ role, loan }) => (
                <Row
                  key={`${role}-${loan.loanId}`}
                  role={role}
                  loan={loan}
                  pkh={p.paymentKeyHash}
                  nowMs={nowMs}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Panel>
  );
}

function Row({
  role,
  loan,
  pkh,
  nowMs,
}: {
  role: Role;
  loan: LoanView;
  pkh: string;
  nowMs: bigint | null;
}) {
  const Icon = ROLE_ICON[role];
  const unit = isNative(loan.principalAsset) ? TICKER : "CIP-113";
  const matured = nowMs !== null && nowMs >= BigInt(loan.maturityMs);
  const own = mine(loan, pkh);
  const amount = role === "Protect" ? own.reserve : BigInt(loan.remainingDebt);
  const terms =
    role === "Protect"
      ? `${rate(own.premium, own.reserve)} premium`
      : `${rate(BigInt(loan.originalInterest), BigInt(loan.originalPrincipal))} rate`;
  return (
    <tr
      data-loan={loan.loanId}
      className="h-[39px] text-[14px] text-[color:var(--tc-2a0d14)] transition hover:bg-white/40"
    >
      <td className="pl-[12px]">
        <Link
          to={`/app/loans/${loan.loanId}`}
          className="flex items-center gap-[14px] font-medium hover:underline"
        >
          <Icon
            aria-hidden="true"
            strokeWidth={1.7}
            className="size-[21px] shrink-0 text-[color:var(--tc-b3123a)]"
          />
          {ref(role, loan.loanId)}
        </Link>
      </td>
      <td>
        <span className="rounded-[8px] bg-[color:var(--tc-f9dfe7)] px-[9px] py-[2px] text-[13px] font-semibold text-[color:var(--tc-a3112e)]">
          {ROLE_NAME[role]}
        </span>
      </td>
      <td className="figures">
        {tokens(amount)} {unit}
      </td>
      <td className="figures">{terms}</td>
      <td>
        <span
          className={cn(
            "rounded-[8px] px-[9px] py-[2px] text-[13px] font-semibold",
            matured
              ? "bg-[#fdf0dc] text-[#7a4205]"
              : "bg-[#d5f1dc] text-[#1b6e31]",
          )}
        >
          {matured ? "Matured" : "Active"}
        </span>
      </td>
      <td className="pr-[10px]">
        <ChevronRight
          aria-hidden="true"
          strokeWidth={2}
          className="ml-auto size-[18px] text-[color:var(--tc-2a1218)]"
        />
      </td>
    </tr>
  );
}

function OpenCommitments({ p }: { p: Positions }) {
  if (p.openOffers.length + p.openProtection.length === 0)
    return (
      <p className="rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 px-4 py-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
        No open offers or commitments. Offers and reserves you post wait here
        until a borrower accepts them or you cancel them.
      </p>
    );
  return (
    <ul className="figures flex flex-col divide-y divide-[color:var(--tc-eee3e8)] text-[14px] text-[color:var(--tc-2a0d14)]">
      {p.openOffers.map((o) => (
        <li
          key={o.ref}
          className="flex min-h-[39px] items-center gap-2 px-[12px]"
        >
          Offer {units(o.principal)} for {ada(o.collateralLovelace)}
          {lapsed(o.expiryMs) ? " · expired, cancel to recover" : null}
          <Link
            to={`/app/market?offer=${encodeURIComponent(o.ref)}`}
            className="ml-auto font-semibold text-[color:var(--tc-a3112e)] hover:underline"
          >
            View
          </Link>
        </li>
      ))}
      {p.openProtection.map((c) => (
        <li key={c.ref} className="flex min-h-[39px] items-center px-[12px]">
          Reserve {units(c.reserve)} on {short(c.offerRef)} · premium{" "}
          {units(c.premium)}
          {lapsed(c.expiryMs) ? " · expired, cancel to recover" : null}
        </li>
      ))}
    </ul>
  );
}

/* --------------------------------------------------------------------- page */

export default function PortfolioPage() {
  const t = useT();
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const positions = useLoanPositions(address);
  const figures = useFigures(address);
  const credit = useCredit(address ?? undefined);
  const creditData = address ? credit.data : undefined;
  const creditLoading = Boolean(address) && credit.isPending;
  const now = useChainNow();
  const p = positions.data;
  const pkh = p?.paymentKeyHash ?? null;
  const show = (n: bigint) => (figures.connected ? tokens(n) : null);

  const totalChange = useMemo(() => {
    if (!creditData) return null;
    const unique = new Map<
      string,
      { start: number; end: number; principal: bigint }
    >();
    for (const role of [
      creditData.lender,
      creditData.borrower,
      creditData.protector,
    ])
      for (const l of role.loans) {
        const start = slotMs(l.createdSlot);
        if (start === null || !isNative(l.asset)) continue;
        unique.set(l.loanId, {
          start,
          end: slotMs(l.closedSlot) ?? Number.POSITIVE_INFINITY,
          principal: BigInt(l.principal),
        });
      }
    const before = valueAt([...unique.values()], Date.now() - 7 * DAY);
    return percent(figures.total - before, before);
  }, [creditData, figures.total]);
  const yieldPct = percent(figures.earnings, figures.capital, 1);
  const amounts =
    figures.connected && wallet.status === "connected"
      ? {
          lending: figures.lending.amount,
          borrowing: figures.borrowing.amount,
          protection: figures.protecting.amount,
          liquid: liquid(wallet.snapshot.utxos),
        }
      : null;
  const lendingNative = (p?.lending ?? []).filter(
    (l) => l.status === "active" && isNative(l.principalAsset),
  );
  const avgRate = lendingNative.length
    ? `${(
        (lendingNative.reduce(
          (a, l) =>
            a + Number(l.originalInterest) / Number(l.originalPrincipal),
          0,
        ) *
          100) /
          lendingNative.length
      ).toFixed(1)}%`
    : "—";
  const b = creditData?.borrower;
  const closed = b ? b.repaid + b.defaulted : 0;
  const repayment =
    b && closed ? `${((b.repaid * 100) / closed).toFixed(1)}%` : "—";
  const reserves = useMemo(() => {
    const m = new Map<string, bigint>();
    if (pkh)
      for (const { role, loan } of figures.active)
        if (role === "Protect")
          m.set(ref("Protect", loan.loanId), mine(loan, pkh).reserve);
    return m;
  }, [figures.active, pkh]);

  if (positions.isError)
    return (
      <RetryPanel
        title={t("portfolio.loadError")}
        message={positions.error.message}
        onRetry={() => void positions.refetch()}
      />
    );

  return (
    <div className="flex flex-col pt-[20px]">
      <div className="relative grid gap-[10px] 2xl:grid-cols-[minmax(0,1068fr)_310fr]">
        <div className="flex min-w-0 flex-col">
          <header>
            <h1 className="text-[32px] leading-[40px] font-bold tracking-[-0.015em] text-[color:var(--tc-2a0a10)]">
              {t("nav.portfolio")}
            </h1>
            <p className="mt-[8px] max-w-[760px] text-[15.5px] leading-[23px] text-[color:var(--tc-2f1d24)]">
              {t("portfolio.lead")}
            </p>
            {p ? (
              <div className={p.freshness?.stale ? "mt-2" : "sr-only"}>
                <FreshnessNote freshness={p.freshness} />
              </div>
            ) : null}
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
            <div className="mt-[18px] flex flex-wrap items-center gap-x-[14px] gap-y-[10px]">
              <Link
                to="/app/report"
                className="dash-accent inline-flex min-h-11 shrink-0 items-center gap-[9px] rounded-[13px] px-[18px] text-[14px] font-semibold text-white"
              >
                <FileText aria-hidden="true" className="size-[17px]" />
                {t("portfolio.report")}
              </Link>
              <AccountingExport />
            </div>
          </header>
          <div className="stat-grid mt-[26px] grid gap-[16px] sm:grid-cols-2 2xl:grid-cols-[324fr_162fr_174fr_165fr_178fr] lg:grid-cols-6 five-tiles">
            <div className="sm:col-span-2 lg:col-span-1">
              <StatCard
                variant="portfolio"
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
              variant="portfolio"
              icon={Layers}
              label={t("portfolio.lending")}
              to="/app/market/new"
              value={show(figures.lending.amount)}
              loading={figures.loading}
              sub={t("portfolio.positions", { count: figures.lending.count })}
              extra={
                figures.connected ? (
                  <Weekly change={weekly(creditData?.lender)} />
                ) : null
              }
            />
            <StatCard
              variant="portfolio"
              icon={Wallet}
              label={t("portfolio.borrowing")}
              to="/app/market"
              value={show(figures.borrowing.amount)}
              loading={figures.loading}
              sub={t("portfolio.positions", {
                count: figures.borrowing.count,
              })}
              extra={
                figures.connected ? (
                  <Weekly change={weekly(creditData?.borrower)} />
                ) : null
              }
            />
            <StatCard
              variant="portfolio"
              icon={ShieldPlus}
              label={t("nav.protection")}
              to="/app/protection"
              value={show(figures.protecting.amount)}
              loading={figures.loading}
              sub={t("portfolio.covers", { count: figures.protecting.count })}
              extra={
                figures.connected ? (
                  <Weekly change={weekly(creditData?.protector)} />
                ) : null
              }
            />
            <StatCard
              variant="portfolio"
              icon={ChartColumnIncreasing}
              label={t("portfolio.earnings")}
              value={show(figures.earnings)}
              loading={figures.loading}
              sub={
                figures.connected && yieldPct ? (
                  <span className="inline-flex items-center gap-[5px] text-[16px] font-bold text-[#1b6e31]">
                    <TrendingUp
                      aria-hidden="true"
                      strokeWidth={2.4}
                      className="size-[16px]"
                    />
                    {yieldPct}
                  </span>
                ) : null
              }
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={walletArt}
            alt=""
            className="dash-art absolute -top-[30px] -right-[6px] h-[272px] w-[316px] max-w-none object-contain"
          />
        </div>
      </div>

      <ConsolidatePayouts />

      <div className="mt-[28px] grid items-start gap-[18px] lg:grid-cols-2 2xl:grid-cols-[624fr_366fr_358fr]">
        <div className="lg:col-span-2 2xl:col-span-1">
          <Performance
            credit={creditData}
            connected={figures.connected}
            loading={creditLoading}
            ranges={["1D", "7D", "30D", "90D", "1Y"]}
            initial="30D"
            className="2xl:h-[247px]"
          />
        </div>
        <Allocation amounts={amounts} connected={figures.connected} />
        <Metrics
          tiles={[
            {
              icon: Layers,
              value: figures.connected ? figures.active.length : "—",
              label: "Total Positions",
              hint: "Active agreements in any role",
            },
            {
              icon: ShieldPlus,
              value: figures.connected ? figures.protecting.count : "—",
              label: "Active Covers",
              hint: "Agreements you protect with a reserve",
            },
            {
              icon: Percent,
              value: avgRate,
              label: "Avg. Lending Rate",
              hint: "Average interest over principal of your active tUSDM loans, for the loan term (not annualised)",
            },
            {
              icon: TrendingUp,
              value: repayment,
              label: "Repayment Rate",
              hint: "Closed loans you repaid as a borrower, from the chain",
            },
          ]}
        />
      </div>

      <MonthlyFlows className="mt-[20px]" />

      <YearSummary className="mt-[20px]" />

      <div className="mt-[20px] grid items-start gap-[24px] 2xl:grid-cols-[797fr_563fr]">
        {p ? (
          <PositionsTable p={p} nowMs={now.data ?? null} />
        ) : (
          <Panel aria-labelledby="table-title" className="2xl:h-[300px]">
            <Title id="table-title">Active Positions</Title>
            {positions.isPending && address ? (
              <Skeleton className="mt-4 h-[200px] w-full" />
            ) : (
              <p className="mt-4 rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 px-4 py-6 text-center text-sm text-[color:var(--tc-3a2a31)]">
                Connect a wallet to see your positions.
              </p>
            )}
          </Panel>
        )}
        <RecentActivity
          credit={creditData}
          connected={figures.connected}
          loading={creditLoading}
          reserves={reserves}
          count={4}
          rowClass="h-[52px]"
          className="2xl:h-[300px]"
        />
      </div>
    </div>
  );
}
