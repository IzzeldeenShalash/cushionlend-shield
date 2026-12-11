import type { TxSummary } from "@cushionlend/shared/xray";
import { CircleAlert, CircleCheck, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/primitives";
import { apiPost } from "../../lib/api";
import { PREF_KEY } from "../risk/assistant/model";

type Reworded = {
  source: "model" | "rules";
  label: string;
  text: string;
  fallbackReason: string | null;
  disclaimer: string;
};

function modelAllowed(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) !== "false";
  } catch {
    return true;
  }
}

const REASONS: Record<string, string> = {
  disabled: "the local AI is turned off on this server",
  "user-disabled": "you turned the local AI off",
  unavailable: "the local AI is not running",
  "model-unavailable": "the pinned model is not installed",
  "digest-mismatch": "the installed model is not the pinned one",
  timeout: "the local AI took too long",
  busy: "the local AI is busy",
  "invalid-output": "the local AI's reply was not usable",
  "unverified-number":
    "the local AI's reply used a number that is not in the summary",
  "unsafe-output": "the local AI's reply broke the output rules",
};

/**
 * What the transaction does, in plain words, before the user signs. The text
 * comes from the expectation the X-Ray checks the final bytes against, so it
 * is only called verified when that check found nothing.
 */
export function PlainSummary({
  summary,
  verified,
}: {
  summary: TxSummary;
  verified: boolean;
}) {
  const [reworded, setReworded] = useState<Reworded | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  // A new summary (a rebuilt transaction) drops any earlier rewording.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on a new summary only
  useEffect(() => {
    setReworded(null);
    setFailed(false);
  }, [summary]);

  const reword = async () => {
    setPending(true);
    setFailed(false);
    try {
      setReworded(
        await apiPost<Reworded>("/api/v1/assistant/describe", {
          title: summary.title,
          lines: summary.lines,
          facts: summary.facts,
          useModel: modelAllowed(),
        }),
      );
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <section
      aria-label="What this transaction does"
      data-testid="plain-summary"
      data-verified={verified}
      className="mb-3 rounded-lg border border-line px-3 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">
          What this transaction does: {summary.title}
        </h3>
        {verified ? (
          <Badge tone="success">
            <CircleCheck aria-hidden className="mr-1 inline size-3.5" />
            Matches the exact transaction
          </Badge>
        ) : (
          <Badge tone="danger">
            <CircleAlert aria-hidden className="mr-1 inline size-3.5" />
            Does not match the transaction
          </Badge>
        )}
      </div>
      {verified ? null : (
        <p role="alert" className="mt-2 text-sm text-danger">
          The transaction built for you differs from what you asked for, so this
          summary describes your request, not the transaction. Do not sign it;
          cancel and build it again.
        </p>
      )}
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
        {summary.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {verified ? (
        <div className="mt-3">
          {reworded ? (
            <div
              data-testid="plain-summary-reworded"
              data-source={reworded.source}
              className="rounded-md bg-canvas px-3 py-2 text-sm"
            >
              <p className="text-xs font-medium text-ink-muted">
                {reworded.label}
                {reworded.source === "rules" && reworded.fallbackReason
                  ? `: shown because ${REASONS[reworded.fallbackReason] ?? "the local AI was not used"}`
                  : null}
              </p>
              <p className="mt-1">{reworded.text}</p>
              <p className="mt-1 text-xs text-ink-muted">
                {reworded.disclaimer}
              </p>
            </div>
          ) : (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => void reword()}
            >
              {pending ? (
                <Loader2 aria-hidden className="mr-1 size-4 animate-spin" />
              ) : null}
              Say it more simply
            </Button>
          )}
          {failed ? (
            <p role="status" className="mt-2 text-xs text-ink-muted">
              The simpler wording is not available right now; the summary above
              is complete.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
