import { FileSearch, Hammer, PenLine, Radio } from "lucide-react";
import { GlassPanel, PanelHead } from "../../components/screen";
import { Term } from "../../components/term";
import { cn } from "../../lib/cn";
import type { FlowState } from "./flow";

const STEPS = [
  {
    icon: Hammer,
    title: "Build",
    body: "The server builds the transaction from the agreement's live output.",
    at: ["building"],
  },
  {
    icon: FileSearch,
    title: "Review",
    body: "Transaction X-Ray shows every input, output and rule it meets.",
    at: ["review"],
  },
  {
    icon: PenLine,
    title: "Sign",
    body: "Your wallet signs only what you approved; keys never leave it.",
    at: ["signing", "submitting"],
  },
  {
    icon: Radio,
    title: "Confirm",
    body: "The app follows the transaction until the chain confirms it.",
    at: ["pending", "confirmed"],
  },
] as const;

/** The reviewed-transaction flow, step by step, with the current one lit. */
export function ReviewSteps({ step }: { step?: FlowState["step"] }) {
  return (
    <GlassPanel aria-labelledby="steps-title">
      <PanelHead
        id="steps-title"
        icon={FileSearch}
        sub="Nothing is signed before you see what it does."
      >
        Before you sign
      </PanelHead>
      <ol className="mt-[12px] flex flex-col gap-[12px]">
        {STEPS.map((s, i) => {
          const current = step
            ? (s.at as readonly string[]).includes(step)
            : false;
          return (
            <li
              key={s.title}
              aria-current={current ? "step" : undefined}
              className="flex gap-[12px]"
            >
              <span
                className={cn(
                  "relative flex size-[38px] shrink-0 items-center justify-center rounded-full",
                  current
                    ? "dash-accent"
                    : "bg-[color:var(--tc-fde6ec)] text-[color:var(--tc-c4142f)]",
                )}
              >
                <s.icon aria-hidden className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <p className="text-[15.5px] font-bold text-[color:var(--tc-2a0d14)]">
                  {i + 1}. {s.title}
                </p>
                <p className="text-[14px] leading-[19px] text-[color:var(--tc-5a464e)]">
                  {s.body}
                  {s.title === "Review" ? <Term id="xray" /> : null}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </GlassPanel>
  );
}
