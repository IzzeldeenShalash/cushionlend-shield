import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownUp,
  ArrowRight,
  CalendarDays,
  ChartColumnIncreasing,
  ChevronDown,
  Coins,
  Database,
  Layers,
  type LucideIcon,
  Percent,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";
import heroArt from "../../assets/dashboard/lend-hero.webp";
import { RetryPanel } from "../../components/status";
import { Term } from "../../components/term";
import { Skeleton } from "../../components/ui/primitives";
import { useT } from "../../i18n/context";
import { useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { chainKeys } from "../../query-keys";
import { useCredit } from "../analytics/model";
import {
  isNative,
  Panel,
  percent,
  StatCard,
  sum,
  Title,
  tokens,
} from "../dashboard/parts";
import { type LoanView, useLoanPositions } from "../loans/model";
import { Onboarding, principalBalance } from "../onboarding/onboarding";
import { PrivateBorrowerNote } from "../requests/borrower-check";
import { ConsolidatePayouts } from "../transactions/consolidate";
import { useReviewedFlow } from "../transactions/flow";
import { TxPanel } from "../transactions/tx-panel";
import { useWallet } from "../wallet/wallet-context";
import { AddressMark } from "../wallet/wallet-panel";
import { lapsed, MyOffers, useDeploymentMatches } from "./market-page";
import {
  chainNowMs,
  common,
  DEFAULT_MAX_FEE,
  draft,
  duration,
  NATIVE_LANE,
  type OfferView,
  rate,
  units,
  useOffers,
  walletPlan,
} from "./model";
import { LadderRungNote, OfferLadder } from "./offer-ladder";
import { PricingHistoryPanel } from "./pricing-history";
import { readRepeat, shortRef } from "./repeat-offer";

/*
 * Lend (design/lend-reference.png): post a lending offer, priced against
 * the open offers on the market, and manage your lending positions. In this
 * protocol lenders post offers and borrowers accept them, so the market
 * lists offers (with "Use terms" to start from one), not borrower requests.
 */

/** Smallest ADA an offer output carries (measured min-ADA plus margin). */
export const MIN_DEPOSIT_ADA = 3;

const UNIT_MS = { minutes: 60_000n, hours: 3_600_000n, days: 86_400_000n };
type TermUnit = keyof typeof UNIT_MS;
/** The deployment's shortest and longest loan terms, in milliseconds. */
const MIN_TERM_MS = 300_000n;
const MAX_TERM_MS = 365n * 86_400_000n;

type Fields = {
  principal: string;
  interest: string;
  collateralAda: string;
  term: string;
  termUnit: TermUnit;
  expiryHours: string;
  minProtection: string;
  maxProtection: string;
  maxPremium: string;
  depositAda: string;
};

const DEFAULTS: Fields = {
  principal: "1000",
  interest: "50",
  collateralAda: "100",
  term: "7",
  termUnit: "days",
  expiryHours: "24",
  minProtection: "0",
  maxProtection: "500",
  maxPremium: "20",
  depositAda: String(MIN_DEPOSIT_ADA),
};

/**
 * Prefilled terms keep the default maximum protection only while it fits:
 * on a smaller principal (from a draft, a ladder rung or a loan request) it
 * starts at the principal, unless the prefill set it.
 */
export function fitProtection(
  f: Fields,
  given?: Partial<Fields> | null,
): Fields {
  if (given?.maxProtection !== undefined) return f;
  if (!/^[0-9]+$/.test(f.principal) || !/^[0-9]+$/.test(f.maxProtection))
    return f;
  return BigInt(f.maxProtection) > BigInt(f.principal)
    ? { ...f, maxProtection: f.principal }
    : f;
}

/** Validate the form into exact integers; every rule mirrors the validator's. */
export function validate(f: Fields): {
  errors: Partial<Record<keyof Fields, string>>;
  terms?: Record<string, bigint>;
} {
  const errors: Partial<Record<keyof Fields, string>> = {};
  const int = (
    k: Exclude<keyof Fields, "termUnit">,
    min: bigint,
    max: bigint,
    label: string,
  ) => {
    if (!/^\d{1,15}$/.test(f[k])) {
      errors[k] = `${label} must be a whole number.`;
      return 0n;
    }
    const v = BigInt(f[k]);
    if (v < min || v > max)
      errors[k] = `${label} must be between ${min} and ${max}.`;
    return v;
  };
  const principal = int("principal", 1n, 1_000_000_000_000n, "Principal");
  const interest = int("interest", 0n, 1_000_000_000_000n, "Interest");
  const collateral = int("collateralAda", 2n, 1_000_000n, "Collateral");
  const term = int("term", 1n, 525_600n, "Term");
  const durationMs = term * UNIT_MS[f.termUnit];
  if (!errors.term && (durationMs < MIN_TERM_MS || durationMs > MAX_TERM_MS))
    errors.term = "The term must be between 5 minutes and 365 days.";
  const hours = int("expiryHours", 1n, 720n, "Offer lifetime");
  const minP = int(
    "minProtection",
    0n,
    1_000_000_000_000n,
    "Minimum protection",
  );
  const maxP = int(
    "maxProtection",
    0n,
    1_000_000_000_000n,
    "Maximum protection",
  );
  const premium = int("maxPremium", 0n, 1_000_000_000_000n, "Maximum premium");
  const deposit = int(
    "depositAda",
    BigInt(MIN_DEPOSIT_ADA),
    100n,
    "Locked ADA",
  );
  if (!errors.maxProtection && maxP < minP)
    errors.maxProtection = "Maximum protection must be at least the minimum.";
  if (!errors.maxProtection && maxP > principal)
    errors.maxProtection = "Protection cannot exceed the principal.";
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    terms: {
      principal,
      interest,
      collateral,
      durationMs,
      hours,
      minP,
      maxP,
      premium,
      deposit,
    },
  };
}

