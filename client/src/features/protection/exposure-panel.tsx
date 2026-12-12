import { CalendarClock, TriangleAlert, Users } from "lucide-react";
import { useMemo } from "react";
import { Skeleton } from "../../components/ui/primitives";
import { cn } from "../../lib/cn";
import { isNative, Panel, TICKER, tokens } from "../dashboard/parts";
import { AddressLabel, AddressName } from "../labels/address-label";
import type { LoanView } from "../loans/model";
import { bpsText, CONCENTRATION_BPS, exposure } from "./exposure";

const amount = (n: bigint) => `${tokens(n)} ${TICKER}`;
const signed = (n: bigint) =>
  n < 0n ? `−${amount(-n)}` : n > 0n ? `+${amount(n)}` : amount(0n);
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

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

/** A share bar; the figure beside it carries the value for screen readers. */
function Bar({ bps, alert }: { bps: bigint; alert?: boolean }) {
  const pct = Number(bps) / 100;
  return (
    <span
      aria-hidden="true"
      className="relative block h-[8px] w-full overflow-hidden rounded-full bg-white/70"
    >
      <span
        className={cn(
          "absolute inset-y-0 left-0 rounded-full",
          alert
            ? "bg-[color:var(--tc-c4142f,#c4142f)]"
            : "bg-[color:var(--tc-e58aa0,#e58aa0)]",
        )}
        style={{ width: `${Math.max(pct, bps > 0n ? 1 : 0)}%` }}
      />
    </span>
  );
}

type Row = { loan: LoanView; remaining: bigint; premium: bigint };

/**
 * The connected protector's exposure: reserves at risk per borrower and
 * per maturity window, concentration warnings, premiums against what is
 * at risk, and the worst case if the largest borrower defaults. Read from
 * the same positions as the Active Protections list.
 */
