import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleCheck,
  CircleX,
  Coins,
  Layers,
  type LucideIcon,
  Shield,
  ShieldCheck,
  Umbrella,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import heroArt from "../../assets/dashboard/protection-hero.webp";
import { RetryPanel } from "../../components/status";
import { Term } from "../../components/term";
import { Skeleton } from "../../components/ui/primitives";
import { useT } from "../../i18n/context";
import type { MessageKey } from "../../i18n/en";
import { useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { chainKeys } from "../../query-keys";
import { type RoleHistory, useCredit } from "../analytics/model";
import {
  ago,
  isNative,
  Panel,
  percent,
  ref,
  StatCard,
  slotMs,
  sum,
  Title,
  tokens,
} from "../dashboard/parts";
import { type LoanView, useChainNow, useLoanPositions } from "../loans/model";
import {
  FreshnessNote,
  lapsed,
  useDeploymentMatches,
  wholeAda,
} from "../market/market-page";
import {
  chainNowMs,
  common,
  draft,
  duration,
  type OfferView,
  ownerOf,
  type ProtectionView,
  refParts,
  units,
  useOffer,
  useOffers,
  usePositions,
  useProtections,
  walletPlan,
  when,
} from "../market/model";
import { PricingHistoryPanel } from "../market/pricing-history";
import { Onboarding, principalBalance } from "../onboarding/onboarding";
import { ConsolidatePayouts } from "../transactions/consolidate";
import { useReviewedFlow } from "../transactions/flow";
import { TxPanel } from "../transactions/tx-panel";
import { useWallet } from "../wallet/wallet-context";
import { BasketPanel } from "./basket-panel";
import { ExposurePanel } from "./exposure-panel";

const MIN_DEPOSIT_ADA = 3n;

const CTA =
  "dash-accent relative inline-flex h-[40px] items-center justify-center gap-[8px] rounded-[12px] px-[18px] text-[14.5px] font-semibold text-white disabled:opacity-60";
const SOFT =
  "dash-tile relative inline-flex h-[36px] items-center justify-center gap-[8px] rounded-[11px] px-[14px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] disabled:opacity-60";
const INPUT =
  "dash-tile figures relative h-[40px] min-w-0 rounded-[11px] px-[12px] text-[15px] font-semibold text-[color:var(--tc-1e0a10)] outline-none";

/** The wallet's payment key hash, or null without a usable wallet. */
function useOwner() {
  const { state: wallet } = useWallet();
  if (wallet.status !== "connected") return null;
  try {
    return ownerOf(wallet.snapshot);
  } catch {
    return null;
  }
}

/** Premium as a share of the reserve it pays for. */
const premiumRate = (premium: string, reserve: string) =>
  (percent(BigInt(premium), BigInt(reserve), 1) ?? "—").replace("+", "");

/** Reserve and premium a basket suggestion fills in for review. */
type Suggested = { reserve: string; premium: string };

function CommitForm({
  offer,
  suggested,
}: {
  offer: OfferView;
  suggested?: Suggested | null;
}) {
  const { state: wallet } = useWallet();
  const flow = useReviewedFlow();
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const { matches } = useDeploymentMatches();
  const [reserve, setReserve] = useState(
    suggested?.reserve ??
      (offer.maxProtection === "0" ? "" : offer.maxProtection),
  );
  const [premium, setPremium] = useState(
    suggested?.premium ?? offer.maxPremium,
  );
  const [hours, setHours] = useState("24");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (flow.state.step === "confirmed" && scope)
      void queryClient.invalidateQueries({ queryKey: chainKeys.all(scope) });
  }, [flow.state.step, scope, queryClient]);
  const ready =
    wallet.status === "connected" && wallet.readiness.state === "ready";
  const own = useOwner();
  const isLender = own === offer.lender;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (
      !/^\d{1,15}$/.test(reserve) ||
      !/^\d{1,15}$/.test(premium) ||
      !/^\d{1,3}$/.test(hours)
    )
      return setError("Enter whole numbers.");
    const r = BigInt(reserve);
    const p = BigInt(premium);
    const h = BigInt(hours);
    if (r < 1n || r > BigInt(offer.maxProtection))
      return setError(
        `The reserve must be 1 to ${units(offer.maxProtection)}.`,
      );
    if (p > BigInt(offer.maxPremium))
      return setError(`The premium can be at most ${units(offer.maxPremium)}.`);
    if (h < 1n || h > 720n)
      return setError("The commitment lifetime must be 1 to 720 hours.");
    if (
      wallet.status === "connected" &&
      r > principalBalance(wallet.snapshot.utxos)
    )
      return setError("Your wallet does not hold that much tUSDM.");
    void flow.begin(async (w) => {
      const now = await chainNowMs();
      // A commitment must also end by the lender offer's expiry to be posted.
      const until = now + h * 3_600_000n;
      const expiryMs =
        until < BigInt(offer.expiryMs) ? until : BigInt(offer.expiryMs);
      const deposit = MIN_DEPOSIT_ADA * 1_000_000n;
      return draft(
        "/api/v1/build/protection",
        {
          wallet: walletPlan(w.snapshot),
          offerRef: offer.ref,
          termsHash: offer.termsHash,
          reserve: r.toString(),
          premium: p.toString(),
          expiryMs: expiryMs.toString(),
          depositLovelace: deposit.toString(),
        },
        {
          ...common(w.snapshot),
          action: "post-protection",
          protection: {
            offer: refParts(offer.ref),
            termsHash: offer.termsHash,
            reserve: r,
            premium: p,
            expiryMs,
            depositLovelace: deposit,
          },
        },
      );
    });
  };

  const busy =
    flow.state.step !== "idle" &&
    flow.state.step !== "failed" &&
    flow.state.step !== "confirmed";
  return (
    <section
      aria-labelledby="commit-title"
      data-testid="commit-form"
      className="mt-[14px]"
    >
      <h3
        id="commit-title"
        className="text-[16px] font-semibold text-[color:var(--tc-2a0d14)]"
      >
        Commit protection to this offer
      </h3>
      <p className="mt-1 text-[13.5px] text-[color:var(--tc-3a2a31)]">
        Your reserve stays locked until the borrower accepts, you cancel, or the
        loan settles. On default it covers the lender before the collateral. You
        earn the premium when a borrower accepts with your commitment.
      </p>
      {isLender ? (
        <p role="alert" className="mt-3 text-[14px] text-[#7a4005]">
          You are this offer's lender. A lender cannot protect their own offer.
        </p>
      ) : (
        <form
          onSubmit={submit}
          className="mt-[10px] grid gap-[10px] sm:grid-cols-3"
          aria-label="Commitment terms"
        >
          {(
            [
              ["reserve", "Reserve (tUSDM units)", reserve, setReserve],
              ["premium", "Premium (tUSDM units)", premium, setPremium],
              ["hours", "Lifetime (hours)", hours, setHours],
            ] as const
          ).map(([name, label, value, set]) => (
            <label
              key={name}
              className="flex min-w-0 flex-col gap-[5px] text-[13px] font-medium text-[color:var(--tc-2a1218)]"
            >
              {label}
              <input
                name={name}
                value={value}
                inputMode="numeric"
                onChange={(e) => set(e.target.value.trim())}
                className={INPUT}
              />
            </label>
          ))}
          {error ? (
            <p
              role="alert"
              className="text-[14px] text-[color:var(--tc-9c0c28)] sm:col-span-3"
            >
              {error}
            </p>
          ) : null}
          <p className="text-[12.5px] text-[color:var(--tc-3a2a31)] sm:col-span-3">
            Locks {ada((MIN_DEPOSIT_ADA * 1_000_000n).toString())} with the
            reserve, returned on cancel or settlement.
            {/^\d{1,15}$/.test(reserve) &&
            /^\d{1,15}$/.test(premium) &&
            reserve !== "0"
              ? ` The premium is ${premiumRate(premium, reserve)} of the reserve.`
              : ""}
          </p>
          <button
            type="submit"
            disabled={!ready || busy || !matches}
            className={cn(CTA, "justify-self-start")}
          >
            Build and review
          </button>
        </form>
      )}
      {wallet.status === "connected" ? (
        <TxPanel
          state={flow.state}
          ownAddress={wallet.snapshot.changeAddress}
          onApprove={() => void flow.approveAndSign()}
          onReset={flow.reset}
          confirmedNote="Your commitment is on chain. It lists under the offer once the index reaches its block."
        />
      ) : null}
    </section>
  );
}

