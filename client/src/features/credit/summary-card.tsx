import {
  type CreditSummary,
  creditSummaryText,
} from "@cushionlend/shared/math";
import { useMutation } from "@tanstack/react-query";
import { ScrollText } from "lucide-react";
import { useId, useState } from "react";
import { apiPost } from "../../lib/api";
import { cn } from "../../lib/cn";
import { Panel } from "../dashboard/parts";
import { PREF_KEY, reasonText } from "../risk/assistant/model";

/*
 * Record Summary: the passport's figures in a few plain sentences, built by
 * code from the indexed record. Wording them with the local model is an
 * explicit choice made again on every visit; only the aggregate counts and
 * amounts are sent, never the address, hashes or per-loan history.
 */

type Wording = {
  source: "model" | "rules";
  label: string;
  text: string;
  sentences: string[];
  fallbackReason: string | null;
  model: { name: string; digest: string } | null;
  elapsedMs: number;
  disclaimer: string;
};

/** Whether the user turned the local AI off everywhere in this browser. */
function aiTurnedOff(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) === "false";
  } catch {
    return false;
  }
}

const amount = (v: string) => BigInt(v).toLocaleString("en-US");

/** Exactly the aggregate fields, copied one by one: nothing else is sent. */
export function aggregates(s: CreditSummary): CreditSummary {
  return {
    borrowed: s.borrowed,
    repaid: s.repaid,
    defaulted: s.defaulted,
    refinanced: s.refinanced,
    open: s.open,
    unclassified: s.unclassified,
    partialRepayments: s.partialRepayments,
    loansWithPartials: s.loansWithPartials,
    principal: s.principal.map((p) => ({
      asset: p.asset,
      loans: p.loans,
      average: p.average,
      largest: p.largest,
    })),
    lent: s.lent,
    protected: s.protected,
    firstBlock: s.firstBlock,
    lastBlock: s.lastBlock,
  };
}

