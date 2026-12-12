import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  CalendarDays,
  ChartColumn,
  ChevronDown,
  FileText,
  Info,
  Layers,
  LayoutGrid,
  type LucideIcon,
  Search,
  Shield,
  Tag,
  Users,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import heroArt from "../../assets/dashboard/secondary-hero.webp";
import { RetryPanel } from "../../components/status";
import { Term } from "../../components/term";
import { Skeleton } from "../../components/ui/primitives";
import { apiGet } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { chainKeys } from "../../query-keys";
import { useAnalytics } from "../analytics/model";
import {
  ago,
  DAY,
  isNative,
  Panel,
  percent,
  ref,
  StatCard,
  slotMs,
  smooth,
  sum,
  Title,
  Trend,
  tokens,
  ViewAll,
} from "../dashboard/parts";
import { AddressLabel } from "../labels/address-label";
import {
  type LoanDetail,
  type LoanView,
  short,
  useChainNow,
  useLoanPositions,
} from "../loans/model";
import { ownerOf, units, when } from "../market/model";
import { WINDOW_MS } from "../repayment/model";
import { useWallet } from "../wallet/wallet-context";
import {
  type Listing,
  publishListing,
  useListings,
  withdrawListing,
} from "./model";
import {
  bpsText,
  compareAnnualized,
  compareReturn,
  type PositionYield,
  positionYield,
  signedText,
} from "./yield";

const LIFETIMES = [
  { label: "1 hour", ms: 3_600_000n },
  { label: "1 day", ms: 86_400_000n },
  { label: "7 days", ms: 7n * 86_400_000n },
];

const VALIDITY: Record<Listing["validity"], string> = {
  valid: "Valid",
  stale: "Stale: the agreement changed since listing",
  closed: "Closed: the agreement ended",
  expired: "Expired",
  withdrawn: "Withdrawn",
  filled: "Filled",
};

const PILL: Record<Listing["validity"], string> = {
  valid: "bg-[#dcf1e0] text-[#1b6e31]",
  stale: "bg-[#fde8c8] text-[#7a4005]",
  closed: "bg-white/70 text-[color:var(--tc-1e0a10)]",
  expired: "bg-white/70 text-[color:var(--tc-1e0a10)]",
  withdrawn: "bg-white/70 text-[color:var(--tc-1e0a10)]",
  filled: "bg-[color:var(--tc-f9dfe7)] text-[color:var(--tc-a3112e)]",
};

/** The listings table's columns from medium widths up. */
const LISTING_COLUMNS =
  "md:grid-cols-[112px_1.25fr_0.8fr_0.85fr_1.15fr_0.95fr_0.8fr_74px]";

const INPUT =
  "dash-tile figures relative h-[40px] min-w-0 rounded-[11px] px-[12px] text-[15px] font-semibold text-[color:var(--tc-1e0a10)] outline-none";
const SOFT =
  "dash-tile relative inline-flex h-[36px] items-center justify-center gap-[8px] rounded-[11px] px-[14px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] disabled:opacity-60";

function positionLabel(l: { role: string; index: number | null }) {
  return l.role === "lender" ? "Lender position" : `Protector slot ${l.index}`;
}

/** The design's position code: #L- for a lender position, #P- for a slot. */
const code = (l: { role: string; loanId: string }) =>
  ref(l.role === "lender" ? "Lend" : "Protect", l.loanId);

const SALE_TAGS: Record<string, "lender" | "protector"> = {
  AssignLenderTag: "lender",
  AssignProtectorTag: "protector",
};

function errorText(error: unknown) {
  const e = error as { code?: string; message?: string };
  return {
    code: typeof e.code === "string" ? e.code : "FAILED",
    message: (e.message ?? "The request failed.").slice(0, 200),
  };
}

type Row = {
  loan: LoanView;
  role: "lender" | "protector";
  index: number | null;
};

/** The wallet's listings and listable positions, with list and withdraw. */
function useSell(address: string | null) {
  const { state: wallet } = useWallet();
  const positions = useLoanPositions(address);
  const mine = useListings({
    seller: address ?? undefined,
    includeStale: true,
  });
  const now = useChainNow();
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    code: string;
    message: string;
  } | null>(null);
  const me =
    wallet.status === "connected"
      ? (() => {
          try {
            return ownerOf(wallet.snapshot);
          } catch {
            return null;
          }
        })()
      : null;
  const refresh = () =>
    scope &&
    void queryClient.invalidateQueries({ queryKey: chainKeys.all(scope) });

  const rows: Row[] = [];
  if (address) {
    for (const loan of positions.data?.lending ?? [])
      rows.push({ loan, role: "lender", index: null });
    for (const loan of positions.data?.protecting ?? [])
      loan.protectors.forEach((p, i) => {
        if (p.protector === me)
          rows.push({ loan, role: "protector", index: i });
      });
  }

  const list = async (row: Row, price: bigint, lifetimeMs: bigint) => {
    if (wallet.status !== "connected") return;
    setBusy(`${row.loan.loanId}-${row.index ?? "l"}`);
    setNotice(null);
    try {
      if (now.data === undefined) throw new Error("Waiting for ledger time.");
      const listing = await publishListing(wallet.api, wallet.snapshot, {
        loan: row.loan,
        role: row.role,
        index: row.index,
        price,
        lifetimeMs,
        nowMs: now.data,
      });
      setNotice({
        kind: "ok",
        code: "LISTED",
        message: `Listed ${positionLabel(listing)} for ${units(listing.price)}. No funds moved.`,
      });
      refresh();
    } catch (error) {
      setNotice({ kind: "error", ...errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const withdraw = async (listingId: string) => {
    if (wallet.status !== "connected") return;
    setBusy(listingId);
    setNotice(null);
    try {
      await withdrawListing(wallet.api, wallet.snapshot, listingId);
      setNotice({
        kind: "ok",
        code: "WITHDRAWN",
        message: "Listing withdrawn. Nothing on chain changed.",
      });
      refresh();
    } catch (error) {
      setNotice({ kind: "error", ...errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  return {
    rows,
    mine: address ? (mine.data?.items ?? []) : [],
    loading: Boolean(address) && positions.isPending,
    now: now.data ?? null,
    busy,
    notice,
    list,
    withdraw,
  };
}

/** Each listed agreement as indexed, shared with the loan page's cache. */
function useAgreements(ids: string[]) {
  const scope = useChainScope();
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: scope ? chainKeys.loan(scope, id) : ["chain", "pending", id],
      enabled: Boolean(scope),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiGet<LoanDetail>(`/api/v1/loans/${encodeURIComponent(id)}`, signal),
      staleTime: 15_000,
    })),
  });
  const map = new Map<string, LoanView>();
  results.forEach((r, n) => {
    const id = ids[n];
    if (id && r.data) map.set(id, r.data.loan);
  });
  return map;
}

/** The listing read like a bond, against the agreement it sells. */
function termsOf(
  l: Listing,
  loan: LoanView | undefined,
  now: number,
): PositionYield | null {
  return loan ? positionYield(l, loan, BigInt(Math.floor(now))) : null;
}

const daysText = (t: PositionYield) =>
  t.matured ? "Matured" : `${t.daysLeft} ${t.daysLeft === 1n ? "day" : "days"}`;

/* ----------------------------------------------------------------- panels */

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-white/60 py-[7px] text-[14px] last:border-0">
      <dt className="text-[color:var(--tc-2a1218)]">{label}</dt>
      <dd className="figures text-right font-semibold text-[color:var(--tc-1e0a10)]">
        {children}
      </dd>
    </div>
  );
}

