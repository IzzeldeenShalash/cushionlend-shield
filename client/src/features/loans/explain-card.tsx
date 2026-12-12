import { ChevronDown, Lightbulb, MessageCircle } from "lucide-react";
import { useId, useState } from "react";
import {
  accentAction,
  GlassPanel,
  PanelHead,
  quietAction,
} from "../../components/screen";
import { cn } from "../../lib/cn";
import { Collapse } from "../../lib/motion";
import { openAssistant } from "../assistant/open";
import { NATIVE_LANE } from "../market/model";
import { type ExplainRole, explainAgreement } from "./explain";
import type { LoanView } from "./model";

/**
 * "Explain my loan": the agreement in plain words, built in this browser
 * from its own on-chain fields with exact figures (explain.ts). No model
 * writes it, so it works with the local AI off. "Ask the assistant" only
 * opens the dock with a question about the rules filled in; the figures
 * here stay the agreement's own.
 */
export function ExplainLoan({
  loan,
  role,
  nowMs,
  me,
}: {
  loan: LoanView;
  role: ExplainRole;
  nowMs: bigint | null;
  me: string | null;
}) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const titleId = useId();
  const text = explainAgreement(loan, {
    role,
    nowMs,
    me,
    ticker: NATIVE_LANE.ticker,
  });
  return (
    <GlassPanel aria-labelledby={titleId} data-testid="loan-explain">
      <PanelHead
        id={titleId}
        icon={Lightbulb}
        sub="A plain-words summary from this agreement's own figures."
      >
        In plain words
      </PanelHead>
      <div className="mt-[12px] flex flex-wrap gap-[10px]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          className={cn(open ? quietAction : accentAction)}
          data-testid="explain-toggle"
        >
          {open ? "Hide the explanation" : "Explain my loan"}
          <ChevronDown
            aria-hidden="true"
            className={cn("size-[17px] transition", open && "rotate-180")}
          />
        </button>
      </div>
      <div id={bodyId} data-testid="explain-body">
        <Collapse open={open}>
          <div className="flex flex-col gap-[14px] pt-[14px] text-[color:var(--tc-2a0d14)]">
            <p
              className="rounded-[14px] bg-[color:var(--tc-f7eef2)] px-[14px] py-[10px] text-[15.5px] leading-[23px] font-semibold"
              data-testid="explain-headline"
            >
              {text.headline}
            </p>
            {text.sections.map((s) => (
              <section
                key={s.id}
                aria-labelledby={`${bodyId}-${s.id}`}
                data-section={s.id}
              >
                <h3
                  id={`${bodyId}-${s.id}`}
                  className="text-[14.5px] font-bold text-[color:var(--tc-1e0a10)]"
                >
                  {s.title}
                </h3>
                <ul className="mt-[5px] flex list-disc flex-col gap-[4px] pl-[20px] text-[14.5px] leading-[21px] marker:text-[color:var(--tc-c4142f)]">
                  {s.lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </section>
            ))}
            <p className="text-[12.5px] text-[color:var(--tc-5a464e)]">
              {text.note}
            </p>
            <div className="flex flex-wrap items-center gap-[10px]">
              <button
                type="button"
                className={quietAction}
                onClick={() =>
                  openAssistant(
                    `How do repayment, refinancing and the lender's claim work for agreement ${loan.loanId}?`,
                  )
                }
                data-testid="explain-ask"
              >
                <MessageCircle aria-hidden="true" className="size-[17px]" />
                Ask the Shield Assistant
              </button>
              <span className="text-[12.5px] text-[color:var(--tc-5a464e)]">
                Opens the assistant with a question filled in; you send it.
              </span>
            </div>
          </div>
        </Collapse>
      </div>
    </GlassPanel>
  );
}
