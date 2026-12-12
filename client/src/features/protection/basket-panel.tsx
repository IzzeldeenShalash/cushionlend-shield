import { useQueries } from "@tanstack/react-query";
import { ArrowRight, Boxes } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router";
import { apiGet } from "../../lib/api";
import { type Freshness, useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { chainKeys } from "../../query-keys";
import { Panel, Title, tokens } from "../dashboard/parts";
import { short } from "../loans/model";
import {
  duration,
  type OfferView,
  type ProtectionView,
  units,
} from "../market/model";
import { principalBalance } from "../onboarding/onboarding";
import { useWallet } from "../wallet/wallet-context";
import { suggestBasket, TERM_LABEL } from "./basket";

const INPUT =
  "dash-tile figures relative h-[40px] min-w-0 rounded-[11px] px-[12px] text-[15px] font-semibold text-[color:var(--tc-1e0a10)] outline-none";
const AMOUNT = /^[1-9]\d{0,14}$/;
/** ADA each commitment locks with its reserve, returned on cancel or settlement. */
const DEPOSIT_ADA = 3n;

const pct = (bps: bigint | null) =>
  bps === null
    ? "—"
    : `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;

/** The link that opens one suggestion in the ordinary commitment flow. */
export function commitLink(ref: string, reserve: bigint, premium: bigint) {
  const q = new URLSearchParams({
    offer: ref,
    reserve: reserve.toString(),
    premium: premium.toString(),
  });
  return `/app/protection?${q}`;
}

function Figure({
  label,
  value,
  sub,
  testId,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  testId: string;
  tone?: "loss";
}) {
  return (
    <div
      data-testid={testId}
      className="dash-tile relative flex min-w-0 flex-col rounded-[14px] px-[14px] py-[10px]"
    >
      <dt className="text-[13px] text-[color:var(--tc-2a1218)]">{label}</dt>
      <dd
        className={cn(
          "figures text-[18px] leading-[24px] font-bold",
          tone === "loss"
            ? "text-[color:var(--tc-9c0c28)]"
            : "text-[color:var(--tc-1e0a10)]",
        )}
      >
        {value}
      </dd>
      <dd className="text-[12.5px] leading-[16px] text-[color:var(--tc-3a2a31)]">
        {sub}
      </dd>
    </div>
  );
}

/**
 * Spread a budget across open offers that accept protection. Suggestions
 * only: each one opens the ordinary commitment flow for review and its own
 * signature.
 */
export function BasketPanel({
  offers,
  own,
  nowMs,
}: {
  offers: OfferView[];
  own: string | null;
  nowMs: bigint | null;
}) {
  const ids = useId();
  const { state: wallet } = useWallet();
  const scope = useChainScope();
  const [budget, setBudget] = useState("");
  const [cap, setCap] = useState("");
  const budgetOk = AMOUNT.test(budget);
  const capOk = cap === "" || AMOUNT.test(cap);
  const active = budgetOk && capOk && nowMs !== null;

  // The open commitments on each candidate offer, shared with the selected
  // offer's view: they tell how much room each offer has left.
  const candidates = useMemo(
    () =>
      offers.filter(
        (o) =>
          o.lane === "native" &&
          BigInt(o.maxProtection) > 0n &&
          o.lender !== own,
      ),
    [offers, own],
  );
  const lists = useQueries({
    queries: candidates.map((o) => ({
      queryKey: scope
        ? chainKeys.protection(scope, o.ref)
        : ["chain", "pending", o.ref],
      enabled: Boolean(scope) && active,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiGet<{
          items: ProtectionView[];
          nextCursor: string | null;
          freshness: Freshness;
        }>(
          `/api/v1/protection-offers?${new URLSearchParams({ offerRef: o.ref, limit: "50" })}`,
          signal,
        ),
    })),
  });
  const checking = active && lists.some((l) => l.isPending);

  const basket = useMemo(() => {
    if (!active || checking || nowMs === null) return null;
    const committed = new Map<string, bigint>();
    const exclude = new Map<string, string>();
    candidates.forEach((o, i) => {
      const list = lists[i];
      if (!list || list.isError || !list.data) {
        exclude.set(o.ref, "Its open commitments could not be loaded.");
        return;
      }
      let taken = 0n;
      for (const p of list.data.items) {
        if (p.status !== "open" || p.offerRef !== o.ref) continue;
        if (own && p.protector === own)
          exclude.set(o.ref, "You already have a commitment on it.");
        else taken += BigInt(p.reserve);
      }
      committed.set(o.ref, taken);
    });
    return suggestBasket({
      offers: candidates,
      budget: BigInt(budget),
      perLoanCap: cap === "" ? null : BigInt(cap),
      committed,
      exclude,
      me: own,
      nowMs,
    });
  }, [active, checking, nowMs, candidates, lists, own, budget, cap]);

  const byRef = new Map(offers.map((o) => [o.ref, o]));
  const held =
    wallet.status === "connected"
      ? principalBalance(wallet.snapshot.utxos)
      : null;

  return (
    <Panel
      aria-labelledby={`${ids}-title`}
      data-testid="basket"
      className="px-[20px] pt-[16px] pb-[18px]"
    >
      <Title id={`${ids}-title`}>
        <Boxes
          aria-hidden="true"
          strokeWidth={1.8}
          className="size-[22px] text-[color:var(--tc-c4142f)]"
        />
        Protect a basket
      </Title>
      <p className="text-[14px] text-[color:var(--tc-2a1218)]">
        Spread a budget across open offers, preferring different borrowers and
        different terms. Each suggestion is a separate commitment: you open it,
        review it and sign it on its own. Nothing is signed in bulk.
      </p>
      <form
        aria-label="Basket budget"
        className="mt-[10px] grid gap-[10px] sm:grid-cols-2"
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="flex min-w-0 flex-col gap-[5px] text-[13px] font-medium text-[color:var(--tc-2a1218)]">
          Budget (tUSDM units)
          <input
            name="budget"
            inputMode="numeric"
            autoComplete="off"
            value={budget}
            aria-invalid={budget !== "" && !budgetOk}
            aria-describedby={`${ids}-hint`}
            onChange={(e) => setBudget(e.target.value.trim())}
            className={INPUT}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-[5px] text-[13px] font-medium text-[color:var(--tc-2a1218)]">
          Max per loan (optional)
          <input
            name="perLoan"
            inputMode="numeric"
            autoComplete="off"
            value={cap}
            aria-invalid={!capOk}
            aria-describedby={`${ids}-hint`}
            onChange={(e) => setCap(e.target.value.trim())}
            className={INPUT}
          />
        </label>
        <p
          id={`${ids}-hint`}
          className={cn(
            "text-[12.5px] sm:col-span-2",
            (budget !== "" && !budgetOk) || !capOk
              ? "text-[color:var(--tc-9c0c28)]"
              : "text-[color:var(--tc-3a2a31)]",
          )}
        >
          {(budget !== "" && !budgetOk) || !capOk
            ? "Enter whole tUSDM units greater than zero."
            : `Whole tUSDM units. Uses the ${candidates.length} open ${candidates.length === 1 ? "offer" : "offers"} loaded below that accept protection.`}
        </p>
      </form>

      <div aria-live="polite" className="mt-[6px]">
        {!active ? null : checking ? (
          <p className="text-[14px] text-[color:var(--tc-3a2a31)]">
            Checking how much room each offer has left…
          </p>
        ) : basket && basket.items.length === 0 ? (
          <p
            data-testid="basket-empty"
            className="text-[14px] text-[color:var(--tc-1e0a10)]"
          >
            No offer fits this budget and its protection limits right now.
          </p>
        ) : basket ? (
          <>
            <dl className="mt-[4px] grid gap-[10px] sm:grid-cols-2 xl:grid-cols-5">
              <Figure
                testId="basket-reserve"
                label="Reserve committed"
                value={`${tokens(basket.totalReserve)} tUSDM`}
                sub={`of ${tokens(BigInt(budget))} budget · ${basket.items.length} ${basket.items.length === 1 ? "commitment" : "commitments"}`}
              />
              <Figure
                testId="basket-premium"
                label="Premium income"
                value={`${tokens(basket.totalPremium)} tUSDM`}
                sub="Paid upfront at origination, if borrowers accept"
              />
              <Figure
                testId="basket-rate"
                label="Premium of reserve"
                value={pct(basket.premiumBps)}
                sub="Total premium ÷ total reserve"
              />
              <Figure
                testId="basket-borrowers"
                label="Distinct borrowers"
                value={String(basket.namedBorrowers + basket.openBorrowers)}
                sub={`${basket.namedBorrowers} named · ${basket.openBorrowers} open to any borrower · ${basket.distinctTerms} ${basket.distinctTerms === 1 ? "term" : "terms"}`}
              />
              <Figure
                testId="basket-worst"
                tone="loss"
                label="Worst case"
                value={`−${tokens(basket.worstCaseLoss)} tUSDM`}
                sub={`All chosen borrowers default: every reserve is lost. Net ${basket.worstCaseNet < 0n ? "−" : "+"}${tokens(basket.worstCaseNet < 0n ? -basket.worstCaseNet : basket.worstCaseNet)} after premiums kept.`}
              />
            </dl>
            <p className="mt-[8px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
              An offer open to any borrower is counted as its own borrower: who
              accepts it is not known yet, and one borrower could accept
              several. Each commitment also locks {DEPOSIT_ADA.toString()} ADA,{" "}
              {(DEPOSIT_ADA * BigInt(basket.items.length)).toString()} ADA in
              all, returned on cancel or settlement. A premium is earned only if
              the borrower accepts with your commitment.
              {held !== null && basket.totalReserve > held
                ? ` Your wallet holds ${units(held.toString())}, less than this basket's reserve.`
                : ""}
            </p>
            <ol className="mt-[10px] flex flex-col gap-[6px]">
              {basket.items.map((x, i) => (
                <li
                  key={x.offer.ref}
                  data-basket-item={x.offer.ref}
                  className="dash-tile figures relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px] gap-y-[4px] rounded-[14px] px-[14px] py-[9px] text-[14px] text-[color:var(--tc-1e0a10)]"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">
                      {i + 1}. Offer of {units(x.offer.principal)} for{" "}
                      {duration(x.offer.durationMs)}
                    </span>
                    <span className="block text-[13px] text-[color:var(--tc-2a1218)]">
                      Reserve{" "}
                      <span data-figure="reserve" className="font-semibold">
                        {units(x.reserve.toString())}
                      </span>{" "}
                      · premium{" "}
                      <span data-figure="premium" className="font-semibold">
                        {units(x.premium.toString())}
                      </span>{" "}
                      ·{" "}
                      {x.borrower
                        ? `borrower ${short(x.borrower)}`
                        : "any borrower"}{" "}
                      · term {TERM_LABEL[x.term]} · room left{" "}
                      {units(x.room.toString())}
                    </span>
                  </span>
                  <Link
                    to={commitLink(x.offer.ref, x.reserve, x.premium)}
                    aria-label={`Review and sign: ${units(x.reserve.toString())} reserve for the offer of ${units(x.offer.principal)}`}
                    className="dash-accent relative inline-flex h-[36px] items-center gap-[8px] rounded-[11px] px-[14px] text-[14px] font-semibold text-white"
                  >
                    Review
                    <ArrowRight aria-hidden="true" className="size-[16px]" />
                  </Link>
                </li>
              ))}
            </ol>
            {basket.skipped.length > 0 ? (
              <details className="mt-[10px] text-[13px] text-[color:var(--tc-2a1218)]">
                <summary className="cursor-pointer font-semibold text-[color:var(--tc-a3112e)]">
                  {basket.skipped.length}{" "}
                  {basket.skipped.length === 1 ? "offer" : "offers"} left out
                </summary>
                <ul className="mt-[4px] flex flex-col gap-[2px]">
                  {basket.skipped.map((s) => {
                    const o = byRef.get(s.ref);
                    return (
                      <li key={s.ref} data-basket-skipped={s.ref}>
                        {o
                          ? `Offer of ${units(o.principal)} for ${duration(o.durationMs)}`
                          : short(s.ref)}
                        : {s.reason}
                      </li>
                    );
                  })}
                </ul>
              </details>
            ) : null}
          </>
        ) : null}
      </div>
    </Panel>
  );
}
