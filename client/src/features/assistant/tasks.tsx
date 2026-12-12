import {
  Activity,
  ArrowRight,
  Check,
  CircleAlert,
  Compass,
  Gauge,
  Hand,
  HandCoins,
  Lightbulb,
  ListFilter,
  type LucideIcon,
  Palette,
  PenLine,
  Search,
  Sparkles,
  Trophy,
  Undo2,
  UserRound,
  Wallet,
} from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Link, useNavigate } from "react-router";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { saveMotion, saveSplash } from "../../lib/preferences";
import { loadTheme, saveTheme, type Theme } from "../../lib/theme";
import { useAnalytics, useCredit } from "../analytics/model";
import { isNative, TICKER, tokens, useFigures } from "../dashboard/parts";
import { useChainNow, useLoanPositions } from "../loans/model";
import { duration, useOffers } from "../market/model";
import { principalBalance } from "../onboarding/onboarding";
import { useStatusChecks, useTip } from "../status/checks";
import {
  FLOW_APPROVE,
  FLOW_EVENT,
  type FlowSignal,
} from "../transactions/flow";
import { useWallet } from "../wallet/wallet-context";
import { openWalletPanel } from "../wallet/wallet-panel";
import {
  type AgentAction,
  completeOffer,
  pathFor,
  RANK_LABEL,
  rankOffers,
  ratePercent,
  themeFor,
} from "./agent";
import { LoanCoach } from "./coach-task";
import { QueryTask } from "./query-task";

export const ROUTE_PATHS: Record<string, string> = {
  dashboard: "/app",
  portfolio: "/app/portfolio",
  activity: "/app/activity",
  notifications: "/app/notifications",
  lend: "/app/market/new",
  borrow: "/app/market",
  protection: "/app/protection",
  secondary: "/app/positions",
  risk: "/app/risk",
  explorer: "/app/explorer",
  xray: "/app/xray",
  security: "/app/security",
  analytics: "/app/analytics",
  docs: "/docs",
  contracts: "/app/contracts",
  status: "/app/status",
  settings: "/app/settings",
};
const ROUTE_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  portfolio: "Portfolio",
  activity: "Activity",
  notifications: "Notifications",
  lend: "Lend",
  borrow: "Borrow",
  protection: "Protection",
  secondary: "Secondary Market",
  risk: "Risk Lab",
  explorer: "3D Explorer",
  xray: "Transaction X-Ray",
  security: "Security Inspector",
  analytics: "Analytics",
  docs: "Documentation",
  contracts: "Smart Contracts",
  status: "Protocol Status",
  settings: "Settings",
};

export type TaskRecord = {
  id: string;
  action: AgentAction;
  at: number;
};

/** Side effects already carried out (once per task, across re-renders). */
const done = new Set<string>();

const n = (x: number | bigint) => x.toLocaleString("en-US");
const adaOf = (lovelace: string | bigint) =>
  `${(Number(BigInt(lovelace)) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} ADA`;
const tusdm = (x: string | bigint) => `${tokens(BigInt(x))} ${TICKER}`;

export function taskTitle(a: AgentAction): string {
  switch (a.type) {
    case "navigate":
      return `Open ${ROUTE_LABELS[a.target] ?? a.target}`;
    case "search":
      return `Search for "${a.target}"`;
    case "theme":
      return a.target === "default"
        ? "Restore the original theme"
        : `Change the theme to ${a.target}`;
    case "intensity":
      return a.target === "softer" ? "Soften the colours" : "Bolder colours";
    case "motion":
      return a.target === "reduce"
        ? "Turn animations off"
        : "Turn animations on";
    case "splash":
      return `Start-up animation ${a.target}`;
    case "check":
      return a.target === "chain"
        ? "Check the chain sync"
        : "Run the protocol checks";
    case "show":
      return (
        {
          protocol: "Protocol figures",
          markets: "Markets",
          portfolio: "Your portfolio",
          loans: "Your loans",
          profile: "Your on-chain profile",
          insights: "Suggestions for you",
        }[a.target] ?? "Show"
      );
    case "rank":
      if (isCoach(a))
        return `Borrow ${n(Number(a.values?.amount))} ${TICKER}: compare the cheapest offers`;
      return `Rank offers: ${RANK_LABEL[a.target] ?? a.target}${a.values?.amount ? ` (at least ${n(Number(a.values.amount))} ${TICKER})` : ""}`;
    case "draft-offer":
      return completeOffer(a)
        ? `Lend ${n(Number(a.values?.amount))} ${TICKER}${a.address ? " to one borrower" : ""}`
        : "Fill in a lending offer";
    case "repay":
      return a.target === "claim"
        ? "Claim a matured loan"
        : a.target === "partial"
          ? `Repay ${n(Number(a.values?.amount))} ${TICKER}`
          : "Repay a loan in full";
    case "wallet":
      return "Connect a wallet";
    case "query":
      return (
        {
          "my-loans": "Your loans that match",
          offers: "Open offers that match",
          "protection-offers": "Protection offers that match",
        }[a.target] ?? "Filter"
      );
  }
}

/** A request to borrow an amount: the loan coach compares the best offers. */
const isCoach = (a: AgentAction) =>
  a.type === "rank" && a.target === "cheapest" && Boolean(a.values?.amount);

