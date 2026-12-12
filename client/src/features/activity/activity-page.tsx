import {
  Activity as ActivityIcon,
  AlarmClock,
  ArrowRight,
  Bell,
  BellOff,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  type LucideIcon,
  RefreshCw,
  ShieldPlus,
  TriangleAlert,
  Wallet,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";
import { Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { useOnline, useStreamStatus } from "../../lib/chain-events";
import { cn } from "../../lib/cn";
import { GLIDE } from "../../lib/motion";
import { explorerLink, useCredit } from "../analytics/model";
import {
  DAY,
  Panel,
  percent,
  StatCard,
  Title,
  Trend,
} from "../dashboard/parts";
import { short, useChainNow } from "../loans/model";
import { AccountingExport } from "../report/export-button";
import { useWallet } from "../wallet/wallet-context";
import { useActivity } from "./activity-context";
import type { Notification } from "./model";
import {
  type Amount,
  AmountText,
  amounts,
  categoryOf,
  headline,
  iconOf,
  ROLE,
  ROLE_NAME,
  refOf,
  StatusPill,
  TYPE_LABEL,
  useClock,
  utc,
  whenOf,
} from "./present";

/*
 * Activity (design/activity-reference.png): confirmed transitions of the
 * agreements the wallet is party to or watches, and maturity reminders by
 * ledger time, all derived from the chain index (MCP F22). A failed
 * transaction never reaches the ledger, so nothing here is "failed": the
 * states are confirmed, rolled back (awaiting re-confirmation) and reminder.
 */

const TABS = [
  { id: "all", label: "All Activity" },
  { id: "lending", label: "Lending" },
  { id: "borrowing", label: "Borrowing" },
  { id: "protection", label: "Protection" },
  { id: "repayment", label: "Repayment" },
  { id: "refinancing", label: "Refinancing" },
  { id: "transfer", label: "Transfer" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function inTab(n: Notification, tab: TabId): boolean {
  switch (tab) {
    case "all":
      return true;
    case "lending":
      return n.role === "lender";
    case "borrowing":
      return n.role === "borrower";
    case "protection":
      return n.role === "protector";
    default:
      return categoryOf(n) === tab;
  }
}

const PERIODS = [
  { id: "7", label: "Last 7 Days", days: 7 },
  { id: "30", label: "Last 30 Days", days: 30 },
  { id: "90", label: "Last 90 Days", days: 90 },
  { id: "all", label: "All Time", days: null },
] as const;
type PeriodId = (typeof PERIODS)[number]["id"];

/** Live-update and freshness status, stated plainly. */
export function UpdateStatus() {
  const online = useOnline();
  const { status } = useStreamStatus();
  const freshness = useNetworkInfo().data?.freshness;
  const text = !online
    ? "Offline. Showing what was last loaded; nothing new can arrive until you reconnect."
    : status === "live"
      ? "Live updates connected."
      : status === "reconnecting"
        ? "Reconnecting to live updates. They resume from the last block received."
        : status === "unsupported"
          ? "Live updates unavailable. Refreshing every 15 seconds instead."
          : "Connecting to live updates…";
  return (
    <p
      className="text-[14px] text-[color:var(--tc-3a2a31)]"
      data-testid="update-status"
      data-stream={online ? status : "offline"}
    >
      {text}
      {freshness?.indexedHeight !== null &&
      freshness?.indexedHeight !== undefined
        ? ` Index at block ${freshness.indexedHeight.toLocaleString("en-US")}${
            freshness.stale ? " (behind the chain tip)" : ""
          }.`
        : ""}
    </p>
  );
}

/* --------------------------------------------------------------- timeline */

const TIMELINE_DAYS = 30;

function Timeline({
  notifications,
  now,
  loading,
}: {
  notifications: Notification[];
  now: number;
  loading: boolean;
}) {
  const counts = useMemo(() => {
    const out = new Array<number>(TIMELINE_DAYS).fill(0);
    const start = now - TIMELINE_DAYS * DAY;
    for (const n of notifications) {
      if (n.atMs === null || n.atMs <= start || n.atMs > now) continue;
      const i = Math.min(TIMELINE_DAYS - 1, Math.floor((n.atMs - start) / DAY));
      out[i] = (out[i] ?? 0) + 1;
    }
    return out;
  }, [notifications, now]);
  const max = Math.max(1, ...counts);
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <section
      aria-labelledby="timeline-title"
      className="dash-glass relative flex min-w-0 flex-col rounded-[18px] px-[24px] pt-[15px] pb-[12px] sm:col-span-2 lg:col-span-4 2xl:col-span-1 2xl:h-[138px]"
    >
      <h2
        id="timeline-title"
        className="text-[15px] leading-[22px] font-semibold text-[color:var(--tc-2a0d14)]"
      >
        Activity Timeline{" "}
        <span className="font-normal text-[color:var(--tc-3a2a31)]">
          (30 Days)
        </span>
      </h2>
      {loading ? (
        <Skeleton className="mt-3 h-[70px] w-full" />
      ) : (
        <div
          role="img"
          aria-label={`${total} ${total === 1 ? "event" : "events"} in the last 30 days, by day`}
          className="mt-auto flex h-[80px] items-end gap-[4px] pr-[2px]"
        >
          {counts.map((c, i) => {
            const day = new Date(now - (TIMELINE_DAYS - 1 - i) * DAY)
              .toISOString()
              .slice(0, 10);
            return (
              <span
                key={day}
                title={`${c} on ${day}`}
                className="flex-1 rounded-full"
                style={{
                  height: `${c === 0 ? 12 : 22 + (c / max) * 78}%`,
                  background:
                    c === 0
                      ? "color-mix(in oklab,var(--tc-a3112e) 14%,transparent)"
                      : `linear-gradient(180deg, rgb(163 17 46 / ${0.55 + (c / max) * 0.45}), rgb(214 92 125 / ${0.35 + (c / max) * 0.3}))`,
                }}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------- rows */

const COLUMNS = "md:grid-cols-[44px_minmax(0,1fr)_132px_112px_96px_78px]";

function Row({
  n,
  amount,
  now,
  selected,
  onSelect,
}: {
  n: Notification;
  amount: Amount | undefined;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const a = useActivity();
  const read = a.isRead(n.id);
  const Icon = iconOf(n);
  const when = whenOf(n, now);
  return (
    <li
      className={cn(
        "group relative grid min-h-[56px] shrink-0 grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-[12px] rounded-[12px] px-[10px] py-[6px]",
        COLUMNS,
        selected ? "dash-tile" : "hover:bg-white/30",
      )}
      data-notification={n.id}
      data-kind={n.kind}
      data-read={String(read)}
      data-rolled-back={String(n.rolledBack)}
    >
      <span
        aria-hidden="true"
        className="grid size-[42px] place-items-center rounded-full bg-[color:var(--tc-f7dce4)] text-[color:var(--tc-b3123a)]"
      >
        <Icon strokeWidth={1.8} className="size-[21px]" />
      </span>
      <div className="min-w-0">
        <h3 className="flex items-center gap-[7px] text-[15px] leading-[20px] font-semibold text-[color:var(--tc-1e0a10)]">
          <button
            type="button"
            onClick={onSelect}
            aria-pressed={selected}
            className="truncate text-left after:absolute after:inset-0 after:rounded-[12px] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-[color:var(--tc-a3112e)]"
          >
            {headline(n)}
          </button>
          {!read ? (
            <span
              data-testid="unread"
              className="size-[7px] shrink-0 rounded-full bg-[color:var(--tc-c4142f)]"
            >
              <span className="sr-only">Unread</span>
            </span>
          ) : null}
        </h3>
        <p className="truncate text-[13px] leading-[18px] text-[color:var(--tc-3a2a31)]">
          {refOf(n)}
          {n.role === "watching" ? " · Watching" : ""}
          <span className="md:hidden"> · {when}</span>
        </p>
        <p className="sr-only">
          {ROLE[n.role]}. {n.body} {utc(n.atMs)}
        </p>
      </div>
      <p className="hidden text-right text-[16px] md:block">
        <AmountText amount={amount} />
      </p>
      <p className="hidden justify-self-center md:block">
        <StatusPill n={n} />
      </p>
      <p className="hidden text-[14px] whitespace-nowrap text-[color:var(--tc-2a1218)] md:block">
        {when}
      </p>
      <div className="relative flex items-center justify-end gap-[2px] [&>button]:transition-opacity [@media(hover:hover)]:[&>button]:opacity-0 [@media(hover:hover)]:group-focus-within:[&>button]:opacity-100 [@media(hover:hover)]:group-hover:[&>button]:opacity-100">
        {!read ? (
          <button
            type="button"
            aria-label="Mark as read"
            title="Mark as read"
            onClick={() => a.markRead(n.id)}
            className="grid size-[26px] place-items-center rounded-full text-[color:var(--tc-3a2a31)] hover:bg-white/60 hover:text-[#1b6e31]"
          >
            <Check aria-hidden="true" strokeWidth={2} className="size-[16px]" />
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Dismiss"
          title="Dismiss"
          onClick={() => a.dismiss(n.id)}
          className="grid size-[26px] place-items-center rounded-full text-[color:var(--tc-3a2a31)] hover:bg-white/60 hover:text-[color:var(--tc-c4142f)]"
        >
          <X aria-hidden="true" strokeWidth={2} className="size-[16px]" />
        </button>
        <ChevronRight
          aria-hidden="true"
          strokeWidth={2}
          className="size-[18px] text-[color:var(--tc-2a1218)]"
        />
      </div>
    </li>
  );
}

/* ---------------------------------------------------------------- details */

type Step = { icon: LucideIcon; label: string };

/** Who the confirmed step moved value between, as the protocol defines it. */
function flow(n: Notification): Step[] | null {
  const you = (who: Notification["role"], label: string) =>
    n.role === who ? "Your Wallet" : label;
  const contract = { icon: FileText, label: "Loan Contract" };
  switch (categoryOf(n)) {
    case "opened":
      return [
        { icon: Layers, label: you("lender", "Lender") },
        contract,
        { icon: Wallet, label: you("borrower", "Borrower") },
      ];
    case "repayment":
      return [
        { icon: Wallet, label: you("borrower", "Borrower") },
        contract,
        { icon: Layers, label: you("lender", "Lender (Repayment)") },
      ];
    case "default":
      return [
        contract,
        { icon: ShieldPlus, label: "Collateral & Reserves" },
        { icon: Layers, label: you("lender", "Lender (Claim)") },
      ];
    case "refinancing":
      return [
        { icon: FileText, label: "Old Agreement" },
        { icon: RefreshCw, label: "Loan Contract" },
        { icon: FileText, label: "New Agreement" },
      ];
    case "transfer":
      return [
        { icon: Layers, label: "Previous Holder" },
        contract,
        { icon: Wallet, label: "New Holder" },
      ];
    default:
      return null;
  }
}

function Details({
  n,
  amount,
  network,
}: {
  n: Notification | null;
  amount: Amount | undefined;
  network: string | undefined;
}) {
  const link = n?.txHash
    ? explorerLink(network, "transaction", n.txHash)
    : null;
  const steps = n ? flow(n) : null;
  const rows: [string, ReactNode][] = n
    ? [
        ["Amount", <AmountText key="a" amount={amount} />],
        ["Type", TYPE_LABEL[categoryOf(n)]],
        ["Your Role", ROLE_NAME[n.role]],
        [
          "Related Position",
          <Link
            key="p"
            to={`/app/loans/${n.loanId}`}
            className="font-medium underline-offset-2 hover:underline"
          >
            {refOf(n)} · {short(n.loanId)}
          </Link>,
        ],
        ["Date & Time", utc(n.atMs) || "—"],
        [
          "Transaction Hash",
          !n.txHash ? (
            "None (a reminder)"
          ) : link ? (
            <a
              key="h"
              href={link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-[5px] font-medium text-[color:var(--tc-a3112e)] underline underline-offset-2"
            >
              {short(n.txHash)}
              <span className="sr-only"> on Cardanoscan (Preprod)</span>
              <ExternalLink
                aria-hidden="true"
                strokeWidth={2}
                className="size-[14px]"
              />
            </a>
          ) : (
            short(n.txHash)
          ),
        ],
      ]
    : [];
  const Icon = !n
    ? CircleCheck
    : n.rolledBack
      ? Clock
      : n.kind === "maturity"
        ? AlarmClock
        : n.kind === "alert"
          ? TriangleAlert
          : CircleCheck;
  return (
    <Panel
      aria-labelledby="details-title"
      className="flex flex-col px-[20px] pt-[16px] pb-[18px] 2xl:h-[510px]"
    >
      <div className="flex items-center justify-between px-[2px]">
        <Title id="details-title">Transaction Details</Title>
        {link ? (
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            aria-label="Open the transaction on Cardanoscan (Preprod)"
            className="text-[color:var(--tc-a3112e)] hover:text-[color:var(--tc-7a0c22)]"
          >
            <ExternalLink
              aria-hidden="true"
              strokeWidth={1.8}
              className="size-[22px]"
            />
          </a>
        ) : null}
      </div>
      {!n ? (
        <p className="mt-[16px] px-[2px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Select an activity to see its details.
        </p>
      ) : (
        <>
          <div className="mt-[16px] flex items-center gap-[14px] px-[4px]">
            <span
              aria-hidden="true"
              className={cn(
                "grid size-[52px] shrink-0 place-items-center rounded-full",
                n.rolledBack
                  ? "bg-[#fde8c8] text-[#7a4005]"
                  : n.kind !== "confirmed"
                    ? "bg-[color:var(--tc-f9dfe7)] text-[color:var(--tc-a3112e)]"
                    : "bg-[#dcf1e0] text-[#1b6e31]",
              )}
            >
              <Icon strokeWidth={2} className="size-[25px]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[18px] leading-[24px] font-semibold text-[color:var(--tc-1e0a10)]">
                {headline(n)}
              </p>
              <p className="text-[15px] text-[color:var(--tc-3a2a31)]">
                {refOf(n)}
              </p>
            </div>
            <StatusPill n={n} />
          </div>
          <dl className="dash-tile relative mt-[14px] flex flex-col gap-[8px] rounded-[14px] px-[16px] py-[12px] text-[14px]">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3">
                <dt className="shrink-0 text-[color:var(--tc-2a1218)]">{k}</dt>
                <dd className="min-w-0 truncate text-right text-[color:var(--tc-1e0a10)]">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-[10px] px-[4px] text-[13px] leading-[18px] text-[color:var(--tc-3a2a31)]">
            {n.body}
            {n.rolledBack
              ? " The index rolled back past this block. The transaction may confirm again; this updates once the index has caught up."
              : ""}
          </p>
          <h3 className="mt-auto px-[4px] pt-[12px] text-[17px] font-semibold text-[color:var(--tc-2a0d14)]">
            Transaction Flow
          </h3>
          {steps ? (
            <ol className="mt-[12px] flex items-start px-[4px]">
              {steps.map((s, i) => (
                <li
                  key={s.label}
                  className="flex flex-1 items-start justify-center"
                >
                  <span className="flex w-[104px] flex-col items-center gap-[8px] text-center text-[14px] leading-[18px] text-[color:var(--tc-1e0a10)]">
                    <span
                      aria-hidden="true"
                      className="dash-tile relative grid size-[60px] place-items-center rounded-full text-[color:var(--tc-b3123a)]"
                    >
                      <s.icon strokeWidth={1.7} className="size-[27px]" />
                    </span>
                    {s.label}
                  </span>
                  {i < steps.length - 1 ? (
                    <ArrowRight
                      aria-hidden="true"
                      strokeWidth={1.6}
                      className="mt-[18px] size-[24px] shrink-0 text-[color:var(--tc-2a1218)]"
                    />
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-[10px] px-[4px] text-[14px] text-[color:var(--tc-3a2a31)]">
              No transaction: a reminder by ledger time, shown while the app is
              open.
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------ preferences */

function WatchForm() {
  const a = useActivity();
  const [value, setValue] = useState("");
  const valid = /^[a-f0-9]{64}$/.test(value.trim());
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        a.watch(value.trim());
        setValue("");
      }}
    >
      <label
        htmlFor="watch-id"
        className="text-[14px] font-medium text-[color:var(--tc-2a0d14)]"
      >
        Watch an agreement by its ID
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="watch-id"
          value={value}
          onChange={(e) => setValue(e.target.value.toLowerCase())}
          placeholder="64 hexadecimal characters"
          className="dash-tile relative min-h-11 w-[30rem] max-w-full rounded-[12px] px-3 font-mono text-[13px] text-[color:var(--tc-1e0a10)] placeholder:text-[color:var(--tc-6a5560)]"
          aria-describedby="watch-help"
          data-testid="watch-input"
        />
        <button
          type="submit"
          disabled={!valid}
          className="dash-accent inline-flex min-h-11 items-center gap-2 rounded-[12px] px-4 text-[14px] font-semibold text-white disabled:opacity-50"
        >
          <Eye aria-hidden className="size-4" />
          Watch
        </button>
      </div>
      <p id="watch-help" className="text-[13px] text-[color:var(--tc-3a2a31)]">
        Agreement IDs are public. The watch list stays in this browser.
      </p>
      {a.watched.length > 0 ? (
        <ul
          className="flex flex-col gap-1 text-[14px]"
          data-testid="watch-list"
        >
          {a.watched.map((id) => (
            <li key={id} className="flex flex-wrap items-center gap-2">
              <Link to={`/app/loans/${id}`} className="font-mono underline">
                {short(id)}
              </Link>
              <button
                type="button"
                onClick={() => a.unwatch(id)}
                className="rounded-[9px] px-2 py-1 text-[13px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/50"
              >
                Stop watching
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}

const CHIP =
  "dash-tile relative inline-flex min-h-10 items-center gap-2 rounded-[12px] px-[14px] text-[14px] font-semibold text-[color:var(--tc-2a0d14)] disabled:opacity-50";

function Preferences() {
  const a = useActivity();
  return (
    <Panel
      aria-labelledby="notifications-title"
      className="grid gap-[22px] px-[22px] pt-[16px] pb-[20px] lg:grid-cols-2"
    >
      <div className="flex flex-col gap-[10px]">
        <Title id="notifications-title">Notifications</Title>
        <p
          className="text-[14px] leading-[20px] text-[color:var(--tc-3a2a31)]"
          data-testid="delivery-note"
        >
          Notifications about agreements you are party to or watch: confirmed
          transactions and maturity reminders by ledger time. They appear in
          this app while it is open. Nothing is sent by email or push, and
          delivery is not guaranteed; check the agreement page before you act.
        </p>
        <UpdateStatus />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={CHIP}
            onClick={a.markAllRead}
            disabled={a.unread === 0}
          >
            <Check aria-hidden className="size-4" />
            Mark all as read
          </button>
          <button
            type="button"
            className={CHIP}
            onClick={() => a.setReminders(!a.reminders)}
            aria-pressed={a.reminders}
            data-testid="reminders-toggle"
          >
            {a.reminders ? (
              <Bell aria-hidden className="size-4" />
            ) : (
              <BellOff aria-hidden className="size-4" />
            )}
            Maturity reminders {a.reminders ? "on" : "off"}
          </button>
          {a.dismissed > 0 ? (
            <button type="button" className={CHIP} onClick={a.restoreDismissed}>
              Show {a.dismissed} dismissed
            </button>
          ) : null}
          <span
            className="text-[14px] text-[color:var(--tc-3a2a31)]"
            data-testid="unread-count"
          >
            {a.unread} unread
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-[10px]">
        <h2
          id="watch-title"
          className="text-[18px] leading-[26px] font-semibold text-[color:var(--tc-2a0d14)]"
        >
          Watched agreements
        </h2>
        <WatchForm />
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------- page */

/** In-app notifications: confirmed transitions and maturity reminders. */
export default function ActivityPage() {
  const a = useActivity();
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const credit = useCredit(address ?? undefined);
  // Ledger time, as for the reminders; the clock only until the tip loads.
  const clock = useClock();
  const chainNow = useChainNow();
  const now = chainNow.data ? Number(chainNow.data) : clock;
  const network = useNetworkInfo().data?.network;
  const [tab, setTab] = useState<TabId>("all");
  const [period, setPeriod] = useState<PeriodId>("30");
  const [picked, setPicked] = useState<string | null>(null);
  const span = PERIODS.find((p) => p.id === period) ?? PERIODS[1];
  const days = span.days;

  const money = useMemo(
    () => amounts(address ? credit.data : undefined),
    [address, credit.data],
  );
  const amountOf = (n: Notification) =>
    n.amount
      ? ({ value: BigInt(n.amount), sign: 1 } as const)
      : n.txHash
        ? money.get(`${n.txHash}:${n.loanId}`)
        : undefined;

  const within = (n: Notification, from: number, to: number) =>
    n.atMs !== null && n.atMs > from && n.atMs <= to;
  // Reminders and undated entries always show; they are current by nature.
  const shown = a.notifications.filter(
    (n) =>
      days === null ||
      n.atMs === null ||
      n.kind !== "confirmed" ||
      within(n, now - days * DAY, now),
  );
  const rows = shown.filter((n) => inTab(n, tab));
  const selected = rows.find((n) => n.id === picked) ?? rows[0] ?? null;

  const prior =
    days === null
      ? null
      : a.notifications.filter(
          (n) =>
            n.kind === "confirmed" &&
            within(n, now - 2 * days * DAY, now - days * DAY),
        ).length;
  const recent = shown.filter((n) => n.kind === "confirmed").length;
  const change =
    prior === null || prior === 0
      ? null
      : percent(BigInt(recent - prior), BigInt(prior), 1);
  const loading = a.loading && a.notifications.length === 0;
  const count = (n: number) => n.toLocaleString("en-US");

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-end justify-between gap-x-[32px] gap-y-[16px] pt-[16px]">
        <div className="min-w-0 max-w-[760px]">
          <h1 className="flex items-center gap-[10px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
            Activity
            <ActivityIcon
              aria-hidden="true"
              strokeWidth={2.2}
              className="size-[30px] text-[color:var(--tc-c4142f)]"
            />
          </h1>
          <p className="mt-[8px] text-[16px] leading-[24px] text-[color:var(--tc-3a2a31)]">
            Your activity history: confirmed transactions and maturity reminders
            for your agreements, read from the chain index.
          </p>
        </div>
        <AccountingExport className="pb-[2px]" />
      </header>

      <div className="stat-grid mt-[24px] grid gap-[20px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[323fr_182fr_172fr_189fr_422fr]">
        <StatCard
          icon={Layers}
          label="Total Activity"
          variant="activity"
          wide
          unit={null}
          loading={loading}
          value={count(shown.length)}
          sub={
            days === null ? (
              span.label
            ) : prior ? (
              <Trend change={change} against={`previous ${days} days`} />
            ) : (
              span.label
            )
          }
        />
        <StatCard
          icon={CircleCheck}
          label="Confirmed"
          variant="activity"
          unit={null}
          loading={loading}
          value={count(
            shown.filter((n) => n.kind === "confirmed" && !n.rolledBack).length,
          )}
          sub="On the ledger"
        />
        <StatCard
          icon={Clock}
          label="Pending"
          variant="activity"
          unit={null}
          loading={loading}
          value={count(shown.filter((n) => n.rolledBack).length)}
          sub="Re-confirming"
        />
        <StatCard
          icon={Bell}
          label="Unread"
          variant="activity"
          unit={null}
          loading={loading}
          value={count(a.unread)}
          sub={(() => {
            const r = shown.filter((n) => n.kind === "maturity").length;
            return `${count(r)} ${r === 1 ? "reminder" : "reminders"}`;
          })()}
        />
        <Timeline notifications={a.notifications} now={now} loading={loading} />
      </div>

      <div className="mt-[24px] flex flex-wrap items-center justify-between gap-[14px]">
        <div
          role="tablist"
          aria-label="Activity type"
          className="dash-glass relative flex max-w-full gap-[6px] overflow-x-auto rounded-[16px] p-[6px]"
        >
          {TABS.map((t) => {
            const on = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls="activity-list"
                data-tab={t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "relative isolate h-[34px] shrink-0 rounded-[11px] px-[20px] text-[14.5px] whitespace-nowrap transition-colors duration-300",
                  on
                    ? "font-semibold text-white"
                    : "dash-tile font-medium text-[color:var(--tc-1e0a10)]",
                )}
              >
                {on ? (
                  // The selected tab's pill glides to the chosen tab.
                  <motion.span
                    aria-hidden="true"
                    layoutId="activity-tab"
                    transition={GLIDE}
                    className="dash-accent absolute inset-0 -z-10 rounded-[11px]"
                  />
                ) : null}
                {t.label}
              </button>
            );
          })}
        </div>
        <label className="dash-glass relative flex h-[46px] items-center gap-[10px] rounded-[16px] pr-[16px] pl-[18px] text-[15px] text-[color:var(--tc-1e0a10)] has-[select:focus-visible]:outline-[3px] has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-[color:var(--tc-a3112e)] has-[select:focus-visible]:outline-solid">
          <CalendarDays
            aria-hidden="true"
            strokeWidth={1.7}
            className="size-[20px] text-[color:var(--tc-2a1218)]"
          />
          <span className="sr-only">Period</span>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as PeriodId)}
            className="field-bare cursor-pointer appearance-none bg-transparent pr-[40px] font-medium outline-none"
          >
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            strokeWidth={2}
            className="pointer-events-none absolute right-[16px] size-[18px]"
          />
        </label>
      </div>

      <div className="mt-[22px] grid gap-[22px] 2xl:grid-cols-[835fr_515fr]">
        <Panel
          id="activity-list"
          role="tabpanel"
          aria-labelledby="recent-title"
          className="flex flex-col px-[18px] pt-[16px] pb-[14px] 2xl:h-[510px]"
        >
          <div className="flex items-center justify-between px-[4px]">
            <Title id="recent-title">Recent Activity</Title>
            <p className="text-[14px] text-[color:var(--tc-2a1218)]">
              {count(rows.length)} {rows.length === 1 ? "entry" : "entries"}
            </p>
          </div>
          <div
            aria-hidden="true"
            className={cn(
              "mt-[12px] hidden gap-x-[12px] px-[10px] pb-[6px] text-[14px] text-[color:var(--tc-2a1218)] md:grid",
              COLUMNS,
            )}
          >
            <span>Type</span>
            <span>Description</span>
            <span className="text-right">Amount</span>
            <span className="text-center">Status</span>
            <span>Time</span>
            <span />
          </div>
          {loading ? (
            <div role="status" className="flex flex-col gap-2">
              <span className="sr-only">Loading activity</span>
              <Skeleton className="h-[52px]" />
              <Skeleton className="h-[52px]" />
              <Skeleton className="h-[52px]" />
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-[6px] py-[30px] text-center">
              <p className="text-[16px] font-semibold text-[color:var(--tc-2a0d14)]">
                {a.followed === 0
                  ? "No agreements followed yet"
                  : "No activity here"}
              </p>
              <p className="max-w-[420px] text-[14px] text-[color:var(--tc-3a2a31)]">
                {a.followed === 0
                  ? "Connect a wallet to follow your own agreements, or watch one by its ID below."
                  : "Confirmed transactions and reminders for your agreements appear here. Try another type or period."}
              </p>
            </div>
          ) : (
            <ul
              className="flex min-h-0 flex-1 flex-col gap-[2px] overflow-y-auto"
              data-testid="notifications"
            >
              {rows.map((n) => (
                <Row
                  key={n.id}
                  n={n}
                  amount={amountOf(n)}
                  now={now}
                  selected={selected?.id === n.id}
                  onSelect={() => setPicked(n.id)}
                />
              ))}
            </ul>
          )}
        </Panel>
        <Details
          n={selected}
          amount={selected ? amountOf(selected) : undefined}
          network={network}
        />
      </div>

      <div className="mt-[22px]">
        <Preferences />
      </div>
    </div>
  );
}
