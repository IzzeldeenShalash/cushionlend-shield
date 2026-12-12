import {
  CalendarClock,
  Coins,
  FileText,
  GitBranch,
  History,
  Layers,
  LockKeyhole,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { Link, useParams } from "react-router";
import art from "../../assets/dashboard/borrow-hero.webp";
import {
  accentAction,
  adaShort,
  Facts,
  Figure,
  GlassPanel,
  PanelHead,
  ScreenHeader,
  ScreenTop,
  StatusPill,
} from "../../components/screen";
import { RetryPanel } from "../../components/status";
import { Term } from "../../components/term";
import { Skeleton } from "../../components/ui/primitives";
import { useT } from "../../i18n/context";
import { cn } from "../../lib/cn";
import { ada } from "../../lib/format";
import { MaturityStatus } from "../default/maturity";
import type { GlossaryId } from "../glossary/glossary";
import { AddressLabel } from "../labels/address-label";
import { FreshnessNote } from "../market/market-page";
import { duration, ownerOf, units, when } from "../market/model";
import { useWallet } from "../wallet/wallet-context";
import { ExplainLoan } from "./explain-card";
import { ExtendLoan } from "./extend-card";
import { CollateralHealth } from "./health-panel";
import { LoanTimeline } from "./loan-timeline";
import { MaturityReminder } from "./maturity-reminder";
import {
  type LoanView,
  roleOf,
  short,
  type Transition,
  useChainNow,
  useLoan,
} from "./model";
import { RepaymentPlanner } from "./repayment-planner";

/** The protocol term each action explains beside its button. */
const ACTION_TERM: Partial<Record<Action["id"], GlossaryId>> = {
  partial: "partial-repayment",
  refinance: "refinance",
  claim: "default",
};

export type Action = {
  id: "repay" | "partial" | "claim" | "refinance";
  label: string;
  to: string;
  allowed: boolean;
  reason: string | null;
};

/**
 * What the connected key may do now, judged by role and ledger time. The
 * validator enforces the same rules; this only keeps impossible actions shut.
 */
export function availableActions(
  loan: LoanView,
  role: ReturnType<typeof roleOf>,
  nowMs: bigint | null,
): Action[] {
  const base = `/app/loans/${loan.loanId}`;
  const closed = loan.status !== "active";
  const matured = nowMs !== null && nowMs >= BigInt(loan.maturityMs);
  const unknown = nowMs === null;
  const borrowerReason = closed
    ? "This agreement is closed."
    : role !== "borrower"
      ? "Only the borrower can do this."
      : unknown
        ? "Waiting for ledger time."
        : matured
          ? "The agreement has matured; only the lender's claim remains."
          : null;
  const claimReason = closed
    ? "This agreement is closed."
    : role !== "lender"
      ? "Only the lender can claim."
      : unknown
        ? "Waiting for ledger time."
        : !matured
          ? `Claims open at maturity, ${when(loan.maturityMs)}.`
          : null;
  return [
    {
      id: "repay",
      label: "Repay in full",
      to: `${base}/repay`,
      allowed: !borrowerReason,
      reason: borrowerReason,
    },
    {
      id: "partial",
      label: "Repay part",
      to: `${base}/repay?mode=partial`,
      allowed: !borrowerReason,
      reason: borrowerReason,
    },
    {
      id: "refinance",
      label: "Refinance",
      to: `${base}/refinance`,
      allowed: !borrowerReason,
      reason: borrowerReason,
    },
    {
      id: "claim",
      label: "Claim at maturity",
      to: `${base}/repay?mode=claim`,
      allowed: !claimReason,
      reason: claimReason,
    },
  ];
}

export default function LoanPage() {
  const t = useT();
  const { id } = useParams();
  const detail = useLoan(id);
  const now = useChainNow();
  const { state: wallet } = useWallet();
  if (detail.isPending)
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64" />
      </div>
    );
  if (detail.isError)
    return (
      <RetryPanel
        title={t("loan.loadError")}
        message={detail.error.message}
        onRetry={() => void detail.refetch()}
      />
    );
  const { loan, transitions, successor } = detail.data;
  const me = wallet.status === "connected" ? ownerOf(wallet.snapshot) : null;
  const role = roleOf(loan, me);
  const actions = availableActions(loan, role, now.data ?? null);
  const reserve = loan.protectors.reduce(
    (n, p) => n + BigInt(p.remainingReserve),
    0n,
  );
  const term = duration(
    (BigInt(loan.maturityMs) - BigInt(loan.startedAtMs)).toString(),
  );
  return (
    <div className="flex flex-col" data-testid="loan-page">
      <ScreenTop art={art}>
        <ScreenHeader
          title={t("loan.title", { id: short(loan.loanId) })}
          icon={FileText}
          badge={
            <StatusPill
              tone={loan.status === "active" ? "green" : "grey"}
              data-testid="loan-status"
            >
              {loan.status}
            </StatusPill>
          }
          subtitle={role ? t(`loan.youAre.${role}`) : t("loan.noRole")}
        >
          <div className="mt-[8px] flex flex-col gap-2">
            <FreshnessNote freshness={detail.data.freshness} />
            <MaturityStatus loan={loan} nowMs={now.data ?? null} />
            <MaturityReminder
              loan={loan}
              nowMs={now.data ?? null}
              borrower={role === "borrower"}
            />
          </div>
        </ScreenHeader>
        <div className="mt-[14px] grid grid-cols-2 gap-[10px] sm:gap-[16px] xl:grid-cols-4">
          <Figure
            icon={Coins}
            label={t("loan.remaining")}
            value={units(loan.remainingDebt)}
            sub={
              <>
                {t("loan.ofPrincipal", {
                  amount: units(loan.originalPrincipal),
                })}
                <Term id="principal" />
              </>
            }
          />
          <Figure
            icon={LockKeyhole}
            label={t("loan.collateral")}
            tip={<Term id="collateral" />}
            value={adaShort(loan.remainingCollateralLovelace)}
            sub={t("loan.underValidator")}
          />
          <Figure
            icon={ShieldCheck}
            label={t("loan.reserve")}
            tip={<Term id="reserve" />}
            value={units(reserve.toString())}
            sub={
              <>
                {t("loan.protectors", { count: loan.protectors.length })}
                <Term id="protector" />
              </>
            }
          />
          <Figure
            icon={CalendarClock}
            label={t("loan.matures")}
            tip={<Term id="maturity" />}
            value={when(loan.maturityMs).slice(0, 10)}
            sub={t("loan.term", { term })}
          />
        </div>
      </ScreenTop>

      <div className="mt-[16px] grid gap-[16px] xl:grid-cols-[1.45fr_1fr]">
        <div className="flex min-w-0 flex-col gap-[16px]">
          <ExplainLoan
            loan={loan}
            role={role}
            nowMs={now.data ?? null}
            me={me}
          />

          <GlassPanel aria-labelledby="state-title" data-testid="loan-state">
            <PanelHead
              id="state-title"
              icon={Layers}
              sub="As the chain index last read the agreement's output."
            >
              Current state · version {loan.version}
            </PanelHead>
            <Facts
              className="mt-[8px]"
              rows={[
                {
                  label: "Remaining debt",
                  value: units(loan.remainingDebt),
                  testId: "remaining-debt",
                },
                {
                  label: "Collateral locked",
                  value: ada(loan.remainingCollateralLovelace),
                  testId: "remaining-collateral",
                },
                {
                  label: "Reserve remaining",
                  value: units(reserve.toString()),
                  testId: "remaining-reserve",
                },
                {
                  label: "Original principal",
                  value: units(loan.originalPrincipal),
                },
                {
                  label: "Original interest",
                  value: units(loan.originalInterest),
                },
                { label: "Started", value: when(loan.startedAtMs) },
                {
                  label: "Matures",
                  value: when(loan.maturityMs),
                  testId: "maturity",
                },
                { label: "Term", value: term },
                {
                  label: "Borrower",
                  value: (
                    <AddressLabel subject={loan.borrower} who="borrower" />
                  ),
                  testId: "loan-borrower",
                },
                {
                  label: "Lender",
                  value: <AddressLabel subject={loan.lender} who="lender" />,
                  testId: "loan-lender",
                },
                {
                  label: "Current output",
                  value: short(loan.currentRef),
                  testId: "current-ref",
                },
                { label: "Confirmed at slot", value: loan.confirmedSlot },
              ]}
            />
          </GlassPanel>

          <RepaymentPlanner
            loan={loan}
            nowMs={now.data ?? null}
            borrower={role === "borrower"}
          />

          <GlassPanel
            aria-labelledby="history-title"
            data-testid="loan-history"
          >
            <PanelHead
              id="history-title"
              icon={History}
              sub="Every transition of this agreement, oldest first."
            >
              History
            </PanelHead>
            <ol className="figures mt-[10px] flex flex-col">
              {transitions.map((t: Transition) => (
                <li
                  key={t.eventId}
                  className="flex flex-wrap items-center gap-x-[14px] gap-y-1 border-b border-[color:var(--tc-f0e2e8)] py-[10px] text-[14.5px] last:border-0"
                >
                  <span className="size-[9px] shrink-0 rounded-full bg-[color:var(--tc-c4142f)]" />
                  <StatusPill tone="rose" className="normal-case">
                    {t.action}
                  </StatusPill>
                  <span className="text-[color:var(--tc-2a0d14)]">
                    {t.priorVersion ?? "—"} → {t.newVersion ?? "closed"}
                  </span>
                  <span className="text-[color:var(--tc-5a464e)]">
                    tx {short(t.txHash)}
                  </span>
                  <span className="ml-auto text-[color:var(--tc-5a464e)]">
                    block {t.blockHeight}
                  </span>
                </li>
              ))}
            </ol>
          </GlassPanel>

          <LoanTimeline detail={detail.data} />
        </div>

        <div className="flex min-w-0 flex-col gap-[16px]">
          <GlassPanel
            aria-labelledby="actions-title"
            data-testid="loan-actions"
          >
            <PanelHead
              id="actions-title"
              icon={Zap}
              sub="What your key may do now. The validator enforces the same rules."
            >
              Actions
            </PanelHead>
            <ul className="mt-[12px] flex flex-col gap-[10px]">
              {actions.map((a) => (
                <li
                  key={a.id}
                  data-action={a.id}
                  data-allowed={a.allowed}
                  className="flex flex-col gap-[4px]"
                >
                  <span className="flex items-center gap-[6px]">
                    {a.allowed ? (
                      <Link to={a.to} className={cn(accentAction, "w-full")}>
                        {a.label}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled
                        aria-describedby={`why-${a.id}`}
                        className={cn(accentAction, "w-full")}
                      >
                        {a.label}
                      </button>
                    )}
                    {ACTION_TERM[a.id] ? (
                      <Term id={ACTION_TERM[a.id] as GlossaryId} />
                    ) : null}
                  </span>
                  {a.reason ? (
                    <span
                      id={`why-${a.id}`}
                      className="text-[13.5px] text-[color:var(--tc-5a464e)]"
                    >
                      {a.reason}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </GlassPanel>

          {role === "borrower" ? (
            <ExtendLoan loan={loan} nowMs={now.data ?? null} me={me} />
          ) : null}

          <CollateralHealth loan={loan} role={role} />

          {loan.protectors.length > 0 ? (
            <GlassPanel
              aria-labelledby="protectors-title"
              data-testid="loan-protectors"
            >
              <PanelHead id="protectors-title" icon={ShieldCheck}>
                Protectors · {loan.protectors.length}
              </PanelHead>
              <ul className="figures mt-[8px] flex flex-col">
                {loan.protectors.map((p) => (
                  <li
                    key={p.protector}
                    className="border-b border-[color:var(--tc-f0e2e8)] py-[10px] text-[14.5px] text-[color:var(--tc-2a0d14)] last:border-0"
                  >
                    <AddressLabel
                      subject={p.protector}
                      who="protector"
                      className="justify-start font-semibold"
                    />{" "}
                    · reserve {units(p.remainingReserve)} of{" "}
                    {units(p.originalReserve)} · premium {units(p.premiumPaid)}
                  </li>
                ))}
              </ul>
            </GlassPanel>
          ) : null}

          {loan.refinanceFrom || successor ? (
            <GlassPanel data-testid="lineage" aria-label="Refinance lineage">
              <PanelHead icon={GitBranch}>Lineage</PanelHead>
              <div className="mt-[8px] flex flex-col gap-[6px] text-[15px] text-[color:var(--tc-2a0d14)]">
                {loan.refinanceFrom ? (
                  <p>
                    Refinanced from{" "}
                    <Link
                      to={`/app/loans/${loan.refinanceFrom}`}
                      className="font-semibold text-[color:var(--tc-a3112e)] underline"
                      data-testid="lineage-from"
                    >
                      {short(loan.refinanceFrom)}
                    </Link>
                  </p>
                ) : null}
                {successor ? (
                  <p>
                    Replaced by{" "}
                    <Link
                      to={`/app/loans/${successor}`}
                      className="font-semibold text-[color:var(--tc-a3112e)] underline"
                      data-testid="lineage-to"
                    >
                      {short(successor)}
                    </Link>
                  </p>
                ) : null}
              </div>
            </GlassPanel>
          ) : null}
        </div>
      </div>
    </div>
  );
}
