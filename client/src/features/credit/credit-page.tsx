import { NotebookText } from "lucide-react";
import { type HTMLAttributes, type ReactNode, useState } from "react";
import { Link, useParams } from "react-router";
import heroArt from "../../assets/dashboard/credit-hero.webp";
import { RetryPanel } from "../../components/status";
import { Term } from "../../components/term";
import { ScrollRegion, Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/preferences";
import { CoverageNote } from "../analytics/coverage";
import {
  explorerLink,
  OUTCOME_LABEL,
  type RoleHistory,
  slotDate,
  useCredit,
} from "../analytics/model";
import { Panel } from "../dashboard/parts";
import { AddressLabel } from "../labels/address-label";
import { short, useChainNow } from "../loans/model";
import { units } from "../market/model";
import { useWallet } from "../wallet/wallet-context";
import { PassportPanels, PassportStats, SECTIONS } from "./credit-view";
import { MilestoneCard } from "./milestone-card";
import { SharePassport } from "./share-passport";
import { RecordSummary } from "./summary-card";

/** The record's detailed cards, in the designed frame's glass. */
function Card({
  className,
  children,
  ...rest
}: { className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <Panel className={cn("px-[18px] pt-[14px] pb-[16px]", className)} {...rest}>
      {children}
    </Panel>
  );
}

const H2 =
  "scroll-mt-[20px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]";

const ROLES = [
  ["borrower", "As borrower"],
  ["lender", "As lender (current holder)"],
  ["protector", "As protector (current holder)"],
] as const;

function TxLink({ hash, network }: { hash: string | null; network?: string }) {
  if (!hash) return <span>—</span>;
  const external = explorerLink(network, "transaction", hash);
  return external ? (
    <a
      href={external}
      target="_blank"
      rel="noreferrer"
      className="underline"
      data-tx-link={hash}
    >
      {short(hash)}
    </a>
  ) : (
    <span>{short(hash)}</span>
  );
}

function Role({
  id,
  title,
  history,
  network,
}: {
  id: string;
  title: string;
  history: RoleHistory;
  network?: string;
}) {
  return (
    <Card aria-labelledby={`${id}-title`} data-role-history={id}>
      <h2 id={`${id}-title`} className={H2}>
        {title}
      </h2>
      <p className="figures text-sm" data-testid={`${id}-summary`}>
        {history.agreements} agreement(s): {history.active} active,{" "}
        {history.repaid} repaid, {history.defaulted} defaulted,{" "}
        {history.refinanced} refinanced
        {history.unclassified ? `, ${history.unclassified} unclassified` : ""}.
        {history.firstSlot
          ? ` Window ${slotDate(history.firstSlot)} to ${slotDate(history.lastSlot)} UTC.`
          : " No recorded activity."}
      </p>
      {history.loans.length ? (
        <ScrollRegion className="overflow-x-auto" label="Agreement history">
          <table className="figures mt-2 w-full text-sm">
            <thead>
              <tr className="text-left text-ink-muted">
                <th scope="col">Agreement</th>
                <th scope="col">Principal + interest</th>
                <th scope="col">Outcome</th>
                <th scope="col">Opened</th>
                <th scope="col">Closed</th>
              </tr>
            </thead>
            <tbody>
              {history.loans.map((l) => (
                <tr
                  key={l.loanId}
                  data-credit-loan={l.loanId}
                  data-outcome={l.outcome}
                >
                  <th scope="row">
                    <Link
                      to={`/app/explorer?q=${l.loanId}`}
                      className="underline"
                    >
                      {short(l.loanId)}
                    </Link>
                  </th>
                  <td>
                    {units(l.principal)} + {units(l.interest)}
                  </td>
                  <td>
                    {OUTCOME_LABEL[l.outcome]}
                    {l.partialRepayments
                      ? ` · ${l.partialRepayments} partial`
                      : ""}
                  </td>
                  <td>
                    <TxLink hash={l.createdTx} network={network} />
                  </td>
                  <td>
                    <TxLink hash={l.closedTx} network={network} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      ) : null}
    </Card>
  );
}

/** Public, chain-derived history of one payment credential; not a rating. */
export default function CreditPage() {
  const { address } = useParams();
  const credit = useCredit(address);
  const network = useNetworkInfo().data?.network;
  const now = useChainNow().data;
  const [active, setActive] = useState(SECTIONS[0]?.id);
  const jump = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({
      block: "start",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };
  const c = credit.data;
  const nowMs = now === undefined ? Date.now() : Number(now);
  const { state: wallet } = useWallet();
  // Milestones are the connected wallet's own, on its own passport.
  const own =
    wallet.status === "connected" &&
    address !== undefined &&
    address === wallet.snapshot.changeAddress;
  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[16px] 2xl:grid-cols-[1040fr_316fr]">
        <div className="min-w-0">
          <header className="pt-[14px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              Credit Passport
              <NotebookText
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[32px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[2px] text-[16px] text-[color:var(--tc-3a2a31)]">
              Your verifiable, on-chain record
              <Term id="credit-passport" /> across lending, borrowing and
              protection on this protocol.
            </p>
            {c?.paymentKeyHash ? (
              <div
                className="mt-[6px] flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-[14.5px] text-[color:var(--tc-3a2a31)]"
                data-testid="passport-holder"
              >
                <span>Record of the payment key</span>
                <AddressLabel
                  subject={c.paymentKeyHash}
                  who="passport holder"
                  className="justify-start"
                />
              </div>
            ) : null}
            {c ? (
              <div className="mt-[10px]">
                <SharePassport
                  c={c}
                  address={address ?? c.address}
                  network={network ?? "preprod"}
                />
              </div>
            ) : null}
          </header>
          {c ? <PassportStats c={c} nowMs={nowMs} /> : null}
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute -top-[12px] right-[18px] h-[272px] w-[310px] max-w-none object-contain"
          />
        </div>
      </div>

      {c && own ? (
        <div className="mt-[17px]">
          <MilestoneCard
            c={c}
            address={address ?? c.address}
            network={network ?? "preprod"}
          />
        </div>
      ) : null}

      {credit.isPending ? (
        <div role="status" className="mt-[16px] flex flex-col gap-3">
          <span className="sr-only">Loading the credit passport</span>
          <Skeleton className="h-32" />
          <Skeleton className="h-64" />
        </div>
      ) : credit.isError ? (
        <div className="mt-[16px]">
          <RetryPanel
            title="This history could not be loaded"
            message={credit.error.message}
            onRetry={() => void credit.refetch()}
          />
        </div>
      ) : c ? (
        <>
          <nav
            aria-label="Passport sections"
            className="mt-[17px] flex max-w-full flex-wrap gap-[10px] pb-[2px] 2xl:flex-nowrap 2xl:gap-[12px]"
          >
            {SECTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={active === t.id ? "true" : undefined}
                onClick={() => jump(t.id)}
                className={cn(
                  "relative flex h-[38px] shrink-0 items-center gap-[10px] rounded-[16px] px-[22px] text-[15px] font-medium whitespace-nowrap shadow-[0_3px_12px_color-mix(in_oklab,var(--tc-a0143c)_8%,transparent)]",
                  active === t.id
                    ? "dash-accent px-[36px] text-white"
                    : "dash-glass text-[color:var(--tc-1e0a10)] hover:bg-white/80",
                )}
              >
                {t.icon && active !== t.id ? (
                  <t.icon
                    aria-hidden="true"
                    strokeWidth={1.9}
                    className="size-[22px] text-[color:var(--tc-c4142f)]"
                  />
                ) : null}
                {t.label}
              </button>
            ))}
          </nav>
          <PassportPanels c={c} address={address ?? c.address} nowMs={nowMs} />
          {c.summary ? (
            <div className="mt-[17px]">
              <RecordSummary key={c.address} summary={c.summary} />
            </div>
          ) : null}
          <Card className="mt-[22px]">
            <p
              className="text-[14.5px] text-[color:var(--tc-2a1218)]"
              data-testid="credit-disclaimer"
            >
              A record of this payment key's agreements on this deployment, read
              from confirmed chain events. It is not an identity, a credit
              score, a rating or a prediction.
            </p>
            <p className="figures mt-[6px] text-[13px] break-all text-[color:var(--tc-4a3a41)]">
              {c.address || address}
            </p>
            <div className="mt-[8px]">
              <CoverageNote coverage={c.coverage} />
            </div>
          </Card>
          <div className="mt-[17px] flex flex-col gap-[17px]">
            {ROLES.map(([id, title]) => (
              <Role
                key={id}
                id={id}
                title={title}
                history={c[id]}
                network={network}
              />
            ))}
            <Card aria-labelledby="limits-title">
              <h2 id="limits-title" className={H2}>
                Limitations
              </h2>
              <ul
                className="mt-[6px] list-disc pl-5 text-[14.5px]"
                data-testid="limitations"
              >
                {c.limitations.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
