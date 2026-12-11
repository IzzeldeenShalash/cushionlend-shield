import { decodeTransaction, readAbi } from "@cushionlend/shared/xray";
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Coins,
  FileText,
  HandCoins,
  LockKeyhole,
  ScanSearch,
  ShieldCheck,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import art from "../../assets/dashboard/borrow-hero.webp";
import {
  accentAction,
  adaShort,
  Facts,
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
import {
  acceptanceBody,
  draftLoan,
  feeAllowance,
  loanCommon,
  offerChoice,
  protectionChoice,
  STATE_DEPOSIT,
  short,
  spendable,
  useChainNow,
} from "../loans/model";
import { FreshnessNote, useDeploymentMatches } from "../market/market-page";
import {
  duration,
  NATIVE_LANE,
  type OfferView,
  ownerOf,
  type ProtectionView,
  units,
  useOffer,
  useProtections,
  walletPlan,
  when,
} from "../market/model";
import { Onboarding } from "../onboarding/onboarding";
import { ConsolidatePayouts } from "../transactions/consolidate";
import { useReviewedFlow } from "../transactions/flow";
import { ReviewSteps } from "../transactions/review-steps";
import { TxPanel } from "../transactions/tx-panel";
import { useWallet } from "../wallet/wallet-context";

/** Commitments must outlive the signing window by a margin. */
const EXPIRY_MARGIN_MS = 180_000n;

/** Pure checks for a selection; every message is shown, none is hidden. */
export function selectionProblems(
  offer: OfferView,
  picks: ProtectionView[],
  nowMs: bigint,
): string[] {
  const problems: string[] = [];
  const reserve = picks.reduce((n, p) => n + BigInt(p.reserve), 0n);
  const premium = picks.reduce((n, p) => n + BigInt(p.premium), 0n);
  if (picks.length > 3) problems.push("Choose at most three providers.");
  if (new Set(picks.map((p) => p.protector)).size !== picks.length)
    problems.push("Each provider can fund once.");
  if (reserve < BigInt(offer.minProtection))
    problems.push(
      `The lender requires at least ${units(offer.minProtection)} of protection.`,
    );
  if (reserve > BigInt(offer.maxProtection))
    problems.push(
      `The lender accepts at most ${units(offer.maxProtection)} of protection.`,
    );
  if (premium > BigInt(offer.maxPremium))
    problems.push(`Premiums may total at most ${units(offer.maxPremium)}.`);
  if (BigInt(offer.expiryMs) <= nowMs + EXPIRY_MARGIN_MS)
    problems.push("This offer expires too soon to accept.");
  for (const p of picks)
    if (BigInt(p.expiryMs) <= nowMs + EXPIRY_MARGIN_MS)
      problems.push(
        `The commitment from ${short(p.protector)} expires too soon.`,
      );
  return problems;
}

export default function BorrowPage() {
  const { offerRef = "" } = useParams();
  const detail = useOffer(offerRef);
  const protections = useProtections(offerRef);
  const now = useChainNow();
  const { state: wallet } = useWallet();
  const deployment = useDeploymentMatches();
  const flow = useReviewedFlow();
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<string[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [loanId, setLoanId] = useState<string | null>(null);

  useEffect(() => {
    if (flow.state.step === "confirmed" && scope)
      void queryClient.invalidateQueries({ queryKey: chainKeys.all(scope) });
  }, [flow.state.step, scope, queryClient]);

  const offer = detail.data?.offer;
  const available = (protections.data?.items ?? []).filter(
    (p) => p.status === "open" && p.lane === "native",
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
  if (detail.isError || !offer)
    return (
      <RetryPanel
        title="This offer could not be loaded"
        message={
          detail.error?.message ?? "It may have been taken or cancelled."
        }
        onRetry={() => void detail.refetch()}
      />
    );

  const connected = wallet.status === "connected";
  const ready = connected && wallet.readiness.state === "ready";
  const me = connected ? ownerOf(wallet.snapshot) : null;
  const premium = picks.reduce((n, p) => n + BigInt(p.premium), 0n);
  const reserve = picks.reduce((n, p) => n + BigInt(p.reserve), 0n);
  const collateral = BigInt(offer.collateralLovelace);
  const payouts = 2 + picks.length * 2;
  const needAda = collateral + STATE_DEPOSIT + feeAllowance(payouts);
  const balance = connected ? spendable(wallet.snapshot) : null;
  const debt = BigInt(offer.principal) + BigInt(offer.interest);

  const blockers: string[] = [...problems];
  if (offer.lane !== "native")
    blockers.push(
      "Programmable-lane loans are opened with the CLI in this release.",
    );
  if (detail.data?.live === false || offer.status !== "open")
    blockers.push("This offer is no longer live on Preprod.");
  if (!deployment.matches)
    blockers.push("The server's deployment differs from this app's manifest.");
  if (me && me === offer.lender)
    blockers.push("You cannot borrow from your own offer.");
  if (me && offer.allowedBorrower && offer.allowedBorrower !== me)
    blockers.push("This offer is reserved for another borrower.");
  if (balance && balance.lovelace < needAda)
    blockers.push(
      `Your wallet needs ${ada(needAda.toString())} in plain outputs for collateral, the state deposit and fees; it has ${ada(balance.lovelace.toString())}.`,
    );
  if (balance && balance.principal < premium)
    blockers.push(
      `Premiums are paid from your wallet: ${units(premium.toString())} needed, ${units(balance.principal.toString())} available.`,
    );
  if (connected && wallet.snapshot.collateral.length === 0)
    blockers.push(
      "Set wallet collateral first: acceptance runs the validator.",
    );

  const toggle = (ref: string) =>
    setChosen((c) =>
      c.includes(ref) ? c.filter((r) => r !== ref) : [...c, ref],
    );

  const build = () => {
    if (!offer) return;
    setLoanId(null);
    void flow.begin(async (w) => {
      const d = await draftLoan(
        "/api/v1/build/accept",
        {
          wallet: walletPlan(w.snapshot),
          acceptance: acceptanceBody(offer, picks),
        },
        {
          ...loanCommon(w.snapshot),
          action: "accept",
          offer: offerChoice(offer),
          protections: picks.map(protectionChoice),
          stateDeposit: STATE_DEPOSIT,
        },
      );
      // The new agreement's ID is in its state datum: read it from the bytes.
      try {
        const vault = decodeTransaction(d.cbor).outputs.find(
          (o) =>
            o.address === NATIVE_LANE.vaultAddress &&
            o.datum?.kind === "inline",
        );
        const datum =
          vault?.datum?.kind === "inline"
            ? readAbi("datum", vault.datum.cbor)
            : null;
        const value = (datum as { value?: { id?: unknown } } | null)?.value;
        if (typeof value?.id === "string") setLoanId(value.id);
      } catch {
        // The X-Ray reports a malformed state; the ID is only a convenience.
      }
      return d;
    });
  };

  const due = nowMs ? when((nowMs + BigInt(offer.durationMs)).toString()) : "…";
  return (
    <div className="flex flex-col">
      <ScreenTop art={art}>
        <ScreenHeader
          title="Borrow against ADA"
          icon={HandCoins}
          subtitle="Accept this offer as it stands. Its terms cannot change after you sign; the validator checks every amount."
        >
          <div className="mt-[8px]">
            <FreshnessNote freshness={detail.data?.freshness} />
          </div>
        </ScreenHeader>
        <div className="mt-[14px] grid grid-cols-2 gap-[10px] sm:gap-[16px] xl:grid-cols-4">
          <Figure
            icon={Wallet}
            label="You Receive"
            value={units(offer.principal)}
            sub="Principal, on acceptance"
          />
          <Figure
            icon={Coins}
            label="You Repay"
            value={units(debt.toString())}
            sub={`Includes ${units(offer.interest)} interest`}
          />
          <Figure
            icon={LockKeyhole}
            label="Collateral You Lock"
            value={adaShort(offer.collateralLovelace)}
            sub="Returned on repayment"
          />
          <Figure
            icon={CalendarClock}
            label="Term"
            value={duration(offer.durationMs)}
            sub={`Due about ${due.slice(0, 10)}`}
          />
        </div>
      </ScreenTop>

      <div className="mt-[16px] grid gap-[16px] xl:grid-cols-[1.4fr_1fr]">
        <div className="flex min-w-0 flex-col gap-[16px]">
          <GlassPanel aria-labelledby="terms-title" data-testid="borrow-terms">
            <PanelHead
              id="terms-title"
              icon={FileText}
              sub="Fixed by the offer; the validator checks every amount."
            >
              Terms
            </PanelHead>
            <Facts
              className="mt-[8px]"
              rows={[
                { label: "You receive", value: units(offer.principal) },
                { label: "Interest", value: units(offer.interest) },
                {
                  label: "You repay in full",
                  value: units(debt.toString()),
                  testId: "total-debt",
                },
                {
                  label: "Collateral you lock",
                  value: ada(offer.collateralLovelace),
                },
                {
                  label: "Refundable state deposit",
                  value: ada(STATE_DEPOSIT.toString()),
                },
                { label: "Term", value: duration(offer.durationMs) },
                { label: "Due by (estimate)", value: due },
                { label: "Offer expires", value: when(offer.expiryMs) },
                { label: "Lender", value: short(offer.lender) },
              ]}
            />
          </GlassPanel>

          <GlassPanel
            aria-labelledby="providers-title"
            data-testid="borrow-providers"
          >
            <PanelHead
              id="providers-title"
              icon={ShieldCheck}
              sub={`The lender asks for ${units(offer.minProtection)} to ${units(offer.maxProtection)} of reserve and pays at most ${units(offer.maxPremium)} in premiums. You pay each chosen provider's premium now.`}
            >
              Protection providers · {picks.length} of up to 3
            </PanelHead>
            {protections.isError ? (
              <RetryPanel
                title="Commitments could not be loaded"
                message={protections.error.message}
                onRetry={() => void protections.refetch()}
              />
            ) : available.length === 0 ? (
              <p
                className="mt-[10px] text-[14.5px] text-[color:var(--tc-2a0d14)]"
                data-testid="no-providers"
              >
                No protection is committed to this offer.
                {BigInt(offer.minProtection) > 0n
                  ? " It requires protection, so it cannot be accepted yet."
                  : " You can borrow unprotected."}
              </p>
            ) : (
              <ul className="mt-[10px] flex flex-col gap-[8px]">
                {available.map((p) => (
                  <li key={p.ref}>
                    <label
                      className={cn(
                        "dash-tile relative flex min-h-[48px] cursor-pointer items-center gap-[12px] rounded-[14px] px-[14px] py-[8px]",
                        chosen.includes(p.ref) &&
                          "outline-2 outline-[color:var(--tc-c4142f)] outline-solid",
                      )}
                      data-provider={p.ref}
                    >
                      <input
                        type="checkbox"
                        className="relative z-[2] size-[17px] accent-[color:var(--tc-c4142f)]"
                        checked={chosen.includes(p.ref)}
                        onChange={() => toggle(p.ref)}
                        disabled={!chosen.includes(p.ref) && chosen.length >= 3}
                      />
                      <span className="figures relative z-[2] text-[14.5px] text-[color:var(--tc-2a0d14)]">
                        <span className="font-semibold">
                          {short(p.protector)}
                        </span>{" "}
                        · reserve {units(p.reserve)} · premium{" "}
                        {units(p.premium)} · until {when(p.expiryMs)}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <p
              className="figures mt-[10px] rounded-[12px] bg-white/60 px-[12px] py-[8px] text-[14.5px] text-[color:var(--tc-2a0d14)]"
              data-testid="selection-totals"
            >
              Reserve {units(reserve.toString())} · premiums{" "}
              {units(premium.toString())}
            </p>
          </GlassPanel>

          <GlassPanel aria-labelledby="risk-title">
            <PanelHead id="risk-title" icon={TriangleAlert}>
              Risks
            </PanelHead>
            <ul className="mt-[10px] flex flex-col gap-[8px] text-[14.5px] text-[color:var(--tc-2a0d14)]">
              {[
                `Repay ${units(debt.toString())} before maturity. From maturity on, the lender can claim all remaining collateral and any reserve.`,
                "Premiums are paid now and are not refunded on early repayment.",
                "Preprod assets have no value; this is test software.",
              ].map((r) => (
                <li key={r} className="flex gap-[10px]">
                  <TriangleAlert
                    aria-hidden
                    className="mt-[2px] size-[17px] shrink-0 text-[#b45309]"
                  />
                  {r}
                </li>
              ))}
            </ul>
            <label className="mt-[12px] flex min-h-11 items-center gap-3 text-[15px] text-[color:var(--tc-2a0d14)]">
              <input
                type="checkbox"
                className="size-[18px] accent-[color:var(--tc-c4142f)]"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
                data-testid="risk-ack"
              />
              <span>
                I understand that missing maturity forfeits my collateral.
              </span>
            </label>
          </GlassPanel>

          {blockers.length > 0 ? (
            <div
              role="alert"
              data-testid="borrow-blockers"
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
            <QuietLink to="/app/market">Back to the market</QuietLink>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-[16px]">
          <Onboarding need="borrow" />
          <ReviewSteps step={flow.state.step} />
          <ConsolidatePayouts />
          {connected ? (
            <div data-testid="borrow-flow">
              <TxPanel
                state={flow.state}
                ownAddress={wallet.snapshot.changeAddress}
                onApprove={() => void flow.approveAndSign()}
                onReset={flow.reset}
                confirmedNote="The agreement is open. The principal is in your wallet."
              />
              {flow.state.step === "confirmed" && loanId ? (
                <Link
                  to={`/app/loans/${loanId}`}
                  className={cn(accentAction, "mt-3")}
                  data-testid="new-loan-link"
                >
                  Open the agreement
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
