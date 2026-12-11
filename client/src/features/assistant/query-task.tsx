import { useEffect } from "react";
import { TICKER, tokens } from "../dashboard/parts";
import { useChainNow, useLoanPositions } from "../loans/model";
import { duration, useOffers, useProtections } from "../market/model";
import { ratePercent } from "./agent";
import {
  checkQuery,
  conditions,
  type LoanRole,
  matchLoans,
  matchOffers,
  offerParams,
  type QueryFilter,
} from "./query";
import {
  ConnectFirst,
  GoLink,
  Shell,
  type TaskRecord,
  useAddress,
} from "./tasks";

const n = (x: number | bigint) => x.toLocaleString("en-US");
const tusdm = (x: string | bigint) => `${tokens(BigInt(x))} ${TICKER}`;
const adaOf = (lovelace: string) =>
  `${(Number(BigInt(lovelace)) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} ADA`;
const SHOWN = 5;

function Conditions({ items }: { items: string[] }) {
  return (
    <ul className="mb-[6px] flex flex-wrap gap-[5px]" aria-label="Conditions">
      {items.map((c) => (
        <li
          key={c}
          className="rounded-full bg-[color:var(--tc-fde8ec)] px-[8px] py-[1px] text-[12px] font-semibold text-[color:var(--tc-a3112e)]"
        >
          {c}
        </li>
      ))}
    </ul>
  );
}

function Footer({
  matched,
  total,
  to,
  label,
}: {
  matched: number;
  total: number;
  to: string;
  label: string;
}) {
  return (
    <>
      <p className="mt-[6px] text-[11.5px] text-[color:var(--tc-5a464e)]">
        {n(matched)} of {n(total)} read from the chain index match. Filtered in
        this browser; the AI never sees the rows.
      </p>
      <p className="mt-[4px]">
        <GoLink to={to}>{label}</GoLink>
      </p>
    </>
  );
}

/** Protector commitments already open for one offer, from the read API. */
function Commitments({ offerRef }: { offerRef: string }) {
  const p = useProtections(offerRef);
  const open = (p.data?.items ?? []).filter((x) => x.status === "open");
  if (!p.data) return null;
  return (
    <span>
      {" "}
      · {n(open.length)} commitment{open.length === 1 ? "" : "s"} open
    </span>
  );
}