function MyCommitments() {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const positions = usePositions(address);
  const flow = useReviewedFlow();
  const [target, setTarget] = useState<string | null>(null);
  const scope = useChainScope();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (flow.state.step === "confirmed" && scope)
      void queryClient.invalidateQueries({ queryKey: chainKeys.all(scope) });
  }, [flow.state.step, scope, queryClient]);
  if (wallet.status !== "connected") return null;
  const items = (positions.data?.openProtection ?? []).filter(
    (p) => p.lane === "native",
  );
  const cancel = (p: ProtectionView) => {
    setTarget(p.ref);
    void flow.begin((w) =>
      draft(
        "/api/v1/build/protection-cancel",
        { wallet: walletPlan(w.snapshot), target: p.ref },
        {
          ...common(w.snapshot),
          action: "cancel-protection",
          target: refParts(p.ref),
          locked: {
            lovelace: BigInt(p.depositLovelace),
            principal: BigInt(p.reserve),
          },
          maxTopUp: 2_000_000n,
        },
      ),
    );
  };
  return (
    <section
      aria-labelledby="my-commit-title"
      className="mt-[14px] flex flex-col gap-[8px]"
    >
      <h3
        id="my-commit-title"
        className="text-[16px] font-semibold text-[color:var(--tc-2a0d14)]"
      >
        Your commitments
      </h3>
      {positions.isError ? (
        <RetryPanel
          title="Your commitments could not be loaded"
          message={positions.error.message}
          onRetry={() => void positions.refetch()}
        />
      ) : items.length === 0 ? (
        <p
          className="text-[13.5px] text-[color:var(--tc-3a2a31)]"
          data-testid="no-own-commitments"
        >
          You have no open commitments. Pick an offer under Coverage Options to
          commit a reserve.
        </p>
      ) : (
        <ul className="flex flex-col gap-[5px]">
          {items.map((p) => (
            <li
              key={p.ref}
              data-own-commitment={p.ref}
              data-expired={lapsed(p.expiryMs) ? "true" : undefined}
              className="dash-tile figures relative flex flex-wrap items-center justify-between gap-3 rounded-[12px] px-[14px] py-[9px] text-[14px] text-[color:var(--tc-1e0a10)]"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{units(p.reserve)}</span>{" "}
                reserve · premium {units(p.premium)} ·{" "}
                {lapsed(p.expiryMs) ? (
                  <span className="rounded-full bg-[#fde8c8] px-[10px] py-[1px] text-[13px] font-semibold text-[#7a4005]">
                    Expired {when(p.expiryMs)}: cancel to recover your reserve
                    and ADA
                  </span>
                ) : (
                  <>until {when(p.expiryMs)}</>
                )}
              </span>
              <button
                type="button"
                className={SOFT}
                disabled={
                  flow.state.step !== "idle" &&
                  flow.state.step !== "failed" &&
                  flow.state.step !== "confirmed"
                }
                onClick={() => cancel(p)}
              >
                Cancel commitment
              </button>
            </li>
          ))}
        </ul>
      )}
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
            confirmedNote="Your reserve and locked ADA are back in your wallet."
          />
        </div>
      ) : null}
    </section>
  );
}