function Overview({
  listing,
  terms,
  previous,
  borrower,
}: {
  listing: Listing | null;
  terms: PositionYield | null;
  previous: Listing | null;
  borrower: string | null;
}) {
  const change =
    listing && previous
      ? percent(
          BigInt(listing.price) - BigInt(previous.price),
          BigInt(previous.price),
          1,
        )
      : null;
  return (
    <Panel
      aria-labelledby="overview-title"
      className="px-[16px] pt-[14px] pb-[10px]"
    >
      <div className="flex items-center justify-between gap-2">
        <Title id="overview-title">Position Overview</Title>
        {listing ? (
          <span className="figures rounded-[8px] bg-[color:var(--tc-f9dfe7)] px-[8px] py-[1px] text-[13px] font-semibold text-[color:var(--tc-a3112e)]">
            {code(listing)}
          </span>
        ) : null}
      </div>
      {!listing ? (
        <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Pick a listing to see what it holds.
        </p>
      ) : (
        <>
          <p className="text-[13.5px] text-[color:var(--tc-2a1218)]">
            {positionLabel(listing)} ·{" "}
            {isNative(listing.asset) ? "tUSDM" : "CIP-113 asset"}
          </p>
          <dl className="mt-[4px]">
            <Fact label="Current Price">
              <span className="text-[16px]">{units(listing.price)}</span>
              {change ? (
                <span
                  className={cn(
                    "ml-[6px] rounded-[7px] px-[6px] text-[12.5px]",
                    change.startsWith("−")
                      ? "bg-[color:var(--tc-fbe0e5)] text-[color:var(--tc-9c0c28)]"
                      : "bg-[#dcf1e0] text-[#1b6e31]",
                  )}
                  title="Against this position's previous listing"
                >
                  {change}
                </span>
              ) : null}
            </Fact>
            <Fact
              label={
                listing.role === "lender" ? "Remaining Debt" : "Reserve Held"
              }
            >
              {terms ? units(terms.payoff.toString()) : "—"}
            </Fact>
            <Fact label="Annualized if repaid">
              <span className="rounded-[7px] bg-[color:var(--tc-f9dfe7)] px-[7px] text-[color:var(--tc-a3112e)]">
                {bpsText(terms?.annualBps ?? null)}
              </span>
            </Fact>
            <Fact label="Time Remaining">{terms ? daysText(terms) : "—"}</Fact>
            <Fact label="Seller">
              <AddressLabel subject={listing.seller} who="seller" />
            </Fact>
            {borrower ? (
              <Fact label="Borrower">
                <AddressLabel subject={borrower} who="borrower" />
              </Fact>
            ) : null}
            <Fact label="Status">
              <span
                className={cn(
                  "rounded-[7px] px-[8px] text-[13px]",
                  PILL[listing.validity],
                )}
              >
                {listing.validity === "valid"
                  ? "Tradable"
                  : (VALIDITY[listing.validity].split(":")[0] ?? "")}
              </span>
            </Fact>
          </dl>
        </>
      )}
    </Panel>
  );
}

/** Lovelace as ADA, whole when exact, from integers. */
function adaText(lovelace: bigint): string {
  const whole = (lovelace / 1_000_000n).toLocaleString("en-US");
  const frac = lovelace % 1_000_000n;
  return frac === 0n
    ? `${whole} ADA`
    : `${whole}.${frac.toString().padStart(6, "0")} ADA`;
}

/** The selected listing's two outcomes for a buyer: repaid, or default. */
function Scenarios({
  listing,
  terms,
}: {
  listing: Listing | null;
  terms: PositionYield | null;
}) {
  const lender = listing?.role === "lender";
  return (
    <Panel
      aria-labelledby="scenarios-title"
      data-testid="payoff-scenarios"
      className="px-[18px] pt-[14px] pb-[14px]"
    >
      <Title id="scenarios-title">
        <ChartColumn
          aria-hidden="true"
          strokeWidth={2}
          className="size-[21px] text-[color:var(--tc-c4142f)]"
        />
        Payoff Scenarios
      </Title>
      {!listing ? (
        <p className="mt-[8px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Pick a listing to see what it pays.
        </p>
      ) : !terms ? (
        <p className="mt-[8px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Loading the agreement this listing sells…
        </p>
      ) : (
        <>
          <p className="text-[13px] text-[color:var(--tc-2a1218)]">
            {code(listing)} · {positionLabel(listing)} · asking{" "}
            {units(listing.price)}
          </p>
          <h3 className="mt-[10px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
            If the loan is repaid by maturity
          </h3>
          {terms.matured ? (
            <p
              data-testid="matured-note"
              className="mt-[4px] rounded-[10px] bg-[#fde8c8] px-[10px] py-[6px] text-[13px] text-[#7a4005]"
            >
              Past maturity: the loan can no longer be repaid, so only the
              default outcome below applies.
            </p>
          ) : null}
          <dl data-testid="if-repaid">
            <Fact label={lender ? "Remaining debt paid" : "Reserve returned"}>
              {units(terms.payoff.toString())}
            </Fact>
            <Fact label="Return">
              <span
                className={cn(
                  terms.gain < 0n && "text-[color:var(--tc-9c0c28)]",
                )}
              >
                {signedText(terms.gain)} tUSDM ({bpsText(terms.gainBps)})
              </span>
            </Fact>
            <Fact label="Days to maturity">{daysText(terms)}</Fact>
            <Fact label="Annualized (simple, 365 days)">
              {bpsText(terms.annualBps)}
            </Fact>
          </dl>
          <p className="text-[12.5px] text-[color:var(--tc-3a2a31)]">
            If repaid, not guaranteed.
            {terms.gain < 0n
              ? " The asking price is above the payoff: a buyer loses money even if the loan is repaid."
              : ""}
          </p>
          <h3 className="mt-[10px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
            If the borrower defaults (worst case)
          </h3>
          <dl data-testid="if-default">
            {lender ? (
              <>
                <Fact label="Collateral received">
                  {adaText(terms.atDefault.lovelace)}
                </Fact>
                <Fact label="Reserves received">
                  {units(terms.atDefault.tokens.toString())}
                </Fact>
                <Fact label="tUSDM against the price">
                  <span
                    className={cn(
                      terms.atDefault.tokenGain < 0n &&
                        "text-[color:var(--tc-9c0c28)]",
                    )}
                  >
                    {signedText(terms.atDefault.tokenGain)} tUSDM
                  </span>
                </Fact>
              </>
            ) : (
              <>
                <Fact label="Reserve lost to the lender">
                  {units(terms.reserveAtRisk.toString())}
                </Fact>
                <Fact label="Received">Nothing</Fact>
                <Fact label="Result against the price">
                  <span className="text-[color:var(--tc-9c0c28)]">
                    {signedText(terms.atDefault.tokenGain)} tUSDM
                  </span>
                </Fact>
              </>
            )}
          </dl>
          <p className="text-[12.5px] text-[color:var(--tc-3a2a31)]">
            {lender
              ? "Collateral is a fixed quantity of ADA: its value against the debt depends on the ADA price at the time."
              : "The premium was paid to the original protector when the loan opened and stays there; a buyer does not receive it."}
          </p>
        </>
      )}
    </Panel>
  );
}

