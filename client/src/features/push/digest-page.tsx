import {
  CalendarClock,
  CircleCheck,
  Gavel,
  Info,
  type LucideIcon,
  ReceiptText,
  Umbrella,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Skeleton } from "../../components/ui/primitives";
import { Panel, Title } from "../dashboard/parts";
import { useChainNow } from "../loans/model";
import { useWallet } from "../wallet/wallet-context";
import { useDigest } from "./push-api";
import {
  type Digest,
  digestCounts,
  dueIn,
  ROLE_LABEL,
  shortId,
  units,
} from "./push-model";

/*
 * The weekly digest (features/push): what the weekly notification links
 * to. Loans due in the next 7 days, repayments and claims in the last 7
 * days and open protection opportunities, for the connected wallet or the
 * address in the link, from the index as it stands now.
 */

const ADDRESS = /^addr_test1[0-9a-z]{20,190}$/;
const when = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function Count({
  icon: Icon,
  label,
  value,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  value: number | null;
  testId: string;
}) {
  return (
    <section
      aria-label={label}
      className="dash-glass flex min-w-0 items-start gap-[14px] rounded-[18px] px-[20px] pt-[14px] pb-[12px]"
    >
      <Icon
        aria-hidden="true"
        strokeWidth={1.7}
        className="mt-[2px] size-[28px] shrink-0 text-[color:var(--tc-b3123a)]"
      />
      <div className="min-w-0">
        <h2 className="text-[15px] leading-[21px] font-medium text-[color:var(--tc-2a1218)]">
          {label}
        </h2>
        {value === null ? (
          <Skeleton className="mt-[6px] h-[30px] w-14" />
        ) : (
          <p
            data-testid={testId}
            className="figures mt-[2px] text-[30px] leading-[36px] font-bold text-[color:var(--tc-1e0a10)]"
          >
            {value.toLocaleString("en-US")}
          </p>
        )}
      </div>
    </section>
  );
}

function Empty({ children }: { children: string }) {
  return (
    <p className="py-[14px] text-[14.5px] text-[color:var(--tc-3a2a31)]">
      {children}
    </p>
  );
}

const rowClass =
  "dash-tile flex flex-wrap items-center gap-x-[14px] gap-y-[2px] rounded-[12px] px-[14px] py-[9px] text-[14.5px] text-[color:var(--tc-1e0a10)]";
const loanLink =
  "figures font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2 hover:text-[color:var(--tc-7a0c22)]";