function SelectedOffer({
  refText,
  suggested,
}: {
  refText: string;
  suggested: Suggested | null;
}) {
  const offer = useOffer(refText);
  const protections = useProtections(refText);
  const box = useRef<HTMLDivElement>(null);
  // Bring the chosen offer's form into view when an option is selected.
  useEffect(() => {
    if (refText) box.current?.scrollIntoView({ block: "nearest" });
  }, [refText]);
  return (
    <div ref={box}>
      <Panel
        aria-labelledby="selected-title"
        className="px-[20px] pt-[16px] pb-[18px]"
      >
        <Title id="selected-title">
          <ShieldCheck
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[22px] text-[color:var(--tc-c4142f)]"
          />
          Protect the Selected Offer
        </Title>
        {offer.isPending ? (
          <Skeleton className="mt-3 h-40" />
        ) : offer.isError ? (
          <RetryPanel
            title="This offer could not be loaded"
            message={offer.error.message}
            onRetry={() => void offer.refetch()}
          />
        ) : (
          (() => {
            const { offer: o, live } = offer.data;
            return (
              <>
                <div
                  data-testid="protected-offer"
                  className="dash-tile relative mt-[10px] rounded-[14px] px-[14px] py-[10px]"
                >
                  <p className="figures text-[16px] font-semibold text-[color:var(--tc-1e0a10)]">
                    Offer of {units(o.principal)} for {duration(o.durationMs)}
                  </p>
                  <p className="figures mt-[2px] text-[13.5px] text-[color:var(--tc-2a1218)]">
                    Protection {units(o.minProtection)} –{" "}
                    {units(o.maxProtection)} · max premium {units(o.maxPremium)}{" "}
                    · collateral {wholeAda(o.collateralLovelace)} · expires{" "}
                    {when(o.expiryMs)}
                  </p>
                  {protections.data ? (
                    <p className="mt-[2px] text-[13.5px] text-[color:var(--tc-2a1218)]">
                      {protections.data.items.length} commitment(s) so far.
                    </p>
                  ) : null}
                </div>
                {live === false ? (
                  <p
                    role="alert"
                    data-testid="offer-gone"
                    className="mt-[10px] rounded-[10px] bg-[color:var(--tc-fbe0e5)] px-3 py-2 text-[14px] text-[color:var(--tc-9c0c28)]"
                  >
                    This offer is no longer on chain, so it cannot take new
                    protection.
                  </p>
                ) : o.lane !== "native" ? (
                  <p
                    role="status"
                    className="mt-[10px] text-[14px] text-[#7a4005]"
                  >
                    Commitments to programmable-lane offers are made with the
                    CLI in this release.
                  </p>
                ) : (
                  <>
                    <PricingHistoryPanel
                      embedded
                      unit={o.asset}
                      termMs={BigInt(o.durationMs)}
                      kinds={["premium", "interest"]}
                    />
                    {suggested ? (
                      <p
                        role="status"
                        data-testid="basket-prefill"
                        className="mt-[12px] rounded-[10px] bg-[#dcf1e0] px-3 py-2 text-[13.5px] text-[#1b6e31]"
                      >
                        From your basket: a reserve of{" "}
                        {units(suggested.reserve)} and a premium of{" "}
                        {units(suggested.premium)} are filled in. Check or
                        change them, then build and review this commitment on
                        its own.
                      </p>
                    ) : null}
                    <CommitForm
                      key={`${o.ref}:${suggested?.reserve ?? ""}:${suggested?.premium ?? ""}`}
                      offer={o}
                      suggested={suggested}
                    />
                  </>
                )}
              </>
            );
          })()
        )}
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------ protections */

type Protected = {
  loan: LoanView;
  original: bigint;
  remaining: bigint;
  premium: bigint;
};

function ActiveProtections({
  rows,
  connected,
  loading,
  now,
}: {
  rows: Protected[];
  connected: boolean;
  loading: boolean;
  now: number;
}) {
  return (
    <>
      {!connected ? (
        <p className="py-[18px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Connect a wallet to see the loans you protect.
        </p>
      ) : loading ? (
        <Skeleton className="mt-2 h-[120px]" />
      ) : rows.length === 0 ? (
        <p className="py-[18px] text-[14px] text-[color:var(--tc-3a2a31)]">
          You protect no active loans. A commitment becomes a protected loan
          when a borrower accepts its offer.
        </p>
      ) : (
        <div className="mt-[6px]">
          <div
            aria-hidden="true"
            className="hidden grid-cols-[110px_1fr_1.2fr_0.8fr_0.9fr_84px_18px] gap-x-[12px] px-[14px] pb-[6px] text-[13.5px] text-[color:var(--tc-2a1218)] sm:grid"
          >
            <span>Position</span>
            <span>Loan</span>
            <span>Reserve</span>
            <span>Premium</span>
            <span>Matures</span>
            <span>Status</span>
            <span />
          </div>
          <ul className="flex flex-col gap-[4px]">
            {rows.map((r) => {
              const matured = Number(r.loan.maturityMs) <= now;
              const used = r.remaining < r.original;
              return (
                <li key={r.loan.loanId} data-protected-loan={r.loan.loanId}>
                  <Link
                    to={`/app/loans/${r.loan.loanId}`}
                    className="figures grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px] rounded-[12px] bg-white/35 px-[14px] py-[8px] text-[14.5px] text-[color:var(--tc-1e0a10)] hover:bg-white/60 sm:grid-cols-[110px_1fr_1.2fr_0.8fr_0.9fr_84px_18px]"
                  >
                    <span className="flex items-center gap-[10px] font-semibold">
                      <Shield
                        aria-hidden="true"
                        strokeWidth={1.8}
                        className="size-[19px] text-[color:var(--tc-b3123a)]"
                      />
                      {ref("Protect", r.loan.loanId)}
                    </span>
                    <span className="hidden sm:block">
                      {isNative(r.loan.principalAsset)
                        ? units(r.loan.originalPrincipal)
                        : "Other asset"}
                    </span>
                    <span className="hidden sm:block">
                      <span className="font-semibold">
                        {tokens(r.remaining)}
                      </span>
                      {used ? ` of ${tokens(r.original)}` : ""} tUSDM
                    </span>
                    <span className="hidden sm:block">
                      {tokens(r.premium)}{" "}
                      <span className="text-[13px] text-[color:var(--tc-3a2a31)]">
                        (
                        {premiumRate(
                          r.premium.toString(),
                          r.original.toString(),
                        )}
                        )
                      </span>
                    </span>
                    <span className="hidden sm:block">
                      {ago(Number(r.loan.maturityMs), now)}
                    </span>
                    <span
                      className={cn(
                        "justify-self-start rounded-[8px] px-[10px] py-[2px] text-[13px] font-semibold",
                        matured
                          ? "bg-[#fde8c8] text-[#7a4005]"
                          : "bg-[#dcf1e0] text-[#1b6e31]",
                      )}
                    >
                      {matured ? "Matured" : "Active"}
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="hidden size-[17px] sm:block"
                    />
                    <span className="col-span-2 text-[13px] text-[color:var(--tc-3a2a31)] sm:hidden">
                      {tokens(r.remaining)} tUSDM reserve · premium{" "}
                      {tokens(r.premium)} · matures{" "}
                      {ago(Number(r.loan.maturityMs), now)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <MyCommitments />
    </>
  );
}

function Marketplace({
  items,
  own,
  selected,
  hasMore,
  onMore,
  pending,
  error,
  onRetry,
  freshness,
}: {
  items: OfferView[];
  own: string | null;
  selected: string | null;
  hasMore: boolean;
  onMore: () => void;
  pending: boolean;
  error: Error | null;
  onRetry: () => void;
  freshness: Parameters<typeof FreshnessNote>[0]["freshness"];
}) {
  return (
    <>
      <FreshnessNote freshness={freshness} />
      {error ? (
        <RetryPanel
          title="Offers are unavailable"
          message={error.message}
          onRetry={onRetry}
        />
      ) : pending ? (
        <Skeleton className="mt-2 h-32" />
      ) : items.length === 0 ? (
        <div className="py-[18px]">
          <h3 className="text-[16px] font-semibold text-[color:var(--tc-2a0d14)]">
            No offers need protection
          </h3>
          <p className="text-[14px] text-[color:var(--tc-3a2a31)]">
            Offers that accept protection appear here.
          </p>
        </div>
      ) : (
        <ul
          className="mt-[6px] flex flex-col gap-[4px]"
          data-testid="protection-offers"
        >
          {items.map((o) => (
            <li
              key={o.ref}
              data-protection-offer={o.ref}
              className={cn(
                "figures relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px] rounded-[12px] px-[14px] py-[8px] text-[14.5px] text-[color:var(--tc-1e0a10)] sm:grid-cols-[1.1fr_0.8fr_1.4fr_1fr_auto]",
                selected === o.ref ? "dash-tile" : "bg-white/35",
              )}
            >
              <span className="font-semibold">{units(o.principal)}</span>
              <span className="hidden sm:block">{duration(o.durationMs)}</span>
              <span className="hidden sm:block">
                up to {units(o.maxProtection)}
              </span>
              <span className="hidden sm:block">
                premium ≤ {units(o.maxPremium)}
              </span>
              {o.lender === own ? (
                <span className="rounded-full bg-[color:var(--tc-f9dfe7)] px-[10px] text-[13px] font-semibold text-[color:var(--tc-a3112e)]">
                  Your offer
                </span>
              ) : selected === o.ref ? (
                <span className="rounded-full bg-[#dcf1e0] px-[10px] text-[13px] font-semibold text-[#1b6e31]">
                  Selected
                </span>
              ) : (
                <Link
                  to={`/app/protection?offer=${encodeURIComponent(o.ref)}`}
                  aria-label={`Protect the offer for ${units(o.principal)}`}
                  className="dash-accent relative h-[32px] rounded-[10px] px-[14px] text-[13.5px] leading-[32px] font-semibold text-white"
                >
                  Protect
                </Link>
              )}
              <span className="col-span-2 text-[13px] text-[color:var(--tc-3a2a31)] sm:hidden">
                {duration(o.durationMs)} · up to {units(o.maxProtection)} ·
                premium ≤ {units(o.maxPremium)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {hasMore ? (
        <button
          type="button"
          className={cn(SOFT, "mt-[10px]")}
          onClick={onMore}
        >
          Load more
        </button>
      ) : null}
    </>
  );
}

type Settled = RoleHistory["loans"][number];

const SETTLED: Record<string, { label: string; good: boolean; text: string }> =
  {
    repaid: { label: "Released", good: true, text: "Repaid: reserve released" },
    refinanced: {
      label: "Released",
      good: true,
      text: "Refinanced: reserve released",
    },
    defaulted: {
      label: "Claimed",
      good: false,
      text: "Defaulted: reserve claimed",
    },
  };

function Settlements({
  history,
  now,
  limit,
  connected,
}: {
  history: Settled[];
  now: number;
  limit?: number;
  connected: boolean;
}) {
  const rows = history
    .filter((l) => l.outcome in SETTLED)
    .sort((a, b) => Number(b.closedSlot ?? 0) - Number(a.closedSlot ?? 0))
    .slice(0, limit);
  if (!connected)
    return (
      <p className="py-[14px] text-[14px] text-[color:var(--tc-3a2a31)]">
        Connect a wallet to see how your protected loans settled.
      </p>
    );
  if (rows.length === 0)
    return (
      <p className="py-[14px] text-[14px] text-[color:var(--tc-3a2a31)]">
        No protected loan has settled yet. Each one appears here when it is
        repaid, refinanced or defaults.
      </p>
    );
  return (
    <ul className="mt-[8px] flex flex-col gap-[6px]">
      {rows.map((l) => {
        const s = SETTLED[l.outcome] ?? {
          label: "Closed",
          good: true,
          text: "Closed",
        };
        const Icon = s.good ? CircleCheck : CircleX;
        const at = slotMs(l.closedSlot);
        return (
          <li
            key={l.loanId}
            data-settlement={l.loanId}
            className="dash-tile figures relative grid grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-x-[12px] rounded-[14px] px-[14px] py-[9px] text-[color:var(--tc-1e0a10)]"
          >
            <Icon
              aria-hidden="true"
              strokeWidth={1.8}
              className={cn(
                "size-[30px]",
                s.good ? "text-[#1b8a3a]" : "text-[color:var(--tc-c4142f)]",
              )}
            />
            <span className="min-w-0">
              <Link
                to={`/app/loans/${l.loanId}`}
                className="block text-[16px] font-semibold hover:underline"
              >
                Position {ref("Protect", l.loanId)}
              </Link>
              <span className="block truncate text-[13.5px] text-[color:var(--tc-2a1218)]">
                {s.text}
                {isNative(l.asset) ? ` · loan ${units(l.principal)}` : ""}
              </span>
            </span>
            <span className="text-right">
              <span
                className={cn(
                  "block text-[15px] font-bold",
                  s.good ? "text-[#1b6e31]" : "text-[color:var(--tc-9c0c28)]",
                )}
              >
                {s.label}
              </span>
              <span className="block text-[13px] text-[color:var(--tc-2a1218)]">
                {at ? ago(at, now) : ""}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Share of committed reserves still intact, as a 240° gauge. */
function Gauge({ value }: { value: number | null }) {
  const r = 74;
  const c = 2 * Math.PI * r;
  const arc = (c * 2) / 3;
  return (
    <div className="relative mx-auto size-[190px]">
      <svg
        viewBox="0 0 190 190"
        aria-hidden="true"
        className="size-full rotate-[150deg]"
      >
        <defs>
          <linearGradient id="gauge-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--tc-8f0c26)" />
            <stop offset="1" stopColor="var(--tc-d6385f)" />
          </linearGradient>
        </defs>
        <circle
          cx="95"
          cy="95"
          r={r}
          fill="none"
          stroke="rgb(255 255 255 / 0.75)"
          strokeWidth="20"
          strokeLinecap="round"
          strokeDasharray={`${arc} ${c}`}
        />
        {value !== null ? (
          <circle
            cx="95"
            cy="95"
            r={r}
            fill="none"
            stroke="url(#gauge-fill)"
            strokeWidth="20"
            strokeLinecap="round"
            strokeDasharray={`${Math.max(arc * value, 1)} ${c}`}
          />
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pt-[8px]">
        <span className="figures text-[34px] leading-[40px] font-bold text-[color:var(--tc-1e0a10)]">
          {value === null ? "—" : `${Math.floor(value * 100)}%`}
        </span>
        <span className="text-[14.5px] text-[color:var(--tc-1e0a10)]">
          Reserve Intact
        </span>
      </div>
    </div>
  );
}

function Health({
  rows,
  connected,
  commitments,
  defaults,
  now,
}: {
  rows: Protected[];
  connected: boolean;
  commitments: ProtectionView[];
  defaults: number;
  now: number;
}) {
  const original = sum(rows.map((r) => r.original));
  const remaining = sum(rows.map((r) => r.remaining));
  const value =
    connected && original > 0n
      ? Number((remaining * 10_000n) / original) / 10_000
      : null;
  const checks: [string, boolean][] = [
    ["Reserves intact", remaining === original],
    [
      "No loan past maturity",
      rows.every((r) => Number(r.loan.maturityMs) > now),
    ],
    ["No expired commitments", commitments.every((p) => !lapsed(p.expiryMs))],
    ["No defaults on record", defaults === 0],
  ];
  return (
    <Panel
      aria-labelledby="health-title"
      className="px-[20px] pt-[16px] pb-[16px]"
    >
      <Title id="health-title">Protection Health</Title>
      <div className="mt-[6px] grid items-center gap-[14px] sm:grid-cols-[1fr_1fr]">
        <Gauge value={value} />
        <ul className="dash-tile relative flex flex-col rounded-[14px] px-[14px] py-[6px]">
          {checks.map(([label, ok]) => (
            <li
              key={label}
              data-check={ok && connected ? "ok" : "attention"}
              className="flex items-center justify-between gap-2 border-b border-white/60 py-[9px] text-[14px] text-[color:var(--tc-1e0a10)] last:border-0"
            >
              {label}
              {!connected ? (
                <span className="text-[12.5px] text-[color:var(--tc-3a2a31)]">
                  —
                </span>
              ) : ok ? (
                <CheckCircle2
                  role="img"
                  aria-label="Yes"
                  strokeWidth={1.8}
                  className="size-[21px] shrink-0 text-[#1b8a3a]"
                />
              ) : (
                <AlertCircle
                  role="img"
                  aria-label="Needs attention"
                  strokeWidth={1.8}
                  className="size-[21px] shrink-0 text-[#b36a00]"
                />
              )}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

function OptionCard({
  offer,
  selected,
  icon: Icon,
}: {
  offer: OfferView;
  selected: boolean;
  icon: LucideIcon;
}) {
  return (
    <li
      data-option={offer.ref}
      className={cn(
        "dash-tile relative flex min-w-0 flex-col rounded-[16px] px-[16px] pt-[14px] pb-[14px]",
        selected && "ring-2 ring-[color:var(--tc-b3123a)]",
      )}
    >
      <Icon
        aria-hidden="true"
        strokeWidth={1.7}
        className="size-[26px] text-[color:var(--tc-b3123a)]"
      />
      <p className="figures mt-[8px] text-[16px] leading-[21px] font-semibold text-[color:var(--tc-1e0a10)]">
        {units(offer.principal)}
      </p>
      <p className="figures mt-[2px] text-[13px] leading-[17px] text-[color:var(--tc-2a1218)]">
        {duration(offer.durationMs)} loan · reserve up to{" "}
        {units(offer.maxProtection)}
      </p>
      <p className="figures mt-[8px] text-[14px] text-[color:var(--tc-1e0a10)]">
        Premium up to{" "}
        <span className="font-semibold text-[#1b6e31]">
          {premiumRate(offer.maxPremium, offer.maxProtection)}
        </span>
      </p>
      <Link
        to={`/app/protection?offer=${encodeURIComponent(offer.ref)}`}
        aria-label={`${selected ? "Selected" : "Select"}: the offer for ${units(offer.principal)}`}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "relative mt-[10px] h-[36px] rounded-[11px] text-center text-[14.5px] leading-[36px] font-semibold",
          selected
            ? "dash-accent text-white"
            : "bg-white/70 text-[color:var(--tc-1e0a10)] hover:bg-white",
        )}
      >
        {selected ? "Selected" : "Select"}
      </Link>
    </li>
  );
}

const TABS = [
  ["mine", "My Protection"],
  ["market", "Coverage Marketplace"],
  ["settled", "Settlements"],
] as const;

const TAB_KEY: Record<(typeof TABS)[number][0], MessageKey> = {
  mine: "protection.tab.mine",
  market: "protection.tab.market",
  settled: "protection.tab.settled",
};

const OPTION_ICONS: LucideIcon[] = [Shield, Layers, Umbrella, CalendarClock];

export default function ProtectionPage() {
  const t = useT();
  const [params] = useSearchParams();
  const selected = params.get("offer");
  const suggestedReserve = params.get("reserve");
  const suggestedPremium = params.get("premium");
  const suggested =
    suggestedReserve &&
    suggestedPremium &&
    /^\d{1,15}$/.test(suggestedReserve) &&
    /^\d{1,15}$/.test(suggestedPremium)
      ? { reserve: suggestedReserve, premium: suggestedPremium }
      : null;
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("mine");
  const offers = useOffers({ lane: "native" });
  const { state: wallet } = useWallet();
  const own = useOwner();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const loans = useLoanPositions(address);
  const open = usePositions(address);
  const credit = useCredit(address ?? undefined);
  const chainNow = useChainNow();
  const now = chainNow.data ? Number(chainNow.data) : Date.now();
  const items = (offers.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (o) => o.maxProtection !== "0",
  );

  const rows = useMemo<Protected[]>(() => {
    const p = loans.data;
    if (!address || !p) return [];
    return p.protecting
      .filter((l) => l.status === "active")
      .map((loan) => {
        const mine = loan.protectors.filter(
          (x) => x.protector === p.paymentKeyHash,
        );
        return {
          loan,
          original: sum(mine.map((x) => BigInt(x.originalReserve))),
          remaining: sum(mine.map((x) => BigInt(x.remainingReserve))),
          premium: sum(mine.map((x) => BigInt(x.premiumPaid))),
        };
      })
      .sort((a, b) => Number(a.loan.maturityMs) - Number(b.loan.maturityMs));
  }, [address, loans.data]);
  const commitments = (address ? (open.data?.openProtection ?? []) : []).filter(
    (p) => p.lane === "native",
  );
  const history = address ? (credit.data?.protector.loans ?? []) : [];
  const native = rows.filter((r) => isNative(r.loan.principalAsset));
  const covered =
    sum(native.map((r) => r.remaining)) +
    sum(commitments.map((p) => BigInt(p.reserve)));
  const premiums = sum(native.map((r) => r.premium));
  const loading = Boolean(address) && loans.isPending;
  const options = items
    .filter((o) => o.lender !== own)
    .sort((a, b) => {
      const x = BigInt(a.maxPremium) * BigInt(b.maxProtection);
      const y = BigInt(b.maxPremium) * BigInt(a.maxProtection);
      return x === y ? 0 : x > y ? -1 : 1;
    })
    .slice(0, 4);

  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[22px] 2xl:grid-cols-[1020fr_336fr]">
        <div className="min-w-0">
          <header className="pt-[16px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              {t("nav.protection")}
              <Shield
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[30px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
              {t.rich("protection.lead", {
                reserve: <Term id="reserve" />,
                premium: <Term id="premium" />,
              })}
            </p>
          </header>
          <div className="stat-grid mt-[16px] grid gap-[20px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[318fr_216fr_216fr_212fr]">
            <StatCard
              icon={Layers}
              label={t("protection.committed")}
              variant="activity"
              wide
              loading={loading}
              value={address ? tokens(covered) : null}
              sub={
                address
                  ? t("protection.inLoans", {
                      loans: native.length,
                      commitments: commitments.length,
                    })
                  : t("common.connectWallet")
              }
            />
            <StatCard
              icon={Shield}
              label={t("protection.protectedLoans")}
              variant="activity"
              unit={null}
              loading={loading}
              value={address ? String(rows.length) : null}
              sub={
                address
                  ? t("protection.pastMaturity", {
                      count: rows.filter(
                        (r) => Number(r.loan.maturityMs) <= now,
                      ).length,
                    })
                  : ""
              }
            />
            <StatCard
              icon={Umbrella}
              label={t("protection.commitments")}
              variant="activity"
              unit={null}
              loading={Boolean(address) && open.isPending}
              value={address ? String(commitments.length) : null}
              sub={address ? t("protection.waiting") : ""}
            />
            <StatCard
              icon={Coins}
              label={t("protection.premiums")}
              variant="activity"
              loading={loading}
              value={address ? tokens(premiums) : null}
              sub={address ? t("protection.coveredNow") : ""}
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute top-[-4px] -right-[4px] h-[290px] w-[330px] max-w-none object-contain"
          />
        </div>
      </div>

      <div className="mt-[18px] flex flex-col gap-[14px] empty:hidden">
        <Onboarding need="protect" />
        <ConsolidatePayouts />
      </div>

      <div
        role="tablist"
        aria-label={t("protection.views")}
        className="dash-glass relative mt-[18px] flex max-w-full gap-[6px] self-start overflow-x-auto rounded-[16px] p-[5px]"
      >
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="protection-view"
            onClick={() => setTab(id)}
            className={cn(
              "relative h-[38px] shrink-0 rounded-[12px] px-[14px] text-[15px] whitespace-nowrap sm:px-[26px] sm:text-[15.5px]",
              tab === id
                ? "dash-accent font-semibold text-white"
                : "font-medium text-[color:var(--tc-1e0a10)] hover:bg-white/50",
            )}
          >
            {t(TAB_KEY[id]) || label}
          </button>
        ))}
      </div>

      <div className="mt-[16px] grid items-start gap-[22px] 2xl:grid-cols-[848fr_508fr]">
        <div className="flex min-w-0 flex-col gap-[20px]">
          <Panel
            id="protection-view"
            role="tabpanel"
            aria-labelledby={`tab-${tab}`}
            className="px-[20px] pt-[16px] pb-[16px]"
          >
            <h2 className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]">
              {tab === "mine"
                ? "Active Protections"
                : tab === "market"
                  ? "Offers Seeking Protection"
                  : "Settled Protections"}
            </h2>
            {tab === "mine" ? (
              <ActiveProtections
                rows={rows}
                connected={Boolean(address)}
                loading={loading}
                now={now}
              />
            ) : tab === "market" ? (
              <Marketplace
                items={items}
                own={own}
                selected={selected}
                hasMore={Boolean(offers.hasNextPage)}
                onMore={() => void offers.fetchNextPage()}
                pending={offers.isPending}
                error={offers.isError ? offers.error : null}
                onRetry={() => void offers.refetch()}
                freshness={offers.data?.pages.at(-1)?.freshness}
              />
            ) : (
              <Settlements
                history={history}
                now={now}
                connected={Boolean(address)}
              />
            )}
          </Panel>

          {address ? (
            <ExposurePanel rows={rows} loading={loading} now={now} />
          ) : null}

          <Panel
            aria-labelledby="options-title"
            className="px-[20px] pt-[16px] pb-[18px]"
          >
            <h2
              id="options-title"
              className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]"
            >
              Coverage Options
            </h2>
            <p className="text-[14px] text-[color:var(--tc-2a1218)]">
              Open offers that accept protection, best premium first. Pick one
              to commit a reserve.
            </p>
            {offers.isPending ? (
              <Skeleton className="mt-3 h-[170px]" />
            ) : options.length === 0 ? (
              <p className="mt-3 text-[14px] text-[color:var(--tc-3a2a31)]">
                {offers.isError
                  ? "Offers are unavailable right now."
                  : "No open offer accepts protection right now."}
              </p>
            ) : (
              <ul className="mt-[12px] grid gap-[12px] sm:grid-cols-2 xl:grid-cols-4">
                {options.map((o, i) => (
                  <OptionCard
                    key={o.ref}
                    offer={o}
                    selected={o.ref === selected}
                    icon={OPTION_ICONS[i % OPTION_ICONS.length] ?? Shield}
                  />
                ))}
              </ul>
            )}
          </Panel>

          <BasketPanel offers={items} own={own} nowMs={chainNow.data ?? null} />

          {selected ? (
            <SelectedOffer refText={selected} suggested={suggested} />
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-[20px]">
          <Health
            rows={rows}
            connected={Boolean(address)}
            commitments={commitments}
            defaults={history.filter((l) => l.outcome === "defaulted").length}
            now={now}
          />
          <Panel
            aria-labelledby="settled-title"
            className="px-[20px] pt-[16px] pb-[16px]"
          >
            <div className="flex items-center justify-between">
              <Title id="settled-title">Recent Settlements</Title>
              <button
                type="button"
                onClick={() => setTab("settled")}
                aria-label="View all settlements"
                className="rounded-[9px] bg-[color:var(--tc-f9dfe7)] px-[10px] py-[3px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-[color:var(--tc-a3112e)] hover:text-white"
              >
                View All
              </button>
            </div>
            <Settlements
              history={history}
              now={now}
              limit={3}
              connected={Boolean(address)}
            />
          </Panel>
        </div>
      </div>
    </div>
  );
}
