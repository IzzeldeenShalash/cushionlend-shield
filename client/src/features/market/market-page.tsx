import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CalendarCheck,
  ChevronRight,
  CircleDollarSign,
  Coins,
  HeartPulse,
  Layers,
  type LucideIcon,
  Percent,
  ReceiptText,
  Search,
  ShieldCheck,
  Wallet as WalletIcon,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import heroArt from "../../assets/dashboard/borrow-hero.webp";
import { RetryPanel } from "../../components/status";
import { Term as Explain } from "../../components/term";
import { Button } from "../../components/ui/button";
import { Badge, Card, Skeleton } from "../../components/ui/primitives";
import { useT } from "../../i18n/context";
import { type Freshness, useChainScope, useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { chainKeys } from "../../query-keys";
import { type RoleHistory, slotDate, useCredit } from "../analytics/model";
import {
  isNative,
  Panel,
  percent,
  StatCard,
  sum,
  Title,
  tokens,
  ViewAll,
} from "../dashboard/parts";
import { type LoanView, useChainNow, useLoanPositions } from "../loans/model";
import { Onboarding } from "../onboarding/onboarding";
import { useReviewedFlow } from "../transactions/flow";
import { TxPanel } from "../transactions/tx-panel";
import { useWallet } from "../wallet/wallet-context";
import { AddressMark } from "../wallet/wallet-panel";
import {
  common,
  draft,
  duration,
  NATIVE_LANE,
  type OfferFilters,
  type OfferView,
  ownerOf,
  rate,
  refParts,
  units,
  useOffer,
  useOffers,
  usePositions,
  useProtections,
  walletPlan,
  when,
} from "./model";
import { OfferWatchPanel } from "./offer-watch-panel";
import { ClosedOffers, RepeatOfferLink, useClosedOffers } from "./own-offers";
import { RateCurve } from "./rate-curve-chart";

/** Index freshness, always disclosed next to indexed figures. */
export function FreshnessNote({ freshness }: { freshness?: Freshness }) {
  if (!freshness) return null;
  const behind =
    freshness.tipHeight !== null && freshness.indexedHeight !== null
      ? freshness.tipHeight - freshness.indexedHeight
      : null;
  if (freshness.stale)
    return (
      <p
        role="status"
        data-testid="stale"
        className="flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"
      >
        <AlertTriangle aria-hidden className="size-4" /> The index may be out of
        date ({freshness.staleReason ?? "unknown reason"}). Every transaction is
        still built and checked against live chain data.
      </p>
    );
  return (
    <p className="text-xs text-ink-muted" data-testid="freshness">
      Indexed to block {freshness.indexedHeight?.toLocaleString("en-US") ?? "—"}
      {behind !== null && behind > 0 ? ` (${behind} behind the tip)` : ""}.
    </p>
  );
}

/** Server and bundled manifest must name the same custody identity. */
export function useDeploymentMatches() {
  const info = useNetworkInfo();
  const lane = info.data?.lanes.find((l) => l.lane === "native");
  return {
    info,
    matches:
      !lane ||
      (lane.vaultAddress === NATIVE_LANE.vaultAddress &&
        lane.principalUnit === NATIVE_LANE.principalUnit),
  };
}

function Term({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[12.5px] text-[color:var(--tc-3a2a31)]">{label}</dt>
      <dd className="figures text-[14.5px] font-semibold text-[color:var(--tc-1e0a10)]">
        {children}
      </dd>
    </div>
  );
}

/** Whole ADA without trailing zeros; fractions keep their digits. */
export const wholeAda = (lovelace: string) => {
  const l = BigInt(lovelace);
  return l % 1_000_000n === 0n
    ? `${(l / 1_000_000n).toLocaleString("en-US")} ADA`
    : ada(lovelace);
};

const CTA =
  "dash-accent relative inline-flex h-[40px] items-center justify-center gap-[8px] rounded-[12px] px-[18px] text-[14.5px] font-semibold text-white";
const SOFT =
  "dash-tile relative inline-flex h-[40px] items-center justify-center gap-[8px] rounded-[12px] px-[18px] text-[14.5px] font-semibold text-[color:var(--tc-a3112e)]";

function OfferCard({
  offer,
  mine,
  selected,
}: {
  offer: OfferView;
  mine: boolean;
  selected: boolean;
}) {
  const required = BigInt(offer.minProtection) > 0n;
  return (
    <li
      data-offer={offer.ref}
      className={cn(
        "figures relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px] gap-y-[4px] rounded-[12px] px-[12px] py-[8px] text-[14.5px] text-[color:var(--tc-1e0a10)] sm:grid-cols-[minmax(0,1.3fr)_72px_80px_minmax(0,1fr)_auto]",
        selected ? "dash-tile" : "bg-white/35",
      )}
    >
      <span className="flex min-w-0 flex-wrap items-center gap-x-[8px]">
        <span className="font-semibold whitespace-nowrap">
          {units(offer.principal)}
        </span>
        {mine ? (
          <span className="rounded-full bg-[color:var(--tc-f9dfe7)] px-[8px] text-[12px] font-semibold text-[color:var(--tc-a3112e)]">
            Your offer
          </span>
        ) : null}
        {offer.allowedBorrower ? (
          <span className="rounded-full bg-[#fde8c8] px-[8px] text-[12px] font-semibold text-[#7a4005]">
            Private
          </span>
        ) : null}
        {offer.lane !== "native" ? (
          <span className="rounded-full bg-white/70 px-[8px] text-[12px] font-semibold">
            Programmable lane
          </span>
        ) : null}
      </span>
      <span className="hidden rounded-[8px] bg-[color:var(--tc-f9dfe7)] px-[8px] py-[2px] text-center font-semibold text-[color:var(--tc-a3112e)] sm:block">
        {rate(offer.interest, offer.principal)}
      </span>
      <span className="hidden whitespace-nowrap sm:block">
        {duration(offer.durationMs)}
      </span>
      <span className="hidden truncate sm:block">
        {wholeAda(offer.collateralLovelace)}
        <span className="text-[12.5px] font-normal text-[color:var(--tc-3a2a31)]">
          {required ? " · protection" : ""}
        </span>
      </span>
      <Link
        to={`/app/market?offer=${encodeURIComponent(offer.ref)}`}
        aria-label={`View terms of the offer for ${units(offer.principal)} at ${rate(offer.interest, offer.principal)}`}
        className={cn(
          "relative h-[32px] rounded-[10px] px-[14px] text-[13.5px] leading-[32px] font-semibold whitespace-nowrap",
          selected
            ? "dash-tile text-[color:var(--tc-a3112e)]"
            : "dash-accent text-white",
        )}
      >
        View terms
      </Link>
      <span className="col-span-2 text-[13px] text-[color:var(--tc-3a2a31)] sm:hidden">
        {rate(offer.interest, offer.principal)} · {duration(offer.durationMs)} ·{" "}
        {wholeAda(offer.collateralLovelace)}
      </span>
    </li>
  );
}

function OfferDetail({ refText, mine }: { refText: string; mine: boolean }) {
  const offer = useOffer(refText);
  const protections = useProtections(refText);
  if (offer.isPending) return <Skeleton className="h-48 rounded-[18px]" />;
  if (offer.isError)
    return (
      <RetryPanel
        title="This offer could not be loaded"
        message={offer.error.message}
        onRetry={() => void offer.refetch()}
      />
    );
  const { offer: o, live } = offer.data;
  return (
    <Panel
      aria-labelledby="detail-title"
      data-testid="offer-detail"
      className="px-[20px] pt-[16px] pb-[18px]"
    >
      <Title id="detail-title">Offer terms</Title>
      {live === false ? (
        <p
          role="alert"
          data-testid="offer-gone"
          className="mt-2 rounded-[10px] bg-[color:var(--tc-fbe0e5)] px-3 py-2 text-[14px] text-[color:var(--tc-9c0c28)]"
        >
          This offer has just been taken or cancelled on chain. It can no longer
          be accepted.
        </p>
      ) : live === null ? (
        <p className="mt-2 text-[14px] text-[#7a4005]">
          Live status unknown: the chain provider did not answer.
        </p>
      ) : null}
      <dl className="dash-tile relative mt-[10px] grid grid-cols-2 gap-[10px] rounded-[14px] px-[14px] py-[12px] sm:grid-cols-3">
        <Term label="Principal">{units(o.principal)}</Term>
        <Term label="Interest">
          {units(o.interest)} ({rate(o.interest, o.principal)} of principal)
        </Term>
        <Term label="Borrower repays">
          {units((BigInt(o.principal) + BigInt(o.interest)).toString())}
        </Term>
        <Term label="Collateral locked">{wholeAda(o.collateralLovelace)}</Term>
        <Term label="Term">{duration(o.durationMs)}</Term>
        <Term label="Offer expires">{when(o.expiryMs)}</Term>
        <Term label="Protection required">
          {units(o.minProtection)} – {units(o.maxProtection)}
        </Term>
        <Term label="Max premium">{units(o.maxPremium)}</Term>
        <Term label="Lender">{o.lender.slice(0, 10)}…</Term>
      </dl>
      <h3 className="mt-[12px] text-[15px] font-semibold text-[color:var(--tc-2a0d14)]">
        Risks
      </h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-[13.5px] text-[color:var(--tc-3a2a31)]">
        <li>
          Loans are fixed term. After maturity without repayment the lender
          claims protector reserves first, then the ADA collateral.
        </li>
        <li>
          Collateral is ADA and is not liquidated on price moves. If ADA falls,
          collateral plus reserves may be worth less than the debt.
        </li>
        <li>
          Protectors lose up to their whole reserve on default
          <Explain id="default" /> and earn only the premium otherwise.
        </li>
      </ul>
      <h3 className="mt-[12px] text-[15px] font-semibold text-[color:var(--tc-2a0d14)]">
        Protection committed
      </h3>
      {protections.data?.items.length ? (
        <ul className="mt-1 space-y-1 text-[13.5px] text-[color:var(--tc-1e0a10)]">
          {protections.data.items.map((p) => (
            <li key={p.ref} className="figures">
              {units(p.reserve)} reserve · premium {units(p.premium)} · until{" "}
              {when(p.expiryMs)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[13.5px] text-[color:var(--tc-3a2a31)]">
          No protection committed yet.
        </p>
      )}
      <div className="mt-[14px] flex flex-wrap gap-2">
        {!mine && live !== false && o.lane === "native" ? (
          <Link
            to={`/app/borrow/${encodeURIComponent(o.ref)}`}
            data-testid="borrow-link"
            className={CTA}
          >
            Borrow with this offer
            <ArrowRight aria-hidden className="size-[17px]" />
          </Link>
        ) : null}
        {!mine && live !== false && o.lane === "native" ? (
          <Link
            to={`/app/protection?offer=${encodeURIComponent(o.ref)}`}
            className={SOFT}
          >
            Protect this offer
          </Link>
        ) : null}
        <Link to="/app/market" className={SOFT}>
          Back to offers
        </Link>
      </div>
    </Panel>
  );
}

/** True once an offer or commitment expiry has passed (wall clock). */
export const lapsed = (expiryMs: string) => Number(expiryMs) <= Date.now();

/**
 * Your open offers, each cancellable with a reviewed transaction, including
 * expired ones: they still lock your value until you cancel them. Expired
 * and closed (accepted or cancelled) offers can be repeated.
 */
export function MyOffers() {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const positions = usePositions(address);
  const closed = useClosedOffers(address, positions.data?.openOffers);
  const flow = useReviewedFlow();
  const queryClient = useQueryClient();
  const scope = useChainScope();
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    if (flow.state.step === "confirmed" && scope)
      void queryClient.invalidateQueries({ queryKey: chainKeys.all(scope) });
  }, [flow.state.step, scope, queryClient]);
  if (wallet.status !== "connected") return null;
  // Browser cancellation covers the native lane; the CLI covers both.
  const offers = (positions.data?.openOffers ?? []).filter(
    (o) => o.lane === "native",
  );
  const cancel = (offer: OfferView) => {
    setTarget(offer.ref);
    void flow.begin(async (w) => {
      const d = await draft(
        "/api/v1/build/offer-cancel",
        { wallet: walletPlan(w.snapshot), target: offer.ref },
        {
          ...common(w.snapshot),
          action: "cancel-offer",
          target: refParts(offer.ref),
          locked: {
            lovelace: BigInt(offer.depositLovelace),
            principal: BigInt(offer.principal),
          },
          maxTopUp: 2_000_000n,
        },
      );
      return d;
    });
  };
  return (
    <section aria-labelledby="mine-title" className="flex flex-col gap-3">
      <h2 id="mine-title" className="text-xl font-semibold">
        Your open offers
      </h2>
      {positions.isError ? (
        <RetryPanel
          title="Your offers could not be loaded"
          message={positions.error.message}
          onRetry={() => void positions.refetch()}
        />
      ) : offers.length === 0 ? (
        <p className="text-sm text-ink-muted" data-testid="no-own-offers">
          You have no open offers.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {offers.map((o) => (
            <li
              key={o.ref}
              data-own-offer={o.ref}
              data-expired={lapsed(o.expiryMs) ? "true" : undefined}
            >
              <Card className="flex flex-wrap items-center justify-between gap-3 py-4">
                <span className="figures flex flex-wrap items-center gap-2">
                  {units(o.principal)} · {rate(o.interest, o.principal)} ·{" "}
                  {duration(o.durationMs)} ·{" "}
                  {lapsed(o.expiryMs) ? (
                    <Badge tone="warning">
                      Expired {when(o.expiryMs)}: nobody can accept it, cancel
                      to recover your principal and ADA
                    </Badge>
                  ) : (
                    <>expires {when(o.expiryMs)}</>
                  )}
                </span>
                <span className="flex flex-wrap gap-2">
                  {lapsed(o.expiryMs) ? <RepeatOfferLink offer={o} /> : null}
                  <Button
                    variant="secondary"
                    disabled={
                      flow.state.step !== "idle" &&
                      flow.state.step !== "failed" &&
                      flow.state.step !== "confirmed"
                    }
                    onClick={() => cancel(o)}
                  >
                    Cancel offer
                  </Button>
                </span>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <ClosedOffers offers={closed} />
      {target && wallet.status === "connected" ? (
        // Outside the list: the row leaves once the index sees the cancel,
        // and the outcome must stay visible until the ledger confirms it.
        <div data-cancel-flow={target}>
          <TxPanel
            state={flow.state}
            ownAddress={wallet.snapshot.changeAddress}
            onApprove={() => void flow.approveAndSign()}
            onReset={() => {
              flow.reset();
              setTarget(null);
            }}
            confirmedNote="Your principal and locked ADA are back in your wallet."
          />
        </div>
      ) : null}
    </section>
  );
}

/* --------------------------------------------------------------- borrow */

const DAY_MS = 86_400_000;
const loanRef = (id: string) => `#B-${id.slice(0, 4).toUpperCase()}`;

function Fact({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="dash-tile relative flex min-w-0 items-center gap-[12px] rounded-[14px] px-[14px] py-[10px]">
      <Icon
        aria-hidden="true"
        strokeWidth={1.7}
        className="size-[26px] shrink-0 text-[color:var(--tc-b3123a)]"
      />
      <div className="min-w-0">
        <p className="truncate text-[12.5px] text-[color:var(--tc-2a1218)]">
          {label}
        </p>
        <p className="figures truncate text-[18px] leading-[24px] font-bold text-[color:var(--tc-1e0a10)]">
          {value}
        </p>
      </div>
    </div>
  );
}

function AssetRow({
  icon: Icon,
  label,
  asset,
  note,
}: {
  icon: LucideIcon;
  label: string;
  asset: string;
  note: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[14px]">
        <span className="font-medium text-[color:var(--tc-2a1218)]">
          {label}
        </span>
        <span className="figures truncate text-[13px] text-[color:var(--tc-2a1218)]">
          {note}
        </span>
      </div>
      <p className="dash-tile relative mt-[6px] flex h-[44px] items-center gap-[12px] rounded-[12px] px-[16px] text-[16px] font-semibold text-[color:var(--tc-1e0a10)]">
        <Icon
          aria-hidden="true"
          strokeWidth={1.7}
          className="size-[22px] text-[color:var(--tc-2a1218)]"
        />
        {asset}
      </p>
    </div>
  );
}

function ActionCard({
  icon: Icon,
  title,
  text,
  to,
  action,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  to: string | null;
  action: string;
}) {
  return (
    <section
      aria-label={title}
      className="dash-glass relative flex items-center gap-[16px] rounded-[18px] px-[22px] py-[16px]"
    >
      <Icon
        aria-hidden="true"
        strokeWidth={1.7}
        className="size-[32px] shrink-0 text-[color:var(--tc-b3123a)]"
      />
      <div className="min-w-0 flex-1">
        <h2 className="text-[18px] leading-[24px] font-semibold text-[color:var(--tc-2a0d14)]">
          {title}
        </h2>
        <p className="text-[14px] text-[color:var(--tc-2a1218)]">{text}</p>
      </div>
      {to ? (
        <Link
          to={to}
          className="dash-tile relative inline-flex h-[38px] shrink-0 items-center gap-[7px] rounded-[12px] px-[16px] text-[14.5px] font-semibold whitespace-nowrap text-[color:var(--tc-a3112e)]"
        >
          {action}
          <ArrowRight aria-hidden className="size-[16px]" />
        </Link>
      ) : null}
    </section>
  );
}

/** Time left before the soonest maturity: the borrower's real deadline. */
function MaturityHealth({ loans, now }: { loans: LoanView[]; now: number }) {
  const next = [...loans].sort(
    (a, b) => Number(a.maturityMs) - Number(b.maturityMs),
  )[0];
  const start = next ? Number(next.startedAtMs) : 0;
  const end = next ? Number(next.maturityMs) : 0;
  const used = next
    ? Math.min(1, Math.max(0, (now - start) / Math.max(1, end - start)))
    : 0;
  const left = end - now;
  const state = !next
    ? null
    : left <= DAY_MS
      ? "due"
      : left <= 7 * DAY_MS
        ? "watch"
        : "safe";
  return (
    <Panel
      aria-labelledby="health-title"
      className="px-[22px] pt-[16px] pb-[18px]"
    >
      <div className="flex items-center justify-between gap-3">
        <Title id="health-title">
          <HeartPulse
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[24px] text-[color:var(--tc-c4142f)]"
          />
          Maturity Health
        </Title>
        <p className="figures text-[14.5px] font-semibold text-[color:var(--tc-1e0a10)]">
          {next
            ? left > 0
              ? `${loanRef(next.loanId)} due in ${duration(String(left))}`
              : `${loanRef(next.loanId)} has matured`
            : "No active loans"}
        </p>
      </div>
      <div
        role="img"
        aria-label={
          next
            ? `${Math.round(used * 100)}% of the term of ${loanRef(next.loanId)} has passed`
            : "No active loan term"
        }
        className="mt-[14px] h-[20px] overflow-hidden rounded-full bg-white/60 shadow-[inset_0_1px_3px_color-mix(in_oklab,var(--tc-2a0d14)_12%,transparent)]"
      >
        <span
          className={cn(
            "block h-full rounded-full",
            state === "due"
              ? "bg-[linear-gradient(90deg,var(--tc-c4142f),var(--tc-8f0c26))]"
              : state === "watch"
                ? "bg-[linear-gradient(90deg,#e8a33c,var(--tc-c4142f))]"
                : "bg-[linear-gradient(90deg,var(--tc-b3123a),var(--tc-d65c7d))]",
          )}
          style={{ width: `${Math.max(used * 100, next ? 3 : 0)}%` }}
        />
      </div>
      <ul className="mt-[12px] flex flex-wrap justify-between gap-x-[18px] gap-y-1 text-[13.5px] text-[color:var(--tc-1e0a10)]">
        {[
          ["#1b8a3a", "Safe (over 7 days left)", "safe"],
          ["#e8a33c", "Watch (1 to 7 days)", "watch"],
          ["var(--tc-c4142f)", "Due (24 hours or less)", "due"],
        ].map(([color, label, id]) => (
          <li
            key={id}
            className={cn(
              "flex items-center gap-[7px]",
              state === id && "font-semibold",
            )}
          >
            <span
              aria-hidden="true"
              className="size-[10px] rounded-full"
              style={{ background: color }}
            />
            {label}
          </li>
        ))}
      </ul>
      <p className="mt-[8px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
        Collateral is not liquidated on price moves; the deadline is maturity
        <Explain id="maturity" />. Repay before it to get your ADA back.
      </p>
    </Panel>
  );
}

const OUTCOME: Record<string, [string, string]> = {
  active: ["Active", "bg-[#dcf1e0] text-[#1b6e31]"],
  repaid: ["Repaid", "bg-white/70 text-[color:var(--tc-1e0a10)]"],
  defaulted: [
    "Defaulted",
    "bg-[color:var(--tc-fbe0e5)] text-[color:var(--tc-9c0c28)]",
  ],
  refinanced: [
    "Refinanced",
    "bg-[color:var(--tc-f9dfe7)] text-[color:var(--tc-a3112e)]",
  ],
  "closed-unclassified": [
    "Closed",
    "bg-white/70 text-[color:var(--tc-1e0a10)]",
  ],
};

function MyBorrows({
  history,
  connected,
}: {
  history: RoleHistory["loans"];
  connected: boolean;
}) {
  if (!connected)
    return (
      <p className="py-[30px] text-center text-[14px] text-[color:var(--tc-3a2a31)]">
        Connect a wallet to see the loans you have taken.
      </p>
    );
  if (history.length === 0)
    return (
      <p className="py-[30px] text-center text-[14px] text-[color:var(--tc-3a2a31)]">
        You have not borrowed yet. Pick an offer under New Borrow.
      </p>
    );
  const sorted = [...history].sort(
    (a, b) => Number(b.createdSlot ?? 0) - Number(a.createdSlot ?? 0),
  );
  return (
    <ul className="figures flex flex-col gap-[5px] text-[14.5px] text-[color:var(--tc-1e0a10)]">
      {sorted.map((l) => {
        const [label, tone] = OUTCOME[l.outcome] ?? [l.outcome, "bg-white/70"];
        return (
          <li
            key={l.loanId}
            className="dash-tile relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[14px] rounded-[12px] px-[14px] py-[9px] sm:grid-cols-[96px_1fr_1fr_auto]"
          >
            <Link
              to={`/app/loans/${l.loanId}`}
              className="font-semibold hover:underline"
            >
              {loanRef(l.loanId)}
            </Link>
            <span className="hidden sm:block">
              {isNative(l.asset) ? units(l.principal) : "Other asset"}
            </span>
            <span className="hidden sm:block">
              {isNative(l.asset) ? rate(l.interest, l.principal) : ""} · opened{" "}
              {slotDate(l.createdSlot).slice(0, 10)}
            </span>
            <span
              className={cn(
                "justify-self-end rounded-full px-[10px] py-[2px] text-[13px] font-semibold",
                tone,
              )}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default function MarketPage() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const selected = params.get("offer");
  const [filters, setFilters] = useState<OfferFilters>({});
  const [tab, setTab] = useState<"new" | "mine">("new");
  const offers = useOffers(filters);
  const { info, matches } = useDeploymentMatches();
  const { state: wallet } = useWallet();
  const own =
    wallet.status === "connected"
      ? (() => {
          try {
            return ownerOf(wallet.snapshot);
          } catch {
            return null;
          }
        })()
      : null;
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const positions = useLoanPositions(address);
  const credit = useCredit(address ?? undefined);
  const chainNow = useChainNow();
  const now = chainNow.data ? Number(chainNow.data) : Date.now();
  const items = offers.data?.pages.flatMap((p) => p.items) ?? [];
  const freshness = offers.data?.pages.at(-1)?.freshness;
  const others = items.filter((o) => o.lender !== own);

  const borrowing = (address ? (positions.data?.borrowing ?? []) : []).filter(
    (l) => l.status === "active" && isNative(l.principalAsset),
  );
  const borrowed = sum(borrowing.map((l) => BigInt(l.originalPrincipal)));
  const interest = sum(borrowing.map((l) => BigInt(l.originalInterest)));
  const owed = sum(borrowing.map((l) => BigInt(l.remainingDebt)));
  const history = address ? (credit.data?.borrower.loans ?? []) : [];
  const repaid = history.filter(
    (l) => l.outcome === "repaid" && isNative(l.asset),
  );
  const repaidTotal = sum(
    repaid.map((l) => BigInt(l.principal) + BigInt(l.interest)),
  );
  const soonest = [...borrowing].sort(
    (a, b) => Number(a.maturityMs) - Number(b.maturityMs),
  )[0];
  const loading = Boolean(address) && positions.isPending;
  const show = (n: bigint) => (address ? tokens(n) : null);
  const lowest = others.length
    ? others.reduce((best, o) =>
        BigInt(o.interest) * BigInt(best.principal) <
        BigInt(best.interest) * BigInt(o.principal)
          ? o
          : best,
      )
    : null;
  const minCollateral = others.length
    ? others.reduce(
        (m, o) =>
          BigInt(o.collateralLovelace) < m ? BigInt(o.collateralLovelace) : m,
        BigInt(others[0]?.collateralLovelace ?? "0"),
      )
    : null;

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const num = (name: string, scale: bigint) => {
      const text = String(data.get(name) ?? "").trim();
      return /^\d{1,12}$/.test(text)
        ? (BigInt(text) * scale).toString()
        : undefined;
    };
    setFilters({
      minPrincipal: num("minPrincipal", 1n),
      maxPrincipal: num("maxPrincipal", 1n),
      maxInterest: num("maxInterest", 1n),
      maxDurationMs: num("maxDays", 86_400_000n),
    });
    if (selected) setParams({});
  };

  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[22px] 2xl:grid-cols-[1016fr_340fr]">
        <div className="min-w-0">
          <header className="pt-[16px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              {t("nav.borrow")}
              <WalletIcon
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[30px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
              {t.rich("market.lead", {
                ticker: NATIVE_LANE.ticker,
                explain: <Explain id="collateral" />,
              })}
            </p>
          </header>
          <div className="stat-grid mt-[16px] grid gap-[20px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[316fr_207fr_222fr_208fr]">
            <StatCard
              icon={Layers}
              label={t("market.totalBorrowed")}
              variant="activity"
              wide
              loading={loading}
              value={show(borrowed)}
              sub={
                address
                  ? t("market.principalIn", { count: borrowing.length })
                  : t("common.connectWallet")
              }
            />
            <StatCard
              icon={Box}
              label={t("market.activeBorrows")}
              variant="activity"
              unit={null}
              loading={loading}
              value={address ? String(borrowing.length) : null}
              sub={
                address
                  ? t("market.due", {
                      amount: tokens(owed),
                      ticker: NATIVE_LANE.ticker,
                    })
                  : ""
              }
            />
            <StatCard
              icon={Percent}
              label={t("market.avgRate")}
              variant="activity"
              unit={null}
              loading={loading}
              value={
                address && borrowed > 0n
                  ? (percent(interest, borrowed, 1) ?? "").replace("+", "")
                  : null
              }
              sub={t("market.fixedTerm")}
            />
            <StatCard
              icon={CalendarCheck}
              label={t("market.totalRepaid")}
              variant="activity"
              loading={loading || (Boolean(address) && credit.isPending)}
              value={show(repaidTotal)}
              sub={
                address
                  ? t("market.repaidInFull", { count: repaid.length })
                  : ""
              }
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute top-[2px] -right-[6px] h-[252px] w-[340px] max-w-none object-contain"
          />
        </div>
      </div>

      <div className="mt-[20px] flex flex-col gap-[16px] empty:hidden">
        {!matches ? (
          <p
            role="alert"
            className="rounded-[12px] bg-[color:var(--tc-fbe0e5)] px-3 py-2 text-[14px] text-[color:var(--tc-9c0c28)]"
            data-testid="deployment-mismatch"
          >
            {t("common.deploymentMismatch")}
          </p>
        ) : null}
        <Onboarding need="lend" />
      </div>

      {/* Open offers by term and rate, the wallet's own left out like the list's facts. */}
      {offers.isSuccess ? (
        <div className="mt-[20px]">
          <RateCurve offers={others} more={offers.hasNextPage} viewer={own} />
        </div>
      ) : null}

      <div className="mt-[20px] grid items-start gap-[22px] 2xl:grid-cols-[672fr_684fr]">
        <Panel
          aria-labelledby="borrow-title"
          className="flex flex-col px-[20px] pt-[16px] pb-[18px]"
        >
          <Title id="borrow-title">Borrow Assets</Title>
          <p className="text-[14px] text-[color:var(--tc-2a1218)]">
            Lenders post offers; you borrow by accepting one. Set what you need
            and pick the offer that suits you.
          </p>
          <div
            role="tablist"
            aria-label="Borrow views"
            className="mt-[14px] grid grid-cols-2 gap-[6px] rounded-[14px] bg-white/40 p-[4px]"
          >
            {(
              [
                ["new", "New Borrow"],
                ["mine", "My Borrows"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-controls="borrow-view"
                onClick={() => setTab(id)}
                className={cn(
                  "relative h-[38px] rounded-[11px] text-[15px] whitespace-nowrap",
                  tab === id
                    ? "dash-accent font-semibold text-white"
                    : "dash-tile font-medium text-[color:var(--tc-1e0a10)]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div id="borrow-view" role="tabpanel" className="mt-[14px]">
            {tab === "mine" ? (
              <MyBorrows history={history} connected={Boolean(address)} />
            ) : (
              <div className="flex flex-col gap-[12px]">
                <AssetRow
                  icon={Coins}
                  label="Collateral Asset"
                  asset="ADA"
                  note={
                    wallet.status === "connected"
                      ? `Wallet balance: ${wholeAda(wallet.snapshot.lovelace.toString())}`
                      : "Connect a wallet to see your balance"
                  }
                />
                <AssetRow
                  icon={CircleDollarSign}
                  label="Borrow Asset"
                  asset={NATIVE_LANE.ticker}
                  note={`Available: ${units(sum(others.map((o) => BigInt(o.principal))).toString())} in ${others.length}${offers.hasNextPage ? "+" : ""} ${others.length === 1 ? "offer" : "offers"}`}
                />
                <form
                  onSubmit={apply}
                  aria-label="Filter offers"
                  className="grid grid-cols-2 gap-[10px] sm:grid-cols-4"
                >
                  {[
                    ["minPrincipal", "Min principal"],
                    ["maxPrincipal", "Max principal"],
                    ["maxInterest", "Max interest"],
                    ["maxDays", "Max term (days)"],
                  ].map(([name, label]) => (
                    <label
                      key={name}
                      className="flex min-w-0 flex-col gap-[5px] text-[13px] font-medium text-[color:var(--tc-2a1218)]"
                    >
                      {label}
                      <input
                        name={name}
                        inputMode="numeric"
                        pattern="\d*"
                        placeholder="Any"
                        className="dash-tile figures relative h-[40px] min-w-0 rounded-[11px] px-[12px] text-[15px] font-semibold text-[color:var(--tc-1e0a10)] outline-none placeholder:font-normal placeholder:text-[color:var(--tc-6a5560)]"
                      />
                    </label>
                  ))}
                  <div className="col-span-2 grid grid-cols-3 gap-[10px] sm:col-span-4">
                    <Fact
                      icon={Search}
                      label="Matching Offers"
                      value={`${others.length}${offers.hasNextPage ? "+" : ""}`}
                    />
                    <Fact
                      icon={Percent}
                      label="Lowest Rate"
                      value={
                        lowest ? rate(lowest.interest, lowest.principal) : "—"
                      }
                    />
                    <Fact
                      icon={ShieldCheck}
                      label="Least Collateral"
                      value={
                        minCollateral !== null
                          ? wholeAda(minCollateral.toString())
                          : "—"
                      }
                    />
                  </div>
                  <button
                    type="submit"
                    className="dash-accent relative col-span-2 flex h-[48px] items-center justify-center gap-[10px] rounded-[14px] text-[16.5px] font-semibold text-white sm:col-span-4"
                  >
                    <Search aria-hidden className="size-[19px]" />
                    Apply and show offers
                  </button>
                </form>
                <FreshnessNote freshness={freshness} />
                {info.isError || offers.isError ? (
                  <RetryPanel
                    title="Offers are unavailable"
                    message={
                      (offers.error ?? info.error)?.message ??
                      "The service did not answer."
                    }
                    onRetry={() => {
                      void info.refetch();
                      void offers.refetch();
                    }}
                  />
                ) : offers.isPending ? (
                  <div className="grid gap-2" aria-busy="true">
                    <Skeleton className="h-[48px]" />
                    <Skeleton className="h-[48px]" />
                  </div>
                ) : items.length === 0 ? (
                  <div className="py-[18px] text-center">
                    <h2 className="text-[16px] font-semibold text-[color:var(--tc-2a0d14)]">
                      No open offers match
                    </h2>
                    <p className="mt-1 text-[14px] text-[color:var(--tc-3a2a31)]">
                      {Object.values(filters).some(Boolean)
                        ? "Widen the filters to see more offers."
                        : "Nobody has an open offer right now. Create the first one."}
                    </p>
                  </div>
                ) : (
                  <>
                    <ul
                      className="flex flex-col gap-[5px]"
                      data-testid="offer-list"
                    >
                      {items.map((o) => (
                        <OfferCard
                          key={o.ref}
                          offer={o}
                          mine={o.lender === own}
                          selected={o.ref === selected}
                        />
                      ))}
                    </ul>
                    {offers.hasNextPage ? (
                      <button
                        type="button"
                        className={cn(SOFT, "self-center")}
                        disabled={offers.isFetchingNextPage}
                        onClick={() => void offers.fetchNextPage()}
                      >
                        {offers.isFetchingNextPage
                          ? "Loading…"
                          : "Load more offers"}
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            )}
          </div>
        </Panel>

        <div className="flex min-w-0 flex-col gap-[20px]">
          {selected ? (
            <OfferDetail
              refText={selected}
              mine={items.some((o) => o.ref === selected && o.lender === own)}
            />
          ) : null}
          <Panel
            aria-labelledby="active-borrowings-title"
            className="px-[20px] pt-[16px] pb-[16px]"
          >
            <div className="flex items-center justify-between">
              <Title id="active-borrowings-title">Active Borrowings</Title>
              <ViewAll to="/app/portfolio" label="View all positions" />
            </div>
            {!address ? (
              <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
                Connect a wallet to see your active loans.
              </p>
            ) : borrowing.length === 0 ? (
              <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
                No active loans. Accepted offers appear here.
              </p>
            ) : (
              <ul className="mt-[10px] flex flex-col gap-[6px]">
                {borrowing.map((l) => {
                  const matured = Number(l.maturityMs) <= now;
                  return (
                    <li key={l.loanId}>
                      <Link
                        to={`/app/loans/${l.loanId}`}
                        className="dash-tile figures relative grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-[14px] rounded-[14px] px-[14px] py-[10px] text-[color:var(--tc-1e0a10)] sm:grid-cols-[40px_minmax(0,1fr)_auto_80px_110px_20px]"
                      >
                        <AddressMark address={l.loanId} />
                        <span className="min-w-0">
                          <span className="block text-[17px] font-semibold">
                            {loanRef(l.loanId)}
                          </span>
                          <span className="block text-[14px] text-[color:var(--tc-2a1218)]">
                            {units(l.originalPrincipal)}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-[12px] py-[3px] text-[13.5px] font-semibold",
                            matured
                              ? "bg-[#fde8c8] text-[#7a4005]"
                              : "bg-[#dcf1e0] text-[#1b6e31]",
                          )}
                        >
                          {matured ? "Matured" : "Active"}
                        </span>
                        <span className="hidden text-center sm:block">
                          <span className="block text-[12.5px] text-[color:var(--tc-2a1218)]">
                            Rate
                          </span>
                          <span className="block font-bold">
                            {rate(l.originalInterest, l.originalPrincipal)}
                          </span>
                        </span>
                        <span className="hidden text-center sm:block">
                          <span className="block text-[12.5px] text-[color:var(--tc-2a1218)]">
                            Due
                          </span>
                          <span className="block font-bold">
                            {tokens(BigInt(l.remainingDebt))}
                          </span>
                        </span>
                        <ChevronRight
                          aria-hidden="true"
                          className="hidden size-[18px] sm:block"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <OfferWatchPanel />
          <ActionCard
            icon={ReceiptText}
            title="Repayment"
            text={
              soonest
                ? `${loanRef(soonest.loanId)} is due soonest: ${units(soonest.remainingDebt)}.`
                : "Repay a loan in full or in part from its page."
            }
            to={soonest ? `/app/loans/${soonest.loanId}` : null}
            action="Repay Now"
          />
          <ActionCard
            icon={Layers}
            title="Collateral"
            text="Your ADA stays locked until you repay in full; it is never sold on price moves."
            to={soonest ? `/app/loans/${soonest.loanId}` : null}
            action="View Loan"
          />
          <MaturityHealth loans={borrowing} now={now} />
        </div>
      </div>

      {wallet.status === "connected" ? (
        <Panel className="mt-[22px] px-[20px] pt-[16px] pb-[16px]">
          <MyOffers />
        </Panel>
      ) : null}
    </div>
  );
}
