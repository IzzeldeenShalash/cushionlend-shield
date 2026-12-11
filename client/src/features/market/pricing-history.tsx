import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Skeleton } from "../../components/ui/primitives";
import { apiGet } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { chainKeys } from "../../query-keys";
import type { Coverage } from "../analytics/model";
import { Panel, Title } from "../dashboard/parts";

/*
 * Pricing history: what comparable indexed agreements actually used, by
 * outcome. Every figure comes from the server's computation over the index;
 * nothing here suggests a value or fills in the form.
 */

type Outcome = "repaid" | "defaulted" | "refinanced" | "open";
export type PriceRange = {
  outcome: Outcome;
  n: number;
  p25: string | null;
  median: string | null;
  p75: string | null;
};
export type PricingHistory = {
  unit: string;
  termDays: string;
  bucket: { id: string; label: string };
  minSample: number;
  agreements: number;
  interest: { groups: PriceRange[]; unclassified: number };
  premium: { groups: PriceRange[]; unclassified: number };
  truncated: boolean;
  coverage: Coverage;
  basis: string;
  note: string;
};

const DAY_MS = 86_400_000n;
const MAX_DAYS = 365n;

/** A term in days with up to six decimals, or null outside 0 to 365 days. */
export function termDaysOf(termMs: bigint | null): string | null {
  if (termMs === null || termMs <= 0n || termMs > MAX_DAYS * DAY_MS)
    return null;
  const micro = (termMs * 1_000_000n) / DAY_MS;
  if (micro === 0n) return null;
  const frac = (micro % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${micro / 1_000_000n}${frac ? `.${frac}` : ""}`;
}

/** The value after it has stopped changing for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function usePricingHistory(unit: string, termMs: bigint | null) {
  const scope = useChainScope();
  const termDays = useSettled(termDaysOf(termMs), 400);
  return useQuery({
    queryKey:
      scope && termDays
        ? [...chainKeys.all(scope), "pricing", unit, termDays]
        : ["chain", "pending"],
    enabled: Boolean(scope && termDays),
    queryFn: ({ signal }) =>
      apiGet<PricingHistory>(
        `/api/v1/analytics/pricing?unit=${encodeURIComponent(unit)}&termDays=${termDays}`,
        signal,
      ),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
    retry: false,
  });
}

const OUTCOME: Record<Outcome, string> = {
  repaid: "Repaid",
  defaulted: "Defaulted",
  refinanced: "Refinanced",
  open: "Still open",
};

function Ranges({
  kind,
  title,
  groups,
  minSample,
}: {
  kind: "interest" | "premium";
  title: string;
  groups: PriceRange[];
  minSample: number;
}) {
  return (
    <table
      className="figures mt-[8px] w-full text-left text-[13px] text-[color:var(--tc-1e0a10)]"
      data-pricing={kind}
    >
      <caption className="text-left text-[13.5px] font-semibold text-[color:var(--tc-2a1218)]">
        {title}
      </caption>
      <thead className="text-[12.5px] text-[color:var(--tc-3a2a31)]">
        <tr>
          <th scope="col" className="py-[3px] font-normal">
            Outcome
          </th>
          <th scope="col" className="py-[3px] text-right font-normal">
            Sample (n)
          </th>
          <th scope="col" className="py-[3px] text-right font-normal">
            Median
          </th>
          <th scope="col" className="py-[3px] text-right font-normal">
            25th–75th pct.
          </th>
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => (
          <tr
            key={g.outcome}
            data-outcome={g.outcome}
            data-n={g.n}
            className="border-t border-white/60"
          >
            <th scope="row" className="py-[4px] font-medium">
              {OUTCOME[g.outcome]}
            </th>
            <td className="py-[4px] text-right">{g.n}</td>
            {g.n >= minSample && g.median && g.p25 && g.p75 ? (
              <>
                <td className="py-[4px] text-right font-semibold">
                  {g.median}%
                </td>
                <td className="py-[4px] text-right whitespace-nowrap">
                  {g.p25}% – {g.p75}%
                </td>
              </>
            ) : (
              <td
                colSpan={2}
                className="py-[4px] text-right text-[color:var(--tc-3a2a31)]"
              >
                Not enough history
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Rates of past agreements with this asset and a similar term. Lenders see
 * interest; protectors also see premium. Shown as history only.
 */
export function PricingHistoryPanel({
  unit,
  termMs,
  kinds,
  embedded = false,
  className,
}: {
  unit: string;
  termMs: bigint | null;
  kinds: readonly ("interest" | "premium")[];
  /** Inside another panel: a section with a smaller heading. */
  embedded?: boolean;
  className?: string;
}) {
  const history = usePricingHistory(unit, termMs);
  const valid = termDaysOf(termMs) !== null;
  const h = history.data;
  const body: ReactNode = !valid ? (
    <p className="mt-[6px] text-[13px] text-[color:var(--tc-3a2a31)]">
      Enter a term to see the rates of comparable past agreements.
    </p>
  ) : history.isError ? (
    <div
      role="status"
      data-testid="pricing-error"
      className="mt-[6px] text-[13px]"
    >
      <p className="text-[color:var(--tc-9c0c28)]">
        Pricing history is unavailable: {history.error.message}
      </p>
      <button
        type="button"
        onClick={() => void history.refetch()}
        className="mt-[4px] rounded-[9px] px-[8px] py-[2px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/60"
      >
        Reload pricing history
      </button>
    </div>
  ) : !h ? (
    <div role="status" className="mt-[8px] flex flex-col gap-[6px]">
      <span className="sr-only">Loading pricing history</span>
      <Skeleton className="h-[18px]" />
      <Skeleton className="h-[72px]" />
    </div>
  ) : (
    <>
      <p
        className="mt-[2px] text-[12.5px] text-[color:var(--tc-3a2a31)]"
        data-testid="pricing-bucket"
        data-bucket={h.bucket.id}
      >
        {h.bucket.label} · {h.agreements} indexed{" "}
        {h.agreements === 1 ? "agreement" : "agreements"} in this asset and term
        range.
      </p>
      {kinds.map((k) => (
        <Ranges
          key={k}
          kind={k}
          title={
            k === "interest"
              ? "Interest rate over the term"
              : "Premium rate (premium paid ÷ reserve)"
          }
          groups={h[k].groups}
          minSample={h.minSample}
        />
      ))}
      <p className="mt-[8px] text-[12px] leading-[16px] text-[color:var(--tc-3a2a31)]">
        {h.basis} Groups with fewer than {h.minSample} agreements show no range.{" "}
        {h.note}
      </p>
      <p
        className="mt-[4px] text-[12px] text-[color:var(--tc-3a2a31)]"
        data-testid="pricing-coverage"
        data-complete={h.coverage.complete}
      >
        {h.coverage.label}
        {h.truncated ? " Only the most recent agreements were read." : ""}
      </p>
    </>
  );
  if (embedded)
    return (
      <section
        aria-labelledby="pricing-title"
        data-testid="pricing-history"
        className={cn("mt-[12px]", className)}
      >
        <h3
          id="pricing-title"
          className="flex items-center gap-[8px] text-[16px] font-semibold text-[color:var(--tc-2a0d14)]"
        >
          <History
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[19px] text-[color:var(--tc-c4142f)]"
          />
          Pricing history
        </h3>
        {body}
      </section>
    );
  return (
    <Panel
      aria-labelledby="pricing-title"
      data-testid="pricing-history"
      className={cn("px-[20px] pt-[14px] pb-[16px]", className)}
    >
      <Title id="pricing-title">
        <History
          aria-hidden="true"
          strokeWidth={1.8}
          className="size-[22px] text-[color:var(--tc-b3123a)]"
        />
        Pricing history
      </Title>
      {body}
    </Panel>
  );
}
