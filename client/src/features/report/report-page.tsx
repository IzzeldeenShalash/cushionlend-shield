import { ArrowLeft, Printer, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { BrandMark } from "../../components/brand";
import { RetryPanel } from "../../components/status";
import { ScrollRegion, Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { TICKER, tokens } from "../dashboard/parts";
import {
  type LoanView,
  short,
  useChainNow,
  useLoanPositions,
} from "../loans/model";
import { NATIVE_LANE } from "../market/model";
import {
  asPercent,
  DEFAULT_INPUTS,
  type Inputs,
  type LabResult,
  runLab,
  shown,
  toLabInput,
} from "../risk/model";
import {
  at,
  exposures,
  level,
  pct,
  rateOf,
  SCENARIOS,
  useBook,
  whole,
} from "../risk/portfolio-risk";
import { useWallet } from "../wallet/wallet-context";
import { openWalletPanel } from "../wallet/wallet-panel";
import { AccountingExport } from "./export-button";
import {
  type PositionRow,
  positionRows,
  type ReportRole,
  reportSummary,
} from "./summary";
import "./report.css";

/*
 * Treasury Desk report: a print-ready statement of the connected wallet's
 * agreements for DAOs and treasuries. Every figure is read from the chain
 * index or computed by the Risk Lab's own model at its default assumptions;
 * the browser's print dialog saves it as a PDF.
 */

const WINDOW_DAYS = 30;

const ROLE_LABEL: Record<ReportRole, string> = {
  lender: "Lender",
  borrower: "Borrower",
  protector: "Protector",
};

/** Ledger time as "YYYY-MM-DD HH:MM UTC". */
const utc = (ms: number) =>
  `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** Lovelace as exact ADA, without trailing zeros. */
function adaText(lovelace: bigint): string {
  const whole = lovelace / 1_000_000n;
  const frac = (lovelace % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${whole.toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}

const unitOf = (row: { native: boolean }) =>
  row.native ? TICKER : "CIP-113 units";

/**
 * One agreement through the Risk Lab at its default price assumptions, as
 * "Start the model from this agreement" does. Recovery figures do not
 * depend on the principal, so it is capped at the remaining debt to stay
 * within the model's bounds after partial repayments.
 */
function labFor(loan: LoanView): LabResult | null {
  const debt = BigInt(loan.remainingDebt);
  const principal = BigInt(loan.originalPrincipal);
  const inputs: Inputs = {
    ...DEFAULT_INPUTS,
    principal: (principal < debt ? principal : debt).toString(),
    debt: debt.toString(),
    decimals: "0",
    collateralAda: adaText(BigInt(loan.remainingCollateralLovelace)).replace(
      /,/g,
      "",
    ),
    termDays: String(
      Math.max(
        1,
        Math.round(
          (Number(loan.maturityMs) - Number(loan.startedAtMs)) / 86_400_000,
        ),
      ),
    ),
    protectors: loan.protectors.map((p) => ({
      reserve: p.remainingReserve,
      premium: p.premiumPaid,
      costs: "0",
    })),
  };
  const parsed = toLabInput(inputs);
  if (!parsed.input) return null;
  return runLab(parsed.input, Number(inputs.termDays)).result;
}

function Section({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="report-section dash-glass relative rounded-[18px] px-[20px] pt-[14px] pb-[16px] max-sm:px-[13px]"
    >
      <h2
        id={id}
        className="text-[18px] leading-[26px] font-semibold text-[color:var(--tc-2a0d14)]"
      >
        {title}
      </h2>
      {note ? (
        <p className="text-[13.5px] text-[color:var(--tc-3a2a31)]">{note}</p>
      ) : null}
      <div className="mt-[10px]">{children}</div>
    </section>
  );
}

/** A wide table that scrolls on its own on a narrow screen. */
function TableBox({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ScrollRegion label={label} className="report-table overflow-x-auto">
      {children}
    </ScrollRegion>
  );
}

const TH = "px-[8px] pb-[6px] text-left text-[12.5px] font-medium";
const TD = "px-[8px] py-[7px]";

function Positions({ rows }: { rows: PositionRow[] }) {
  if (rows.length === 0)
    return (
      <p className="rounded-[12px] border border-dashed border-[color:var(--tc-dcc8d2)] bg-white/30 px-4 py-5 text-center text-sm text-[color:var(--tc-3a2a31)]">
        No active agreements in any role.
      </p>
    );
  return (
    <TableBox label="Active positions table">
      <table className="figures w-full min-w-[760px] text-[13.5px] text-[color:var(--tc-1e0a10)]">
        <thead>
          <tr className="text-[color:var(--tc-2a1218)]">
            <th scope="col" className={TH}>
              Role
            </th>
            <th scope="col" className={TH}>
              Loan
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Principal
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Interest
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Collateral (ADA)
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Protection
            </th>
            <th scope="col" className={TH}>
              Maturity
            </th>
            <th scope="col" className={TH}>
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[color:var(--tc-eee3e8)] border-t border-[color:var(--tc-eee3e8)]">
          {rows.map((r) => (
            <tr key={`${r.role}-${r.loanId}`} data-report-loan={r.loanId}>
              <td className={TD}>{ROLE_LABEL[r.role]}</td>
              <td className={TD}>
                <Link
                  to={`/app/loans/${r.loanId}`}
                  className="font-medium hover:underline"
                  title={r.loanId}
                >
                  {short(r.loanId)}
                </Link>
              </td>
              <td className={cn(TD, "text-right")}>
                {tokens(r.principal)} {unitOf(r)}
              </td>
              <td className={cn(TD, "text-right")}>{tokens(r.interest)}</td>
              <td className={cn(TD, "text-right")}>
                {adaText(r.collateralLovelace)}
              </td>
              <td className={cn(TD, "text-right")}>
                {r.role === "protector"
                  ? `${tokens(r.ownReserve)} of ${tokens(r.protection)}`
                  : r.protection > 0n
                    ? tokens(r.protection)
                    : "None"}
              </td>
              <td className={cn(TD, "whitespace-nowrap")}>
                {utc(r.maturityMs)}
              </td>
              <td className={TD}>
                <span
                  className={cn(
                    "report-pill rounded-[8px] px-[9px] py-[2px] text-[12.5px] font-semibold",
                    r.status === "matured"
                      ? "bg-[#fdf0dc] text-[#7a4205]"
                      : "bg-[#d5f1dc] text-[#1b6e31]",
                  )}
                >
                  {r.status === "matured" ? "Matured" : "Active"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

function Stress({ address }: { address: string }) {
  const { book } = useBook(address);
  const rate = rateOf(DEFAULT_INPUTS);
  if (!book || rate === null) return <Skeleton className="h-[160px] w-full" />;
  const base = at(book, rate);
  const total = exposures(book).reduce((s, x) => s + x.v, 0);
  const score =
    total > 0 ? Math.min(100, Math.round((100 * base.loss) / total)) : null;
  const rows = [
    { name: "Your assumptions", shock: 0 },
    ...SCENARIOS.map((s) => ({ name: s.name, shock: s.shock })),
  ];
  return (
    <>
      <dl className="report-tiles grid gap-[10px] sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Portfolio risk" value={`${whole(base.loss)} ${TICKER}`} />
        <Tile
          label="Risk score"
          value={score === null ? "—" : `${score} / 100 · ${level(score)[0]}`}
        />
        <Tile
          label="Health factor"
          value={base.health === null ? "—" : base.health.toFixed(2)}
        />
        <Tile label="Shortfall risk" value={pct(base.shortfall)} />
      </dl>
      <TableBox label="Stress test results table">
        <table className="figures mt-[12px] w-full min-w-[560px] text-[13.5px] text-[color:var(--tc-1e0a10)]">
          <thead>
            <tr className="text-[color:var(--tc-2a1218)]">
              <th scope="col" className={TH}>
                Scenario
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                ADA price change
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Health factor
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Shortfall risk
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Loss if all default ({TICKER})
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Impact ({TICKER})
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--tc-eee3e8)] border-t border-[color:var(--tc-eee3e8)]">
            {rows.map((s) => {
              const r = at(book, rate * (1 + s.shock / 100));
              const impact = base.loss - r.loss;
              return (
                <tr key={s.name} data-report-scenario={s.shock}>
                  <th scope="row" className={cn(TD, "text-left font-medium")}>
                    {s.name}
                  </th>
                  <td className={cn(TD, "text-right")}>
                    {s.shock > 0 ? "+" : ""}
                    {s.shock}%
                  </td>
                  <td className={cn(TD, "text-right")}>
                    {r.health === null ? "—" : r.health.toFixed(2)}
                  </td>
                  <td className={cn(TD, "text-right")}>{pct(r.shortfall)}</td>
                  <td className={cn(TD, "text-right")}>{whole(r.loss)}</td>
                  <td className={cn(TD, "text-right")}>
                    {impact === 0
                      ? "0"
                      : `${impact < 0 ? "−" : "+"}${whole(Math.abs(impact))}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableBox>
      {book.other > 0 ? (
        <p className="mt-2 text-[12.5px] text-[color:var(--tc-3a2a31)]">
          {book.other} CIP-113{" "}
          {book.other === 1 ? "agreement is" : "agreements are"} outside the
          stress test, which covers {TICKER} agreements only.
        </p>
      ) : null}
    </>
  );
}