/* ------------------------------------------------------------- marketplace */

const OWNERS = [
  { id: "all", label: "All Offers" },
  { id: "others", label: "Other Lenders" },
  { id: "mine", label: "My Offers" },
] as const;
const TERMS = [
  { id: "all", label: "All Terms" },
  { id: "week", label: "Up to 7 days" },
  { id: "month", label: "8 to 30 days" },
  { id: "long", label: "Over 30 days" },
] as const;
const RATES = [
  { id: "all", label: "All Rates" },
  { id: "low", label: "Under 5%" },
  { id: "mid", label: "5% to 10%" },
  { id: "high", label: "Over 10%" },
] as const;
const TYPES = [
  { id: "all", label: "All Types" },
  { id: "open", label: "Open" },
  { id: "private", label: "Private" },
] as const;
const SORTS = [
  { id: "rate-desc", label: "Highest Rate" },
  { id: "rate-asc", label: "Lowest Rate" },
  { id: "amount", label: "Largest Amount" },
  { id: "term", label: "Shortest Term" },
  { id: "newest", label: "Newest" },
] as const;
type Option = { id: string; label: string };

/** Interest per principal in basis points, exact. */
const bps = (o: { interest: string; principal: string }) => {
  const p = BigInt(o.principal);
  return p === 0n ? 0 : Number((BigInt(o.interest) * 10_000n) / p);
};
const DAY_MS = 86_400_000;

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
  options: readonly Option[];
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "dash-glass relative flex h-[44px] min-w-0 items-center gap-[8px] rounded-[14px] pr-[10px] pl-[12px] text-[14px] text-[color:var(--tc-1e0a10)]",
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        strokeWidth={1.7}
        className="size-[19px] shrink-0 text-[color:var(--tc-2a1218)]"
      />
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 cursor-pointer appearance-none truncate bg-transparent pr-[22px] font-medium outline-none"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        strokeWidth={2}
        className="pointer-events-none absolute right-[12px] size-[17px]"
      />
    </label>
  );
}

const keyShort = (k: string) => `${k.slice(0, 6)}…${k.slice(-4)}`;
/** Whole ADA without trailing zeros; fractions keep their digits. */
const wholeAda = (lovelace: string) => {
  const l = BigInt(lovelace);
  return l % 1_000_000n === 0n
    ? `${(l / 1_000_000n).toLocaleString("en-US")} ADA`
    : ada(lovelace);
};