function OffersQuery({
  task,
  subject,
  filter,
}: {
  task: TaskRecord;
  subject: "offers" | "protection-offers";
  filter: QueryFilter;
}) {
  const chainNow = useChainNow().data;
  const clock = chainNow != null ? Number(chainNow) : Date.now();
  const offers = useOffers(offerParams(filter));
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = offers;
  const pages = offers.data?.pages.length ?? 0;
  // Read up to five pages so the filter covers the open market.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && pages > 0 && pages < 5)
      void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, pages, fetchNextPage]);
  const all = offers.data?.pages.flatMap((p) => p.items) ?? [];
  const loading = offers.isPending || (hasNextPage && pages < 5);
  const rows = matchOffers(all, subject, filter, clock);
  const protection = subject === "protection-offers";
  return (
    <Shell
      task={task}
      state={offers.isError ? "failed" : loading ? "running" : "done"}
    >
      <Conditions items={conditions(subject, filter)} />
      {!loading && offers.data ? (
        <>
          {rows.length === 0 ? (
            <p>No open offer meets these conditions right now.</p>
          ) : (
            <ol className="flex flex-col gap-[6px]" data-testid="agent-query">
              {rows.slice(0, SHOWN).map((o) => (
                <li
                  key={o.ref}
                  data-ref={o.ref}
                  className="rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[7px]"
                >
                  {protection ? (
                    <>
                      <p className="flex flex-wrap items-baseline gap-x-[6px]">
                        <span className="font-semibold">
                          Premium up to {tusdm(o.maxPremium)}
                        </span>
                        <span className="text-[color:var(--tc-5a464e)]">
                          ({ratePercent(o.maxPremium, o.maxProtection)} of up to{" "}
                          {tusdm(o.maxProtection)} reserve)
                        </span>
                      </p>
                      <p className="mt-[2px] text-[12px] text-[color:var(--tc-5a464e)]">
                        Loan of {tusdm(o.principal)} · {duration(o.durationMs)}
                        <Commitments offerRef={o.ref} />
                      </p>
                      <p className="mt-[3px]">
                        <GoLink
                          to={`/app/protection?offer=${encodeURIComponent(o.ref)}`}
                        >
                          Review &amp; protect
                        </GoLink>
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="flex flex-wrap items-baseline gap-x-[6px]">
                        <span className="font-semibold">
                          {tusdm(o.principal)}
                        </span>
                        <span className="text-[color:var(--tc-5a464e)]">
                          + {tusdm(o.interest)} interest (
                          {ratePercent(o.interest, o.principal)})
                        </span>
                      </p>
                      <p className="mt-[2px] text-[12px] text-[color:var(--tc-5a464e)]">
                        {adaOf(o.collateralLovelace)} collateral ·{" "}
                        {duration(o.durationMs)} · up to{" "}
                        {tusdm(o.maxProtection)} protection
                      </p>
                      <p className="mt-[3px]">
                        <GoLink to={`/app/borrow/${encodeURIComponent(o.ref)}`}>
                          Review &amp; borrow
                        </GoLink>
                      </p>
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}
          <Footer
            matched={rows.length}
            total={all.length}
            to={protection ? "/app/protection" : "/app/market"}
            label={protection ? "Open Protection" : "Open Borrow"}
          />
        </>
      ) : null}
    </Shell>
  );
}

const ROLE_TEXT: Record<LoanRole, string> = {
  borrowing: "You borrowed",
  lending: "You lent",
  protecting: "You protect",
};

function LoansQuery({
  task,
  filter,
}: {
  task: TaskRecord;
  filter: QueryFilter;
}) {
  const chainNow = useChainNow().data;
  const clock = chainNow != null ? Number(chainNow) : Date.now();
  const address = useAddress();
  const p = useLoanPositions(address);
  if (!address)
    return (
      <Shell task={task} state="needs-wallet">
        <Conditions items={conditions("my-loans", filter)} />
        <p className="mb-[6px]">
          Your loans are read for the connected wallet, in this browser only.
        </p>
        <ConnectFirst />
      </Shell>
    );
  const data = p.data;
  const all = data
    ? (["borrowing", "lending", "protecting"] as const).flatMap((role) =>
        data[role].map((loan) => ({ role, loan })),
      )
    : [];
  const active = all.filter((x) => x.loan.status === "active");
  const rows = matchLoans(all, filter, clock);
  const days = (ms: string) => Math.ceil((Number(ms) - clock) / 86_400_000);
  return (
    <Shell
      task={task}
      state={p.isError ? "failed" : p.data ? "done" : "running"}
    >
      <Conditions items={conditions("my-loans", filter)} />
      {p.data ? (
        <>
          {rows.length === 0 ? (
            <p>None of your active loans meets these conditions.</p>
          ) : (
            <ol className="flex flex-col gap-[6px]" data-testid="agent-query">
              {rows.slice(0, SHOWN).map(({ role, loan: l }) => (
                <li
                  key={`${role}-${l.loanId}`}
                  data-ref={l.loanId}
                  className="rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[7px]"
                >
                  <p className="font-semibold">
                    {ROLE_TEXT[role]} {tusdm(l.originalPrincipal)}
                    <span className="font-normal text-[color:var(--tc-5a464e)]">
                      {" "}
                      · {tusdm(l.remainingDebt)} still owed ·{" "}
                      {days(l.maturityMs) >= 0
                        ? `matures in ${n(days(l.maturityMs))} days`
                        : "past maturity"}
                    </span>
                  </p>
                  <p className="mt-[2px] text-[12px] text-[color:var(--tc-5a464e)]">
                    {tusdm(l.originalInterest)} interest (
                    {ratePercent(l.originalInterest, l.originalPrincipal)})
                  </p>
                  <p className="mt-[3px] flex gap-[12px]">
                    {role === "borrowing" ? (
                      <GoLink to={`/app/loans/${l.loanId}/repay`}>Repay</GoLink>
                    ) : null}
                    <GoLink to={`/app/loans/${l.loanId}`}>Details</GoLink>
                  </p>
                </li>
              ))}
            </ol>
          )}
          <Footer
            matched={rows.length}
            total={active.length}
            to="/app/portfolio"
            label="Open Portfolio"
          />
        </>
      ) : null}
    </Shell>
  );
}

/**
 * A data question as a task: the validated filter, the matching rows with
 * their real figures, and a link to the screen that holds them.
 */
export function QueryTask({ task }: { task: TaskRecord }) {
  const q = checkQuery(task.action);
  if (!q)
    return (
      <Shell task={task} state="failed">
        That filter is not one the app can run.
      </Shell>
    );
  if (q.subject === "my-loans")
    return <LoansQuery task={task} filter={q.filter} />;
  return <OffersQuery task={task} subject={q.subject} filter={q.filter} />;
}
