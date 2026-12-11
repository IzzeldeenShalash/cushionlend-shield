import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  CircleCheck,
  CircleDollarSign,
  CircleX,
  ExternalLink,
  Focus,
  Info,
  Layers,
  type LucideIcon,
  MoveRight,
  Search,
  Shield,
  SquareActivity,
  TriangleAlert,
  Wallet,
  Waypoints,
  X,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";
import heroArt from "../../assets/dashboard/xray-hero.webp";
import { Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/preferences";
import { explorerLink, useAnalytics } from "../analytics/model";
import { ago, Panel, percent, StatCard, slotMs } from "../dashboard/parts";
import { useChainNow, useLoanPositions } from "../loans/model";
import { useWallet } from "../wallet/wallet-context";
import { LearnedCheckPanel } from "./learned-check";
import {
  type Analysis,
  analyze,
  type Context,
  type Kind,
  type Party,
  type Signal,
  shortAddress,
  useRawTx,
} from "./model";

const HASH = /^[0-9a-f]{64}$/;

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
    <>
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
    </>
  );
}

const PILL: Record<Kind, string> = {
  Borrow: "bg-[#eee0fb] text-[#55248f]",
  Repay: "bg-[color:var(--tc-fbd6df)] text-[color:var(--tc-a3112e)]",
  Lend: "bg-[#d9e9f9] text-[#22558f]",
  Protect: "bg-[#fde3d0] text-[#9c4612]",
  Default: "bg-[color:var(--tc-f8ccd4)] text-[color:var(--tc-8f0d27)]",
  Refinance: "bg-[#d3f0f0] text-[#0f6b70]",
  Transfer: "bg-[#dfe3fb] text-[#33409c]",
  Withdraw: "bg-[color:var(--tc-ece5e8)] text-[color:var(--tc-4a3a41)]",
  Update: "bg-[color:var(--tc-ece5e8)] text-[color:var(--tc-4a3a41)]",
  Other: "bg-[color:var(--tc-ece5e8)] text-[color:var(--tc-4a3a41)]",
};
const GOOD = "bg-[#d5f2db] text-[#17702f]";
const WARN = "bg-[#fdebc9] text-[#8a5200]";
const BAD = "bg-[color:var(--tc-f8ccd4)] text-[color:var(--tc-8f0d27)]";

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
        "inline-flex h-[24px] items-center justify-center rounded-[9px] px-[13px] text-[14px] leading-none font-medium whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

const statusTone = (s: Analysis["status"]) =>
  s === "Success" ? GOOD : s === "Failed" ? BAD : WARN;
const bandTone = (b: Analysis["band"]) =>
  b === "Low" ? GOOD : b === "Medium" ? WARN : BAD;

/** A small radial mark for the Cardano network. */
function NetworkMark({ className }: { className?: string }) {
  const dots: [number, number, number][] = [];
  for (let ring = 0; ring < 2; ring++)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + (ring ? Math.PI / 6 : 0);
      const r = ring ? 8.6 : 5;
      dots.push([12 + r * Math.cos(a), 12 + r * Math.sin(a), ring ? 1.3 : 1.7]);
    }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      {dots.map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#2a3ea8" />
      ))}
      <circle cx="12" cy="12" r="2.2" fill="none" stroke="#2a3ea8" />
    </svg>
  );
}

const amountText = (a: Analysis) =>
  a.amount === null
    ? "—"
    : a.amount.toLocaleString("en-US", { minimumFractionDigits: 2 });

/** Up or down against the 30 days before, coloured by whether that is good. */
function Change({
  now,
  before,
  good,
  against,
}: {
  now: number;
  before: number;
  good: "up" | "down";
  against?: string;
}) {
  const change = percent(BigInt(now - before), BigInt(before), 1);
  if (change === null)
    return <span>No transactions in the 30 days before</span>;
  const down = change.startsWith("−");
  const fine = down ? good === "down" : good === "up";
  const Icon = down ? ArrowDown : ArrowUp;
  return (
    <span className="inline-flex items-center gap-[6px]">
      <span
        className={cn(
          "inline-flex items-center gap-[3px] text-[15px] font-bold",
          fine ? "text-[#1b6e31]" : "text-[color:var(--tc-c4142f)]",
        )}
      >
        <Icon aria-hidden="true" strokeWidth={2.4} className="size-[15px]" />
        {change}
      </span>
      {against ? `vs. ${against}` : null}
    </span>
  );
}

