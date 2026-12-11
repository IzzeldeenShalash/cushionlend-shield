import { decodeTransaction, readAbi } from "@cushionlend/shared/xray";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRightLeft,
  Coins,
  LockKeyhole,
  Repeat,
  ScanSearch,
  Store,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import art from "../../assets/dashboard/secondary-hero.webp";
import {
  accentAction,
  adaShort,
  Figure,
  GlassPanel,
  PanelHead,
  QuietLink,
  ScreenHeader,
  ScreenTop,
} from "../../components/screen";
import { RetryPanel } from "../../components/status";
import { Skeleton } from "../../components/ui/primitives";
import { useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { chainKeys } from "../../query-keys";
import { selectionProblems } from "../borrow/borrow-page";
import { MaturityStatus } from "../default/maturity";
import {
  acceptanceBody,
  draftLoan,
  feeAllowance,
  type LoanView,
  live,
  loanCommon,
  loanTarget,
  offerChoice,
  protectionChoice,
  roleOf,
  STATE_DEPOSIT,
  short,
  spendable,
  useChainNow,
  useLoan,
} from "../loans/model";
import {
  duration,
  NATIVE_LANE,
  type OfferView,
  ownerOf,
  units,
  useOffers,
  useProtections,
  walletPlan,
  when,
} from "../market/model";
import { WINDOW_MS } from "../repayment/model";
import { ConsolidatePayouts } from "../transactions/consolidate";
import { useReviewedFlow } from "../transactions/flow";
import { ReviewSteps } from "../transactions/review-steps";
import { TxPanel } from "../transactions/tx-panel";
import { useWallet } from "../wallet/wallet-context";

/** Why an offer cannot replace this agreement, or null when it can. */
export function incompatibility(
  loan: LoanView,
  offer: OfferView,
  me: string | null,
): string | null {
  if (offer.lane !== "native")
    return "Programmable-lane offers are not refinanced here.";
  if (offer.status !== "open") return "This offer is no longer open.";
  if (BigInt(offer.principal) < BigInt(loan.remainingDebt))
    return `Insufficient funding: its principal ${units(offer.principal)} is below the remaining debt ${units(loan.remainingDebt)}.`;
  if (me && offer.lender === me)
    return "You cannot refinance into your own offer.";
  if (offer.allowedBorrower && offer.allowedBorrower !== me)
    return "This offer is reserved for another borrower.";
  return null;
}

export default function RefinancePage() {
  const { id } = useParams();
  const detail = useLoan(id);
  const now = useChainNow();
  const offers = useOffers({ lane: "native" });
  const { state: wallet } = useWallet();
  const flow = useReviewedFlow();
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const [offerRef, setOfferRef] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [newId, setNewId] = useState<string | null>(null);
  const protections = useProtections(offerRef);

  useEffect(() => {
    if (flow.state.step === "confirmed" && scope)
      void queryClient.invalidateQueries({ queryKey: chainKeys.all(scope) });
  }, [flow.state.step, scope, queryClient]);

  const loan = detail.data?.loan;
  const all = (offers.data?.pages ?? []).flatMap((p) => p.items);
  const offer = all.find((o) => o.ref === offerRef) ?? null;
  const available = (protections.data?.items ?? []).filter(
    (p) => p.status === "open",
  );
  const picks = available.filter((p) => chosen.includes(p.ref));
  const nowMs = now.data ?? null;
  const problems = useMemo(
    () => (offer && nowMs ? selectionProblems(offer, picks, nowMs) : []),
    [offer, picks, nowMs],
  );

  if (detail.isPending)
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64" />
      </div>
    );
  if (detail.isError || !loan)
    return (
      <RetryPanel
        title="This agreement could not be loaded"
        message={detail.error?.message ?? "Not found."}
        onRetry={() => void detail.refetch()}
      />
    );

  const connected = wallet.status === "connected";
  const ready = connected && wallet.readiness.state === "ready";
  const me = connected ? ownerOf(wallet.snapshot) : null;
  const role = roleOf(loan, me);
  const debt = BigInt(loan.remainingDebt);

  const blockers: string[] = [];
  if (loan.status !== "active") blockers.push("This agreement is closed.");
  else if (role !== "borrower")
    blockers.push("Only the borrower can refinance.");
  if (nowMs !== null && nowMs + WINDOW_MS > BigInt(loan.maturityMs))
    blockers.push("Refinance must complete before the current maturity.");
  if (!offer) blockers.push("Choose a replacement offer.");
  else {
    const reason = incompatibility(loan, offer, me);
    if (reason) blockers.push(reason);
    blockers.push(...problems);
  }
  const balance = connected ? spendable(wallet.snapshot) : null;
  if (offer && balance) {
    // The old collateral and deposit return in the same transaction.
    const released = BigInt(loan.remainingCollateralLovelace) + STATE_DEPOSIT;
    const need =
      BigInt(offer.collateralLovelace) +
      STATE_DEPOSIT +
      feeAllowance(6 + loan.protectors.length + picks.length * 2);
    if (balance.lovelace + released < need)
      blockers.push(
        `Insufficient funding: the new collateral, deposit and fees need ${ada(need.toString())}; your plain outputs and the released collateral total ${ada((balance.lovelace + released).toString())}.`,
      );
    const premium = picks.reduce((n, p) => n + BigInt(p.premium), 0n);
    if (balance.principal < premium)
      blockers.push(
        `Premiums need ${units(premium.toString())}; your wallet holds ${units(balance.principal.toString())}.`,
      );
  }
  if (connected && wallet.snapshot.collateral.length === 0)
    blockers.push("Set wallet collateral first: refinance runs the validator.");

  const toggle = (ref: string) =>
    setChosen((c) =>
      c.includes(ref) ? c.filter((r) => r !== ref) : [...c, ref],
    );

  const build = () => {
    if (!offer) return;
    setNewId(null);
    void flow.begin(async (w) => {
      const fresh = (await detail.refetch()).data?.loan;
      if (
        !fresh ||
        fresh.currentRef !== loan.currentRef ||
        fresh.version !== loan.version
      )
        throw Object.assign(
          new Error(
            "The agreement changed on chain. Review the new state and try again.",
          ),
          { code: "UTXO_SPENT" },
        );
      const d = await draftLoan(
        "/api/v1/build/refinance",
        {
          wallet: walletPlan(w.snapshot),
          loan: loanTarget(fresh),
          acceptance: acceptanceBody(offer, picks),
        },
        {
          ...loanCommon(w.snapshot),
          action: "refinance",
          offer: offerChoice(offer),
          protections: picks.map(protectionChoice),
          stateDeposit: STATE_DEPOSIT,
          old: live(fresh),
        },
      );
      try {
        const state = decodeTransaction(d.cbor).outputs.find(
          (o) =>
            o.address === NATIVE_LANE.vaultAddress &&
            o.datum?.kind === "inline",
        );
        const datum =
          state?.datum?.kind === "inline"
            ? readAbi("datum", state.datum.cbor)
            : null;
        const value = (datum as { value?: { id?: unknown } } | null)?.value;
        if (typeof value?.id === "string") setNewId(value.id);
      } catch {
        // The X-Ray reports a malformed state; the ID is only a convenience.
      }
      return d;
    });
  };

  const newDebt = offer
    ? BigInt(offer.principal) + BigInt(offer.interest)
    : null;
  const compatible = all.filter((o) => !incompatibility(loan, o, me)).length;
  return (
    <div className="flex flex-col">
      <ScreenTop art={art}>
        <ScreenHeader
          title="Refinance"
          icon={Repeat}
          subtitle={
            <>
              Replace agreement{" "}
              <Link
                to={`/app/loans/${loan.loanId}`}
                className="font-semibold text-[color:var(--tc-a3112e)] underline"
              >
                {short(loan.loanId)}
              </Link>{" "}
              with a new offer in one transaction: the new principal pays the
              old debt, the old collateral and reserves are released, and the
              new agreement records where it came from.
            </>
          }
        >
          <div className="mt-[8px]">
            <MaturityStatus loan={loan} nowMs={nowMs} />
          </div>
        </ScreenHeader>
        <div className="mt-[14px] grid grid-cols-2 gap-[10px] sm:gap-[16px] xl:grid-cols-4">
          <Figure
            icon={Coins}
            label="Current Debt"
            value={units(debt.toString())}
            sub={`Version ${loan.version}`}
          />
          <Figure
            icon={LockKeyhole}
            label="Collateral Locked"
            value={adaShort(loan.remainingCollateralLovelace)}
            sub="Released on refinance"
          />
          <Figure
            icon={Store}
            label="Compatible Offers"
            value={offers.isPending ? "…" : String(compatible)}
            sub={`of ${all.length} open`}
          />
          <Figure
            icon={Repeat}
            label="New Debt"
            value={newDebt == null ? "—" : units(newDebt.toString())}
            sub={
              offer ? `Term ${duration(offer.durationMs)}` : "Choose an offer"
            }
          />
        </div>
      </ScreenTop>

      <div className="mt-[16px] grid gap-[16px] xl:grid-cols-[1.4fr_1fr]">
        <div className="flex min-w-0 flex-col gap-[16px]">
          <GlassPanel aria-labelledby="offers-title" data-testid="refi-offers">
            <PanelHead
              id="offers-title"
              icon={Store}
              sub="Open offers that could replace this agreement."
            >
              Replacement offers
            </PanelHead>
            {offers.isError ? (
              <RetryPanel
                title="Offers are unavailable"
                message={offers.error.message}
                onRetry={() => void offers.refetch()}
              />
            ) : all.length === 0 ? (
              <p className="mt-[8px] text-[14.5px]">
                No open offers right now.
              </p>
            ) : (
              <ul className="mt-[10px] flex flex-col gap-[8px]">
                {all.map((o) => {
                  const reason = incompatibility(loan, o, me);
                  return (
                    <li
                      key={o.ref}
                      data-refi-offer={o.ref}
                      data-compatible={!reason}
                    >
                      <label
                        className={cn(
                          "dash-tile relative flex min-h-[52px] cursor-pointer items-center gap-[12px] rounded-[14px] px-[14px] py-[8px]",
                          offerRef === o.ref &&
                            "outline-2 outline-[color:var(--tc-c4142f)] outline-solid",
                        )}
                      >
                        <input
                          type="radio"
                          name="offer"
                          className="relative z-[2] size-[18px] accent-[color:var(--tc-c4142f)]"
                          checked={offerRef === o.ref}
                          onChange={() => {
                            setOfferRef(o.ref);
                            setChosen([]);
                          }}
                        />
                        <span className="figures relative z-[2] text-[14.5px] text-[color:var(--tc-2a0d14)]">
                          <span className="font-semibold">
                            {units(o.principal)} + {units(o.interest)}
                          </span>{" "}
                          · {ada(o.collateralLovelace)} ·{" "}
                          {duration(o.durationMs)}
                          {reason ? (
                            <span className="block text-[13.5px] text-[color:var(--tc-c4142f)]">
                              {reason}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassPanel>

          {offer ? (
            <GlassPanel
              aria-labelledby="compare-title"
              data-testid="refi-compare"
            >
              <PanelHead
                id="compare-title"
                icon={ArrowRightLeft}
                sub="The current agreement against the one that replaces it."
              >
                Side by side
              </PanelHead>
              <table className="figures mt-[8px] w-full text-[14.5px] text-[color:var(--tc-2a0d14)]">
                <thead>
                  <tr className="border-b border-[color:var(--tc-ead3dc)] text-[13.5px] text-[color:var(--tc-5a464e)]">
                    <th
                      scope="col"
                      className="py-[8px] text-left font-semibold"
                    >
                      Term
                    </th>
                    <th
                      scope="col"
                      className="py-[8px] text-left font-semibold"
                    >
                      Current
                    </th>
                    <th
                      scope="col"
                      className="py-[8px] text-left font-semibold"
                    >
                      New
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[color:var(--tc-f0e2e8)]">
                    <th
                      scope="row"
                      className="py-[9px] pr-4 text-left font-normal text-[color:var(--tc-5a464e)]"
                    >
                      Debt
                    </th>
                    <td
                      className="py-[9px] pr-4 font-semibold"
                      data-testid="old-debt"
                    >
                      {units(debt.toString())}
                    </td>
                    <td
                      className="py-[9px] font-semibold text-[color:var(--tc-a3112e)]"
                      data-testid="new-debt"
                    >
                      {units((newDebt ?? 0n).toString())}
                    </td>
                  </tr>
                  <tr className="border-b border-[color:var(--tc-f0e2e8)]">
                    <th
                      scope="row"
                      className="py-[9px] pr-4 text-left font-normal text-[color:var(--tc-5a464e)]"
                    >
                      Collateral
                    </th>
                    <td className="py-[9px] pr-4 font-semibold">
                      {ada(loan.remainingCollateralLovelace)}
                    </td>
                    <td className="py-[9px] font-semibold text-[color:var(--tc-a3112e)]">
                      {ada(offer.collateralLovelace)}
                    </td>
                  </tr>
                  <tr className="border-b border-[color:var(--tc-f0e2e8)]">
                    <th
                      scope="row"
                      className="py-[9px] pr-4 text-left font-normal text-[color:var(--tc-5a464e)]"
                    >
                      Matures
                    </th>
                    <td className="py-[9px] pr-4 font-semibold">
                      {when(loan.maturityMs)}
                    </td>
                    <td className="py-[9px] font-semibold text-[color:var(--tc-a3112e)]">
                      {nowMs
                        ? `about ${when((nowMs + BigInt(offer.durationMs)).toString())}`
                        : "…"}
                    </td>
                  </tr>
                  <tr className="border-b border-[color:var(--tc-f0e2e8)]">
                    <th
                      scope="row"
                      className="py-[9px] pr-4 text-left font-normal text-[color:var(--tc-5a464e)]"
                    >
                      Lender
                    </th>
                    <td className="py-[9px] pr-4 font-semibold">
                      {short(loan.lender)}
                    </td>
                    <td className="py-[9px] font-semibold text-[color:var(--tc-a3112e)]">
                      {short(offer.lender)}
                    </td>
                  </tr>
                  <tr className="border-b border-[color:var(--tc-f0e2e8)]">
                    <th
                      scope="row"
                      className="py-[9px] pr-4 text-left font-normal text-[color:var(--tc-5a464e)]"
                    >
                      Protectors
                    </th>
                    <td className="py-[9px] pr-4 font-semibold">
                      {loan.protectors.length}
                    </td>
                    <td className="py-[9px] font-semibold text-[color:var(--tc-a3112e)]">
                      {picks.length}
                    </td>
                  </tr>
                </tbody>
              </table>
              <p
                className="figures mt-[10px] rounded-[12px] bg-white/60 px-[12px] py-[8px] text-[14.5px] text-[color:var(--tc-2a0d14)]"
                data-testid="refi-cash"
              >
                You receive{" "}
                {units(
                  (BigInt(offer.principal) - debt > 0n
                    ? BigInt(offer.principal) - debt
                    : 0n
                  ).toString(),
                )}{" "}
                after the old lender is paid {units(debt.toString())}.
              </p>
              {available.length ? (
                <>
                  <h3 className="mt-[14px] text-[15.5px] font-bold text-[color:var(--tc-5c0a1c)]">
                    Protection providers · up to 3
                  </h3>
                  <ul className="mt-[6px] flex flex-col gap-[6px]">
                    {available.map((p) => (
                      <li key={p.ref}>
                        <label
                          className="flex min-h-11 items-center gap-3 text-[14.5px]"
                          data-provider={p.ref}
                        >
                          <input
                            type="checkbox"
                            className="size-[17px] accent-[color:var(--tc-c4142f)]"
                            checked={chosen.includes(p.ref)}
                            onChange={() => toggle(p.ref)}
                            disabled={
                              !chosen.includes(p.ref) && chosen.length >= 3
                            }
                          />
                          <span className="figures">
                            {short(p.protector)} · reserve {units(p.reserve)} ·
                            premium {units(p.premium)}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </GlassPanel>
          ) : null}

          <label className="flex min-h-11 items-center gap-3 text-[15px] text-[color:var(--tc-2a0d14)]">
            <input
              type="checkbox"
              className="size-[18px] accent-[color:var(--tc-c4142f)]"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              data-testid="risk-ack"
            />
            <span>
              I understand the new agreement's terms replace the current ones.
            </span>
          </label>

          {blockers.length ? (
            <div
              role="alert"
              data-testid="refi-blockers"
              className="rounded-[16px] border border-[color:var(--tc-f3b8c5)] bg-[color:var(--tc-fde8ec)]/80 px-[16px] py-[12px] text-[14.5px] text-[color:var(--tc-8a0f2a)]"
            >
              <ul className="list-disc pl-5">
                {blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-[12px]">
            <button
              type="button"
              className={accentAction}
              disabled={
                !ready ||
                !acknowledged ||
                blockers.length > 0 ||
                (flow.state.step !== "idle" && flow.state.step !== "failed")
              }
              onClick={build}
            >
              <ScanSearch aria-hidden className="size-[19px]" />
              Build and review
            </button>
            <QuietLink to={`/app/loans/${loan.loanId}`}>
              Back to the agreement
            </QuietLink>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-[16px]">
          <ReviewSteps step={flow.state.step} />
          {role === "borrower" ? <ConsolidatePayouts /> : null}
          {connected ? (
            <div data-testid="refi-flow">
              <TxPanel
                state={flow.state}
                ownAddress={wallet.snapshot.changeAddress}
                onApprove={() => void flow.approveAndSign()}
                onReset={flow.reset}
                confirmedNote="Refinanced. The old agreement is closed and the new one is open."
              />
              {flow.state.step === "confirmed" && newId ? (
                <Link
                  to={`/app/loans/${newId}`}
                  className={cn(accentAction, "mt-3")}
                  data-testid="new-loan-link"
                >
                  Open the new agreement
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