const RANGES = [
  { id: "1d", label: "1D", ms: DAY },
  { id: "7d", label: "7D", ms: 7 * DAY },
  { id: "30d", label: "30D", ms: 30 * DAY },
  { id: "90d", label: "90D", ms: 90 * DAY },
  { id: "all", label: "All", ms: Number.POSITIVE_INFINITY },
] as const;

/** Asking prices over time: every listing of the selected kind, by date. */
function PriceChart({
  history,
  selected,
  now,
}: {
  history: Listing[];
  selected: Listing | null;
  now: number;
}) {
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30d");
  const span = RANGES.find((r) => r.id === range)?.ms ?? 30 * DAY;
  const points = history
    .filter((l) => !selected || l.role === selected.role)
    .map((l) => ({ t: Date.parse(l.createdAt), p: Number(l.price), l }))
    .filter((x) => Number.isFinite(x.t) && now - x.t <= span)
    .sort((a, b) => a.t - b.t);
  const W = 400;
  const H = 150;
  const PAD = { l: 46, r: 14, t: 14, b: 24 };
  const ps = points.map((x) => x.p);
  const lo = Math.min(...ps);
  const hi = Math.max(...ps);
  const pad = hi === lo ? Math.max(1, hi * 0.1) : (hi - lo) * 0.15;
  const y0 = Math.max(0, lo - pad);
  const y1 = hi + pad;
  const t0 = points[0]?.t ?? now;
  const t1 = Math.max(now, t0 + 1);
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (p: number) =>
    PAD.t + (1 - (p - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const xy: [number, number][] = points.map((q) => [x(q.t), y(q.p)]);
  if (xy.length === 1) xy.push([x(t1), xy[0]?.[1] ?? 0]);
  const line = xy.length > 1 ? smooth(xy) : "";
  const last = xy.at(-1);
  const ticks = [y1, (y0 + y1) / 2, y0];
  const dates = [t0, (t0 + t1) / 2, t1];
  const fmt = (t: number) =>
    new Date(t).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  const label = selected ? tokens(BigInt(selected.price)) : null;
  return (
    <Panel
      aria-labelledby="chart-title"
      className="flex flex-col px-[16px] pt-[14px] pb-[10px]"
    >
      <div className="flex items-center justify-between gap-2">
        <Title id="chart-title">Price Chart</Title>
        <fieldset className="flex gap-[3px]">
          <legend className="sr-only">Chart range</legend>
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={range === r.id}
              onClick={() => setRange(r.id)}
              className={cn(
                "h-[24px] rounded-[8px] px-[8px] text-[12.5px] font-semibold",
                range === r.id
                  ? "dash-accent text-white"
                  : "text-[color:var(--tc-1e0a10)] hover:bg-white/60",
              )}
            >
              {r.label}
            </button>
          ))}
        </fieldset>
      </div>
      <p className="text-[12.5px] text-[color:var(--tc-2a1218)]">
        Asking prices of{" "}
        {selected
          ? selected.role === "lender"
            ? "lender positions"
            : "protector slots"
          : "listings"}{" "}
        by listing date (tUSDM)
      </p>
      {points.length === 0 ? (
        <p className="flex h-[150px] items-center justify-center text-[14px] text-[color:var(--tc-3a2a31)]">
          No listings in this range.
        </p>
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${points.length} asking prices from ${fmt(t0)}, ${tokens(BigInt(Math.round(lo)))} to ${tokens(BigInt(Math.round(hi)))} tUSDM`}
          className="mt-[4px] h-auto w-full overflow-visible"
        >
          <defs>
            <linearGradient id="sm-area" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0"
                stopColor="var(--tc-d6385f)"
                stopOpacity="0.45"
              />
              <stop
                offset="1"
                stopColor="var(--tc-d6385f)"
                stopOpacity="0.02"
              />
            </linearGradient>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line
                x1={PAD.l}
                x2={W - PAD.r}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--tc-2a0d14)"
                strokeOpacity="0.08"
              />
              <text
                x={PAD.l - 6}
                y={y(v) + 4}
                textAnchor="end"
                className="fill-[color:var(--tc-2a1218)] text-[10.5px]"
              >
                {Math.round(v).toLocaleString("en-US")}
              </text>
            </g>
          ))}
          {dates.map((t, n) => (
            <text
              key={t}
              x={x(t)}
              y={H - 6}
              textAnchor={n === 0 ? "start" : n === 2 ? "end" : "middle"}
              className="fill-[color:var(--tc-2a1218)] text-[10.5px]"
            >
              {fmt(t)}
            </text>
          ))}
          {line ? (
            <>
              <path
                d={`${line} L ${last?.[0]} ${H - PAD.b} L ${xy[0]?.[0]} ${H - PAD.b} Z`}
                fill="url(#sm-area)"
              />
              <path
                d={line}
                fill="none"
                stroke="var(--tc-c4142f)"
                strokeWidth="2.2"
              />
            </>
          ) : null}
          {points.map((q) => (
            <circle
              key={q.l.listingId}
              cx={x(q.t)}
              cy={y(q.p)}
              r={q.l.listingId === selected?.listingId ? 5 : 2.6}
              fill={
                q.l.listingId === selected?.listingId
                  ? "#fff"
                  : "var(--tc-c4142f)"
              }
              stroke="var(--tc-c4142f)"
              strokeWidth="2"
            />
          ))}
          {label &&
          selected &&
          points.some((q) => q.l.listingId === selected.listingId)
            ? (() => {
                const q = points.find(
                  (p) => p.l.listingId === selected.listingId,
                );
                if (!q) return null;
                const cx = Math.min(x(q.t), W - PAD.r - 34);
                return (
                  <g>
                    <rect
                      x={cx - 34}
                      y={Math.max(0, y(q.p) - 30)}
                      width="68"
                      height="20"
                      rx="6"
                      fill="var(--tc-a3112e)"
                    />
                    <text
                      x={cx}
                      y={Math.max(0, y(q.p) - 30) + 14}
                      textAnchor="middle"
                      className="fill-white text-[11.5px] font-semibold"
                    >
                      {label}
                    </text>
                  </g>
                );
              })()
            : null}
        </svg>
      )}
    </Panel>
  );
}

function OrderBook({
  asks,
  last,
}: {
  asks: Listing[];
  last: { price: string; at: number } | null;
}) {
  const sorted = [...asks]
    .sort((a, b) => (BigInt(a.price) < BigInt(b.price) ? -1 : 1))
    .slice(0, 3)
    .reverse();
  return (
    <Panel
      aria-labelledby="book-title"
      className="px-[12px] pt-[14px] pb-[10px]"
    >
      <Title id="book-title">Order Book</Title>
      <div
        aria-hidden="true"
        className="mt-[2px] grid grid-cols-[1.3fr_0.8fr_1.2fr] px-[6px] text-[12px] text-[color:var(--tc-2a1218)]"
      >
        <span>Price (tUSDM)</span>
        <span className="text-right">Amount</span>
        <span className="text-right">Total</span>
      </div>
      <p className="sr-only">Asks, the listed positions:</p>
      <ul className="figures mt-[2px] flex flex-col gap-[2px] text-[13px]">
        {sorted.length === 0 ? (
          <li className="px-[6px] py-[3px] text-[color:var(--tc-3a2a31)]">
            No asks
          </li>
        ) : (
          sorted.map((l) => (
            <li
              key={l.listingId}
              className="grid grid-cols-[1.3fr_0.8fr_1.2fr] rounded-[6px] bg-[color:var(--tc-fbe0e5)] px-[6px] py-[3px] text-[color:var(--tc-9c0c28)]"
            >
              <span className="font-semibold">{tokens(BigInt(l.price))}</span>
              <span className="text-right">1.00</span>
              <span className="text-right">{tokens(BigInt(l.price))}</span>
            </li>
          ))
        )}
      </ul>
      <p className="figures my-[5px] rounded-[8px] bg-white/75 px-[6px] py-[4px] text-center text-[13px] font-semibold text-[color:var(--tc-1e0a10)]">
        {last
          ? `Last Price: ${tokens(BigInt(last.price))}`
          : "No priced sale yet"}
      </p>
      <p className="sr-only">Bids:</p>
      <p className="rounded-[6px] bg-[#dcf1e0] px-[6px] py-[5px] text-[12.5px] leading-[16px] text-[#1b6e31]">
        No bids: buyers do not post orders. A buyer takes a listing, and the
        borrower, seller and buyer sign one sale.
      </p>
    </Panel>
  );
}

function Trade({
  listing,
  mine,
  listable,
  connected,
  onSell,
}: {
  listing: Listing | null;
  mine: boolean;
  listable: number;
  connected: boolean;
  onSell: () => void;
}) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  return (
    <Panel
      aria-labelledby="trade-title"
      className="px-[18px] pt-[14px] pb-[16px]"
    >
      <Title id="trade-title">
        <ArrowLeftRight
          aria-hidden="true"
          strokeWidth={2}
          className="size-[22px] text-[color:var(--tc-c4142f)]"
        />
        Trade Position
      </Title>
      <div
        role="tablist"
        aria-label="Trade side"
        className="mt-[10px] grid grid-cols-2 gap-[4px] rounded-[13px] bg-white/45 p-[4px]"
      >
        {(
          [
            ["buy", "Buy"],
            ["sell", "Sell"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={side === id}
            onClick={() => setSide(id)}
            className={cn(
              "relative h-[34px] rounded-[10px] text-[15px]",
              side === id
                ? "dash-accent font-semibold text-white"
                : "font-medium text-[color:var(--tc-1e0a10)]",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {side === "buy" ? (
        listing ? (
          <div className="mt-[10px] flex flex-col gap-[8px]">
            <div>
              <p className="text-[13.5px] text-[color:var(--tc-2a1218)]">
                Amount (tUSDM)
              </p>
              <p className="dash-tile figures relative mt-[4px] flex h-[40px] items-center justify-between rounded-[11px] px-[14px] text-[17px] font-semibold text-[color:var(--tc-1e0a10)]">
                {tokens(BigInt(listing.price))}
                <span className="text-[14px] font-medium">tUSDM</span>
              </p>
            </div>
            <div>
              <p className="text-[13.5px] text-[color:var(--tc-2a1218)]">
                Est. Position Amount
              </p>
              <p className="dash-tile figures relative mt-[4px] flex h-[40px] items-center justify-between rounded-[11px] px-[14px] text-[17px] font-semibold text-[color:var(--tc-1e0a10)]">
                1.00
                <span className="text-[14px] font-medium">{code(listing)}</span>
              </p>
            </div>
            <p className="figures flex items-center justify-between gap-2 px-[4px] text-[14px] text-[color:var(--tc-2a1218)]">
              Total (incl. fees)
              <span className="flex items-center gap-[6px] text-[16px] font-bold text-[color:var(--tc-1e0a10)]">
                {units(listing.price)} + fee
                <span
                  title="The network fee is paid in ADA and shown exactly before you sign."
                  className="inline-flex"
                >
                  <Info
                    aria-label="The network fee is paid in ADA and shown exactly before you sign."
                    className="size-[16px] text-[color:var(--tc-a3112e)]"
                  />
                </span>
              </span>
            </p>
            {mine ? (
              <p className="text-[14px] font-semibold text-[color:var(--tc-a3112e)]">
                This is your listing.
              </p>
            ) : listing.validity !== "valid" ? (
              <p className="text-[14px] font-semibold text-[#7a4005]">
                {VALIDITY[listing.validity]}
              </p>
            ) : (
              <Link
                to={`/app/positions/${listing.listingId}`}
                className="dash-accent relative flex h-[46px] items-center justify-center gap-[10px] rounded-[14px] text-[16.5px] font-semibold text-white"
              >
                Buy Position
                <ArrowRight aria-hidden className="size-[18px]" />
              </Link>
            )}
          </div>
        ) : (
          <p className="mt-[12px] text-[14px] text-[color:var(--tc-3a2a31)]">
            No listing to buy yet.
          </p>
        )
      ) : (
        <div className="mt-[10px] flex flex-col gap-[10px]">
          <p className="text-[14px] text-[color:var(--tc-1e0a10)]">
            {!connected
              ? "Connect a wallet to list a lender position or protector slot you hold."
              : listable === 0
                ? "You hold no lender or protector positions to list."
                : `You hold ${listable} ${listable === 1 ? "position" : "positions"} you can list. Your wallet signs the terms; no funds move.`}
          </p>
          {connected && listable > 0 ? (
            <button
              type="button"
              onClick={onSell}
              className="dash-accent relative flex h-[46px] items-center justify-center gap-[10px] rounded-[14px] text-[16.5px] font-semibold text-white"
            >
              Sell Position
              <ArrowRight aria-hidden className="size-[18px]" />
            </button>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

type Sale = {
  txHash: string;
  loanId: string;
  role: "lender" | "protector";
  at: number | null;
  price: string | null;
};

function RecentTrades({ sales, now }: { sales: Sale[]; now: number }) {
  return (
    <Panel
      aria-labelledby="trades-title"
      className="px-[16px] pt-[14px] pb-[12px]"
    >
      <div className="flex items-center justify-between">
        <Title id="trades-title">Recent Trades</Title>
        <ViewAll to="/app/activity" label="View all activity" />
      </div>
      {sales.length === 0 ? (
        <p className="mt-[8px] text-[14px] text-[color:var(--tc-3a2a31)]">
          No position has changed hands in the latest indexed activity.
        </p>
      ) : (
        <>
          <div
            aria-hidden="true"
            className="mt-[6px] grid grid-cols-[1.25fr_1fr_0.9fr_0.55fr] gap-x-[6px] px-[4px] text-[12.5px] text-[color:var(--tc-2a1218)]"
          >
            <span>Time</span>
            <span>Position</span>
            <span className="text-right">Price</span>
            <span className="text-right">Amount</span>
          </div>
          <ul className="figures mt-[2px] flex flex-col text-[13.5px] text-[color:var(--tc-1e0a10)]">
            {sales.slice(0, 4).map((s, n) => {
              const Icon = n % 2 ? ArrowRight : ArrowUpRight;
              return (
                <li
                  key={s.txHash}
                  data-trade={s.txHash}
                  className="grid grid-cols-[1.25fr_1fr_0.9fr_0.55fr] gap-x-[6px] items-center border-b border-white/60 px-[4px] py-[8px] last:border-0"
                >
                  <span className="flex items-center gap-[6px] whitespace-nowrap">
                    <Icon
                      aria-hidden="true"
                      strokeWidth={2.2}
                      className="size-[15px] text-[#1b8a3a]"
                    />
                    {s.at ? ago(s.at, now) : "—"}
                  </span>
                  <Link
                    to={`/app/loans/${s.loanId}`}
                    className="font-semibold hover:underline"
                  >
                    {code({ role: s.role, loanId: s.loanId })}
                  </Link>
                  <span className="text-right font-semibold">
                    {s.price ? tokens(BigInt(s.price)) : "Unlisted"}
                  </span>
                  <span className="text-right">1.00</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Panel>
  );
}

function Select({
  icon: Icon,
  label,
  value,
  options,
  onChange,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  options: readonly { id: string; label: string }[];
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "dash-glass relative flex h-[42px] items-center gap-[8px] rounded-[14px] pr-[10px] pl-[14px] text-[14.5px] text-[color:var(--tc-1e0a10)]",
        className,
      )}
    >
      <Icon
        aria-hidden
        className="size-[17px] shrink-0 text-[color:var(--tc-a3112e)]"
      />
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-full min-w-0 flex-1 appearance-none bg-transparent pr-[18px] font-medium outline-none"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-[10px] size-[15px]"
      />
    </label>
  );
}

const TABS: {
  id: "all" | "lender" | "protector" | "debt";
  label: string;
  icon?: LucideIcon;
}[] = [
  { id: "all", label: "All Markets" },
  { id: "lender", label: "Loan Positions", icon: Layers },
  { id: "protector", label: "Protection Policies", icon: Shield },
  { id: "debt", label: "Debt (Receivables)", icon: FileText },
];

const ASSETS = [
  { id: "all", label: "All Assets" },
  { id: "native", label: "tUSDM" },
  { id: "programmable", label: "CIP-113 asset" },
] as const;
const TYPES = [
  { id: "all", label: "All Types" },
  { id: "lender", label: "Lender position" },
  { id: "protector", label: "Protector slot" },
] as const;
const TERMS = [
  { id: "all", label: "All Terms" },
  { id: "week", label: "Up to 7 days" },
  { id: "month", label: "8 to 30 days" },
  { id: "long", label: "Over 30 days" },
] as const;
const SORTS = [
  { id: "yield", label: "Highest Annualized" },
  { id: "return", label: "Highest Return" },
  { id: "low", label: "Lowest Price" },
  { id: "high", label: "Highest Price" },
  { id: "expiring", label: "Expiring Soon" },
  { id: "new", label: "Newest" },
] as const;

/** Listed positions, and listing or withdrawing your own (metadata only). */
export default function PositionsPage() {
  const { state: wallet } = useWallet();
  const connected = wallet.status === "connected";
  const address = connected ? wallet.snapshot.changeAddress : null;
  const listings = useListings({});
  const history = useListings({ includeStale: true });
  const analytics = useAnalytics();
  const sell = useSell(address);
  const chainNow = useChainNow();
  const now = chainNow.data ? Number(chainNow.data) : Date.now();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("all");
  const [query, setQuery] = useState("");
  const [asset, setAsset] = useState<string>("all");
  const [type, setType] = useState<string>("all");
  const [term, setTerm] = useState<string>("all");
  const [sort, setSort] = useState<string>("yield");
  const [picked, setPicked] = useState<string | null>(null);
  const listable = useRef<HTMLDivElement>(null);

  const all = listings.data?.items ?? [];
  const past = history.data?.items ?? all;
  const ids = useMemo(
    () => [...new Set(all.map((l) => l.loanId))].sort(),
    [all],
  );
  const loans = useAgreements(ids);
  const termsFor = (l: Listing) => termsOf(l, loans.get(l.loanId), now);

  const items = (() => {
    const q = query.trim().toLowerCase().replace(/^#/, "");
    const rows = all
      .filter((l) =>
        tab === "all" ? true : tab === "debt" ? false : l.role === tab,
      )
      .filter((l) => type === "all" || l.role === type)
      .filter(
        (l) => asset === "all" || (asset === "native") === isNative(l.asset),
      )
      .filter((l) => {
        if (term === "all") return true;
        const t = termsFor(l);
        if (!t) return false;
        const days = Number(t.leftMs) / DAY;
        return term === "week"
          ? days <= 7
          : term === "month"
            ? days > 7 && days <= 30
            : days > 30;
      })
      .filter(
        (l) =>
          !q ||
          l.loanId.toLowerCase().includes(q) ||
          code(l).toLowerCase().includes(q),
      );
    const by = (x: bigint | number, y: bigint | number) =>
      x === y ? 0 : x < y ? -1 : 1;
    return rows.sort((a, b) => {
      const tie = a.listingId < b.listingId ? -1 : 1;
      if (sort === "return")
        return compareReturn(termsFor(a), termsFor(b), tie);
      if (sort === "yield")
        return compareAnnualized(termsFor(a), termsFor(b), tie);
      if (sort === "low") return by(BigInt(a.price), BigInt(b.price));
      if (sort === "high") return by(BigInt(b.price), BigInt(a.price));
      if (sort === "expiring")
        return by(BigInt(a.expiresAtMs), BigInt(b.expiresAtMs));
      return b.createdAt.localeCompare(a.createdAt);
    });
  })();
  const selected =
    items.find((l) => l.listingId === picked) ?? items[0] ?? null;
  const previous = selected
    ? (past
        .filter(
          (l) =>
            l.loanId === selected.loanId &&
            l.role === selected.role &&
            l.index === selected.index &&
            l.createdAt < selected.createdAt,
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null)
    : null;
  const valid = all.filter((l) => l.validity === "valid");
  const mineValid = sell.mine.filter((l) => l.validity === "valid");
  const count = (id: (typeof TABS)[number]["id"]) =>
    id === "all"
      ? all.length
      : id === "debt"
        ? 0
        : all.filter((l) => l.role === id).length;

  // Sales are the chain's assignment transitions; a price is known when the
  // sold version had a listing.
  const sales: Sale[] = (analytics.data?.recent ?? [])
    .filter((t) => t.loanId && t.detail && SALE_TAGS[t.detail])
    .map((t) => {
      const role = SALE_TAGS[t.detail as string] as "lender" | "protector";
      const sold = t.newVersion ? (BigInt(t.newVersion) - 1n).toString() : null;
      const match = past.find(
        (l) =>
          l.loanId === t.loanId && l.role === role && l.stateVersion === sold,
      );
      return {
        txHash: t.txHash,
        loanId: t.loanId as string,
        role,
        at: slotMs(t.slot),
        price: match?.price ?? null,
      };
    });
  const lastSale = sales.find((s) => s.price !== null);
  const recentListed = (from: number, to: number) =>
    past.filter((l) => {
      const t = Date.parse(l.createdAt);
      return t > now - to && t <= now - from;
    });
  const newNow = recentListed(0, 30 * DAY);
  const newBefore = recentListed(30 * DAY, 60 * DAY);
  const growth = (a: bigint, b: bigint) =>
    b > 0n ? percent(a - b, b, 1) : null;
  const traders = new Set(past.map((l) => l.seller));

  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[22px] 2xl:grid-cols-[1016fr_340fr]">
        <div className="min-w-0">
          <header className="pt-[16px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              Secondary Market
              <ArrowLeftRight
                aria-hidden="true"
                strokeWidth={2.1}
                className="size-[30px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
              Buy or sell lender positions and protector slots. A listing holds
              no funds; a sale
              <Term id="position-sale" /> is one transaction the borrower,
              seller and buyer all sign.
            </p>
          </header>
          <div className="stat-grid mt-[14px] grid gap-[20px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[318fr_210fr_216fr_216fr]">
            <StatCard
              icon={Layers}
              label="Total Listed Volume"
              variant="activity"
              wide
              loading={listings.isPending}
              value={tokens(sum(valid.map((l) => BigInt(l.price))))}
              sub={
                <Trend
                  change={growth(
                    sum(newNow.map((l) => BigInt(l.price))),
                    sum(newBefore.map((l) => BigInt(l.price))),
                  )}
                  against="last 30 days"
                />
              }
            />
            <StatCard
              icon={ArrowLeftRight}
              label="Active Listings"
              variant="activity"
              unit={null}
              loading={listings.isPending}
              value={String(valid.length)}
              sub={
                <Trend
                  change={growth(
                    BigInt(newNow.length),
                    BigInt(newBefore.length),
                  )}
                  against="last 30 days"
                />
              }
            />
            <StatCard
              icon={Users}
              label="Unique Traders"
              variant="activity"
              unit={null}
              loading={listings.isPending || analytics.isPending}
              value={String(traders.size)}
              sub="Wallets that have listed"
            />
            <StatCard
              icon={ChartColumn}
              label="Total Trades"
              variant="activity"
              unit={null}
              loading={analytics.isPending}
              value={
                analytics.data
                  ? String(analytics.data.agreements.assignments)
                  : null
              }
              sub="Sold on chain, all time"
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute top-[0px] -right-[4px] h-[250px] w-[330px] max-w-none object-contain"
          />
        </div>
      </div>

      {sell.notice ? (
        <div
          role={sell.notice.kind === "error" ? "alert" : "status"}
          data-notice={sell.notice.code}
          className={cn(
            "mt-[16px] rounded-[12px] px-3 py-2 text-[14px]",
            sell.notice.kind === "error"
              ? "bg-[color:var(--tc-fbe0e5)] text-[color:var(--tc-9c0c28)]"
              : "bg-[#dcf1e0] text-[#1b6e31]",
          )}
        >
          {sell.notice.message}
        </div>
      ) : null}

      <div className="mt-[16px] grid items-start gap-[20px] 2xl:grid-cols-[1016fr_340fr]">
        <div className="flex min-w-0 flex-col gap-[14px]">
          <div
            role="tablist"
            aria-label="Markets"
            className="flex max-w-full flex-wrap gap-[10px] pb-[2px] 2xl:flex-nowrap"
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "relative flex h-[40px] shrink-0 items-center gap-[9px] rounded-[13px] px-[20px] text-[15px] whitespace-nowrap",
                  tab === t.id
                    ? "dash-accent font-semibold text-white"
                    : "dash-glass font-medium text-[color:var(--tc-1e0a10)]",
                )}
              >
                {t.icon ? (
                  <t.icon
                    aria-hidden="true"
                    strokeWidth={1.8}
                    className="size-[19px]"
                  />
                ) : null}
                {t.label} ({count(t.id)})
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-[10px]">
            <label className="dash-glass relative flex h-[42px] min-w-[200px] flex-1 items-center gap-[10px] rounded-[14px] px-[14px]">
              <Search
                aria-hidden
                className="size-[18px] text-[color:var(--tc-a3112e)]"
              />
              <span className="sr-only">Search listings</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search listings (e.g. #L-3482, #P-9051)"
                className="min-w-0 flex-1 bg-transparent text-[14.5px] text-[color:var(--tc-1e0a10)] outline-none placeholder:text-[color:var(--tc-3a2a31)]"
              />
            </label>
            <Select
              icon={LayoutGrid}
              label="Asset"
              value={asset}
              options={ASSETS}
              onChange={setAsset}
              className="w-full sm:w-[146px]"
            />
            <Select
              icon={Tag}
              label="Type"
              value={type}
              options={TYPES}
              onChange={setType}
              className="w-full sm:w-[164px]"
            />
            <Select
              icon={CalendarDays}
              label="Term"
              value={term}
              options={TERMS}
              onChange={setTerm}
              className="w-full sm:w-[150px]"
            />
            <Select
              icon={ArrowUpDown}
              label="Sort"
              value={sort}
              options={SORTS}
              onChange={setSort}
              className="w-full sm:w-[166px]"
            />
          </div>
          <div className="grid gap-[16px] lg:grid-cols-[296fr_436fr_252fr]">
            <Overview
              listing={selected}
              terms={selected ? termsFor(selected) : null}
              previous={previous}
              borrower={
                selected ? (loans.get(selected.loanId)?.borrower ?? null) : null
              }
            />
            <PriceChart history={past} selected={selected} now={now} />
            <OrderBook
              asks={all.filter(
                (l) =>
                  l.validity === "valid" &&
                  (!selected || l.role === selected.role),
              )}
              last={
                lastSale?.price
                  ? { price: lastSale.price, at: lastSale.at ?? 0 }
                  : null
              }
            />
          </div>
          <Panel
            aria-labelledby="listed-title"
            data-testid="listings"
            className="px-[18px] pt-[14px] pb-[14px]"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="listed-title"
                className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]"
              >
                Active Listings ({items.length})
              </h2>
              <button
                type="button"
                aria-label="View all listings"
                onClick={() => {
                  setTab("all");
                  setQuery("");
                  setAsset("all");
                  setType("all");
                  setTerm("all");
                }}
                className="rounded-[9px] bg-[color:var(--tc-f9dfe7)] px-[10px] py-[3px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-[color:var(--tc-a3112e)] hover:text-white"
              >
                View All
              </button>
            </div>
            {listings.isPending ? (
              <Skeleton className="mt-2 h-24" />
            ) : listings.isError ? (
              <RetryPanel
                title="Listings could not be loaded"
                message={listings.error.message}
                onRetry={() => void listings.refetch()}
              />
            ) : tab === "debt" ? (
              <p className="py-[16px] text-[14px] text-[color:var(--tc-3a2a31)]">
                Borrower debt cannot be sold in this protocol. A buyer can take
                over a lender position (the right to the repayment) or a
                protector slot.
              </p>
            ) : all.length === 0 ? (
              <div className="py-[16px]">
                <h3 className="text-[16px] font-semibold text-[color:var(--tc-2a0d14)]">
                  No positions are listed
                </h3>
                <p className="text-[14px] text-[color:var(--tc-3a2a31)]">
                  When a lender or protector lists a position, it appears here.
                </p>
              </div>
            ) : items.length === 0 ? (
              <p className="py-[16px] text-[14px] text-[color:var(--tc-3a2a31)]">
                No listing matches. Clear the search or widen the filters.
              </p>
            ) : (
              <>
                <div
                  aria-hidden="true"
                  className={cn(
                    "mt-[6px] hidden gap-x-[10px] px-[12px] pb-[4px] text-[13.5px] leading-[17px] text-[color:var(--tc-2a1218)] md:grid",
                    LISTING_COLUMNS,
                  )}
                >
                  <span>Position</span>
                  <span>Type</span>
                  <span>Price (tUSDM)</span>
                  <span>Payoff if repaid</span>
                  <span>Return if repaid</span>
                  <span>Annualized*</span>
                  <span>To maturity</span>
                  <span className="text-center">Action</span>
                </div>
                <ul className="flex flex-col gap-[4px]">
                  {items.map((l) => {
                    const own = Boolean(address && l.sellerAddress === address);
                    const on = selected?.listingId === l.listingId;
                    const t = termsFor(l);
                    const Icon = l.role === "lender" ? Layers : Shield;
                    const loss = t !== null && t.gain < 0n;
                    return (
                      <li
                        key={l.listingId}
                        data-listing={l.listingId}
                        data-validity={l.validity}
                        className={cn(
                          "figures relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[10px] gap-y-[3px] rounded-[12px] px-[12px] py-[6px] text-[14.5px] text-[color:var(--tc-1e0a10)]",
                          LISTING_COLUMNS,
                          on ? "dash-tile" : "bg-white/35",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setPicked(l.listingId)}
                          aria-pressed={on}
                          aria-label={`${code(l)}: show in the overview`}
                          className="flex items-center gap-[9px] text-left font-semibold hover:underline"
                        >
                          <Icon
                            aria-hidden="true"
                            strokeWidth={1.8}
                            className="size-[18px] text-[color:var(--tc-b3123a)]"
                          />
                          {code(l)}
                        </button>
                        <span className="hidden min-w-0 md:block">
                          <span
                            className={cn(
                              "rounded-full px-[10px] py-[2px] text-[13px] font-medium whitespace-nowrap",
                              l.role === "lender"
                                ? "bg-[color:var(--tc-fbe0e5)] text-[color:var(--tc-9c0c28)]"
                                : "bg-[#efe0f7] text-[#5b1a7a]",
                            )}
                          >
                            {positionLabel(l)}
                          </span>
                          {isNative(l.asset) ? null : (
                            <span className="ml-[6px] text-[13px]">
                              CIP-113
                            </span>
                          )}
                          {l.validity === "valid" ? null : (
                            <span
                              className={cn(
                                "ml-[6px] rounded-[8px] px-[8px] py-[2px] text-[13px] font-semibold",
                                PILL[l.validity],
                              )}
                            >
                              {l.validity}
                            </span>
                          )}
                        </span>
                        <span className="hidden font-semibold md:block">
                          <span className="sr-only">Price </span>
                          {tokens(BigInt(l.price))}
                        </span>
                        <span data-figure="payoff" className="hidden md:block">
                          <span className="sr-only">Payoff if repaid </span>
                          {t ? tokens(t.payoff) : "—"}
                        </span>
                        <span
                          data-figure="return"
                          className={cn(
                            "hidden leading-[18px] md:block",
                            loss && "text-[color:var(--tc-9c0c28)]",
                          )}
                        >
                          <span className="sr-only">Return if repaid </span>
                          {t ? (
                            <>
                              <span className="font-semibold">
                                {signedText(t.gain)}
                              </span>{" "}
                              <span className="text-[13px]">
                                ({bpsText(t.gainBps)})
                              </span>
                            </>
                          ) : (
                            "—"
                          )}
                        </span>
                        <span
                          data-figure="annualized"
                          className="hidden md:block"
                        >
                          <span className="sr-only">
                            Annualized if repaid, not guaranteed{" "}
                          </span>
                          <span
                            className={cn(
                              "rounded-[7px] px-[7px] py-[1px] font-semibold",
                              loss
                                ? "bg-[color:var(--tc-fbe0e5)] text-[color:var(--tc-9c0c28)]"
                                : "bg-[color:var(--tc-f9dfe7)] text-[color:var(--tc-a3112e)]",
                            )}
                          >
                            {bpsText(t?.annualBps ?? null)}
                          </span>
                        </span>
                        <span data-figure="days" className="hidden md:block">
                          <span className="sr-only">To maturity </span>
                          {t ? daysText(t) : "—"}
                        </span>
                        <span className="flex justify-center">
                          {own ? (
                            <span className="text-[13px] text-[color:var(--tc-3a2a31)]">
                              Yours
                            </span>
                          ) : (
                            <Link
                              to={`/app/positions/${l.listingId}`}
                              aria-label={`Buy ${code(l)}`}
                              className="dash-accent relative h-[30px] rounded-[10px] px-[16px] text-[13.5px] leading-[30px] font-semibold text-white"
                            >
                              Buy
                            </Link>
                          )}
                        </span>
                        <span className="col-span-2 text-[13px] text-[color:var(--tc-3a2a31)] md:hidden">
                          {positionLabel(l)} · price {units(l.price)}
                          {t ? (
                            <>
                              {" "}
                              · pays {tokens(t.payoff)} if repaid · return{" "}
                              {signedText(t.gain)} ({bpsText(t.gainBps)}) ·{" "}
                              {bpsText(t.annualBps)} annualized* · {daysText(t)}
                            </>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-[8px] px-[4px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
                  Payoff and return assume the loan is repaid in full by
                  maturity. *Annualized is a simple 365-day figure if repaid,
                  not guaranteed. On default
                  <Term id="default" /> a lender position receives the
                  collateral and reserves in kind, and a protector slot loses
                  its reserve.
                </p>
              </>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-[20px]">
          <Trade
            listing={selected}
            mine={Boolean(address && selected?.sellerAddress === address)}
            listable={sell.rows.length}
            connected={connected}
            onSell={() =>
              listable.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              })
            }
          />
          <Scenarios
            listing={selected}
            terms={selected ? termsFor(selected) : null}
          />
          <RecentTrades sales={sales} now={now} />
        </div>
      </div>

      {address ? (
        <div
          ref={listable}
          className="mt-[20px] grid scroll-mt-[20px] items-start gap-[20px] 2xl:grid-cols-[1016fr_340fr]"
        >
          <Panel
            aria-labelledby="listable-title"
            data-testid="listable"
            className="px-[20px] pt-[16px] pb-[16px]"
          >
            <Title id="listable-title">
              <Tag
                aria-hidden="true"
                strokeWidth={1.8}
                className="size-[21px] text-[color:var(--tc-c4142f)]"
              />
              List one of your positions
            </Title>
            <p className="text-[13.5px] text-[color:var(--tc-2a1218)]">
              Your wallet signs a statement naming this site, Preprod, the
              deployment, the agreement version and output, the position, the
              price and an expiry. Any change to the agreement voids the
              listing. Borrower positions cannot be sold.
            </p>
            {sell.rows.length === 0 ? (
              <p className="mt-2 text-[14px] text-[color:var(--tc-1e0a10)]">
                You hold no lender or protector positions.
              </p>
            ) : (
              <ul className="mt-[10px] flex flex-col gap-[6px]">
                {sell.rows.map((row) => (
                  <ListRow
                    key={`${row.loan.loanId}-${row.index ?? "l"}`}
                    row={row}
                    nowMs={sell.now}
                    busy={sell.busy !== null}
                    onList={(price, lifetime) =>
                      void sell.list(row, price, lifetime)
                    }
                  />
                ))}
              </ul>
            )}
          </Panel>
          <Panel
            aria-labelledby="mine-title"
            data-testid="my-listings"
            className="px-[18px] pt-[14px] pb-[14px]"
          >
            <Title id="mine-title">Your Listings</Title>
            {sell.mine.length === 0 ? (
              <p className="mt-2 text-[14px] text-[color:var(--tc-3a2a31)]">
                You have no listings.
              </p>
            ) : (
              <ul className="mt-[8px] flex flex-col gap-[6px]">
                {sell.mine.map((l) => (
                  <li
                    key={l.listingId}
                    data-my-listing={l.listingId}
                    data-validity={l.validity}
                    className="dash-tile figures relative flex flex-col gap-[6px] rounded-[12px] px-[12px] py-[8px] text-[13.5px] text-[color:var(--tc-1e0a10)]"
                  >
                    <span>
                      <span className="font-semibold">{code(l)}</span> ·{" "}
                      {positionLabel(l)} in {short(l.loanId)} · v
                      {l.stateVersion} · {units(l.price)}
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span
                        data-testid="listing-validity"
                        className={cn(
                          "rounded-[7px] px-[8px] py-[1px] text-[12.5px] font-semibold",
                          PILL[l.validity],
                        )}
                      >
                        {VALIDITY[l.validity]}
                      </span>
                      <button
                        type="button"
                        className={SOFT}
                        disabled={sell.busy !== null}
                        onClick={() => void sell.withdraw(l.listingId)}
                      >
                        {sell.busy === l.listingId
                          ? "Waiting for your wallet…"
                          : "Withdraw"}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-[8px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
              {mineValid.length} valid · {sell.mine.length - mineValid.length}{" "}
              no longer valid
            </p>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}

function ListRow({
  row,
  nowMs,
  busy,
  onList,
}: {
  row: Row;
  nowMs: bigint | null;
  busy: boolean;
  onList: (price: bigint, lifetimeMs: bigint) => void;
}) {
  const [price, setPrice] = useState("");
  const [lifetime, setLifetime] = useState(1);
  const valid = /^[1-9]\d{0,18}$/.test(price);
  const maturity = BigInt(row.loan.maturityMs);
  const tooLate = nowMs === null || nowMs + WINDOW_MS + 60_000n > maturity;
  const id = `${row.loan.loanId.slice(0, 8)}-${row.index ?? "l"}`;
  return (
    <li
      data-listable={row.loan.loanId}
      data-role={row.role}
      className="dash-tile relative flex flex-wrap items-end gap-[12px] rounded-[14px] px-[14px] py-[10px] text-[14px] text-[color:var(--tc-1e0a10)]"
    >
      <span className="figures min-w-60 flex-1 self-center">
        <span className="font-semibold">
          {code({ role: row.role, loanId: row.loan.loanId })}
        </span>{" "}
        · {positionLabel(row)} · {short(row.loan.loanId)} · v{row.loan.version}{" "}
        · matures {when(row.loan.maturityMs)}
      </span>
      <label className="flex flex-col gap-[4px] text-[13px] font-medium text-[color:var(--tc-2a1218)]">
        <span>Price (tUSDM units)</span>
        <input
          id={`price-${id}`}
          name="price"
          inputMode="numeric"
          value={price}
          onChange={(e) => setPrice(e.target.value.trim())}
          className={cn(INPUT, "w-40")}
        />
      </label>
      <label className="flex flex-col gap-[4px] text-[13px] font-medium text-[color:var(--tc-2a1218)]">
        <span>Listed for</span>
        <select
          name="lifetime"
          value={lifetime}
          onChange={(e) => setLifetime(Number(e.target.value))}
          className={INPUT}
        >
          {LIFETIMES.map((l, i) => (
            <option key={l.label} value={i}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={busy || !valid || tooLate}
        onClick={() =>
          onList(BigInt(price), LIFETIMES[lifetime]?.ms ?? 3_600_000n)
        }
        className="dash-accent relative h-[40px] rounded-[12px] px-[18px] text-[14.5px] font-semibold text-white disabled:opacity-50"
      >
        Sign and list
      </button>
      {tooLate ? (
        <span className="w-full text-[12.5px] text-[color:var(--tc-3a2a31)]">
          Too close to maturity: positions cannot be sold after it.
        </span>
      ) : null}
    </li>
  );
}