/* --------------------------------------------------------------- the gauge */

function Gauge({ score, band }: { score: number; band: Analysis["band"] }) {
  // The design's arc: 205 px across, 25 px thick, a little past a half turn.
  const cx = 110;
  const cy = 102;
  const r = 89.5;
  const start = 187;
  const sweep = 194;
  const at = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy - r * Math.sin(a)).toFixed(2)}`;
  };
  const arc = (from: number, to: number) =>
    `M ${at(from)} A ${r} ${r} 0 ${from - to > 180 ? 1 : 0} 1 ${at(to)}`;
  const end = start - (sweep * Math.max(1.5, score)) / 100;
  return (
    <div className="relative h-[130px] w-[220px] shrink-0">
      <svg viewBox="0 0 220 130" aria-hidden="true" className="size-full">
        <defs>
          <linearGradient id="xray-track" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="var(--tc-f39cb2)" />
            <stop offset="0.49" stopColor="var(--tc-f7c4d1)" />
            <stop offset="0.51" stopColor="var(--tc-efdbe1)" />
            <stop offset="1" stopColor="var(--tc-e6dfe2)" />
          </linearGradient>
          <linearGradient id="xray-value" x1="0" x2="0.5" y1="1" y2="0">
            <stop offset="0" stopColor="var(--tc-e0164a)" />
            <stop offset="1" stopColor="var(--tc-9c0a2c)" />
          </linearGradient>
        </defs>
        <path
          d={arc(start, start - sweep)}
          fill="none"
          stroke="url(#xray-track)"
          strokeWidth="25"
          strokeLinecap="round"
        />
        <path
          d={arc(start, end)}
          fill="none"
          stroke="url(#xray-value)"
          strokeWidth="25"
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-x-0 top-[56px] flex flex-col items-center gap-[7px]">
        <p className="figures text-[31px] leading-[34px] font-bold tracking-[-0.01em] text-[color:var(--tc-1e0a10)]">
          {score} /100
        </p>
        <Pill
          className={cn("h-[30px] px-[20px] text-[15.5px]", bandTone(band))}
        >
          {band} Risk
        </Pill>
      </div>
    </div>
  );
}

function SignalIcon({ tone }: { tone: Signal["tone"] }) {
  const Icon =
    tone === "ok"
      ? CircleCheck
      : tone === "bad"
        ? CircleX
        : tone === "warn"
          ? Info
          : Info;
  return (
    <Icon
      aria-hidden="true"
      strokeWidth={2}
      className={cn(
        "size-[21px] shrink-0",
        tone === "ok"
          ? "text-[#1f8a3c]"
          : tone === "bad"
            ? "text-[color:var(--tc-c4142f)]"
            : tone === "warn"
              ? "text-[#e59a12]"
              : "text-[#8a7a81]",
      )}
    />
  );
}

/* ------------------------------------------------------------------- flow */

function Node({ party, empty }: { party: Party | null; empty: string }) {
  const body = (
    <>
      <span className="grid size-[36px] shrink-0 place-items-center rounded-[11px] bg-[color:var(--tc-fbe4ea)]">
        <Wallet
          aria-hidden="true"
          strokeWidth={1.8}
          className="size-[22px] text-[color:var(--tc-8a0f2a)]"
        />
      </span>
      <span className="min-w-0">
        <span className="figures block truncate text-[14.5px] leading-[20px] font-bold tracking-[-0.01em] text-[color:var(--tc-1e0a10)]">
          {party ? shortAddress(party.address) : "—"}
        </span>
        <span className="block truncate text-[14px] leading-[19px] text-[color:var(--tc-2a1218)]">
          ({party?.role ?? empty})
        </span>
        {party && !party.role.includes("vault") ? (
          <span className="sr-only">: credit passport</span>
        ) : null}
      </span>
    </>
  );
  const style =
    "flex h-[62px] min-w-0 flex-1 items-center gap-[10px] rounded-[22px] bg-white/80 px-[12px] shadow-[0_4px_16px_color-mix(in_oklab,var(--tc-a0143c)_10%,transparent)]";
  return party && !party.role.includes("vault") ? (
    <Link
      to={`/app/credit/${party.address}`}
      className={cn(style, "hover:bg-white")}
    >
      {body}
    </Link>
  ) : (
    <div className={style}>{body}</div>
  );
}

/* ------------------------------------------------------------ related rows */

function RelatedRow({
  hash,
  ctx,
  now,
}: {
  hash: string;
  ctx: Context;
  now: number | null;
}) {
  const raw = useRawTx(hash);
  const a = useMemo(
    () => (raw.data ? analyze(hash, raw.data, ctx) : null),
    [raw.data, hash, ctx],
  );
  if (!a)
    return (
      <tr>
        <td colSpan={6} className="py-[5px]">
          <Skeleton className="h-[24px]" />
        </td>
      </tr>
    );
  const at = slotMs(a.slot);
  return (
    <tr data-related={hash} className="h-[33px]">
      <td className="pl-[12px]">
        <Link
          to={`/app/xray?tx=${hash}`}
          className="whitespace-nowrap hover:underline"
        >
          {at !== null && now !== null ? ago(at, now) : "—"}
          <span className="sr-only">
            : analyze transaction {hash.slice(0, 8)}
          </span>
        </Link>
      </td>
      <td className="text-center">
        <Pill className={PILL[a.kind]}>{a.kind}</Pill>
      </td>
      <td>
        <span className="inline-flex items-center gap-[7px] font-medium">
          <CircleDollarSign
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[22px] text-[#2a3ea8]"
          />
          {a.ticker}
        </span>
      </td>
      <td className="figures pr-[18px] text-right font-semibold">
        {amountText(a)}
      </td>
      <td className="text-center">
        <Pill className={bandTone(a.band)}>{a.score} / 100</Pill>
      </td>
      <td className="text-center">
        <Pill className={statusTone(a.status)}>{a.status}</Pill>
      </td>
    </tr>
  );
}

/* -------------------------------------------------------------------- page */

const TABS: { id: string; label: string; icon?: LucideIcon }[] = [
  { id: "xray-inspector", label: "Transaction Inspector" },
  { id: "xray-flow", label: "Flow Analysis", icon: Waypoints },
  { id: "xray-anomaly", label: "Anomaly Detection", icon: TriangleAlert },
  { id: "xray-related", label: "Protocol Activity", icon: Layers },
];

/** Inspect one protocol transaction: its flow, details, checks and risk. */
export default function XRayPage() {
  const [search, setSearch] = useSearchParams();
  const param = (search.get("tx") ?? "").trim().toLowerCase();
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const info = useNetworkInfo().data;
  const analytics = useAnalytics().data;
  const positions = useLoanPositions(address).data;
  const now = useChainNow().data;
  const nowMs = now === undefined ? null : Number(now);

  // The transaction asked for, else the wallet's latest, else the protocol's.
  const own = positions
    ? [...positions.borrowing, ...positions.lending, ...positions.protecting]
        .sort((x, y) =>
          Number(BigInt(y.confirmedSlot) - BigInt(x.confirmedSlot)),
        )
        .at(0)?.lastTx
    : undefined;
  const hash = HASH.test(param)
    ? param
    : param
      ? null
      : (own ?? analytics?.recent[0]?.txHash ?? null);

  const [text, setText] = useState(hash ?? "");
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setText(hash ?? param), [hash, param]);
  const [active, setActive] = useState(TABS[0]?.id);

  const ctx = useMemo<Context>(() => ({ info, analytics }), [info, analytics]);
  const raw = useRawTx(hash);
  const a = useMemo(
    () => (hash && raw.data ? analyze(hash, raw.data, ctx) : null),
    [hash, raw.data, ctx],
  );
  const loading = Boolean(hash) && raw.isPending;
  const windows = analytics?.transactions ?? null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text
      .trim()
      .toLowerCase()
      .replace(/^tx:\s*/, "");
    if (!HASH.test(value)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setSearch({ tx: value });
  };
  const jump = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({
      block: "start",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };
  const shown =
    focused || text.length <= 44
      ? text
      : `${text.slice(0, 20)}...${text.slice(-12)}`;

  const related = useMemo(() => {
    const seen = new Set([hash]);
    const all = (analytics?.recent ?? []).filter((t) => {
      if (seen.has(t.txHash)) return false;
      seen.add(t.txHash);
      return true;
    });
    const same = all.filter((t) => a?.loanId && t.loanId === a.loanId);
    return [...same, ...all.filter((t) => !same.includes(t))]
      .slice(0, 3)
      .map((t) => t.txHash);
  }, [analytics, hash, a?.loanId]);

  const at = a ? slotMs(a.slot) : null;
  const x = a?.xray ?? null;
  const external = hash
    ? explorerLink(info?.network, "transaction", hash)
    : null;
  const empty = !hash
    ? param
      ? "Enter a 64-character transaction hash."
      : "Enter a transaction hash to analyze it."
    : null;

  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[22px] 2xl:grid-cols-[1018fr_340fr]">
        <div className="min-w-0">
          <header className="pt-[16px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              Transaction X-Ray
              <SquareActivity
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[32px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
              Inspect, trace, and analyze on-chain transactions with deep
              context, risk signals, and protocol insights.
            </p>
          </header>
          <div className="stat-grid mt-[14px] grid gap-[20px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[314fr_224fr_209fr_208fr]">
            <StatCard
              icon={Layers}
              label="Total Transactions (30D)"
              variant="activity"
              className="pt-[12px] 2xl:h-[128px]"
              compact
              wide
              unit={null}
              loading={!analytics}
              value={
                windows ? windows.current.total.toLocaleString("en-US") : null
              }
              sub={
                windows ? (
                  <Change
                    now={windows.current.total}
                    before={windows.previous.total}
                    good="up"
                    against="last 30 days"
                  />
                ) : (
                  "The index has no transactions yet"
                )
              }
            />
            <StatCard
              icon={Shield}
              label="Flagged Transactions"
              variant="activity"
              className="pt-[12px] 2xl:h-[128px]"
              compact
              unit={null}
              loading={!analytics}
              value={
                windows ? windows.current.flagged.toLocaleString("en-US") : null
              }
              sub={
                windows ? (
                  <Change
                    now={windows.current.flagged}
                    before={windows.previous.flagged}
                    good="down"
                  />
                ) : (
                  ""
                )
              }
            />
            <StatCard
              icon={Focus}
              label="High-Risk"
              variant="activity"
              className="pt-[12px] 2xl:h-[128px]"
              compact
              unit={null}
              loading={!analytics}
              value={
                windows
                  ? windows.current.highRisk.toLocaleString("en-US")
                  : null
              }
              sub={
                windows ? (
                  <Change
                    now={windows.current.highRisk}
                    before={windows.previous.highRisk}
                    good="down"
                  />
                ) : (
                  ""
                )
              }
            />
            <StatCard
              icon={CircleCheck}
              label="Verified"
              variant="activity"
              className="pt-[12px] 2xl:h-[128px]"
              compact
              unit={null}
              loading={!analytics}
              value={
                windows
                  ? windows.current.verified.toLocaleString("en-US")
                  : null
              }
              sub={
                windows ? (
                  <Change
                    now={windows.current.verified}
                    before={windows.previous.verified}
                    good="up"
                  />
                ) : (
                  ""
                )
              }
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute top-[-6px] -right-[6px] h-[274px] w-[350px] max-w-none object-contain"
          />
        </div>
      </div>

      <nav
        aria-label="X-Ray sections"
        className="mt-[15px] flex max-w-full flex-wrap gap-[10px] pb-[2px] 2xl:flex-nowrap 2xl:gap-[14px]"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={active === t.id ? "true" : undefined}
            onClick={() => jump(t.id)}
            className={cn(
              "relative flex h-[38px] shrink-0 items-center gap-[10px] rounded-[16px] px-[19px] text-[15px] whitespace-nowrap shadow-[0_3px_12px_color-mix(in_oklab,var(--tc-a0143c)_8%,transparent)]",
              active === t.id
                ? "dash-accent px-[34px] font-medium text-white"
                : "dash-glass font-medium text-[color:var(--tc-1e0a10)] hover:bg-white/80",
            )}
          >
            {t.icon && active !== t.id ? (
              <t.icon
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[22px] text-[color:var(--tc-c4142f)]"
              />
            ) : null}
            {t.label}
          </button>
        ))}
        {a?.sender ? (
          <Link
            to={`/app/credit/${a.sender.address}`}
            className="dash-glass relative flex h-[38px] shrink-0 items-center gap-[10px] rounded-[16px] px-[19px] text-[15px] font-medium whitespace-nowrap text-[color:var(--tc-1e0a10)] shadow-[0_3px_12px_color-mix(in_oklab,var(--tc-a0143c)_8%,transparent)] hover:bg-white/80"
          >
            <Waypoints
              aria-hidden="true"
              strokeWidth={1.9}
              className="size-[22px] text-[color:var(--tc-c4142f)]"
            />
            Address Trace
          </Link>
        ) : (
          <span className="dash-glass relative flex h-[38px] shrink-0 items-center gap-[10px] rounded-[16px] px-[19px] text-[15px] font-medium whitespace-nowrap text-[color:var(--tc-1e0a10)]/50">
            <Waypoints
              aria-hidden="true"
              strokeWidth={1.9}
              className="size-[22px] text-[color:var(--tc-c4142f)]/50"
            />
            Address Trace
          </span>
        )}
      </nav>

      {/* ------------------------------------------------ inspector and risk */}
      <div className="mt-[8px] grid gap-[19px] 2xl:grid-cols-[833fr_524fr]">
        <Panel
          id="xray-inspector"
          aria-labelledby="inspector-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[12px] 2xl:h-[197px]"
        >
          <Head
            id="inspector-title"
            sub="Analyze a specific transaction with full context and risk assessment."
          >
            Transaction Inspector
          </Head>
          <form
            aria-label="Analyze a transaction"
            onSubmit={submit}
            className="mt-[10px] flex flex-wrap gap-[14px]"
          >
            <div className="flex h-[38px] min-w-0 flex-1 basis-[420px] items-center gap-[10px] rounded-[14px] border border-white bg-white/80 pr-[8px] pl-[12px] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)] focus-within:outline-2 focus-within:outline-[color:var(--tc-a3112e)]">
              <Search
                aria-hidden="true"
                strokeWidth={2}
                className="size-[20px] shrink-0 text-[color:var(--tc-c4142f)]"
              />
              <span
                aria-hidden="true"
                className="text-[15px] text-[color:var(--tc-1e0a10)]"
              >
                tx:
              </span>
              <input
                name="tx"
                aria-label="Transaction hash"
                value={shown}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onChange={(e) => {
                  setText(e.target.value);
                  setInvalid(false);
                }}
                spellCheck={false}
                autoComplete="off"
                className="figures h-full min-w-0 flex-1 bg-transparent text-[15px] text-[color:var(--tc-1e0a10)] outline-none"
              />
              {text ? (
                <button
                  type="button"
                  aria-label="Clear the transaction hash"
                  onClick={() => {
                    setText("");
                    setInvalid(false);
                  }}
                  className="grid size-[26px] place-items-center rounded-full hover:bg-[color:var(--tc-fbe4ea)]"
                >
                  <X
                    aria-hidden="true"
                    strokeWidth={2.4}
                    className="size-[17px] text-[color:var(--tc-1e0a10)]"
                  />
                </button>
              ) : null}
            </div>
            <button
              type="submit"
              className="dash-accent h-[38px] w-[172px] shrink-0 rounded-[19px] text-[16px] font-medium text-white"
            >
              Analyze
            </button>
          </form>
          {invalid ? (
            <p
              role="alert"
              className="mt-[6px] text-[13px] text-[color:var(--tc-c4142f)]"
            >
              Enter a 64-character transaction hash.
            </p>
          ) : null}
          <div
            data-testid="xray-result"
            data-tx={hash ?? ""}
            className="mt-[14px] flex min-h-[63px] flex-wrap items-center gap-y-[8px] rounded-[16px] bg-white/70 px-[8px] py-[6px] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)]"
          >
            {empty ? (
              <p className="px-[8px] text-[14px] text-[color:var(--tc-3a2a31)]">
                {empty}
              </p>
            ) : loading ? (
              <Skeleton className="h-[44px] w-full" />
            ) : !a?.confirmed && !a?.events ? (
              <p
                role="status"
                className="px-[8px] text-[14px] text-[color:var(--tc-3a2a31)]"
              >
                This transaction is not confirmed on Cardano (Preprod) or the
                provider could not say.
              </p>
            ) : a ? (
              <>
                <div className="flex min-w-[240px] flex-1 items-center gap-[12px] border-r border-[color:var(--tc-ecdde2)] pr-[10px] pl-[2px]">
                  <span className="grid size-[44px] shrink-0 place-items-center rounded-full bg-[#dff3e3]">
                    <CircleCheck
                      aria-hidden="true"
                      strokeWidth={2}
                      className="size-[26px] text-[#1f8a3c]"
                    />
                  </span>
                  <span>
                    <span className="block text-[16.5px] leading-[22px] font-bold text-[color:var(--tc-1e0a10)]">
                      Transaction Analyzed
                    </span>
                    <span className="block text-[14px] leading-[20px] text-[color:var(--tc-2a1218)]">
                      {a.confirmed ? "Confirmed" : "Not confirmed"}
                      {at !== null && nowMs !== null
                        ? ` · ${ago(at, nowMs)}`
                        : ""}
                    </span>
                  </span>
                </div>
                {(
                  [
                    [
                      "Type",
                      <Pill key="t" className={PILL[a.kind]}>
                        {a.kind}
                      </Pill>,
                    ],
                    [
                      "Amount",
                      <span key="a" className="figures font-bold">
                        {amountText(a)}
                        {a.amount !== null ? ` ${a.ticker}` : ""}
                      </span>,
                    ],
                    [
                      "Network",
                      <span
                        key="n"
                        className="inline-flex items-center gap-[6px]"
                      >
                        <NetworkMark className="size-[24px]" />
                        Cardano
                      </span>,
                    ],
                    [
                      "Status",
                      <Pill key="s" className={statusTone(a.status)}>
                        {a.status}
                      </Pill>,
                    ],
                  ] as const
                ).map(([label, value], i) => (
                  <div
                    key={label}
                    data-field={label}
                    className={cn(
                      "flex min-w-[110px] flex-col items-center gap-[4px] px-[12px] text-[15px] text-[color:var(--tc-1e0a10)]",
                      i < 3 && "border-r border-[color:var(--tc-ecdde2)]",
                      i === 1 && "min-w-[150px]",
                    )}
                  >
                    <span className="text-[14px] text-[color:var(--tc-2a1218)]">
                      {label}
                    </span>
                    {value}
                  </div>
                ))}
              </>
            ) : null}
          </div>
        </Panel>

        <Panel
          aria-labelledby="risk-title"
          data-testid="xray-risk"
          data-score={a?.score ?? ""}
          className="px-[18px] pt-[13px] pb-[12px] 2xl:h-[197px]"
        >
          {a ? (
            <div className="grid gap-x-[22px] gap-y-[10px] sm:grid-cols-[minmax(0,1fr)_248px]">
              <div>
                <Head id="risk-title">Risk Score</Head>
                <div className="mt-[9px]">
                  <Gauge score={a.score} band={a.band} />
                </div>
              </div>
              <ul className="flex flex-col justify-center rounded-[16px] bg-white/70 px-[14px] py-[6px] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)] sm:mt-[28px] sm:h-[144px]">
                {a.checks.map((c) => (
                  <li
                    key={c.label}
                    title={c.detail}
                    className="flex h-[34px] items-center gap-[10px] text-[14px] whitespace-nowrap text-[color:var(--tc-1e0a10)]"
                  >
                    <SignalIcon tone={c.tone} />
                    {c.label}
                    <span className="sr-only">: {c.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <Head id="risk-title">Risk Score</Head>
              <p className="mt-[8px] text-[14px] text-[color:var(--tc-3a2a31)]">
                {loading
                  ? "Scoring…"
                  : (empty ?? "No score without a transaction.")}
              </p>
            </>
          )}
        </Panel>
      </div>

      {/* ------------------------------------------------- flow and details */}
      <div className="mt-[13px] grid gap-[19px] 2xl:grid-cols-[727fr_630fr]">
        <Panel
          id="xray-flow"
          aria-labelledby="flow-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[14px] 2xl:h-[144px]"
        >
          <Head
            id="flow-title"
            sub="Visualize the movement of assets for this transaction."
          >
            Transaction Flow
          </Head>
          {a?.xray ? (
            <ol className="mt-[10px] flex flex-col items-stretch gap-[6px] sm:flex-row sm:items-center sm:gap-[12px]">
              <li className="flex min-w-0 flex-1">
                <Node party={a.sender} empty="Signer" />
              </li>
              <li aria-hidden="true" className="hidden sm:block">
                <MoveRight
                  strokeWidth={1.7}
                  className="size-[44px] text-[color:var(--tc-c4142f)]"
                />
              </li>
              <li className="flex min-w-0 flex-1">
                <div className="flex h-[62px] min-w-0 flex-1 items-center gap-[12px] rounded-[22px] border border-[color:var(--tc-f5a8bb)] bg-[linear-gradient(180deg,var(--tc-ffe7ed),var(--tc-ffd3de))] px-[16px] shadow-[0_0_20px_color-mix(in_oklab,var(--tc-f03c6e)_35%,transparent)]">
                  <Layers
                    aria-hidden="true"
                    strokeWidth={1.9}
                    className="size-[30px] shrink-0 text-[color:var(--tc-b3123a)]"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] leading-[20px] font-bold text-[color:var(--tc-1e0a10)]">
                      CushionLend
                    </span>
                    <span className="block truncate text-[14px] leading-[19px] text-[color:var(--tc-2a1218)]">
                      Smart Contract
                    </span>
                  </span>
                </div>
              </li>
              <li aria-hidden="true" className="hidden sm:block">
                <MoveRight
                  strokeWidth={1.7}
                  className="size-[44px] text-[color:var(--tc-c4142f)]"
                />
              </li>
              <li className="flex min-w-0 flex-1">
                <Node party={a.receiver} empty="Recipient" />
              </li>
            </ol>
          ) : (
            <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
              {loading
                ? "Tracing…"
                : (empty ??
                  "The provider served no body for this transaction.")}
            </p>
          )}
        </Panel>

        <Panel
          aria-labelledby="details-title"
          data-testid="xray-details"
          className="px-[18px] pt-[13px] pb-[12px] 2xl:h-[144px]"
        >
          <Head id="details-title">Transaction Details</Head>
          <div className="mt-[1px] grid gap-x-[18px] text-[14.5px] text-[color:var(--tc-1e0a10)] sm:grid-cols-[1fr_auto_196px]">
            <dl className="grid grid-cols-[152px_1fr] gap-y-[2px] pl-[10px]">
              <dt>Block</dt>
              <dd className="figures font-semibold">
                {a?.blockHeight != null ? (
                  external ? (
                    <a
                      href={external}
                      target="_blank"
                      rel="noreferrer"
                      data-external="transaction"
                      className="inline-flex items-center gap-[7px] text-[#1d3f9a] hover:underline"
                    >
                      {a.blockHeight.toLocaleString("en-US")}
                      <ExternalLink
                        aria-hidden="true"
                        strokeWidth={2}
                        className="size-[16px]"
                      />
                      <span className="sr-only"> on Cardanoscan (Preprod)</span>
                    </a>
                  ) : (
                    a.blockHeight.toLocaleString("en-US")
                  )
                ) : (
                  "—"
                )}
              </dd>
              <dt>Fee</dt>
              <dd className="figures font-semibold">
                {x ? `${(Number(x.fee) / 1e6).toFixed(2)} ADA` : "—"}
              </dd>
              <dt>Timestamp</dt>
              <dd className="figures font-semibold whitespace-nowrap">
                {at !== null
                  ? `${new Intl.DateTimeFormat("en-US", {
                      timeZone: "UTC",
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                      hourCycle: "h23",
                    }).format(at)}`
                  : "—"}
                {at !== null ? <span className="sr-only"> UTC</span> : null}
              </dd>
              <dt>Confirmations</dt>
              <dd>
                {a?.confirmations != null ? (
                  <Pill className={cn(GOOD, "h-[22px] px-[14px]")}>
                    {a.confirmations.toLocaleString("en-US")}
                  </Pill>
                ) : (
                  "—"
                )}
              </dd>
            </dl>
            <span
              aria-hidden="true"
              className="hidden w-px bg-[color:var(--tc-ecdde2)] sm:block"
            />
            <dl className="grid grid-cols-[1fr_auto] gap-y-[2px] pr-[12px]">
              <dt>Inputs</dt>
              <dd className="figures text-right font-semibold">
                {x ? x.inputs.length : "—"}
              </dd>
              <dt>Outputs</dt>
              <dd className="figures text-right font-semibold">
                {x ? x.outputs.length : "—"}
              </dd>
              <dt>Collateral</dt>
              <dd className="figures text-right font-semibold">
                {x ? x.collateral.length || "—" : "—"}
              </dd>
              <dt>Size</dt>
              <dd className="figures text-right font-semibold">
                {a?.size ? `${(a.size / 1024).toFixed(2)} KB` : "—"}
              </dd>
            </dl>
          </div>
        </Panel>
      </div>

      {/* ---------------------------------------------- related and signals */}
      <div className="mt-[14px] grid gap-[20px] 2xl:grid-cols-[754fr_602fr]">
        <Panel
          id="xray-related"
          aria-labelledby="related-title"
          className="scroll-mt-[20px] px-[17px] pt-[13px] pb-[10px] 2xl:h-[198px]"
        >
          <div className="flex items-start justify-between gap-[12px]">
            <div>
              <Head
                id="related-title"
                sub="Other transactions and positions linked to this address or asset."
              >
                Related Activity
              </Head>
            </div>
            <Link
              to="/app/activity"
              aria-label="View all activity"
              className="mt-[2px] inline-flex shrink-0 items-center gap-[6px] rounded-[10px] bg-white/80 px-[12px] py-[3px] text-[15px] font-semibold text-[color:var(--tc-c4142f)] shadow-[0_2px_8px_color-mix(in_oklab,var(--tc-a0143c)_10%,transparent)] hover:bg-[color:var(--tc-a3112e)] hover:text-white"
            >
              View All
              <ArrowRight
                aria-hidden="true"
                strokeWidth={2.2}
                className="size-[16px]"
              />
            </Link>
          </div>
          {related.length ? (
            <div className="mt-[8px] overflow-x-auto">
              <table className="w-full min-w-[620px] text-[15px] text-[color:var(--tc-1e0a10)]">
                <thead>
                  <tr className="h-[26px] text-left text-[14.5px] font-medium">
                    <th className="pl-[12px] font-medium">Time</th>
                    <th className="text-center font-medium">Type</th>
                    <th className="font-medium">Asset</th>
                    <th className="pr-[18px] text-right font-medium">Amount</th>
                    <th className="text-center font-medium">Risk</th>
                    <th className="text-center font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {related.map((h) => (
                    <RelatedRow key={h} hash={h} ctx={ctx} now={nowMs} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
              {analytics
                ? "No other protocol transaction is indexed yet."
                : "Loading the protocol's latest transactions…"}
            </p>
          )}
        </Panel>

        <Panel
          id="xray-anomaly"
          aria-labelledby="anomaly-title"
          className="scroll-mt-[20px] px-[18px] pt-[13px] pb-[12px] 2xl:h-[198px]"
        >
          <Head
            id="anomaly-title"
            sub="Rule-based checks for unusual or risky behavior."
          >
            Anomaly Signals
          </Head>
          {a ? (
            <ul
              data-testid="xray-signals"
              className="mt-[10px] rounded-[16px] bg-white/70 px-[12px] py-[3px] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)]"
            >
              {a.signals.map((s, i) => (
                <li
                  key={s.label}
                  data-signal={s.tone}
                  className={cn(
                    i > 0 && "border-t border-[color:var(--tc-f0e4e8)]",
                  )}
                >
                  <details className="group">
                    <summary className="flex h-[30px] cursor-pointer list-none items-center gap-[12px] text-[15px] text-[color:var(--tc-1e0a10)] [&::-webkit-details-marker]:hidden">
                      <SignalIcon tone={s.tone} />
                      <span className="flex-1 truncate">{s.label}</span>
                      <ChevronRight
                        aria-hidden="true"
                        strokeWidth={2.2}
                        className="size-[18px] shrink-0 transition group-open:rotate-90"
                      />
                    </summary>
                    <p className="pb-[6px] pl-[33px] text-[13.5px] text-[color:var(--tc-3a2a31)]">
                      {s.detail}
                    </p>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
              {loading
                ? "Checking…"
                : (empty ?? "No signals without a transaction.")}
            </p>
          )}
        </Panel>
      </div>

      {/* ------------------------------ learned check (apart from the score) */}
      <div className="mt-[14px]">
        <LearnedCheckPanel hash={hash} empty={empty} />
      </div>
    </div>
  );
}