function Lists({ d, now }: { d: Digest; now: number }) {
  return (
    <div className="grid gap-[20px] xl:grid-cols-3">
      <Panel aria-labelledby="digest-due" data-testid="digest-due">
        <Title id="digest-due">
          <CalendarClock
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[21px] text-[color:var(--tc-b3123a)]"
          />
          Due in the next 7 days
        </Title>
        {d.dueSoon.length === 0 ? (
          <Empty>No loan of yours matures in the next 7 days.</Empty>
        ) : (
          <ul className="mt-[10px] flex flex-col gap-[6px]">
            {d.dueSoon.map((l) => (
              <li key={l.loanId} className={rowClass}>
                <Link to={`/app/loans/${l.loanId}`} className={loanLink}>
                  {shortId(l.loanId)}
                </Link>
                <span>{ROLE_LABEL[l.role]}</span>
                <span className="figures">
                  {units(l.remainingDebt)} {l.asset} owed
                </span>
                <span className="w-full text-[13.5px] text-[color:var(--tc-3a2a31)]">
                  Matures {dueIn(Number(l.maturityMs), now)},{" "}
                  {when(Number(l.maturityMs))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel aria-labelledby="digest-repaid" data-testid="digest-repayments">
        <Title id="digest-repaid">
          <ReceiptText
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[21px] text-[color:var(--tc-b3123a)]"
          />
          Repayments, last 7 days
        </Title>
        {d.repayments.length === 0 ? (
          <Empty>No repayment on your loans in the last 7 days.</Empty>
        ) : (
          <ul className="mt-[10px] flex flex-col gap-[6px]">
            {d.repayments.map((r) => (
              <li key={`${r.txHash}:${r.loanId}`} className={rowClass}>
                <Link to={`/app/loans/${r.loanId}`} className={loanLink}>
                  {shortId(r.loanId)}
                </Link>
                <span>{ROLE_LABEL[r.role]}</span>
                <span>
                  {r.kind === "full" ? "Repaid in full" : "Partly repaid"}
                  {r.amount ? `, ${units(r.amount)} ${r.asset}` : ""}
                </span>
                <span className="w-full text-[13.5px] text-[color:var(--tc-3a2a31)]">
                  {when(r.atMs)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel aria-labelledby="digest-claims" data-testid="digest-claims">
        <Title id="digest-claims">
          <Gavel
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[21px] text-[color:var(--tc-b3123a)]"
          />
          Claims, last 7 days
        </Title>
        {d.claims.length === 0 ? (
          <Empty>
            No collateral was claimed on your loans in the last 7 days.
          </Empty>
        ) : (
          <ul className="mt-[10px] flex flex-col gap-[6px]">
            {d.claims.map((c) => (
              <li key={`${c.txHash}:${c.loanId}`} className={rowClass}>
                <Link to={`/app/loans/${c.loanId}`} className={loanLink}>
                  {shortId(c.loanId)}
                </Link>
                <span>{ROLE_LABEL[c.role]}</span>
                <span>Claimed after maturity</span>
                <span className="w-full text-[13.5px] text-[color:var(--tc-3a2a31)]">
                  {when(c.atMs)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export default function DigestPage() {
  const [params] = useSearchParams();
  const { state: wallet } = useWallet();
  const linked = params.get("address");
  const connected =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const address = linked && ADDRESS.test(linked) ? linked : connected;
  const digest = useDigest(address);
  const chainNow = useChainNow();
  const now = chainNow.data ? Number(chainNow.data) : Date.now();
  const d = digest.data;
  const counts = d ? digestCounts(d) : null;

  return (
    <div className="flex min-w-0 flex-col gap-[20px]">
      <header className="pt-[16px]">
        <h1 className="flex items-center gap-[12px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
          Weekly digest
          <CalendarClock
            aria-hidden="true"
            strokeWidth={2}
            className="size-[28px] text-[color:var(--tc-c4142f)]"
          />
        </h1>
        <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
          {d ? (
            <>
              <span data-testid="digest-week" className="font-semibold">
                {d.week}
              </span>
              : your loans and protection for the 7 days around now, from
              confirmed chain data.
            </>
          ) : (
            "Your loans and protection for the 7 days around now, from confirmed chain data."
          )}
        </p>
        {address && linked && address !== connected ? (
          <p className="figures mt-[4px] text-[13.5px] break-all text-[color:var(--tc-3a2a31)]">
            For {address}
          </p>
        ) : null}
      </header>

      {!address ? (
        <Panel aria-labelledby="digest-connect">
          <Title id="digest-connect">Connect a wallet</Title>
          <p className="mt-[6px] text-[15px] text-[color:var(--tc-2a1218)]">
            Connect a wallet with the button at the top to see its digest, or
            open the link in the weekly notification.
          </p>
        </Panel>
      ) : digest.isError ? (
        <p
          role="alert"
          className="dash-tile rounded-[14px] px-[16px] py-[12px] text-[15px] text-[color:var(--tc-c4142f)]"
        >
          The digest is unavailable right now. Try again shortly.
        </p>
      ) : (
        <>
          <div className="grid gap-[16px] sm:grid-cols-2 xl:grid-cols-4">
            <Count
              icon={CalendarClock}
              label="Due in 7 days"
              value={counts?.due ?? null}
              testId="digest-count-due"
            />
            <Count
              icon={ReceiptText}
              label="Repayments"
              value={counts?.repayments ?? null}
              testId="digest-count-repayments"
            />
            <Count
              icon={Gavel}
              label="Claims"
              value={counts?.claims ?? null}
              testId="digest-count-claims"
            />
            <Count
              icon={Umbrella}
              label="Protection opportunities"
              value={counts?.opportunities ?? null}
              testId="digest-count-opportunities"
            />
          </div>
          {d ? (
            <>
              <Lists d={d} now={now} />
              <Panel
                aria-labelledby="digest-protect"
                className="flex flex-wrap items-center gap-[12px]"
              >
                <Title id="digest-protect">
                  <Umbrella
                    aria-hidden="true"
                    strokeWidth={1.8}
                    className="size-[21px] text-[color:var(--tc-b3123a)]"
                  />
                  Open protection opportunities
                </Title>
                <p className="text-[15px] text-[color:var(--tc-2a1218)]">
                  {d.openProtectionOpportunities.toLocaleString("en-US")} open{" "}
                  {d.openProtectionOpportunities === 1
                    ? "offer takes"
                    : "offers take"}{" "}
                  protection now.
                </p>
                <Link
                  to="/app/protection"
                  className="dash-accent relative inline-flex h-[40px] items-center gap-[8px] rounded-[12px] px-[16px] text-[15px] font-semibold text-white"
                >
                  <CircleCheck aria-hidden="true" className="size-[17px]" />
                  Open the protection market
                </Link>
              </Panel>
              <section
                aria-labelledby="digest-limits"
                className="flex flex-col gap-[6px] pb-[10px]"
              >
                <h2
                  id="digest-limits"
                  className="flex items-center gap-[8px] text-[16px] font-bold text-[color:var(--tc-2a0d14)]"
                >
                  <Info
                    aria-hidden="true"
                    className="size-[18px] text-[color:var(--tc-b3123a)]"
                  />
                  What this shows
                </h2>
                <ul className="list-disc pl-[22px] text-[14px] text-[color:var(--tc-3a2a31)]">
                  {d.limitations.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                <p className="text-[14px] text-[color:var(--tc-3a2a31)]">
                  Turn the weekly digest on or off on the{" "}
                  <Link
                    to="/app/notifications"
                    className="font-semibold text-[color:var(--tc-a3112e)] underline"
                  >
                    Notifications
                  </Link>{" "}
                  page.
                </p>
              </section>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