export function RecordSummary({ summary }: { summary: CreditSummary }) {
  const switchId = useId();
  // Off on every visit: never read from or written to storage.
  const [wordWithAi, setWordWithAi] = useState(false);
  const disabled = aiTurnedOff();
  const sentences = creditSummaryText(summary);
  const wording = useMutation({
    mutationFn: () =>
      apiPost<Wording>("/api/v1/assistant/explain/credit-summary", {
        summary: aggregates(summary),
        useModel: true,
      }),
  });
  const toggle = (on: boolean) => {
    setWordWithAi(on);
    if (on) wording.mutate();
    else wording.reset();
  };
  const w = wordWithAi ? wording.data : undefined;
  const fromModel = w?.source === "model";
  const text = fromModel ? w.text : sentences.join(" ");
  const label = w
    ? w.label
    : wordWithAi && wording.isError
      ? "Record summary (rule-based)"
      : "From the record (rule-based)";
  const figures: { label: string; value: string }[] = [
    { label: "Loans taken", value: String(summary.borrowed) },
    { label: "Repaid", value: String(summary.repaid) },
    { label: "Defaulted", value: String(summary.defaulted) },
    { label: "Partial repayments", value: String(summary.partialRepayments) },
    { label: "Refinanced", value: String(summary.refinanced) },
    ...summary.principal.flatMap((p) => [
      {
        label: `Average principal (${p.asset})`,
        value: amount(p.average),
      },
      {
        label: `Largest principal (${p.asset})`,
        value: amount(p.largest),
      },
    ]),
    {
      label: "First activity block",
      value: summary.firstBlock === null ? "—" : String(summary.firstBlock),
    },
    {
      label: "Latest activity block",
      value: summary.lastBlock === null ? "—" : String(summary.lastBlock),
    },
  ];
  return (
    <Panel
      id="credit-plain-summary"
      aria-labelledby="credit-plain-summary-title"
      data-testid="record-summary"
      className="px-[18px] pt-[14px] pb-[16px]"
    >
      <h2
        id="credit-plain-summary-title"
        className="flex items-center gap-[10px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
        <ScrollText
          aria-hidden="true"
          strokeWidth={1.9}
          className="size-[24px] shrink-0 text-[color:var(--tc-c4142f)]"
        />
        Record Summary
      </h2>
      <p className="text-[14px] leading-[20px] text-[color:var(--tc-2a1218)]">
        This key&apos;s indexed record in plain words. Every figure is read from
        the chain index, not from a model.
      </p>
      <dl
        className="figures mt-[10px] grid grid-cols-2 gap-[8px] sm:grid-cols-3 xl:grid-cols-5"
        data-testid="summary-figures"
      >
        {figures.map((f) => (
          <div
            key={f.label}
            data-figure={f.label}
            className="rounded-[12px] bg-white/55 px-[10px] py-[6px]"
          >
            <dt className="text-[12.5px] text-[color:var(--tc-3a2a31)]">
              {f.label}
            </dt>
            <dd className="text-[16px] font-semibold text-[color:var(--tc-1e0a10)]">
              {f.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-[12px] flex flex-wrap items-center gap-[8px]">
        <span
          data-testid="summary-source"
          data-source={fromModel ? "model" : "rules"}
          className={cn(
            "inline-flex h-[24px] items-center rounded-[9px] px-[10px] text-[13px] font-medium",
            fromModel
              ? "bg-[#dbe7fb] text-[#1d4a9e]"
              : "bg-[color:var(--tc-ece6e9)] text-[color:var(--tc-4a3a41)]",
          )}
        >
          {label}
        </span>
        {wordWithAi && wording.isPending ? (
          <span
            role="status"
            className="text-[13px] text-[color:var(--tc-3a2a31)]"
          >
            Asking the local model…
          </span>
        ) : null}
      </div>
      <p
        className="mt-[6px] text-[15px] leading-[22px] text-[color:var(--tc-1e0a10)]"
        data-testid="summary-text"
        aria-live="polite"
      >
        {text}
      </p>
      {wordWithAi && w?.fallbackReason ? (
        <p
          className="mt-[4px] text-[13px] text-[color:var(--tc-3a2a31)]"
          data-testid="summary-fallback"
        >
          The local model was not used: {reasonText(w.fallbackReason)}.
        </p>
      ) : null}
      {wordWithAi && wording.isError ? (
        <p
          className="mt-[4px] text-[13px] text-[color:var(--tc-3a2a31)]"
          data-testid="summary-fallback"
        >
          The local model could not be reached, so the summary above is the
          rule-based one.
        </p>
      ) : null}
      {fromModel ? (
        <p className="mt-[4px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
          AI wording can be wrong. Its numbers were checked against the figures
          above, which are authoritative. {w.disclaimer}
        </p>
      ) : null}
      <div className="mt-[12px] flex items-start gap-[10px] border-t border-white/60 pt-[10px]">
        <input
          id={switchId}
          type="checkbox"
          role="switch"
          aria-checked={wordWithAi}
          data-testid="summary-ai-toggle"
          checked={wordWithAi}
          disabled={disabled}
          aria-describedby={`${switchId}-hint`}
          onChange={(e) => toggle(e.target.checked)}
          className="mt-[3px] size-[16px] accent-[color:var(--tc-c4142f)]"
        />
        <div>
          <label
            htmlFor={switchId}
            className="text-[14px] font-medium text-[color:var(--tc-1e0a10)]"
          >
            Word this with the local AI
          </label>
          <p
            id={`${switchId}-hint`}
            className="text-[12.5px] leading-[17px] text-[color:var(--tc-3a2a31)]"
          >
            {disabled
              ? "The local AI is turned off in this browser's assistant settings."
              : "Off unless you turn it on, each visit. Only the counts and amounts above go to the model on this computer: never the address, transactions or loan list."}
          </p>
        </div>
      </div>
    </Panel>
  );
}
