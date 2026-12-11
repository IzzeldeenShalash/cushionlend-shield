import { CircleCheck, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { Panel } from "../dashboard/parts";
import { useLearnedCheck } from "./learned";

const GOOD = "bg-[#d5f2db] text-[#17702f]";
const WARN = "bg-[#fdebc9] text-[#8a5200]";

/** 1st, 2nd, 3rd, 4th, 11th, 21st... */
const ordinal = (n: number) => {
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ??
        "th");
  return `${n}${suffix}`;
};
const plural = (n: number, word: string) =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/**
 * The X-Ray's learned anomaly check, shown apart from the rule-based Risk
 * Score: an isolation forest's view of whether this transaction looks
 * typical among the indexed ones. Informational; it changes no score.
 */
export function LearnedCheckPanel({
  hash,
  empty,
}: {
  hash: string | null;
  empty: string | null;
}) {
  const q = useLearnedCheck(hash);
  const d = q.data;
  const message = (text: string) => (
    <p className="mt-[8px] text-[14px] text-[color:var(--tc-3a2a31)]">{text}</p>
  );
  let body: ReactNode;
  if (!hash) body = message(empty ?? "Enter a transaction hash to check it.");
  else if (q.isPending) body = message("Checking against indexed history…");
  else if (!d)
    body = message(
      "The learned check is not available right now. The rule-based score above is unaffected.",
    );
  else if (d.status === "insufficient-data")
    body = message(
      `Not enough data yet: the model needs at least ${plural(d.minimumTrainingSize, "indexed protocol transaction")} and the index holds ${d.trainingSize.toLocaleString("en-US")}. Preprod has limited history, so this check stays off until there is more.`,
    );
  else if (d.status === "not-indexed")
    body = message(
      "The index holds no protocol event for this transaction, so the model has nothing to score.",
    );
  else {
    const unusual = d.verdict === "unusual";
    body = (
      <div className="mt-[8px] grid gap-x-[22px] gap-y-[8px] text-[14px] text-[color:var(--tc-1e0a10)] md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-[6px]">
          <p className="flex items-center gap-[10px]">
            <span
              data-verdict={d.verdict ?? ""}
              className={cn(
                "inline-flex h-[24px] items-center justify-center rounded-[9px] px-[13px] text-[14px] leading-none font-medium whitespace-nowrap",
                unusual ? WARN : GOOD,
              )}
            >
              {unusual ? "Unusual" : "Typical"}
            </span>
            <span className="figures font-semibold">
              {ordinal(d.percentile ?? 0)} percentile
            </span>
          </p>
          <p>
            Scores higher than {d.percentile}% of the{" "}
            {plural(d.trainingSize, "indexed transaction")} it was trained on
            (anomaly score{" "}
            <span className="figures">{d.score?.toFixed(2)}</span>).
          </p>
        </div>
        <div>
          <p className="font-medium">What sets it apart</p>
          {d.contributions.length ? (
            <ul className="mt-[2px] flex flex-col gap-[2px]">
              {d.contributions.map((c) => (
                <li
                  key={c.feature}
                  data-feature={c.feature}
                  className="flex items-start gap-[8px]"
                >
                  <Info
                    aria-hidden="true"
                    strokeWidth={2}
                    className="mt-[1px] size-[17px] shrink-0 text-[#8a7a81]"
                  />
                  {c.detail}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-[2px] flex items-center gap-[8px]">
              <CircleCheck
                aria-hidden="true"
                strokeWidth={2}
                className="size-[17px] shrink-0 text-[#1f8a3c]"
              />
              No single feature stands out from the training set.
            </p>
          )}
        </div>
      </div>
    );
  }
  return (
    <Panel
      id="xray-learned"
      aria-labelledby="learned-title"
      data-testid="xray-learned"
      data-status={d?.status ?? (q.isError ? "unavailable" : "")}
      className="scroll-mt-[20px] px-[18px] pt-[13px] pb-[12px]"
    >
      <h2
        id="learned-title"
        className="text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
        Learned anomaly check (experimental)
      </h2>
      <p className="text-[14px] leading-[20px] text-[color:var(--tc-2a1218)]">
        A model trained on this deployment's indexed transactions. Informational
        only: the rule-based Risk Score and its reasons remain the primary
        explanation, and this check does not change them.
      </p>
      {body}
      {d?.status === "scored" ? (
        <p className="mt-[8px] text-[13px] text-[color:var(--tc-3a2a31)]">
          Preprod has limited history, so the model has seen few transactions;
          treat this as a hint, not a verdict.
        </p>
      ) : null}
    </Panel>
  );
}