function Recovery({
  loans,
}: {
  loans: { role: ReportRole; loan: LoanView }[];
}) {
  if (loans.length === 0)
    return (
      <p className="text-sm text-[color:var(--tc-3a2a31)]">
        No active {TICKER} agreements to model.
      </p>
    );
  return (
    <TableBox label="Recovery at default table">
      <table className="figures w-full min-w-[640px] text-[13.5px] text-[color:var(--tc-1e0a10)]">
        <thead>
          <tr className="text-[color:var(--tc-2a1218)]">
            <th scope="col" className={TH}>
              Agreement
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Debt value
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Recovery unprotected
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Recovery protected
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Coverage protected
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Shortfall protected
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[color:var(--tc-eee3e8)] border-t border-[color:var(--tc-eee3e8)]">
          {loans.map(({ role, loan }) => {
            const r = labFor(loan)?.point ?? null;
            return (
              <tr key={loan.loanId} data-report-recovery={loan.loanId}>
                <th scope="row" className={cn(TD, "text-left font-medium")}>
                  {short(loan.loanId)}
                  <span className="ml-[6px] text-[12px] font-normal text-[color:var(--tc-3a2a31)]">
                    {ROLE_LABEL[role]}
                  </span>
                </th>
                <td className={cn(TD, "text-right")}>
                  {shown(r?.debtValue ?? null, 2)}
                </td>
                <td className={cn(TD, "text-right")}>
                  {shown(r?.unprotected.recovered ?? null, 2)}
                </td>
                <td className={cn(TD, "text-right")}>
                  {shown(r?.protected.recovered ?? null, 2)}
                </td>
                <td className={cn(TD, "text-right")}>
                  {asPercent(r?.protected.coverage ?? null)}
                </td>
                <td className={cn(TD, "text-right")}>
                  {shown(r?.protected.shortfall ?? null, 2)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableBox>
  );
}

function Tile({
  label,
  value,
  sub,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="report-tile dash-tile rounded-[14px] px-[14px] py-[10px]">
      <dt className="text-[12.5px] text-[color:var(--tc-3a2a31)]">{label}</dt>
      <dd className="figures text-[19px] leading-[25px] font-bold text-[color:var(--tc-1e0a10)]">
        {value}
        {sub ? (
          <span className="block text-[12px] leading-[16px] font-normal text-[color:var(--tc-3a2a31)]">
            {sub}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

export default function ReportPage() {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const positions = useLoanPositions(address);
  const now = useChainNow();
  const network = useNetworkInfo().data?.network;
  const nowMs = now.data !== undefined ? Number(now.data) : null;
  const p = positions.data;
  const rows = p ? positionRows(p, nowMs, NATIVE_LANE.principalUnit) : [];
  const summary = reportSummary(rows, nowMs, WINDOW_DAYS);
  const next = summary.upcoming[0];
  const rate = rateOf(DEFAULT_INPUTS);
  // One line per agreement for the model, in the wallet's first role there.
  const modelled = new Map<string, { role: ReportRole; loan: LoanView }>();
  for (const [role, loans] of [
    ["lender", p?.lending ?? []],
    ["protector", p?.protecting ?? []],
    ["borrower", p?.borrowing ?? []],
  ] as const)
    for (const loan of loans)
      if (
        loan.status === "active" &&
        loan.principalAsset === NATIVE_LANE.principalUnit &&
        !modelled.has(loan.loanId)
      )
        modelled.set(loan.loanId, { role, loan });

  return (
    <div className="flex flex-col pt-[16px] pb-[24px]">
      <div className="report-toolbar flex flex-wrap items-start justify-between gap-3">
        <Link
          to="/app/portfolio"
          className="inline-flex min-h-11 items-center gap-2 rounded-[12px] px-2 text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-[17px]" />
          Back to Portfolio
        </Link>
        <div className="flex flex-wrap items-start gap-3">
          <AccountingExport />
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!p}
            className="dash-accent inline-flex min-h-11 items-center gap-2 rounded-[12px] px-4 text-[14px] font-semibold text-white disabled:opacity-50"
          >
            <Printer aria-hidden="true" className="size-[17px]" />
            Print or save as PDF
          </button>
        </div>
      </div>

      <article
        aria-labelledby="report-title"
        className="treasury-report mt-[14px] flex flex-col gap-[16px]"
      >
        <header className="report-head dash-glass relative flex flex-wrap items-center justify-between gap-4 rounded-[18px] px-[20px] py-[16px]">
          <div className="flex items-center gap-[12px]">
            <BrandMark className="h-[46px] w-[50px]" />
            <div>
              <p className="text-[14px] font-semibold tracking-[0.02em] text-[color:var(--tc-a3112e)]">
                CushionLend Shield
              </p>
              <h1
                id="report-title"
                className="text-[28px] leading-[34px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0a10)]"
              >
                Treasury Desk report
              </h1>
            </div>
          </div>
          <dl className="figures grid grid-cols-[auto_auto] gap-x-[14px] gap-y-[2px] text-[13.5px] text-[color:var(--tc-2a0d14)]">
            <dt className="text-[color:var(--tc-3a2a31)]">Wallet</dt>
            <dd data-testid="report-wallet" title={address ?? undefined}>
              {address ? short(address) : "Not connected"}
            </dd>
            <dt className="text-[color:var(--tc-3a2a31)]">Network</dt>
            <dd className="capitalize">{network ?? "—"}</dd>
            <dt className="text-[color:var(--tc-3a2a31)]">Generated at</dt>
            <dd data-testid="report-generated">
              {nowMs === null ? "Reading ledger time…" : utc(nowMs)}
            </dd>
          </dl>
        </header>

        {!address ? (
          <p className="dash-glass flex flex-wrap items-center gap-2 rounded-[18px] px-[20px] py-[16px] text-sm text-[color:var(--tc-2a0d14)]">
            <Wallet
              aria-hidden="true"
              className="size-4 text-[color:var(--tc-b3123a)]"
            />
            <button
              type="button"
              onClick={openWalletPanel}
              className="font-semibold text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
            >
              Connect a wallet
            </button>
            to build its report.
          </p>
        ) : positions.isError ? (
          <RetryPanel
            title="Positions could not be loaded"
            message={positions.error.message}
            onRetry={() => void positions.refetch()}
          />
        ) : !p ? (
          <Skeleton className="h-[320px] w-full" />
        ) : (
          <>
            <Section
              id="report-summary"
              title="Summary"
              note={`Active agreements, read from the chain index. Totals in ${TICKER}.`}
            >
              <dl className="report-tiles grid gap-[10px] sm:grid-cols-2 lg:grid-cols-5">
                <Tile
                  label="Lent (owed to you)"
                  value={`${tokens(summary.lent)} ${TICKER}`}
                />
                <Tile
                  label="Borrowed (you owe)"
                  value={`${tokens(summary.borrowed)} ${TICKER}`}
                />
                <Tile
                  label="Protected (your reserves)"
                  value={`${tokens(summary.protected)} ${TICKER}`}
                />
                <Tile
                  label="Active positions"
                  value={summary.active.toLocaleString("en-US")}
                  sub={
                    summary.matured > 0
                      ? `${summary.matured} past maturity`
                      : undefined
                  }
                />
                <Tile
                  label={`Maturing in ${WINDOW_DAYS} days`}
                  value={summary.upcoming.length.toLocaleString("en-US")}
                  sub={next ? `Next ${utc(next.maturityMs)}` : undefined}
                />
              </dl>
            </Section>

            <Section
              id="report-positions"
              title="Positions"
              note="Principal and interest are the original terms; collateral and protection are what remains locked now."
            >
              <Positions rows={rows} />
            </Section>

            <Section
              id="report-stress"
              title="Stress test"
              note={
                rate === null
                  ? "The Risk Lab's assumptions are invalid."
                  : `The Risk Lab's stress test of your ${TICKER} positions at its default assumptions (ADA ${DEFAULT_INPUTS.adaPrice}, ${TICKER} ${DEFAULT_INPUTS.tokenPrice}, haircut ${DEFAULT_INPUTS.haircut}%: 1 ADA = ${rate.toFixed(2)} ${TICKER}), if ADA then falls and every borrower defaults. A scenario, not a forecast.`
              }
            >
              <Stress address={address} />
            </Section>

            <Section
              id="report-recovery"
              title="Recovery at default"
              note="What the lender would recover on default of each agreement, from the Risk Lab's model at the same assumptions, in the quote currency."
            >
              <Recovery loans={[...modelled.values()]} />
            </Section>
          </>
        )}

        <footer className="report-foot rounded-[14px] px-[6px] text-[12.5px] leading-[18px] text-[color:var(--tc-3a2a31)]">
          Preprod testnet; figures read from confirmed chain events; not
          financial advice.
        </footer>
      </article>
    </div>
  );
}
