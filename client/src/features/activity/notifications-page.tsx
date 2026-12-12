import {
  AlarmClock,
  Bell,
  CalendarDays,
  Check,
  CircleCheck,
  Clock,
  Ellipsis,
  Eye,
  Filter,
  type LucideIcon,
  Mail,
  ReceiptText,
  Settings,
  ShieldCheck,
  Smartphone,
  Store,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import bellArt from "../../assets/dashboard/bell.webp";
import totalArt from "../../assets/dashboard/total-wave.webp";
import { Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { explorerLink, useCredit } from "../analytics/model";
import { DAY, Panel, TICKER, Title, tokens } from "../dashboard/parts";
import { AddressLabel } from "../labels/address-label";
import {
  type LoanView,
  short,
  useChainNow,
  useLoanPositions,
} from "../loans/model";
import { useWallet } from "../wallet/wallet-context";
import { useActivity } from "./activity-context";
import type { Notification } from "./model";
import {
  type Amount,
  amounts,
  categoryOf,
  headline,
  iconOf,
  refOf,
  useClock,
  whenOf,
} from "./present";

/*
 * Notifications (design/notifications-reference.png): the in-app inbox of
 * confirmed transitions and maturity reminders for the agreements the wallet
 * is party to or watches (MCP F22). Read and dismiss marks, filters and the
 * reminder preference stay in this browser. Nothing is sent by email or
 * push, so those channels are shown as not offered rather than switchable.
 */

/* ----------------------------------------------------------------- groups */

const GROUPS = [
  { id: "loans", label: "Loans", icon: Wallet },
  { id: "protection", label: "Protection", icon: ShieldCheck },
  { id: "repayments", label: "Repayments", icon: ReceiptText },
  { id: "reminders", label: "Reminders", icon: AlarmClock },
  { id: "watched", label: "Watched", icon: Eye },
  { id: "offers", label: "Offers", icon: Store },
] as const;
type GroupId = (typeof GROUPS)[number]["id"];

function groupOf(n: Notification): GroupId {
  if (n.kind === "offer" || n.kind === "request") return "offers";
  if (n.kind === "reserve") return "protection";
  if (n.kind !== "confirmed") return "reminders";
  if (n.role === "watching") return "watched";
  if (categoryOf(n) === "repayment") return "repayments";
  if (n.role === "protector") return "protection";
  return "loans";
}

const FILTERS_KEY = "shield.notifications.hidden.v1";
const isGroup = (v: unknown): v is GroupId => GROUPS.some((g) => g.id === v);

function loadHidden(): GroupId[] {
  try {
    const v: unknown = JSON.parse(
      window.localStorage.getItem(FILTERS_KEY) ?? "[]",
    );
    return Array.isArray(v) ? v.filter(isGroup) : [];
  } catch {
    return [];
  }
}
function saveHidden(ids: GroupId[]) {
  try {
    window.localStorage.setItem(FILTERS_KEY, JSON.stringify(ids));
  } catch {
    // Storage is optional; the filters then last for the session.
  }
}

/* -------------------------------------------------------------- sentences */

const money = (a: Amount | undefined) =>
  a ? ` for ${tokens(a.value)} ${TICKER}` : "";

/** One plain sentence about the step, from what the index states. */
function sentence(n: Notification, amount: Amount | undefined): string {
  const ref = refOf(n);
  if (n.kind !== "confirmed") return n.body;
  switch (categoryOf(n)) {
    case "opened":
      return n.role === "lender"
        ? `You opened lending position ${ref}${money(amount)}.`
        : n.role === "borrower"
          ? `You received loan ${ref}${money(amount)}.`
          : n.role === "protector"
            ? `Your protection ${ref} is now active.`
            : `Agreement ${ref} was opened.`;
    case "repayment":
      return n.title === "Repaid in full"
        ? `${n.role === "borrower" ? "Your loan" : "Loan"} ${ref} has been fully repaid${money(amount)}.`
        : `A partial repayment was confirmed for ${ref}.`;
    case "default":
      return `The collateral and reserves of ${ref} were claimed after maturity.`;
    case "refinancing":
      return `${ref} was refinanced into a new agreement.`;
    case "transfer":
      return `The ${n.title.startsWith("Lender") ? "lender " : ""}position of ${ref} was assigned to a new holder.`;
    case "closed":
      return `Agreement ${ref} was closed.`;
    default:
      return `${n.body}`;
  }
}

/* ----------------------------------------------------------------- switch */

function Switch({
  label,
  checked,
  onChange,
  disabled,
  testId,
}: {
  label: string;
  checked: boolean;
  onChange?: (on: boolean) => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange?.(!checked)}
      className={cn(
        "relative h-[26px] w-[46px] shrink-0 rounded-full transition-colors disabled:cursor-not-allowed",
        checked
          ? "bg-[linear-gradient(180deg,var(--tc-c4183d),var(--tc-8f0c26))] shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)]"
          : "bg-[color:var(--tc-e4d3da)] shadow-[inset_0_1px_2px_rgb(0_0_0/0.12)]",
        disabled && !checked && "opacity-70",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-[3px] size-[20px] rounded-full bg-white shadow-[0_1px_3px_color-mix(in_oklab,var(--tc-2a0d14)_35%,transparent)] transition-[left]",
          checked ? "left-[23px]" : "left-[3px]",
        )}
      />
    </button>
  );
}

function SettingRow({
  icon: Icon,
  label,
  note,
  children,
}: {
  icon: LucideIcon;
  label: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex min-h-[37px] items-center gap-[14px]">
      <Icon
        aria-hidden="true"
        strokeWidth={1.7}
        className="size-[22px] shrink-0 text-[color:var(--tc-b3123a)]"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-[19px] text-[color:var(--tc-1e0a10)]">
          {label}
        </span>
        {note ? (
          <span className="block text-[12.5px] leading-[16px] text-[color:var(--tc-3a2a31)]">
            {note}
          </span>
        ) : null}
      </span>
      {children}
    </li>
  );
}

/* ------------------------------------------------------------------ cards */

function Count({
  icon: Icon,
  label,
  value,
  loading,
  accent,
  wide,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  loading: boolean;
  accent?: boolean;
  wide?: boolean;
}) {
  return (
    <section
      aria-label={label}
      className="dash-glass relative flex min-w-0 items-start gap-[16px] overflow-hidden rounded-[18px] px-[24px] pt-[16px] pb-[14px] 2xl:h-[97px]"
    >
      {wide ? (
        <img
          src={totalArt}
          alt=""
          className="dash-art-edge absolute top-0 right-0 h-full w-[44%] object-cover object-left"
        />
      ) : null}
      <Icon
        aria-hidden="true"
        strokeWidth={1.7}
        className="relative mt-[2px] size-[30px] shrink-0 text-[color:var(--tc-b3123a)]"
      />
      <div className="relative min-w-0">
        <h2 className="truncate text-[15.5px] leading-[22px] font-medium text-[color:var(--tc-2a1218)]">
          {label}
        </h2>
        {loading ? (
          <Skeleton className="mt-[6px] h-[30px] w-16" />
        ) : (
          <p
            className={cn(
              "figures mt-[4px] text-[32px] leading-[38px] font-bold",
              accent
                ? "text-[color:var(--tc-c4142f)]"
                : "text-[color:var(--tc-1e0a10)]",
            )}
          >
            {value.toLocaleString("en-US")}
          </p>
        )}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------- row */

function RowMenu({
  n,
  read,
  link,
}: {
  n: Notification;
  read: boolean;
  link: string | null;
}) {
  const a = useActivity();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (
        e instanceof KeyboardEvent
          ? e.key === "Escape"
          : !box.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const item =
    "flex w-full items-center rounded-[9px] px-[12px] py-[8px] text-left text-[14px] text-[color:var(--tc-1e0a10)] hover:bg-[color:var(--tc-f9dfe7)]";
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={`More actions for ${headline(n)} ${refOf(n)}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="grid size-[32px] place-items-center rounded-full text-[color:var(--tc-2a1218)] hover:bg-white/60"
      >
        <Ellipsis
          aria-hidden="true"
          strokeWidth={2.2}
          className="size-[20px]"
        />
      </button>
      {open ? (
        <div className="absolute top-[36px] right-0 z-20 flex w-[220px] flex-col rounded-[14px] border border-white/70 bg-white/95 p-[6px] shadow-[0_12px_32px_color-mix(in_oklab,var(--tc-2a0d14)_18%,transparent)] backdrop-blur-md">
          {!read ? (
            <button
              type="button"
              className={item}
              onClick={() => {
                a.markRead(n.id);
                setOpen(false);
              }}
            >
              Mark as read
            </button>
          ) : null}
          {n.href ? (
            <Link to={n.href} className={item}>
              {n.kind === "offer"
                ? "Borrow with this offer"
                : n.kind === "request"
                  ? "Open the loan request"
                  : "Open the protection market"}
            </Link>
          ) : null}
          {n.kind !== "offer" && n.kind !== "request" ? (
            <Link to={`/app/loans/${n.loanId}`} className={item}>
              Open agreement {short(n.loanId)}
            </Link>
          ) : null}
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" className={item}>
              View transaction on Cardanoscan
            </a>
          ) : null}
          <button
            type="button"
            className={item}
            onClick={() => {
              a.dismiss(n.id);
              setOpen(false);
            }}
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  );
}

type Party = { role: "borrower" | "lender"; key: string };

/**
 * The counterparty of each agreement the wallet holds now: the lender for
 * its loans, the borrower for the loans it funds or protects.
 */
function partiesOf(
  p:
    | {
        borrowing: LoanView[];
        lending: LoanView[];
        protecting: LoanView[];
      }
    | undefined,
): Map<string, Party> {
  const out = new Map<string, Party>();
  if (!p) return out;
  for (const l of p.borrowing)
    out.set(l.loanId, { role: "lender", key: l.lender });
  for (const l of [...p.lending, ...p.protecting])
    if (!out.has(l.loanId))
      out.set(l.loanId, { role: "borrower", key: l.borrower });
  return out;
}

function Row({
  n,
  amount,
  now,
  network,
  party,
}: {
  n: Notification;
  amount: Amount | undefined;
  now: number;
  network: string | undefined;
  /** The other side of the agreement, where the wallet's positions name it. */
  party?: Party;
}) {
  const a = useActivity();
  const read = a.isRead(n.id);
  const Icon = iconOf(n);
  const link = n.txHash ? explorerLink(network, "transaction", n.txHash) : null;
  return (
    <li
      className={cn(
        "relative flex min-h-[62px] shrink-0 items-center gap-[16px] rounded-[14px] py-[6px] pr-[10px] pl-[14px]",
        read
          ? "dash-tile"
          : "bg-[linear-gradient(90deg,color-mix(in_oklab,var(--tc-f7d6e1)_85%,transparent),color-mix(in_oklab,var(--tc-fcecf1)_55%,transparent))] shadow-[inset_0_1px_0_rgb(255_255_255/0.7)]",
      )}
      data-notification={n.id}
      data-kind={n.kind}
      data-read={String(read)}
      data-rolled-back={String(n.rolledBack)}
    >
      <span
        aria-hidden="true"
        className="relative grid size-[50px] shrink-0 place-items-center rounded-full bg-[color:var(--tc-f5d6df)] text-[color:var(--tc-b3123a)] shadow-[inset_0_1px_0_rgb(255_255_255/0.8)]"
      >
        <Icon strokeWidth={1.7} className="size-[24px]" />
      </span>
      <div className="relative min-w-0 flex-1">
        <h3 className="flex items-center gap-[8px] text-[17px] leading-[22px] font-semibold text-[color:var(--tc-1e0a10)]">
          {n.href ? (
            <Link
              to={n.href}
              onClick={() => a.markRead(n.id)}
              className="truncate hover:underline"
            >
              {headline(n)}
              <span className="sr-only">
                {n.kind === "request"
                  ? ": open the loan request"
                  : ": open the offer to borrow"}
              </span>
            </Link>
          ) : (
            <span className="truncate">{headline(n)}</span>
          )}
          {n.rolledBack ? (
            <span className="shrink-0 rounded-full bg-[#fde8c8] px-[9px] py-[1px] text-[12px] font-semibold text-[#7a4005]">
              Rolled back
            </span>
          ) : null}
        </h3>
        <p
          className={cn(
            "text-[14.5px] leading-[20px] text-[color:var(--tc-2a1218)]",
            n.href ? "line-clamp-2" : "truncate",
          )}
        >
          {sentence(n, amount)}
          {n.rolledBack
            ? " The index rolled back past this block; it may confirm again."
            : ""}
        </p>
        {n.href && n.kind === "request" ? (
          <Link
            to={n.href}
            data-testid="request-alert-link"
            className="mt-[2px] inline-flex items-center gap-[5px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2 hover:text-[color:var(--tc-7a0c22)]"
          >
            Check the borrower and make a private offer
          </Link>
        ) : n.href ? (
          <Link
            to={n.href}
            data-testid="reserve-alert-link"
            className="mt-[2px] inline-flex items-center gap-[5px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2 hover:text-[color:var(--tc-7a0c22)]"
          >
            Protect a basket in the protection market
          </Link>
        ) : null}
        {party ? (
          <div
            className="mt-[2px] flex flex-wrap items-center gap-x-[6px] text-[13.5px] text-[color:var(--tc-2a1218)]"
            data-testid="notification-party"
          >
            <span>With the {party.role}</span>
            <AddressLabel
              subject={party.key}
              who={party.role}
              className="justify-start"
            />
          </div>
        ) : null}
      </div>
      <p className="relative hidden shrink-0 text-[14px] whitespace-nowrap text-[color:var(--tc-2a1218)] sm:block">
        {whenOf(n, now)}
      </p>
      <span
        className={cn(
          "relative size-[10px] shrink-0 rounded-full",
          read ? "bg-transparent" : "bg-[color:var(--tc-d0102f)]",
        )}
      >
        {!read ? <span className="sr-only">Unread</span> : null}
      </span>
      <RowMenu n={n} read={read} link={link} />
    </li>
  );
}

/* ------------------------------------------------------------------- page */

export default function NotificationsPage() {
  const a = useActivity();
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const credit = useCredit(address ?? undefined);
  const network = useNetworkInfo().data?.network;
  const clock = useClock();
  const chainNow = useChainNow();
  const now = chainNow.data ? Number(chainNow.data) : clock;
  const [tab, setTab] = useState<"all" | GroupId>("all");
  const [hidden, setHidden] = useState<GroupId[]>(loadHidden);
  const amountsByTx = useMemo(
    () => amounts(address ? credit.data : undefined),
    [address, credit.data],
  );
  const amountOf = (n: Notification) =>
    n.txHash ? amountsByTx.get(`${n.txHash}:${n.loanId}`) : undefined;
  const positions = useLoanPositions(address);
  const parties = useMemo(
    () => partiesOf(address ? positions.data : undefined),
    [address, positions.data],
  );

  const all = a.inbox;
  const shown = all.filter((n) => !hidden.includes(groupOf(n)));
  const rows = shown.filter((n) => tab === "all" || groupOf(n) === tab);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const since = (from: number) =>
    all.filter((n) => n.atMs !== null && n.atMs >= from && n.atMs <= now)
      .length;
  const loading = a.loading && all.length === 0;
  const toggle = (id: GroupId, on: boolean) => {
    const next = on ? hidden.filter((h) => h !== id) : [...hidden, id];
    setHidden(next);
    saveHidden(next);
  };

  return (
    <div className="grid gap-x-[22px] gap-y-[20px] 2xl:grid-cols-[968fr_385fr]">
      <div className="flex min-w-0 flex-col">
        <header className="pt-[16px]">
          <h1 className="flex items-center gap-[12px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
            Notifications
            <Bell
              aria-hidden="true"
              strokeWidth={2}
              className="size-[28px] text-[color:var(--tc-c4142f)]"
            />
          </h1>
          <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
            Stay updated on your loans, repayments and protection, from
            confirmed transactions on the chain index.
          </p>
        </header>

        <div className="mt-[18px] grid gap-[18px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[294fr_213fr_203fr_204fr]">
          <Count
            icon={Bell}
            label="All Notifications"
            value={all.length}
            loading={loading}
            wide
          />
          <Count
            icon={CircleCheck}
            label="Unread"
            value={a.unread}
            loading={loading}
            accent={a.unread > 0}
          />
          <Count
            icon={CalendarDays}
            label="Today"
            value={since(today.getTime())}
            loading={loading}
          />
          <Count
            icon={Clock}
            label="This Week"
            value={since(now - 7 * DAY)}
            loading={loading}
          />
        </div>

        <div
          role="tablist"
          aria-label="Notification type"
          className="dash-glass relative mt-[22px] flex max-w-full gap-[6px] self-start overflow-x-auto rounded-[16px] p-[6px]"
        >
          {[{ id: "all" as const, label: "All", icon: null }, ...GROUPS].map(
            (t) => {
              const on = tab === t.id;
              const TabIcon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls="notification-list"
                  data-tab={t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "relative flex h-[34px] shrink-0 items-center gap-[9px] rounded-[11px] px-[22px] text-[15px] whitespace-nowrap",
                    t.id === "all" && "px-[44px]",
                    on
                      ? "dash-accent font-semibold text-white"
                      : "dash-tile font-medium text-[color:var(--tc-1e0a10)]",
                  )}
                >
                  {TabIcon ? (
                    <TabIcon
                      aria-hidden="true"
                      strokeWidth={1.8}
                      className={cn(
                        "size-[18px]",
                        on ? "text-white" : "text-[color:var(--tc-b3123a)]",
                      )}
                    />
                  ) : null}
                  {t.label}
                </button>
              );
            },
          )}
        </div>

        <Panel
          id="notification-list"
          role="tabpanel"
          aria-labelledby="recent-notifications-title"
          className="mt-[20px] flex flex-col px-[18px] pt-[14px] pb-[16px] 2xl:h-[536px]"
        >
          <div className="flex items-center justify-between px-[4px]">
            <Title id="recent-notifications-title">Recent Notifications</Title>
            <button
              type="button"
              onClick={a.markAllRead}
              disabled={a.unread === 0}
              className="inline-flex items-center gap-[6px] rounded-[9px] px-[8px] py-[4px] text-[15px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/50 disabled:text-[color:var(--tc-6a5560)]"
            >
              <Check
                aria-hidden="true"
                strokeWidth={2.2}
                className="size-[17px]"
              />
              Mark all as read
            </button>
          </div>
          {loading ? (
            <div role="status" className="mt-[12px] flex flex-col gap-2">
              <span className="sr-only">Loading notifications</span>
              <Skeleton className="h-[64px]" />
              <Skeleton className="h-[64px]" />
              <Skeleton className="h-[64px]" />
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-[6px] py-[30px] text-center">
              <p className="text-[16px] font-semibold text-[color:var(--tc-2a0d14)]">
                {a.followed === 0
                  ? "No agreements followed yet"
                  : "No notifications here"}
              </p>
              <p className="max-w-[440px] text-[14px] text-[color:var(--tc-3a2a31)]">
                {a.followed === 0 ? (
                  <>
                    Connect a wallet to follow your own agreements, or watch one
                    by its ID on the{" "}
                    <Link
                      to="/app/activity"
                      className="font-semibold text-[color:var(--tc-a3112e)] underline"
                    >
                      Activity
                    </Link>{" "}
                    page.
                  </>
                ) : (
                  "Confirmed transactions and reminders for your agreements appear here. Check the type tabs and the filters."
                )}
              </p>
            </div>
          ) : (
            <ul
              className="mt-[12px] flex min-h-0 flex-1 flex-col gap-[5px] overflow-y-auto"
              data-testid="notification-list"
            >
              {rows.map((n) => (
                <Row
                  key={n.id}
                  n={n}
                  amount={amountOf(n)}
                  now={now}
                  network={network}
                  party={parties.get(n.loanId)}
                />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="flex min-w-0 flex-col gap-[20px]">
        <div
          aria-hidden="true"
          className="relative mt-[24px] hidden h-[250px] 2xl:block"
        >
          <div className="dash-glass absolute inset-x-0 top-[44px] bottom-0 rounded-[22px]" />
          <img
            src={bellArt}
            alt=""
            className="absolute top-0 left-[10%] h-[250px] w-[80%] object-contain"
          />
          {a.unread > 0 ? (
            <span className="figures absolute top-[13%] left-[56%] grid size-[50px] place-items-center rounded-full bg-[radial-gradient(circle_at_35%_30%,var(--tc-e0294c),var(--tc-9c0c28))] text-[26px] font-bold text-white shadow-[0_4px_12px_color-mix(in_oklab,var(--tc-9c0c28)_45%,transparent),inset_0_1px_1px_rgb(255_255_255/0.5)] ring-[3px] ring-white/80">
              {a.unread > 99 ? "99+" : a.unread}
            </span>
          ) : null}
        </div>

        <Panel
          aria-labelledby="filters-title"
          className="px-[22px] pt-[16px] pb-[14px]"
        >
          <Title id="filters-title">
            <Filter
              aria-hidden="true"
              strokeWidth={1.8}
              className="size-[22px] text-[color:var(--tc-b3123a)]"
            />
            Notification Filters
          </Title>
          <ul className="mt-[8px] flex flex-col">
            {GROUPS.map((g) => (
              <SettingRow key={g.id} icon={g.icon} label={g.label}>
                <Switch
                  label={`Show ${g.label.toLowerCase()} notifications`}
                  checked={!hidden.includes(g.id)}
                  onChange={(on) => toggle(g.id, on)}
                  testId={`filter-${g.id}`}
                />
              </SettingRow>
            ))}
          </ul>
        </Panel>

        <Panel
          aria-labelledby="preferences-title"
          className="flex-1 px-[22px] pt-[16px] pb-[16px]"
        >
          <Title id="preferences-title">
            <Settings
              aria-hidden="true"
              strokeWidth={1.8}
              className="size-[22px] text-[color:var(--tc-b3123a)]"
            />
            Notification Preferences
          </Title>
          <ul className="mt-[8px] flex flex-col">
            <SettingRow
              icon={Bell}
              label="In-App Notifications"
              note="Always on while the app is open"
            >
              <Switch label="In-app notifications" checked disabled />
            </SettingRow>
            <SettingRow
              icon={AlarmClock}
              label="Maturity Reminders"
              note="24 hours, 1 hour and at maturity"
            >
              <Switch
                label="Maturity reminders"
                checked={a.reminders}
                onChange={a.setReminders}
                testId="notifications-reminders"
              />
            </SettingRow>
            <SettingRow
              icon={Mail}
              label="Email Notifications"
              note="Not offered"
            >
              <Switch label="Email notifications" checked={false} disabled />
            </SettingRow>
            <SettingRow
              icon={Smartphone}
              label="Push Notifications"
              note="Not offered"
            >
              <Switch label="Push notifications" checked={false} disabled />
            </SettingRow>
          </ul>
          <p className="mt-[8px] text-[12.5px] leading-[17px] text-[color:var(--tc-3a2a31)]">
            Nothing is sent by email or push; in-app delivery is not guaranteed.
          </p>
        </Panel>
      </div>
    </div>
  );
}