export function ExposurePanel({
  rows,
  loading,
  now,
}: {
  rows: Row[];
  loading: boolean;
  now: number;
}) {
  const e = useMemo(
    () =>
      exposure(
        rows.map((r) => ({
          loanId: r.loan.loanId,
          borrower: r.loan.borrower,
          maturityMs: r.loan.maturityMs,
          native: isNative(r.loan.principalAsset),
          reserve: r.remaining,
          premium: r.premium,
        })),
        BigInt(Math.floor(now)),
      ),
    [rows, now],
  );
  const limit = bpsText(CONCENTRATION_BPS);

  return (
    <Panel
      aria-labelledby="exposure-title"
      data-testid="exposure"
      className="px-[20px] pt-[16px] pb-[18px]"
    >
      <h2
        id="exposure-title"
        className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]"
      >
        Your Exposure
      </h2>
      <p className="text-[14px] text-[color:var(--tc-2a1218)]">
        The reserves you would lose if borrowers default, from the loans you
        protect now. Premiums are already paid to you and stay yours.
      </p>
      {loading ? (
        <Skeleton className="mt-3 h-[160px]" />
      ) : e.loans === 0 ? (
        <p
          className="mt-3 text-[14px] text-[color:var(--tc-3a2a31)]"
          data-testid="exposure-empty"
        >
          Nothing is at risk: you protect no active {TICKER} loans.
          {e.otherAsset
            ? ` ${plural(e.otherAsset, "loan")} in another asset ${e.otherAsset === 1 ? "is" : "are"} not counted here.`
            : ""}
        </p>
      ) : (
        <>
          <dl className="mt-[12px] grid gap-[10px] sm:grid-cols-2 xl:grid-cols-4">
            <Figure
              label="Reserves at risk"
              value={amount(e.total)}
              sub={`${plural(e.loans, "loan")} · ${plural(e.borrowers.length, "borrower")}`}
              testId="exposure-total"
            />
            <Figure
              label="Premiums earned"
              value={amount(e.premiums)}
              sub={
                e.premiumBps === null
                  ? "Nothing at risk"
                  : `${bpsText(e.premiumBps)} of reserves at risk`
              }
              testId="exposure-premiums"
            />
            <Figure
              label="Largest borrower"
              value={e.worst ? bpsText(e.worst.shareBps) : "—"}
              sub="Share of reserves at risk"
              testId="exposure-largest"
            />
            <Figure
              label="If it defaults"
              value={e.worst ? `−${amount(e.worst.loss)}` : "—"}
              sub={
                e.worst
                  ? `Reserve lost; ${amount(e.worst.premiumsKept)} of premiums kept, net ${signed(e.worst.net)}`
                  : "Nothing at risk"
              }
              testId="exposure-worst"
              tone="loss"
            />
          </dl>

          {e.warnings.length > 0 ? (
            <ul
              aria-label="Exposure warnings"
              className="mt-[12px] flex flex-col gap-[8px]"
              data-testid="exposure-warnings"
            >
              {e.warnings.map((w) => (
                <li
                  key={w.kind === "concentration" ? w.borrower : "matured"}
                  data-warning={w.kind}
                  className="flex items-start gap-[10px] rounded-[12px] border border-[#f3c98b] bg-[#fff4e0] px-[12px] py-[8px] text-[14px] text-[#5a3203]"
                >
                  <TriangleAlert
                    aria-hidden="true"
                    className="mt-[2px] size-[18px] shrink-0 text-[#a85a00]"
                  />
                  <span>
                    <strong className="font-semibold">
                      {w.kind === "concentration"
                        ? "Concentration"
                        : "Past maturity"}
                      :
                    </strong>{" "}
                    {w.kind === "concentration" ? (
                      <>
                        one borrower, <AddressName subject={w.borrower} />,
                        holds {bpsText(w.shareBps)} of your reserves at risk (
                        {amount(w.reserve)}), above the {limit} guide.
                      </>
                    ) : (
                      <>
                        {plural(w.loans, "loan")} with {amount(w.reserve)} of
                        your reserve {w.loans === 1 ? "is" : "are"} past
                        maturity; the lender may claim the reserve now.
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-[14px] grid gap-[16px] lg:grid-cols-2">
            <section aria-labelledby="exposure-borrowers-title">
              <h3
                id="exposure-borrowers-title"
                className="flex items-center gap-[8px] text-[16px] font-semibold text-[color:var(--tc-2a0d14)]"
              >
                <Users aria-hidden="true" className="size-[17px]" />
                By borrower
              </h3>
              <ul className="mt-[6px] flex flex-col gap-[8px]">
                {e.borrowers.map((b) => (
                  <li
                    key={b.borrower}
                    data-exposure-borrower={b.borrower}
                    data-share={bpsText(b.shareBps)}
                    data-concentrated={String(b.concentrated)}
                    className="dash-tile flex flex-col gap-[6px] rounded-[12px] px-[12px] py-[8px] text-[14px] text-[color:var(--tc-1e0a10)]"
                  >
                    <span className="flex flex-wrap items-center justify-between gap-[8px]">
                      <AddressLabel
                        subject={b.borrower}
                        who="borrower"
                        className="justify-start"
                      />
                      <span className="figures flex items-center gap-[6px] font-semibold">
                        {b.concentrated ? (
                          <TriangleAlert
                            aria-hidden="true"
                            className="size-[16px] text-[#a85a00]"
                          />
                        ) : null}
                        {bpsText(b.shareBps)}
                        {b.concentrated ? (
                          <span className="sr-only"> (concentrated)</span>
                        ) : null}
                      </span>
                    </span>
                    <Bar bps={b.shareBps} alert={b.concentrated} />
                    <span className="figures text-[13px] text-[color:var(--tc-3a2a31)]">
                      {plural(b.loans, "loan")} · {amount(b.reserve)} at risk ·{" "}
                      {amount(b.premium)} premiums
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="exposure-windows-title">
              <h3
                id="exposure-windows-title"
                className="flex items-center gap-[8px] text-[16px] font-semibold text-[color:var(--tc-2a0d14)]"
              >
                <CalendarClock aria-hidden="true" className="size-[17px]" />
                By maturity
              </h3>
              <ul className="mt-[6px] flex flex-col gap-[8px]">
                {e.windows.map((w) => (
                  <li
                    key={w.id}
                    data-window={w.id}
                    data-share={bpsText(w.shareBps)}
                    className="flex flex-col gap-[4px] text-[14px] text-[color:var(--tc-1e0a10)]"
                  >
                    <span className="flex items-center justify-between gap-[8px]">
                      <span>{w.label}</span>
                      <span className="figures font-semibold">
                        {amount(w.reserve)}{" "}
                        <span className="font-normal text-[color:var(--tc-3a2a31)]">
                          · {plural(w.loans, "loan")} · {bpsText(w.shareBps)}
                        </span>
                      </span>
                    </span>
                    <Bar bps={w.shareBps} alert={w.id === "matured"} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <p className="mt-[10px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
            Shares are exact and rounded down. A borrower above {limit} of what
            you have at risk is flagged. Different keys need not be different
            people.
            {e.otherAsset
              ? ` ${plural(e.otherAsset, "loan")} in another asset ${e.otherAsset === 1 ? "is" : "are"} not counted.`
              : ""}
          </p>
        </>
      )}
    </Panel>
  );
}