function Marketplace({
  own,
  onUse,
  onManage,
}: {
  own: string | null;
  onUse: (o: OfferView) => void;
  onManage: () => void;
}) {
  const offers = useOffers({ lane: "native" });
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState("all");
  const [term, setTerm] = useState("all");
  const [rateBand, setRateBand] = useState("all");
  const [type, setType] = useState("all");
  const [sort, setSort] = useState("rate-desc");
  const all = (offers.data?.pages ?? []).flatMap((p) => p.items);
  const rows = all
    .filter((o) => {
      const mine = own !== null && o.lender === own;
      const days = Number(o.durationMs) / DAY_MS;
      const r = bps(o);
      const text = q.trim().toLowerCase();
      return (
        (!text || o.lender.includes(text) || o.ref.includes(text)) &&
        (owner === "all" || (owner === "mine") === mine) &&
        (term === "all" ||
          (term === "week" && days <= 7) ||
          (term === "month" && days > 7 && days <= 30) ||
          (term === "long" && days > 30)) &&
        (rateBand === "all" ||
          (rateBand === "low" && r < 500) ||
          (rateBand === "mid" && r >= 500 && r <= 1000) ||
          (rateBand === "high" && r > 1000)) &&
        (type === "all" ||
          (type === "private") === (o.allowedBorrower !== null))
      );
    })
    .sort((a, b) =>
      sort === "rate-desc"
        ? bps(b) - bps(a)
        : sort === "rate-asc"
          ? bps(a) - bps(b)
          : sort === "amount"
            ? Number(BigInt(b.principal) - BigInt(a.principal))
            : sort === "term"
              ? Number(BigInt(a.durationMs) - BigInt(b.durationMs))
              : Number(BigInt(b.createdSlot) - BigInt(a.createdSlot)),
    );
  return (
    <div className="@container flex min-w-0 flex-col">
      <div className="flex flex-col gap-[10px] @[64rem]:flex-row">
        <div className="flex min-w-0 flex-1 gap-[10px]">
          <label className="dash-glass relative flex h-[44px] min-w-0 flex-1 items-center gap-[10px] rounded-[14px] px-[14px]">
            <Search
              aria-hidden="true"
              strokeWidth={1.8}
              className="size-[19px] shrink-0 text-[color:var(--tc-2a1218)]"
            />
            <span className="sr-only">Search lending offers</span>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search lending offers…"
              className="min-w-0 flex-1 bg-transparent text-[14.5px] text-[color:var(--tc-1e0a10)] outline-none placeholder:text-[color:var(--tc-3a2a31)]"
            />
          </label>
          <Select
            icon={ArrowDownUp}
            label="Sort by"
            value={sort}
            options={SORTS}
            onChange={setSort}
            className="w-[170px] shrink-0"
          />
        </div>
        <div className="grid grid-cols-2 gap-[10px] @[36rem]:grid-cols-4 @[64rem]:w-[580px] @[64rem]:shrink-0">
          <Select
            icon={Layers}
            label="Lender"
            value={owner}
            options={OWNERS}
            onChange={setOwner}
          />
          <Select
            icon={CalendarDays}
            label="Term"
            value={term}
            options={TERMS}
            onChange={setTerm}
          />
          <Select
            icon={Percent}
            label="Rate"
            value={rateBand}
            options={RATES}
            onChange={setRateBand}
          />
          <Select
            icon={Layers}
            label="Type"
            value={type}
            options={TYPES}
            onChange={setType}
          />
        </div>
      </div>
      <Panel
        aria-labelledby="offers-title"
        className="mt-[20px] flex flex-col px-[16px] pt-[16px] pb-[12px] xl:min-h-[420px] 2xl:h-[440px] 2xl:min-h-0"
      >
        <div className="flex items-center justify-between px-[4px]">
          <Title id="offers-title">Open Lending Offers</Title>
          <span className="rounded-[9px] bg-[color:var(--tc-f9dfe7)] px-[12px] py-[3px] text-[14px] font-semibold text-[color:var(--tc-a3112e)]">
            {rows.length}
            {offers.hasNextPage ? "+" : ""}{" "}
            {rows.length === 1 ? "Offer" : "Offers"}
          </span>
        </div>
        <p className="mt-[2px] px-[4px] text-[13px] text-[color:var(--tc-3a2a31)]">
          Offers other lenders have posted, for pricing yours. Borrowers accept
          offers; use an offer&apos;s terms to start your own.
        </p>
        {offers.isError ? (
          <div className="mt-[12px]">
            <RetryPanel
              title="Offers could not be loaded"
              message={offers.error.message}
              onRetry={() => void offers.refetch()}
            />
          </div>
        ) : offers.isPending ? (
          <div role="status" className="mt-[12px] flex flex-col gap-2">
            <span className="sr-only">Loading offers</span>
            <Skeleton className="h-[52px]" />
            <Skeleton className="h-[52px]" />
            <Skeleton className="h-[52px]" />
          </div>
        ) : rows.length === 0 ? (
          <p className="mt-[24px] text-center text-[14px] text-[color:var(--tc-3a2a31)]">
            {all.length === 0
              ? "No open offers on the market yet. Yours can be the first."
              : "No offers match these filters."}
          </p>
        ) : (
          <div className="mt-[8px] min-h-0 flex-1 overflow-auto">
            <table className="figures w-full min-w-[520px] border-separate border-spacing-y-[3px] text-left text-[14.5px] text-[color:var(--tc-1e0a10)]">
              <thead className="text-[13.5px] text-[color:var(--tc-2a1218)]">
                <tr>
                  <th
                    scope="col"
                    className="hidden px-[10px] py-[6px] font-normal @[50rem]:table-cell"
                  >
                    Lender
                  </th>
                  <th
                    scope="col"
                    className="py-[6px] pl-[12px] text-left font-normal @[50rem]:pl-0 @[50rem]:text-right"
                  >
                    Amount
                  </th>
                  <th scope="col" className="py-[6px] text-center font-normal">
                    Rate
                  </th>
                  <th scope="col" className="py-[6px] font-normal">
                    Term
                  </th>
                  <th scope="col" className="py-[6px] font-normal">
                    Collateral
                  </th>
                  <th scope="col" className="py-[6px] font-normal">
                    Protection
                  </th>
                  <th
                    scope="col"
                    className="hidden py-[6px] font-normal @[50rem]:table-cell"
                  >
                    Type
                  </th>
                  <th scope="col" className="py-[6px] font-normal">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => {
                  const mine = own !== null && o.lender === own;
                  const required = BigInt(o.minProtection) > 0n;
                  const allowed = BigInt(o.maxProtection) > 0n;
                  const expired = lapsed(o.expiryMs);
                  return (
                    <tr
                      key={o.ref}
                      data-offer={o.ref}
                      className="[&>td]:bg-white/35 [&>td:first-child]:rounded-l-[12px] [&>td:last-child]:rounded-r-[12px]"
                    >
                      <td className="hidden py-[7px] pl-[10px] @[50rem]:table-cell">
                        <span className="flex items-center gap-[10px]">
                          <span className="grid size-[34px] place-items-center rounded-full bg-white/70">
                            <AddressMark address={o.lender} />
                          </span>
                          <span className="font-mono text-[13.5px]">
                            {keyShort(o.lender)}
                          </span>
                          {mine ? (
                            <span className="rounded-full bg-[color:var(--tc-f9dfe7)] px-[8px] text-[12px] font-semibold text-[color:var(--tc-a3112e)]">
                              Yours
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className="py-[7px] pl-[12px] font-semibold whitespace-nowrap @max-[50rem]:rounded-l-[12px] @[50rem]:pl-0 @[50rem]:text-right">
                        {units(o.principal)}
                        {mine || expired || o.allowedBorrower ? (
                          <span className="mt-[2px] flex gap-[4px] @[50rem]:hidden">
                            {mine ? (
                              <span className="rounded-full bg-[color:var(--tc-f9dfe7)] px-[7px] text-[11.5px] font-semibold text-[color:var(--tc-a3112e)]">
                                Yours
                              </span>
                            ) : null}
                            {expired || o.allowedBorrower ? (
                              <span
                                className={cn(
                                  "rounded-full px-[7px] text-[11.5px] font-semibold",
                                  expired
                                    ? "bg-[#fde8c8] text-[#7a4005]"
                                    : "bg-[color:var(--tc-f9dfe7)] text-[color:var(--tc-a3112e)]",
                                )}
                              >
                                {expired ? "Expired" : "Private"}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                      </td>
                      <td className="text-center">
                        <span className="rounded-[8px] bg-[color:var(--tc-f9dfe7)] px-[9px] py-[3px] font-semibold text-[color:var(--tc-a3112e)]">
                          {rate(o.interest, o.principal)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        {duration(o.durationMs)}
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="flex items-center gap-[7px]">
                          <Coins
                            aria-hidden="true"
                            strokeWidth={1.7}
                            className="size-[18px] text-[color:var(--tc-2a1218)]"
                          />
                          {wholeAda(o.collateralLovelace)}
                        </span>
                      </td>
                      <td>
                        <span
                          className={cn(
                            "inline-flex items-center gap-[5px] rounded-full px-[10px] py-[3px] text-[13px] font-semibold whitespace-nowrap",
                            required
                              ? "bg-[#dcf1e0] text-[#1b6e31]"
                              : allowed
                                ? "bg-white/70 text-[color:var(--tc-2a1218)]"
                                : "bg-white/50 text-[color:var(--tc-3a2a31)]",
                          )}
                        >
                          <ShieldCheck
                            aria-hidden="true"
                            strokeWidth={2}
                            className="size-[15px]"
                          />
                          {required ? "Required" : allowed ? "Allowed" : "No"}
                        </span>
                      </td>
                      <td className="hidden @[50rem]:table-cell">
                        <span
                          className={cn(
                            "rounded-full px-[10px] py-[3px] text-[13px] font-semibold whitespace-nowrap",
                            expired
                              ? "bg-[#fde8c8] text-[#7a4005]"
                              : o.allowedBorrower
                                ? "bg-[color:var(--tc-f9dfe7)] text-[color:var(--tc-a3112e)]"
                                : "bg-white/70 text-[color:var(--tc-2a1218)]",
                          )}
                        >
                          {expired
                            ? "Expired"
                            : o.allowedBorrower
                              ? "Private"
                              : "Open"}
                        </span>
                      </td>
                      <td className="pr-[8px] text-right">
                        {mine ? (
                          <button
                            type="button"
                            onClick={onManage}
                            className="dash-tile relative h-[32px] rounded-[10px] px-[14px] text-[13.5px] font-semibold whitespace-nowrap text-[color:var(--tc-a3112e)]"
                          >
                            Manage
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onUse(o)}
                            aria-label={`Use terms of the offer for ${units(o.principal)} at ${rate(o.interest, o.principal)}`}
                            className="dash-accent relative h-[32px] rounded-[10px] px-[14px] text-[13.5px] font-semibold whitespace-nowrap text-white"
                          >
                            Use terms
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {offers.hasNextPage ? (
              <button
                type="button"
                onClick={() => void offers.fetchNextPage()}
                disabled={offers.isFetchingNextPage}
                className="mx-auto mt-[8px] block rounded-[9px] px-[12px] py-[6px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/50"
              >
                {offers.isFetchingNextPage ? "Loading…" : "Load more offers"}
              </button>
            ) : null}
          </div>
        )}
      </Panel>
    </div>
  );
}

/* --------------------------------------------------------- my positions */

function MyPositions({ loans }: { loans: LoanView[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-[20px]">
      <Panel
        aria-labelledby="my-lending-title"
        className="px-[18px] pt-[16px] pb-[14px]"
      >
        <Title id="my-lending-title">My Lending Agreements</Title>
        {loans.length === 0 ? (
          <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
            No active lending agreements. When a borrower accepts one of your
            offers it appears here.
          </p>
        ) : (
          <ul className="figures mt-[10px] flex flex-col gap-[5px] text-[14.5px] text-[color:var(--tc-1e0a10)]">
            {loans.map((l) => (
              <li
                key={l.loanId}
                className="dash-tile relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[14px] rounded-[12px] px-[14px] py-[9px] sm:grid-cols-[110px_1fr_1fr_1fr_auto]"
              >
                <Link
                  to={`/app/loans/${l.loanId}`}
                  className="font-semibold hover:underline"
                >
                  #L-{l.loanId.slice(0, 4).toUpperCase()}
                </Link>
                <span className="hidden sm:block">
                  {units(l.originalPrincipal)}
                </span>
                <span className="hidden sm:block">
                  {rate(l.originalInterest, l.originalPrincipal)} rate
                </span>
                <span className="hidden sm:block">
                  {units(l.remainingDebt)} due
                </span>
                <span
                  className={cn(
                    "justify-self-end rounded-full px-[10px] py-[2px] text-[13px] font-semibold",
                    lapsed(l.maturityMs)
                      ? "bg-[#fde8c8] text-[#7a4005]"
                      : "bg-[#dcf1e0] text-[#1b6e31]",
                  )}
                >
                  {lapsed(l.maturityMs) ? "Matured" : "Active"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel
        aria-label="Your open offers"
        className="px-[18px] pt-[16px] pb-[16px]"
      >
        <MyOffers />
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------- page */

const TERM_UNITS: { unit: TermUnit; ms: bigint }[] = [
  { unit: "days", ms: UNIT_MS.days },
  { unit: "hours", ms: UNIT_MS.hours },
  { unit: "minutes", ms: UNIT_MS.minutes },
];

/**
 * Terms the Shield Assistant filled in (from the user's own words), as
 * ?principal=&interest=&collateral=&days= ; only plain numbers are taken.
 */
export function draftFields(params: URLSearchParams): Partial<Fields> | null {
  const num = (k: string) => {
    const v = params.get(k);
    return v && /^\d+(\.\d+)?$/.test(v) ? v : undefined;
  };
  const draft: Partial<Fields> = {};
  const principal = num("principal");
  const interest = num("interest");
  const collateral = num("collateral");
  const days = num("days");
  if (principal) draft.principal = principal;
  if (interest) draft.interest = interest;
  if (collateral) draft.collateralAda = collateral;
  if (days) {
    draft.term = days;
    draft.termUnit = "days";
  }
  return Object.keys(draft).length ? draft : null;
}

export default function NewOfferPage() {
  const t = useT();
  const { state: wallet } = useWallet();
  const [params] = useSearchParams();
  // "Repeat this offer": the same terms as one of the wallet's own offers.
  const repeat = readRepeat(params);
  const [fields, setFields] = useState<Fields>(() => {
    const again = readRepeat(params);
    if (again) return { ...DEFAULTS, ...again.fields };
    const draft = draftFields(params);
    return fitProtection({ ...DEFAULTS, ...draft }, draft);
  });
  // A ladder rung or a loan request fills the same fields but has its own note.
  const drafted =
    !repeat &&
    draftFields(params) !== null &&
    params.get("from") !== "ladder" &&
    params.get("from") !== "request";
  const draftKey = params.toString();
  // A new draft from the assistant (or a repeat) while this screen is open.
  useEffect(() => {
    const q = new URLSearchParams(draftKey);
    const again = readRepeat(q);
    if (again) {
      setFields({ ...DEFAULTS, ...again.fields });
      return;
    }
    const draft = draftFields(q);
    if (draft) setFields((f) => fitProtection({ ...f, ...draft }, draft));
  }, [draftKey]);
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>(
    {},
  );
  const [tab, setTab] = useState<"market" | "mine">("market");
  const flow = useReviewedFlow();
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const { matches } = useDeploymentMatches();
  const [posted, setPosted] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (flow.state.step === "confirmed" && scope)
      void queryClient.invalidateQueries({ queryKey: chainKeys.all(scope) });
  }, [flow.state.step, scope, queryClient]);
  const ready =
    wallet.status === "connected" && wallet.readiness.state === "ready";
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const balance =
    wallet.status === "connected"
      ? principalBalance(wallet.snapshot.utxos)
      : 0n;
  // From the Shield Assistant: a private offer for one borrower, and
  // ?go=1 builds the transaction for review once every term was given.
  const borrowerParam = params.get("borrower") ?? "";
  const borrowerPkh = /^[0-9a-f]{56}$/.test(borrowerParam)
    ? borrowerParam
    : null;
  const autoBuilt = useRef<string | null>(null);
  const repeating = repeat !== null;
  const draftNow = draftFields(new URLSearchParams(draftKey));
  const draftApplied =
    draftNow !== null &&
    Object.entries(draftNow).every(([k, v]) => fields[k as keyof Fields] === v);
  useEffect(() => {
    if (
      params.get("go") !== "1" ||
      repeating ||
      !ready ||
      !draftApplied ||
      autoBuilt.current === draftKey
    )
      return;
    autoBuilt.current = draftKey;
    formRef.current?.requestSubmit();
  }, [params, ready, draftApplied, draftKey, repeating]);
  const positions = useLoanPositions(address);
  const credit = useCredit(address ?? undefined);
  const p = address ? positions.data : undefined;
  const lending = (p?.lending ?? []).filter(
    (l) => l.status === "active" && isNative(l.principalAsset),
  );
  const lent = sum(lending.map((l) => BigInt(l.originalPrincipal)));
  const due = sum(lending.map((l) => BigInt(l.originalInterest)));
  const earned = sum(
    (address ? (credit.data?.lender.loans ?? []) : [])
      .filter((l) => l.outcome === "repaid" && isNative(l.asset))
      .map((l) => BigInt(l.interest)),
  );
  const repaidCount = (address ? (credit.data?.lender.loans ?? []) : []).filter(
    (l) => l.outcome === "repaid",
  ).length;
  const loading = Boolean(address) && positions.isPending;
  const show = (n: bigint) => (address ? tokens(n) : null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { errors: found, terms } = validate(fields);
    setErrors(found);
    if (!terms || !ready) return;
    if ((terms.principal as bigint) > balance) {
      setErrors({
        principal: `Your wallet holds ${units(balance.toString())}.`,
      });
      return;
    }
    void flow.begin(async (w) => {
      const now = await chainNowMs();
      const t = terms as Record<string, bigint>;
      const expiryMs = now + (t.hours as bigint) * 3_600_000n;
      const body = {
        principal: String(t.principal),
        interest: String(t.interest),
        collateralLovelace: String((t.collateral as bigint) * 1_000_000n),
        durationMs: String(t.durationMs as bigint),
        expiryMs: String(expiryMs),
        minProtection: String(t.minP),
        maxProtection: String(t.maxP),
        maxPremium: String(t.premium),
        depositLovelace: String((t.deposit as bigint) * 1_000_000n),
        allowedBorrower: borrowerPkh,
      };
      const d = await draft(
        "/api/v1/build/offer",
        { wallet: walletPlan(w.snapshot), terms: body },
        {
          ...common(w.snapshot),
          action: "post-offer",
          terms: {
            principal: BigInt(body.principal),
            interest: BigInt(body.interest),
            collateralAda: BigInt(body.collateralLovelace),
            durationMs: BigInt(body.durationMs),
            expiryMs,
            minProtection: BigInt(body.minProtection),
            maxProtection: BigInt(body.maxProtection),
            maxPremium: BigInt(body.maxPremium),
            depositLovelace: BigInt(body.depositLovelace),
            allowedBorrower: borrowerPkh,
          },
        },
      );
      setPosted(d.result.ref ?? null);
      return d;
    });
  };

  // A repeated offer brings the prefilled form into view for review.
  useEffect(() => {
    if (!repeating || !draftKey) return;
    setErrors({});
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [repeating, draftKey]);

  const focusForm = () => {
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  };

  /** Copy an offer's terms into the form (whole ADA collateral). */
  const copyTerms = (o: OfferView) => {
    const ms = BigInt(o.durationMs);
    const pick = TERM_UNITS.find((u) => ms % u.ms === 0n) ?? TERM_UNITS[2];
    setErrors({});
    setFields((f) => ({
      ...f,
      principal: o.principal,
      interest: o.interest,
      collateralAda: String(BigInt(o.collateralLovelace) / 1_000_000n),
      term: String(ms / (pick as { ms: bigint }).ms),
      termUnit: (pick as { unit: TermUnit }).unit,
      minProtection: o.minProtection,
      maxProtection: o.maxProtection,
      maxPremium: o.maxPremium,
    }));
    focusForm();
  };

  const input = (
    k: Exclude<keyof Fields, "termUnit">,
    label: string,
    hint: string,
    suffix?: ReactNode,
  ) => (
    <label className="flex min-w-0 flex-col gap-[4px] text-[12.5px]">
      <span className="font-medium text-[color:var(--tc-2a1218)]">{label}</span>
      <span
        className={cn(
          "dash-tile relative flex h-[36px] items-center rounded-[10px] px-[11px]",
          errors[k] && "ring-2 ring-[color:var(--tc-c4142f)]",
        )}
      >
        <input
          name={k}
          value={fields[k]}
          inputMode="numeric"
          aria-invalid={Boolean(errors[k])}
          aria-describedby={`${k}-hint`}
          onChange={(e) => setFields({ ...fields, [k]: e.target.value.trim() })}
          className="figures min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-[color:var(--tc-1e0a10)] outline-none"
        />
        {suffix ? (
          <span className="ml-[6px] shrink-0 text-[12.5px] font-medium text-[color:var(--tc-3a2a31)]">
            {suffix}
          </span>
        ) : null}
      </span>
      <span
        id={`${k}-hint`}
        className={
          errors[k]
            ? "text-[12.5px] leading-[16px] text-[color:var(--tc-b3102c)]"
            : "sr-only"
        }
      >
        {errors[k] ?? hint}
      </span>
    </label>
  );

  const busy =
    flow.state.step !== "idle" &&
    flow.state.step !== "failed" &&
    flow.state.step !== "confirmed";
  const preview = validate(fields).terms;
  const liveRate =
    /^\d{1,15}$/.test(fields.interest) &&
    /^[1-9]\d{0,14}$/.test(fields.principal)
      ? rate(fields.interest, fields.principal)
      : "—";
  const avg = lent > 0n ? percent(due, lent, 1) : null;
  // The entered term, for the pricing history only; never written back.
  const termMs = /^\d{1,15}$/.test(fields.term)
    ? BigInt(fields.term) * UNIT_MS[fields.termUnit]
    : null;

  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[22px] 2xl:grid-cols-[1016fr_340fr]">
        <div className="min-w-0">
          <header className="pt-[16px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              {t("nav.lend")}
              <Layers
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[30px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
              {t.rich("lend.lead", {
                ticker: NATIVE_LANE.ticker,
                principal: <Term id="principal" />,
                interest: <Term id="interest" />,
                protection: <Term id="protector" />,
              })}
            </p>
          </header>
          <div className="stat-grid mt-[18px] grid gap-[20px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[315fr_213fr_223fr_204fr]">
            <StatCard
              icon={Database}
              label={t("lend.total")}
              variant="activity"
              wide
              loading={loading}
              value={show(lent)}
              sub={
                address
                  ? t("lend.agreements", { count: lending.length })
                  : t("common.connectWallet")
              }
            />
            <StatCard
              icon={Layers}
              label={t("lend.active")}
              variant="activity"
              unit={null}
              loading={loading}
              value={address ? String(lending.length) : null}
              sub={
                address
                  ? t("lend.openOffers", { count: p?.openOffers.length ?? 0 })
                  : ""
              }
            />
            <StatCard
              icon={Percent}
              label={t("lend.avgRate")}
              variant="activity"
              unit={null}
              loading={loading}
              value={address && avg ? avg.replace("+", "") : null}
              sub={t("lend.avgRateSub")}
            />
            <StatCard
              icon={ChartColumnIncreasing}
              label={t("lend.earned")}
              variant="activity"
              loading={loading || (Boolean(address) && credit.isPending)}
              value={show(earned)}
              sub={
                address
                  ? due > 0n
                    ? t("lend.dueOnActive", { amount: tokens(due) })
                    : t("lend.onRepaid", { count: repaidCount })
                  : ""
              }
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute top-[4px] -right-[4px] h-[246px] w-[360px] max-w-none object-contain"
          />
        </div>
      </div>

      <div className="mt-[22px] flex flex-wrap items-center justify-between gap-[14px]">
        <div
          role="tablist"
          aria-label="Lend views"
          className="dash-glass relative flex max-w-full gap-[6px] max-sm:w-full overflow-x-auto rounded-[16px] p-[5px]"
        >
          {(
            [
              ["market", "Lending Marketplace"],
              ["mine", "My Lending Positions"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls="lend-view"
              onClick={() => setTab(id)}
              className={cn(
                "relative h-[38px] shrink-0 rounded-[12px] px-[14px] text-[15px] max-sm:flex-1 max-sm:px-[8px] max-sm:text-[13.5px] whitespace-nowrap sm:px-[26px] sm:text-[15.5px]",
                tab === id
                  ? "dash-accent font-semibold text-white"
                  : "dash-tile font-medium text-[color:var(--tc-1e0a10)]",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={focusForm}
          className="dash-accent relative flex h-[46px] items-center gap-[10px] rounded-[14px] px-[28px] text-[16px] font-semibold text-white"
        >
          <Plus aria-hidden="true" strokeWidth={2.2} className="size-[19px]" />
          Create Lending Offer
        </button>
      </div>

      <div className="mt-[16px] flex flex-col gap-[16px] empty:hidden">
        <Onboarding need="lend" />
        <ConsolidatePayouts />
      </div>

      <div className="mt-[18px] grid items-start gap-[22px] xl:grid-cols-[minmax(0,1fr)_350px] 2xl:grid-cols-[960fr_394fr]">
        <div id="lend-view" role="tabpanel" className="min-w-0">
          {tab === "market" ? (
            <Marketplace
              own={p?.paymentKeyHash ?? null}
              onUse={copyTerms}
              onManage={() => setTab("mine")}
            />
          ) : (
            <MyPositions loans={lending} />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-[22px]">
          <Panel
            aria-labelledby="create-title"
            className="flex flex-col px-[20px] pt-[14px] pb-[16px]"
          >
            <Title id="create-title">
              <Layers
                aria-hidden="true"
                strokeWidth={1.8}
                className="size-[24px] text-[color:var(--tc-b3123a)]"
              />
              Create Lending Offer
            </Title>
            {drafted ? (
              <p
                data-testid="assistant-draft"
                className="mt-[6px] rounded-[12px] bg-[color:var(--tc-fde8ec)] px-[12px] py-[8px] text-[13.5px] text-[color:var(--tc-8a0f2a)]"
              >
                Filled in by the Shield Assistant from your words.
                {borrowerPkh
                  ? ` Private offer: only the borrower ${borrowerPkh.slice(0, 8)}…${borrowerPkh.slice(-6)} can accept it.`
                  : ""}{" "}
                Check every field; nothing is sent until you review and sign in
                your wallet.
              </p>
            ) : null}
            {repeat ? (
              <p
                data-testid="repeat-note"
                className="mt-[6px] rounded-[12px] bg-[color:var(--tc-fde8ec)] px-[12px] py-[8px] text-[13.5px] text-[color:var(--tc-8a0f2a)]"
              >
                <strong className="font-semibold">
                  Prefilled from offer {shortRef(repeat.ref)} — review before
                  signing.
                </strong>{" "}
                The offer lifetime starts again from the chain time when you
                build it.
                {borrowerPkh
                  ? ` Private offer: only the borrower ${borrowerPkh.slice(0, 8)}…${borrowerPkh.slice(-6)} can accept it.`
                  : ""}{" "}
                Nothing is sent until you review and sign in your wallet.
              </p>
            ) : null}
            <LadderRungNote params={params} />
            <PrivateBorrowerNote params={params} />
            <form
              ref={formRef}
              onSubmit={submit}
              aria-label="Offer terms"
              className="mt-[8px] grid grid-cols-2 gap-x-[12px] gap-y-[7px]"
            >
              {input(
                "principal",
                `Principal (${NATIVE_LANE.ticker})`,
                `You hold ${units(balance.toString())}.`,
              )}
              {input(
                "interest",
                `Interest (${NATIVE_LANE.ticker})`,
                "Fixed amount the borrower adds to the principal.",
                liveRate,
              )}
              {input(
                "collateralAda",
                "Collateral (ADA)",
                "ADA the borrower must lock.",
              )}
              <div className="flex min-w-0 items-start gap-[6px]">
                <div className="min-w-0 flex-1">
                  {input("term", "Term", "Time from acceptance to maturity.")}
                </div>
                <label className="flex w-[78px] flex-col gap-[4px] text-[12.5px]">
                  <span className="font-medium text-[color:var(--tc-2a1218)]">
                    Unit
                  </span>
                  <span className="dash-tile relative flex h-[36px] items-center rounded-[10px]">
                    <select
                      name="termUnit"
                      value={fields.termUnit}
                      onChange={(e) =>
                        setFields({
                          ...fields,
                          termUnit: e.target.value as TermUnit,
                        })
                      }
                      className="w-full cursor-pointer appearance-none bg-transparent pr-[18px] pl-[9px] text-[14px] font-medium text-[color:var(--tc-1e0a10)] outline-none"
                    >
                      <option value="minutes">min</option>
                      <option value="hours">hours</option>
                      <option value="days">days</option>
                    </select>
                    <ChevronDown
                      aria-hidden="true"
                      strokeWidth={2}
                      className="pointer-events-none absolute right-[6px] size-[14px]"
                    />
                  </span>
                </label>
              </div>
              {input(
                "expiryHours",
                "Offer lifetime (hours)",
                "After this, nobody can accept; you can still cancel.",
              )}
              {input(
                "depositAda",
                "Locked ADA",
                `Returned on cancel or settlement. At least ${MIN_DEPOSIT_ADA} ADA.`,
              )}
              <p className="col-span-2 mt-[2px] flex items-center gap-[8px] text-[13.5px] font-semibold text-[color:var(--tc-1e0a10)]">
                <ShieldCheck
                  aria-hidden="true"
                  strokeWidth={1.8}
                  className="size-[19px] text-[color:var(--tc-b3123a)]"
                />
                Protection
                <span className="font-normal text-[color:var(--tc-3a2a31)]">
                  (0 means not required)
                </span>
              </p>
              {input(
                "minProtection",
                "Minimum protection",
                "Reserve the borrower must bring.",
              )}
              {input(
                "maxProtection",
                "Maximum protection",
                "At most the principal.",
              )}
              {input(
                "maxPremium",
                "Maximum premium",
                "Most the borrower pays protectors in total.",
              )}
              <div className="col-span-2 mt-[2px]">
                {preview ? (
                  <p
                    className="text-[12.5px] leading-[17px] text-[color:var(--tc-2a1218)]"
                    data-testid="offer-summary"
                  >
                    You lend {units(String(preview.principal))} for{" "}
                    {duration(String(preview.durationMs))} at{" "}
                    {rate(String(preview.interest), String(preview.principal))}
                    {"; "}
                    the borrower repays{" "}
                    {units(
                      String(
                        (preview.principal as bigint) +
                          (preview.interest as bigint),
                      ),
                    )}{" "}
                    or forfeits{" "}
                    {wholeAda(
                      String((preview.collateral as bigint) * 1_000_000n),
                    )}
                    . Network fee cap {wholeAda(DEFAULT_MAX_FEE.toString())}.
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={!ready || busy || !matches}
                  className="dash-accent relative mt-[10px] flex h-[46px] w-full items-center justify-center gap-[10px] rounded-[14px] text-[16.5px] font-semibold text-white disabled:opacity-55"
                >
                  Build and review
                  <ArrowRight
                    aria-hidden="true"
                    strokeWidth={2.2}
                    className="size-[19px]"
                  />
                </button>
                {!ready ? (
                  <p className="mt-[8px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
                    Connect a verified Preprod
                    <Term id="preprod" /> wallet to continue.
                  </p>
                ) : null}
              </div>
            </form>
            {wallet.status === "connected" ? (
              <div className="mt-[12px] empty:hidden">
                <TxPanel
                  state={flow.state}
                  ownAddress={wallet.snapshot.changeAddress}
                  onApprove={() => void flow.approveAndSign()}
                  onReset={flow.reset}
                  confirmedNote={
                    posted
                      ? `Your offer ${posted.slice(0, 12)}… is on chain. It appears in the market once the index reaches its block.`
                      : undefined
                  }
                />
              </div>
            ) : null}
          </Panel>
          <OfferLadder />
          <PricingHistoryPanel
            unit={NATIVE_LANE.principalUnit}
            termMs={termMs}
            kinds={["interest"]}
          />
        </div>
      </div>
    </div>
  );
}
