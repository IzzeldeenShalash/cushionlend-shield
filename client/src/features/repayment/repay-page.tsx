import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRightLeft,
  Coins,
  HandCoins,
  LockKeyhole,
  ScanSearch,
  UserRound,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import art from "../../assets/dashboard/wallet-hero.webp";
import {
  accentAction,
  adaShort,
  Figure,
  GlassPanel,
  PanelHead,
  QuietLink,
  ScreenHeader,
  ScreenTop,
  StatusPill,
} from "../../components/screen";
import { RetryPanel } from "../../components/status";
import { Skeleton } from "../../components/ui/primitives";
import { useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { chainKeys } from "../../query-keys";
import { MaturityStatus } from "../default/maturity";
import {
  draftLoan,
  feeAllowance,
  live,
  loanCommon,
  loanTarget,
  roleOf,
  short,
  spendable,
  useChainNow,
  useLoan,
} from "../loans/model";
import { ownerOf, units, walletPlan, when } from "../market/model";
import { ConsolidatePayouts } from "../transactions/consolidate";
import { useReviewedFlow } from "../transactions/flow";
import { ReviewSteps } from "../transactions/review-steps";
import { TxPanel } from "../transactions/tx-panel";
import { useWallet } from "../wallet/wallet-context";
import { blocked, type Mode, releases } from "./model";

const TITLES: Record<Mode, string> = {
  full: "Repay in full",
  partial: "Repay part of the debt",
  claim: "Claim at maturity",
};

export default function RepayPage() {
  const { id } = useParams();
  const [search, setSearch] = useSearchParams();
  const mode: Mode =
    search.get("mode") === "partial"
      ? "partial"
      : search.get("mode") === "claim"
        ? "claim"
        : "full";
  const detail = useLoan(id);
  const now = useChainNow();
  const { state: wallet } = useWallet();
  const flow = useReviewedFlow();
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(() => {
    const v = search.get("amount") ?? "";
    return /^\d{1,19}$/.test(v) ? v : "";
  });
  // From the Shield Assistant: ?go=1 builds once the screen is ready; the
  // review and the wallet signature remain the user's.
  const autoBuild = useRef<(() => void) | null>(null);
  const autoDone = useRef(false);
  useEffect(() => {
    if (search.get("go") !== "1" || autoDone.current || !autoBuild.current)
      return;
    autoDone.current = true;
    autoBuild.current();
  });

  useEffect(() => {
    if (flow.state.step === "confirmed" && scope)
      void queryClient.invalidateQueries({ queryKey: chainKeys.all(scope) });
  }, [flow.state.step, scope, queryClient]);

  const loan = detail.data?.loan;
  const payment = /^\d{1,19}$/.test(amount) ? BigInt(amount) : 0n;
  const plan = useMemo(() => {
    if (!loan) return null;
    try {
      return releases(loan, mode, payment);
    } catch {
      return null;
    }
  }, [loan, mode, payment]);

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
  const problems: string[] = [];
  const closed = blocked(loan, mode, role, now.data ?? null);
  if (closed) problems.push(closed);
  if (mode === "partial" && amount !== "" && (payment < 1n || payment >= debt))
    problems.push(
      `A partial payment must be at least 1 and below the remaining ${units(debt.toString())}.`,
    );
  if (mode === "partial" && amount === "") problems.push("Enter a payment.");
  const pay = mode === "full" ? debt : mode === "partial" ? payment : 0n;
  const balance = connected ? spendable(wallet.snapshot) : null;
  if (balance && pay > balance.principal)
    problems.push(
      `Your wallet holds ${units(balance.principal.toString())}; this needs ${units(pay.toString())}.`,
    );
  const payouts = plan?.items.length ?? 1;
  if (balance && balance.lovelace < feeAllowance(payouts))
    problems.push(
      `Keep at least ${ada(feeAllowance(payouts).toString())} in plain outputs for the fee and payout minimums.`,
    );
  if (connected && wallet.snapshot.collateral.length === 0)
    problems.push("Set wallet collateral first: this runs the validator.");

  const build = () =>
    void flow.begin(async (w) => {
      // Rebuild from the live output: refetch the agreement before the build.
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
      const path =
        mode === "full"
          ? "/api/v1/build/repay"
          : mode === "partial"
            ? "/api/v1/build/partial"
            : "/api/v1/build/claim";
      const body =
        mode === "partial"
          ? {
              wallet: walletPlan(w.snapshot),
              loan: loanTarget(fresh),
              payment: payment.toString(),
            }
          : { wallet: walletPlan(w.snapshot), loan: loanTarget(fresh) };
      const common = loanCommon(w.snapshot);
      return draftLoan(
        path,
        body,
        mode === "partial"
          ? { ...common, action: "partial", loan: live(fresh), payment }
          : {
              ...common,
              action: mode === "full" ? "repay" : "claim",
              loan: live(fresh),
            },
      );
    });
  autoBuild.current =
    ready &&
    problems.length === 0 &&
    (flow.state.step === "idle" || flow.state.step === "failed")
      ? build
      : null;

  return (
    <div className="flex flex-col">
      <ScreenTop art={art}>
        <ScreenHeader
          title={TITLES[mode]}
          icon={HandCoins}
          subtitle={
            <>
              Agreement{" "}
              <Link
                to={`/app/loans/${loan.loanId}`}
                className="font-semibold text-[color:var(--tc-a3112e)] underline"
              >
                {short(loan.loanId)}
              </Link>{" "}
              · version {loan.version} · matures {when(loan.maturityMs)}
            </>
          }
        >
          <div className="mt-[8px]">
            <MaturityStatus loan={loan} nowMs={now.data ?? null} />
          </div>
        </ScreenHeader>
        <div className="mt-[14px] grid grid-cols-2 gap-[10px] sm:gap-[16px] xl:grid-cols-4">
          <Figure
            icon={Coins}
            label="Remaining Debt"
            value={units(debt.toString())}
            sub={`Version ${loan.version}`}
          />
          <Figure
            icon={LockKeyhole}
            label="Collateral Locked"
            value={adaShort(loan.remainingCollateralLovelace)}
            sub="Released in proportion"
          />
          <Figure
            icon={Wallet}
            label={mode === "claim" ? "Lender Receives" : "You Pay"}
            value={mode === "claim" ? "All remaining" : units(pay.toString())}
            sub={mode === "claim" ? "Collateral and reserves" : "In tUSDM"}
          />
          <Figure
            icon={UserRound}
            label="Your Role"
            value={role ? role[0]?.toUpperCase() + role.slice(1) : "None"}
            sub={
              mode === "claim"
                ? "Only the lender claims"
                : "Only the borrower pays"
            }
          />
        </div>
      </ScreenTop>

      <nav aria-label="Action" className="mt-[16px] flex flex-wrap gap-[10px]">
        {(["full", "partial", "claim"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setSearch(m === "full" ? {} : { mode: m })}
            className={cn(
              "relative h-[40px] rounded-full px-[18px] text-[15px] font-semibold",
              mode === m
                ? "dash-accent"
                : "dash-glass text-[color:var(--tc-2a0d14)] hover:bg-white/80",
            )}
          >
            {TITLES[m]}
          </button>
        ))}
      </nav>

      <div className="mt-[16px] grid gap-[16px] xl:grid-cols-[1.4fr_1fr]">
        <div className="flex min-w-0 flex-col gap-[16px]">
          {mode === "partial" ? (
            <GlassPanel>
              <label className="flex flex-col gap-[6px]">
                <span className="text-[16px] font-bold text-[color:var(--tc-5c0a1c)]">
                  Payment (tUSDM units)
                </span>
                <input
                  name="payment"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.trim())}
                  aria-describedby="payment-hint"
                  className="h-[46px] rounded-[14px] border border-[color:var(--tc-ead3dc)] bg-white/80 px-[14px] text-[16px] font-semibold text-[color:var(--tc-2a0d14)] focus:border-[color:var(--tc-c4142f)] focus:outline-none"
                />
                <span
                  id="payment-hint"
                  className="text-[13.5px] text-[color:var(--tc-5a464e)]"
                >
                  Remaining debt {units(debt.toString())}. Collateral and
                  reserves are released in proportion, by the validator's
                  formula.
                </span>
              </label>
            </GlassPanel>
          ) : null}

          <GlassPanel aria-labelledby="release-title" data-testid="releases">
            <PanelHead
              id="release-title"
              icon={ArrowRightLeft}
              sub="Each payout the transaction makes, as the validator computes it."
            >
              {mode === "claim"
                ? "What the claim pays"
                : "What this pays and releases"}
            </PanelHead>
            {plan ? (
              <ul className="figures mt-[8px] flex flex-col">
                {plan.items.map((r) => (
                  <li
                    key={`${r.to}-${r.key}-${r.note}`}
                    data-release={r.note}
                    className="flex flex-wrap items-center gap-x-[12px] gap-y-1 border-b border-[color:var(--tc-f0e2e8)] py-[10px] text-[14.5px] text-[color:var(--tc-2a0d14)] last:border-0"
                  >
                    <StatusPill tone="rose" className="normal-case">
                      {r.note}
                    </StatusPill>
                    <span>
                      → {r.to} {short(r.key)}:{" "}
                    </span>
                    <span className="ml-auto font-semibold">
                      {[
                        r.tokens > 0n ? units(r.tokens.toString()) : null,
                        r.lovelace > 0n ? ada(r.lovelace.toString()) : null,
                      ]
                        .filter(Boolean)
                        .join(" + ")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-[8px] text-[14.5px]">
                Enter a valid amount to see the releases.
              </p>
            )}
            {plan?.next ? (
              <p
                className="figures mt-[10px] rounded-[12px] bg-white/60 px-[12px] py-[8px] text-[14.5px] text-[color:var(--tc-2a0d14)]"
                data-testid="next-state"
              >
                Afterwards: debt {units(plan.next.debt.toString())}, collateral{" "}
                {ada(plan.next.collateral.toString())}, version{" "}
                {(BigInt(loan.version) + 1n).toString()}.
              </p>
            ) : (
              <p className="mt-[10px] rounded-[12px] bg-white/60 px-[12px] py-[8px] text-[14.5px] text-[color:var(--tc-5a464e)]">
                The agreement closes and its authentication token is burned.
              </p>
            )}
          </GlassPanel>

          {problems.length ? (
            <div
              role="alert"
              data-testid="repay-blockers"
              className="rounded-[16px] border border-[color:var(--tc-f3b8c5)] bg-[color:var(--tc-fde8ec)]/80 px-[16px] py-[12px] text-[14.5px] text-[color:var(--tc-8a0f2a)]"
            >
              <ul className="list-disc pl-5">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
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
                problems.length > 0 ||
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
          {role === (mode === "claim" ? "lender" : "borrower") ? (
            <ConsolidatePayouts />
          ) : null}
          {connected ? (
            <div data-testid="repay-flow">
              <TxPanel
                state={flow.state}
                ownAddress={wallet.snapshot.changeAddress}
                onApprove={() => void flow.approveAndSign()}
                onReset={flow.reset}
                confirmedNote={
                  mode === "claim"
                    ? "Claimed. The collateral and reserves are in the lender's wallet."
                    : mode === "full"
                      ? "Repaid. The collateral and deposit are back in your wallet."
                      : "Partial payment confirmed. The agreement continues at its next version."
                }
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