const ICONS: Record<AgentAction["type"], LucideIcon> = {
  navigate: Compass,
  search: Search,
  theme: Palette,
  intensity: Palette,
  motion: Sparkles,
  splash: Sparkles,
  check: Activity,
  show: Gauge,
  rank: Trophy,
  "draft-offer": PenLine,
  repay: HandCoins,
  wallet: Wallet,
  query: ListFilter,
};

type State =
  | "waiting"
  | "declined"
  | "running"
  | "done"
  | "needs-wallet"
  | "check"
  | "failed";
const STATE_TEXT: Record<State, string> = {
  waiting: "Needs your OK",
  declined: "Cancelled",
  running: "Working…",
  done: "Done",
  "needs-wallet": "Needs a wallet",
  check: "Check needed",
  failed: "Could not finish",
};

export function Shell({
  task,
  state,
  children,
}: {
  task: TaskRecord;
  state: State;
  children?: ReactNode;
}) {
  const Icon =
    task.action.type === "show" && task.action.target === "profile"
      ? UserRound
      : ICONS[task.action.type];
  return (
    <div
      data-testid="agent-task"
      data-type={task.action.type}
      data-state={state}
      className="assistant-bubble rounded-[16px] border border-white/70 bg-white/75 px-[12px] py-[10px] shadow-[0_3px_12px_rgb(60_20_40/0.07)]"
    >
      <div className="flex items-center gap-[9px]">
        <span className="grid size-[28px] shrink-0 place-items-center rounded-[9px] bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-a3112e)]">
          <Icon aria-hidden className="size-[15px]" />
        </span>
        <span className="min-w-0 flex-1 text-[13.5px] leading-[18px] font-semibold text-[color:var(--tc-2a0d14)]">
          {taskTitle(task.action)}
        </span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-[4px] rounded-full px-[8px] py-[2px] text-[11.5px] font-semibold",
            state === "done" && "bg-[#e3f5e8] text-[#17692f]",
            (state === "running" || state === "declined") &&
              "bg-[#efe6ea] text-[#5a464e]",
            state === "waiting" && "bg-[#fde8ec] text-[#a3112e]",
            (state === "needs-wallet" || state === "check") &&
              "bg-[#fdebc9] text-[#8a5200]",
            state === "failed" && "bg-[#fde8ec] text-[#8a0f2a]",
          )}
        >
          {state === "done" ? (
            <Check aria-hidden className="size-[12px]" />
          ) : state === "running" ? (
            <span aria-hidden className="task-spinner" />
          ) : state === "waiting" ? (
            <Hand aria-hidden className="size-[12px]" />
          ) : (
            <CircleAlert aria-hidden className="size-[12px]" />
          )}
          {STATE_TEXT[state]}
        </span>
      </div>
      {children ? (
        <div className="mt-[8px] text-[13px] text-[color:var(--tc-3a2a31)]">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-[6px]">
      {rows.map(([k, v]) => (
        <div
          key={k}
          className="rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[6px]"
        >
          <dt className="text-[11.5px] text-[color:var(--tc-5a464e)]">{k}</dt>
          <dd className="text-[14px] font-semibold text-[color:var(--tc-1e0a10)] tabular-nums">
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ConnectFirst() {
  return (
    <button
      type="button"
      onClick={openWalletPanel}
      className="dash-accent inline-flex h-[32px] items-center gap-[6px] rounded-full px-[13px] text-[13px] font-semibold text-white"
    >
      <Wallet aria-hidden className="size-[14px]" /> Connect a wallet
    </button>
  );
}

export const GoLink = ({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}) => (
  <Link
    to={to}
    className="inline-flex items-center gap-[4px] font-semibold text-[color:var(--tc-a3112e)] hover:underline"
  >
    {children}
    <ArrowRight aria-hidden className="size-[13px]" />
  </Link>
);

/* ---------------------------------------------------------- action tasks */

/** Actions that change something: run once, then report. */
function EffectTask({ task }: { task: TaskRecord }) {
  const navigate = useNavigate();
  const a = task.action;
  const before = useRef<Theme | null>(null);
  const [state, setState] = useState<State>(
    done.has(task.id) ? "done" : "running",
  );
  const [undone, setUndone] = useState(false);
  useEffect(() => {
    if (done.has(task.id)) return;
    done.add(task.id);
    const path = pathFor(a, ROUTE_PATHS);
    if (path) navigate(path);
    else if (a.type === "theme" || a.type === "intensity") {
      const current = loadTheme();
      const next = themeFor(a, current);
      if (!next) return setState("failed");
      before.current = current;
      saveTheme(next);
    } else if (a.type === "motion")
      saveMotion(a.target === "reduce" ? "reduce" : "allow");
    else if (a.type === "splash") saveSplash(a.target === "on");
    else if (a.type === "wallet") openWalletPanel();
    setState("done");
  }, [a, navigate, task.id]);
  const canUndo =
    (a.type === "theme" || a.type === "intensity") && before.current && !undone;
  return (
    <Shell task={task} state={state}>
      {a.type === "draft-offer" ? (
        <span>
          Filled in from your words. Tell me the missing terms (interest, ADA
          collateral, days) and I'll build it, or finish them on Lend.
        </span>
      ) : null}
      {canUndo ? (
        <button
          type="button"
          onClick={() => {
            if (before.current) saveTheme(before.current);
            setUndone(true);
          }}
          className="inline-flex items-center gap-[5px] font-semibold text-[color:var(--tc-a3112e)] hover:underline"
        >
          <Undo2 aria-hidden className="size-[13px]" /> Undo
        </button>
      ) : undone ? (
        <span>Undone.</span>
      ) : null}
    </Shell>
  );
}

function StatusTask({ task }: { task: TaskRecord }) {
  const s = useStatusChecks();
  return (
    <Shell task={task} state={s.checking ? "running" : "done"}>
      <p className="mb-[6px] font-semibold">
        {s.checking
          ? "Checking…"
          : s.issues === 0
            ? "All six checks pass."
            : `${s.issues} of 6 checks need attention.`}
      </p>
      <ul className="flex flex-col gap-[4px]">
        {s.checks.map((c) => (
          <li key={c.id} className="flex items-center gap-[7px]">
            <span
              aria-hidden
              className={cn(
                "size-[8px] shrink-0 rounded-full",
                c.state === "healthy" && "bg-[#1f9d45]",
                c.state === "degraded" && "bg-[#d98b00]",
                c.state === "down" && "bg-[#c4142f]",
                c.state === "checking" && "bg-[#b9a5ad]",
              )}
            />
            <span className="font-medium">{c.label}</span>
            <span className="ml-auto truncate text-[12px] text-[color:var(--tc-5a464e)]">
              {c.detail}
            </span>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

function ChainTask({ task }: { task: TaskRecord }) {
  const tip = useTip();
  const info = useNetworkInfo();
  const f = info.data?.freshness;
  const lag =
    f?.tipHeight != null && f.indexedHeight != null
      ? Math.max(0, f.tipHeight - f.indexedHeight)
      : null;
  const failed = tip.isError && info.isError;
  return (
    <Shell
      task={task}
      state={
        failed ? "failed" : tip.isPending || info.isPending ? "running" : "done"
      }
    >
      <Rows
        rows={[
          ["Chain tip", tip.data ? `Block ${n(tip.data.height)}` : "…"],
          [
            "Indexed to",
            f?.indexedHeight != null ? `Block ${n(f.indexedHeight)}` : "…",
          ],
          ["Behind the tip", lag != null ? `${n(lag)} blocks` : "…"],
          ["Index", f ? (f.stale ? "Catching up" : "Up to date") : "…"],
        ]}
      />
    </Shell>
  );
}

function ProtocolTask({ task }: { task: TaskRecord }) {
  const a = useAnalytics();
  const d = a.data;
  return (
    <Shell task={task} state={a.isError ? "failed" : d ? "done" : "running"}>
      {d ? (
        <>
          <Rows
            rows={[
              ["Agreements opened", n(d.agreements.originated)],
              ["Active now", n(d.agreements.active)],
              ["Repaid", n(d.agreements.repaid)],
              ["Defaulted", n(d.agreements.defaulted)],
              ["Open offers", n(d.openOffers)],
              ["Collateral locked", adaOf(d.activeCollateralLovelace)],
            ]}
          />
          <p className="mt-[6px]">
            <GoLink to="/app/analytics">Open Analytics</GoLink>
          </p>
        </>
      ) : a.isError ? (
        "The chain index is not available right now."
      ) : null}
    </Shell>
  );
}

function MarketsTask({ task }: { task: TaskRecord }) {
  const a = useAnalytics();
  const assets = a.data?.assets ?? [];
  return (
    <Shell
      task={task}
      state={a.isError ? "failed" : a.data ? "done" : "running"}
    >
      {a.data ? (
        <ul className="flex flex-col gap-[5px]">
          {assets.map((x) => (
            <li
              key={x.unit}
              className="rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[6px]"
            >
              <span className="font-semibold">
                {isNative(x.unit) ? TICKER : `${x.unit.slice(0, 10)}…`}
              </span>
              {" · "}
              {n(x.active)} active of {n(x.originated)} · outstanding{" "}
              {tokens(BigInt(x.outstandingDebt))}
              {x.reserveCoverageBps != null
                ? ` · reserves cover ${ratePercent(x.reserveCoverageBps, "10000")} of debt`
                : ""}
            </li>
          ))}
          {assets.length === 0 ? <li>No indexed markets yet.</li> : null}
        </ul>
      ) : null}
    </Shell>
  );
}

export function useAddress() {
  const { state } = useWallet();
  return state.status === "connected" ? state.snapshot.changeAddress : null;
}

function PortfolioTask({ task }: { task: TaskRecord }) {
  const address = useAddress();
  const f = useFigures(address);
  if (!address)
    return (
      <Shell task={task} state="needs-wallet">
        <p className="mb-[6px]">
          Your positions are read for the connected wallet, in this browser
          only.
        </p>
        <ConnectFirst />
      </Shell>
    );
  return (
    <Shell task={task} state={f.loading ? "running" : "done"}>
      <Rows
        rows={[
          ["Total in agreements", tusdm(f.total)],
          ["Lending", `${tusdm(f.lending.amount)} · ${f.lending.count}`],
          ["Borrowing", `${tusdm(f.borrowing.amount)} · ${f.borrowing.count}`],
          [
            "Protecting",
            `${tusdm(f.protecting.amount)} · ${f.protecting.count}`,
          ],
          ["Expected earnings", tusdm(f.earnings)],
          ["Capital at work", tusdm(f.capital)],
        ]}
      />
      <p className="mt-[6px]">
        <GoLink to="/app/portfolio">Open Portfolio</GoLink>
      </p>
    </Shell>
  );
}

function LoansTask({ task }: { task: TaskRecord }) {
  const chainNow = useChainNow().data;
  const clock = chainNow != null ? Number(chainNow) : Date.now();
  const address = useAddress();
  const p = useLoanPositions(address);
  if (!address)
    return (
      <Shell task={task} state="needs-wallet">
        <ConnectFirst />
      </Shell>
    );
  const borrowing = (p.data?.borrowing ?? []).filter(
    (l) => l.status === "active",
  );
  const lending = (p.data?.lending ?? []).filter((l) => l.status === "active");
  const now = clock;
  const days = (ms: string) => Math.ceil((Number(ms) - now) / 86_400_000);
  return (
    <Shell
      task={task}
      state={p.isError ? "failed" : p.data ? "done" : "running"}
    >
      {p.data ? (
        <div className="flex flex-col gap-[6px]">
          {borrowing.length === 0 && lending.length === 0 ? (
            <p>You have no active loans.</p>
          ) : null}
          {borrowing.map((l) => (
            <div
              key={l.loanId}
              className="rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[7px]"
            >
              <p className="font-semibold">
                You owe {tusdm(l.remainingDebt)}
                <span className="font-normal text-[color:var(--tc-5a464e)]">
                  {" "}
                  ·{" "}
                  {days(l.maturityMs) >= 0
                    ? `due in ${days(l.maturityMs)} days`
                    : "past maturity"}
                </span>
              </p>
              <p className="mt-[3px] flex gap-[12px]">
                <GoLink to={`/app/loans/${l.loanId}/repay`}>Repay</GoLink>
                <GoLink to={`/app/loans/${l.loanId}`}>Details</GoLink>
              </p>
            </div>
          ))}
          {lending.map((l) => (
            <div
              key={l.loanId}
              className="rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[7px]"
            >
              <p className="font-semibold">
                You lent · {tusdm(l.remainingDebt)} owed to you
                <span className="font-normal text-[color:var(--tc-5a464e)]">
                  {" "}
                  ·{" "}
                  {days(l.maturityMs) >= 0
                    ? `matures in ${days(l.maturityMs)} days`
                    : "matured: claimable if unpaid"}
                </span>
              </p>
              <p className="mt-[3px]">
                <GoLink to={`/app/loans/${l.loanId}`}>Details</GoLink>
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </Shell>
  );
}

function ProfileTask({ task }: { task: TaskRecord }) {
  const address = useAddress();
  const c = useCredit(address ?? undefined);
  if (!address)
    return (
      <Shell task={task} state="needs-wallet">
        <p className="mb-[6px]">
          Your profile is the connected wallet's public on-chain record.
        </p>
        <ConnectFirst />
      </Shell>
    );
  const d = c.data;
  const b = d?.borrower;
  const closed = b ? b.repaid + b.defaulted : 0;
  const steps: string[] = [];
  if (d && b) {
    if (b.agreements + d.lender.agreements + d.protector.agreements === 0)
      steps.push(
        "You have no record yet. A first small loan repaid before maturity starts one that lenders can see.",
      );
    if (b.active > 0)
      steps.push(
        `Repay your ${b.active} active loan${b.active === 1 ? "" : "s"} in full before maturity; each becomes a repaid entry.`,
      );
    if (b.defaulted > 0)
      steps.push(
        `${b.defaulted} default${b.defaulted === 1 ? "" : "s"} stay on the record. Every loan repaid on time adds a positive entry next to them.`,
      );
    if (d.lender.agreements === 0 && d.protector.agreements === 0)
      steps.push(
        "Lending or protecting builds a record on the other side of the market too.",
      );
    if (steps.length === 0)
      steps.push(
        "Your record is clean. Keep repaying before maturity to extend it.",
      );
  }
  return (
    <Shell task={task} state={c.isError ? "failed" : d ? "done" : "running"}>
      {d && b ? (
        <>
          <Rows
            rows={[
              ["As borrower", `${n(b.agreements)} agreements`],
              [
                "Repaid / closed",
                closed
                  ? `${n(b.repaid)} of ${n(closed)} (${ratePercent(String(b.repaid), String(closed))})`
                  : "None closed yet",
              ],
              ["As lender", `${n(d.lender.agreements)} agreements`],
              ["As protector", `${n(d.protector.agreements)} agreements`],
            ]}
          />
          <p className="mt-[8px] font-semibold">How to strengthen it</p>
          <ul className="mt-[3px] list-disc pl-[18px]">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <p className="mt-[6px]">
            <GoLink to={`/app/credit/${address}`}>Open full profile</GoLink>
          </p>
        </>
      ) : null}
    </Shell>
  );
}

function RankTask({ task }: { task: TaskRecord }) {
  const chainNow = useChainNow().data;
  const clock = chainNow != null ? Number(chainNow) : Date.now();
  const offers = useOffers({ lane: "native" });
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = offers;
  const pages = offers.data?.pages.length ?? 0;
  // Read up to five pages so the ranking covers the open market.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && pages > 0 && pages < 5)
      void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, pages, fetchNextPage]);
  const all = offers.data?.pages.flatMap((p) => p.items) ?? [];
  const loading = offers.isPending || (hasNextPage && pages < 5);
  const { rows, filteredOut } = rankOffers(
    all,
    task.action.target,
    clock,
    task.action.values?.amount,
  );
  return (
    <Shell
      task={task}
      state={offers.isError ? "failed" : loading ? "running" : "done"}
    >
      {!loading && offers.data && isCoach(task.action) ? (
        <LoanCoach
          ranked={rows}
          amount={task.action.values?.amount ?? "0"}
          nowMs={BigInt(Math.floor(clock))}
          total={all.length}
        />
      ) : !loading && offers.data ? (
        <>
          {rows.length === 0 ? (
            <p>
              {filteredOut
                ? `No open offer lends at least ${n(Number(task.action.values?.amount))} ${TICKER} right now.`
                : "There are no open offers right now."}{" "}
              <GoLink to="/app/market/new">Post your own on Lend</GoLink>
            </p>
          ) : (
            <ol className="flex flex-col gap-[6px]" data-testid="agent-ranking">
              {rows.slice(0, 5).map((o, i) => (
                <li
                  key={o.ref}
                  data-ref={o.ref}
                  className="rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[7px]"
                >
                  <p className="flex items-baseline gap-[6px]">
                    <span className="font-bold text-[color:var(--tc-a3112e)]">
                      #{i + 1}
                    </span>
                    <span className="font-semibold">{tusdm(o.principal)}</span>
                    <span className="text-[color:var(--tc-5a464e)]">
                      + {tusdm(o.interest)} interest (
                      {ratePercent(o.interest, o.principal)})
                    </span>
                  </p>
                  <p className="mt-[2px] text-[12px] text-[color:var(--tc-5a464e)]">
                    {adaOf(o.collateralLovelace)} collateral ·{" "}
                    {duration(o.durationMs)} · up to {tusdm(o.maxProtection)}{" "}
                    protection
                  </p>
                  <p className="mt-[3px]">
                    <GoLink to={`/app/borrow/${encodeURIComponent(o.ref)}`}>
                      Review &amp; borrow
                    </GoLink>
                  </p>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-[6px] text-[11.5px] text-[color:var(--tc-5a464e)]">
            Sorted by one rule from {n(all.length)} live offers: a comparison,
            not advice.
          </p>
        </>
      ) : null}
    </Shell>
  );
}

/* ------------------------------------------------- transactions by chat */

const STEPS: { step: FlowSignal["step"][]; label: string }[] = [
  { step: ["building"], label: "Build the transaction" },
  { step: ["review"], label: "Review it (Transaction X-Ray)" },
  { step: ["signing", "submitting"], label: "Sign in your wallet" },
  { step: ["pending", "confirmed"], label: "Confirm on chain" },
];
const ORDER: FlowSignal["step"][] = [
  "idle",
  "building",
  "review",
  "signing",
  "submitting",
  "pending",
  "confirmed",
];

/**
 * Follows the reviewed flow the assistant started on a screen: build,
 * review, the wallet signature and confirmation. "Approve & sign" asks the
 * screen's flow to request the signature; the wallet still asks the user.
 */
function FlowFollower({ path, hint }: { path: string; hint?: string }) {
  const [signal, setSignal] = useState<FlowSignal | null>(null);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<FlowSignal>).detail;
      if (d.path.startsWith(path) && d.step !== "idle") setSignal(d);
    };
    window.addEventListener(FLOW_EVENT, on);
    const t = window.setTimeout(() => setSlow(true), 7000);
    return () => {
      window.removeEventListener(FLOW_EVENT, on);
      window.clearTimeout(t);
    };
  }, [path]);
  const at = signal ? ORDER.indexOf(signal.step) : 0;
  return (
    <div className="flex flex-col gap-[6px]">
      <ol className="flex flex-col gap-[3px]">
        {STEPS.map((s, i) => {
          const first = ORDER.indexOf(s.step[0] as FlowSignal["step"]);
          const last = ORDER.indexOf(
            s.step[s.step.length - 1] as FlowSignal["step"],
          );
          const state =
            signal?.step === "failed"
              ? "todo"
              : signal?.step === "confirmed" || at > last
                ? "done"
                : at >= first
                  ? "now"
                  : "todo";
          return (
            <li
              key={s.label}
              className="flex items-center gap-[7px]"
              data-step-state={state}
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-[16px] place-items-center rounded-full text-[10px] font-bold",
                  state === "done" && "bg-[#1f9d45] text-white",
                  state === "now" && "dash-accent text-white",
                  state === "todo" && "bg-[#efe6ea] text-[#8a7880]",
                )}
              >
                {state === "done" ? "✓" : i + 1}
              </span>
              <span className={cn(state === "now" && "font-semibold")}>
                {s.label}
              </span>
            </li>
          );
        })}
      </ol>
      {signal?.step === "review" ? (
        signal.mismatches ? (
          <p className="font-semibold text-[#8a0f2a]">
            The review found {signal.mismatches} difference
            {signal.mismatches === 1 ? "" : "s"} from what you asked. Check it
            on the screen before signing.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-[10px]">
            <button
              type="button"
              data-testid="agent-approve"
              onClick={() => window.dispatchEvent(new Event(FLOW_APPROVE))}
              className="dash-accent inline-flex h-[34px] items-center gap-[6px] rounded-full px-[14px] text-[13.5px] font-semibold text-white"
            >
              <Check aria-hidden className="size-[15px]" /> Approve &amp; sign
            </button>
            <span className="text-[12px] text-[color:var(--tc-5a464e)]">
              Fee {signal.fee ? adaOf(signal.fee) : "…"} · the X-Ray matches
              your request
            </span>
          </div>
        )
      ) : null}
      {signal?.step === "signing" ? (
        <p className="font-semibold">Confirm in your wallet window.</p>
      ) : null}
      {signal?.txHash ? (
        <p>
          {signal.step === "confirmed"
            ? "Confirmed on chain. "
            : "Submitted; waiting for the chain. "}
          <GoLink to={`/app/xray?tx=${signal.txHash}`}>View transaction</GoLink>
        </p>
      ) : null}
      {signal?.step === "failed" ? (
        <p className="text-[#8a0f2a]">
          {signal.message ?? "The transaction could not be prepared."}
        </p>
      ) : null}
      {!signal && slow ? (
        <p className="text-[12px] text-[color:var(--tc-5a464e)]">
          {hint ??
            "If the screen needs anything from you (a wallet, collateral or a field), finish it there and I'll follow along."}
        </p>
      ) : null}
    </div>
  );
}

const flowState = (s: FlowSignal | undefined): State =>
  s?.step === "confirmed"
    ? "done"
    : s?.step === "failed"
      ? "failed"
      : s?.step === "review" && s.mismatches
        ? "check"
        : "running";

/** Watches the newest flow step for a task's state chip. */
function useFlowStep(path: string | null) {
  const [step, setStep] = useState<FlowSignal>();
  useEffect(() => {
    if (!path) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<FlowSignal>).detail;
      if (d.path.startsWith(path) && d.step !== "idle") setStep(d);
    };
    window.addEventListener(FLOW_EVENT, on);
    return () => window.removeEventListener(FLOW_EVENT, on);
  }, [path]);
  return step;
}

function LendTask({ task }: { task: TaskRecord }) {
  const navigate = useNavigate();
  const address = useAddress();
  const path = pathFor(task.action, ROUTE_PATHS) ?? "/app/market/new";
  const step = useFlowStep("/app/market/new");
  useEffect(() => {
    if (done.has(task.id)) return;
    done.add(task.id);
    navigate(path);
  }, [navigate, path, task.id]);
  if (task.action.address && !path.includes("borrower="))
    return (
      <Shell task={task} state="failed">
        That address has no payment key, so a private offer cannot name it.
      </Shell>
    );
  return (
    <Shell task={task} state={!address ? "needs-wallet" : flowState(step)}>
      {!address ? (
        <div className="flex flex-col gap-[6px]">
          <p>Connect your wallet and I'll build the offer for you to review.</p>
          <ConnectFirst />
        </div>
      ) : (
        <FlowFollower path="/app/market/new" />
      )}
    </Shell>
  );
}

function RepayTask({ task }: { task: TaskRecord }) {
  const chainNow = useChainNow().data;
  const clock = chainNow != null ? Number(chainNow) : Date.now();
  const navigate = useNavigate();
  const address = useAddress();
  const p = useLoanPositions(address);
  const claim = task.action.target === "claim";
  const now = clock;
  const candidates = useMemo(() => {
    const d = p.data;
    if (!d) return null;
    return claim
      ? d.lending.filter(
          (l) =>
            l.status === "active" &&
            Number(l.maturityMs) <= now &&
            BigInt(l.remainingDebt) > 0n,
        )
      : d.borrowing.filter((l) => l.status === "active");
  }, [p.data, claim, now]);
  const hrefFor = (loanId: string) => {
    const q = new URLSearchParams({ go: "1" });
    if (claim) q.set("mode", "claim");
    else if (task.action.target === "partial" && task.action.values?.amount) {
      q.set("mode", "partial");
      q.set("amount", task.action.values.amount.split(".")[0] ?? "");
    }
    return `/app/loans/${loanId}/repay?${q}`;
  };
  const [chosen, setChosen] = useState<string | null>(null);
  const only = candidates?.length === 1 ? candidates[0] : undefined;
  useEffect(() => {
    if (!only || done.has(task.id)) return;
    done.add(task.id);
    setChosen(only.loanId);
    navigate(hrefFor(only.loanId));
  });
  const step = useFlowStep(chosen ? `/app/loans/${chosen}/repay` : null);
  if (!address)
    return (
      <Shell task={task} state="needs-wallet">
        <ConnectFirst />
      </Shell>
    );
  if (!candidates)
    return (
      <Shell task={task} state={p.isError ? "failed" : "running"}>
        Finding your loans…
      </Shell>
    );
  if (candidates.length === 0)
    return (
      <Shell task={task} state="done">
        {claim
          ? "None of the loans you lent is past maturity and unpaid, so there is nothing to claim yet."
          : "You have no active loans to repay."}
      </Shell>
    );
  if (chosen)
    return (
      <Shell task={task} state={flowState(step)}>
        <FlowFollower path={`/app/loans/${chosen}/repay`} />
      </Shell>
    );
  return (
    <Shell task={task} state="running">
      <p className="mb-[6px]">Which one?</p>
      <ul className="flex flex-col gap-[6px]">
        {candidates.map((l) => (
          <li
            key={l.loanId}
            className="flex items-center gap-[8px] rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[7px]"
          >
            <span className="flex-1">
              {tusdm(l.remainingDebt)} {claim ? "unpaid" : "owed"}
            </span>
            <button
              type="button"
              onClick={() => {
                setChosen(l.loanId);
                navigate(hrefFor(l.loanId));
              }}
              className="dash-accent inline-flex h-[30px] items-center rounded-full px-[12px] text-[12.5px] font-semibold text-white"
            >
              {claim ? "Claim this" : "Repay this"}
            </button>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

/**
 * Suggestions from fixed rules on the user's own data and the live market,
 * computed here in the browser. Never the model's opinion.
 */
function InsightsTask({ task }: { task: TaskRecord }) {
  const chainNow = useChainNow().data;
  const clock = chainNow != null ? Number(chainNow) : Date.now();
  const { state } = useWallet();
  const address = useAddress();
  const p = useLoanPositions(address);
  const c = useCredit(address ?? undefined);
  const offers = useOffers({ lane: "native" });
  if (!address)
    return (
      <Shell task={task} state="needs-wallet">
        <p className="mb-[6px]">
          Suggestions are worked out from your own loans and balance. Connect a
          wallet to see them.
        </p>
        <ConnectFirst />
      </Shell>
    );
  const now = clock;
  const day = 86_400_000;
  const items: { key: string; text: string; to: string; cta: string }[] = [];
  const d = p.data;
  if (d) {
    for (const l of d.borrowing.filter((x) => x.status === "active")) {
      const left = Math.ceil((Number(l.maturityMs) - now) / day);
      if (left <= 3)
        items.push({
          key: `due-${l.loanId}`,
          text:
            left < 0
              ? `A loan of yours is past maturity with ${tusdm(l.remainingDebt)} unpaid: the lender can now claim your collateral.`
              : `${tusdm(l.remainingDebt)} is due in ${left} day${left === 1 ? "" : "s"}. Repaying before maturity keeps your collateral and your record.`,
          to: `/app/loans/${l.loanId}/repay?go=1`,
          cta: "Repay now",
        });
    }
    for (const l of d.lending.filter(
      (x) =>
        x.status === "active" &&
        Number(x.maturityMs) <= now &&
        BigInt(x.remainingDebt) > 0n,
    ))
      items.push({
        key: `claim-${l.loanId}`,
        text: `A loan you lent is past maturity with ${tusdm(l.remainingDebt)} unpaid: you can claim its collateral and reserves.`,
        to: `/app/loans/${l.loanId}/repay?mode=claim&go=1`,
        cta: "Claim",
      });
  }
  const idle =
    state.status === "connected" ? principalBalance(state.snapshot.utxos) : 0n;
  const open = (offers.data?.pages.flatMap((x) => x.items) ?? []).filter(
    (o) =>
      o.status === "open" && Number(o.expiryMs) > now && !o.allowedBorrower,
  );
  const protectable = open.filter((o) => BigInt(o.maxProtection) > 0n).length;
  if (idle > 0n && protectable > 0)
    items.push({
      key: "protect",
      text: `You hold ${tusdm(idle)} not in any agreement. ${protectable} open offer${protectable === 1 ? "" : "s"} accept protection: protectors earn the premium if a borrower accepts, and risk their reserve on a default.`,
      to: "/app/protection",
      cta: "See protection",
    });
  if (idle > 0n)
    items.push({
      key: "lend",
      text: `With ${tusdm(idle)} available you could post your own lending offer; see what other lenders charge first.`,
      to: "/app/market/new",
      cta: "Open Lend",
    });
  const b = c.data?.borrower;
  if (b && b.defaulted > 0)
    items.push({
      key: "record",
      text: `${b.defaulted} default${b.defaulted === 1 ? "" : "s"} on your record: each loan repaid on time adds a positive entry next to them.`,
      to: `/app/credit/${address}`,
      cta: "Open profile",
    });
  if (state.status === "connected" && state.snapshot.collateral.length === 0)
    items.push({
      key: "collateral",
      text: "Your wallet has no collateral set. Set about 5 ADA as collateral in your wallet so validator transactions can run.",
      to: "/app/settings",
      cta: "Settings",
    });
  const loading = p.isPending || c.isPending || offers.isPending;
  return (
    <Shell task={task} state={loading ? "running" : "done"}>
      {!loading ? (
        <>
          {items.length === 0 ? (
            <p>
              Nothing needs your attention right now: no loans due, nothing to
              claim.
            </p>
          ) : (
            <ul
              className="flex flex-col gap-[6px]"
              data-testid="agent-insights"
            >
              {items.map((x) => (
                <li
                  key={x.key}
                  className="flex gap-[8px] rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[7px]"
                >
                  <Lightbulb
                    aria-hidden
                    className="mt-[2px] size-[14px] shrink-0 text-[color:var(--tc-a3112e)]"
                  />
                  <span className="flex-1">
                    {x.text} <GoLink to={x.to}>{x.cta}</GoLink>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-[6px] text-[11.5px] text-[color:var(--tc-5a464e)]">
            From fixed rules on your own data and the live offers, not the AI's
            opinion. The choice is yours.
          </p>
        </>
      ) : null}
    </Shell>
  );
}

/** One task, rendered by kind. */
/* ------------------------------------------------------------ permission */

/**
 * Actions that change something (money, settings, the wallet) wait for the
 * user's Allow; looking things up, ranking and opening screens do not.
 */
export const NEEDS_OK: ReadonlySet<AgentAction["type"]> = new Set([
  "theme",
  "intensity",
  "motion",
  "splash",
  "wallet",
  "draft-offer",
  "repay",
]);

const decisions = new Map<string, boolean>();
const listeners = new Set<() => void>();
const decide = (id: string, ok: boolean) => {
  decisions.set(id, ok);
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function permissionText(a: AgentAction): ReactNode {
  const v = a.values;
  switch (a.type) {
    case "theme":
    case "intensity":
    case "motion":
    case "splash":
      return "I'll change this setting for you. You can undo it.";
    case "wallet":
      return "I'll open the wallet list so you can pick one.";
    case "draft-offer":
      return completeOffer(a) ? (
        <>
          I'll open Lend with these terms and build the offer for you to review:{" "}
          {n(Number(v?.amount))} {TICKER} lent for {n(Number(v?.interest))}{" "}
          {TICKER} interest, {n(Number(v?.collateral))} ADA collateral,{" "}
          {n(Number(v?.days))} days
          {a.address ? ", open only to the address you gave" : ""}. Nothing is
          signed until you approve it in your wallet.
        </>
      ) : (
        "I'll open Lend with the terms you gave filled in."
      );
    case "repay":
      return a.target === "claim"
        ? "I'll find your matured loan and build the claim for you to review. Nothing is signed until you approve it in your wallet."
        : `I'll find your loan and build the ${a.target === "partial" ? `repayment of ${n(Number(v?.amount))} ${TICKER}` : "full repayment"} for you to review. Nothing is signed until you approve it in your wallet.`;
    default:
      return null;
  }
}

function Permission({
  task,
  children,
}: {
  task: TaskRecord;
  children: ReactNode;
}) {
  const ok = useSyncExternalStore(subscribe, () => decisions.get(task.id));
  if (ok === true) return children;
  if (ok === false)
    return (
      <Shell task={task} state="declined">
        Cancelled. Nothing was changed.
      </Shell>
    );
  return (
    <Shell task={task} state="waiting">
      <p>{permissionText(task.action)}</p>
      <div className="mt-[8px] flex gap-[8px]">
        <button
          type="button"
          data-testid="agent-allow"
          onClick={() => decide(task.id, true)}
          className="dash-accent inline-flex h-[32px] items-center gap-[6px] rounded-full px-[15px] text-[13px] font-semibold text-white"
        >
          <Check aria-hidden className="size-[14px]" /> Allow
        </button>
        <button
          type="button"
          onClick={() => decide(task.id, false)}
          className="inline-flex h-[32px] items-center rounded-full border border-[color:var(--tc-f3b8c5)] bg-white/80 px-[15px] text-[13px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white"
        >
          Cancel
        </button>
      </div>
    </Shell>
  );
}

export function AgentTask({ task }: { task: TaskRecord }) {
  const body = <TaskBody task={task} />;
  return NEEDS_OK.has(task.action.type) ? (
    <Permission task={task}>{body}</Permission>
  ) : (
    body
  );
}

function TaskBody({ task }: { task: TaskRecord }) {
  const a = task.action;
  if (a.type === "check")
    return a.target === "chain" ? (
      <ChainTask task={task} />
    ) : (
      <StatusTask task={task} />
    );
  if (a.type === "rank") return <RankTask task={task} />;
  if (a.type === "query") return <QueryTask task={task} />;
  if (a.type === "repay") return <RepayTask task={task} />;
  if (a.type === "draft-offer" && completeOffer(a))
    return <LendTask task={task} />;
  if (a.type === "show") {
    if (a.target === "protocol") return <ProtocolTask task={task} />;
    if (a.target === "markets") return <MarketsTask task={task} />;
    if (a.target === "portfolio") return <PortfolioTask task={task} />;
    if (a.target === "loans") return <LoansTask task={task} />;
    if (a.target === "profile") return <ProfileTask task={task} />;
    if (a.target === "insights") return <InsightsTask task={task} />;
  }
  return <EffectTask task={task} />;
}
