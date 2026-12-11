import type { LabInput } from "@cushionlend/shared/math";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Badge, Card } from "../../../components/ui/primitives";
import { ApiFailure, apiGet, apiPost } from "../../../lib/api";
import {
  type AssistantAnswer,
  type AssistantStatus,
  EXAMPLES,
  factText,
  MAX_QUESTION,
  PREF_KEY,
  reasonText,
  scenarioBody,
} from "./model";

function readPref(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) !== "false";
  } catch {
    return true;
  }
}

/** Model status line: name, digest, licence, availability. */
function StatusLine({
  status,
  useModel,
}: {
  status: AssistantStatus | undefined;
  useModel: boolean;
}) {
  if (!status)
    return <p className="text-sm text-ink-muted">Checking the local model…</p>;
  if (!useModel)
    return (
      <p className="text-sm text-ink-muted" data-testid="assistant-status">
        Local model off. Answers come from the {status.ruleLabel}.
      </p>
    );
  if (!status.available)
    return (
      <p className="text-sm text-ink-muted" data-testid="assistant-status">
        Local model unavailable ({reasonText(status.reason)}). Answers come from
        the {status.ruleLabel}.
      </p>
    );
  const m = status.installed;
  return (
    <p className="text-sm text-ink-muted" data-testid="assistant-status">
      Local model {m?.name} ({m?.parameterSize}, {m?.quantization}) on this
      computer · digest {m?.digest.slice(0, 12)}…
      {status.pinnedDigest ? " (pinned)" : ""} · licence{" "}
      {status.license ?? "not reported"}
    </p>
  );
}

function Answer({ a }: { a: AssistantAnswer }) {
  const cited = a.facts.filter((f) => a.citedFacts.includes(f.id));
  const tone =
    a.source === "model"
      ? "info"
      : a.source === "rules"
        ? "neutral"
        : "warning";
  return (
    <div className="flex flex-col gap-3" data-testid="assistant-result">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          tone={tone}
          data-testid="assistant-source"
          data-source={a.source}
        >
          {a.label}
        </Badge>
        {a.source === "model" ? (
          <span className="text-xs text-ink-muted">
            Answered in {(a.elapsedMs / 1000).toFixed(1)} s, checked against the
            facts below
          </span>
        ) : null}
      </div>
      {a.fallbackReason ? (
        <p className="text-sm text-ink-muted" data-testid="assistant-fallback">
          The local model was not used: {reasonText(a.fallbackReason)}.
        </p>
      ) : null}
      <p className="whitespace-pre-line" data-testid="assistant-answer">
        {a.answer}
      </p>
      {a.source === "model" && a.supported ? (
        <p className="text-xs text-ink-muted" data-testid="assistant-caveat">
          AI wording can be wrong. The facts table below is computed by the
          deterministic model and is authoritative.
        </p>
      ) : null}
      {cited.length > 0 ? (
        <table className="w-full text-sm" data-testid="assistant-facts">
          <caption className="text-left text-xs text-ink-muted">
            Facts used, computed by the deterministic model (not by the AI)
          </caption>
          <thead>
            <tr className="text-left text-ink-muted">
              <th scope="col" className="py-1 pr-4 font-medium">
                Fact
              </th>
              <th scope="col" className="py-1 font-medium">
                Value
              </th>
            </tr>
          </thead>
          <tbody>
            {cited.map((f) => (
              <tr key={f.id} data-fact={f.id} className="border-t border-line">
                <th scope="row" className="py-1 pr-4 text-left font-normal">
                  {f.label}
                </th>
                <td className="py-1 tabular-nums" data-value={f.value ?? ""}>
                  {factText(f)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className="text-xs text-ink-muted" data-testid="assistant-disclaimer">
        {a.disclaimer}
      </p>
    </div>
  );
}

/**
 * Ask about the current scenario. Read-only: the assistant explains the
 * deterministic model's figures; it never builds, signs or submits.
 */
export function AssistantPanel({ input }: { input: LabInput | null }) {
  const id = useId();
  const [useModel, setUseModel] = useState(readPref);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const status = useQuery({
    queryKey: ["assistant-status"],
    queryFn: ({ signal }) =>
      apiGet<AssistantStatus>("/api/v1/assistant/status", signal),
    staleTime: 60_000,
    retry: false,
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(PREF_KEY, String(useModel));
    } catch {
      // Preferences are optional.
    }
  }, [useModel]);

  const ask = async (q: string) => {
    if (!input || q.trim().length < 3) return;
    setPending(true);
    setError(null);
    setAnswer(null);
    try {
      setAnswer(
        await apiPost<AssistantAnswer>("/api/v1/assistant/explain", {
          question: q.trim(),
          scenario: scenarioBody(input),
          useModel,
        }),
      );
    } catch (e) {
      setError(
        e instanceof ApiFailure
          ? e.status === 422
            ? "The scenario is outside the protocol bounds."
            : e.message
          : "The request failed.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Card aria-labelledby={`${id}-title`} data-testid="assistant">
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        Ask about this scenario
      </h2>
      <p className="mb-3 text-sm text-ink-muted">
        A local, read-only assistant explains the figures above. It sees only
        these model inputs and outputs, never your wallet, and it cannot sign or
        submit anything.
      </p>
      <div className="mb-3 flex flex-col gap-1">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={useModel}
            onChange={(e) => setUseModel(e.target.checked)}
            data-testid="assistant-use-model"
            className="size-4"
          />
          Use the local AI model
        </label>
        <StatusLine status={status.data} useModel={useModel} />
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <label htmlFor={`${id}-q`} className="text-sm font-medium">
          Your question
        </label>
        <textarea
          id={`${id}-q`}
          value={question}
          maxLength={MAX_QUESTION}
          rows={3}
          onChange={(e) => setQuestion(e.target.value)}
          aria-describedby={`${id}-count`}
          className="rounded-lg border border-line-strong bg-surface p-2 text-sm"
          data-testid="assistant-question"
        />
        <span id={`${id}-count`} className="text-xs text-ink-muted">
          {question.length} of {MAX_QUESTION} characters
        </span>
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={pending || !input || question.trim().length < 3}
            data-testid="assistant-ask"
          >
            {pending ? "Thinking…" : "Ask"}
          </Button>
          {EXAMPLES.map((q) => (
            <Button
              key={q}
              type="button"
              variant="secondary"
              disabled={pending || !input}
              onClick={() => {
                setQuestion(q);
                void ask(q);
              }}
            >
              {q}
            </Button>
          ))}
        </div>
        {!input ? (
          <p className="text-sm text-ink-muted">
            Fix the model inputs to ask about the scenario.
          </p>
        ) : null}
      </form>
      <div aria-live="polite" className="mt-4">
        {pending ? (
          <p className="text-sm text-ink-muted" data-testid="assistant-pending">
            Asking the{" "}
            {useModel
              ? "local model"
              : (status.data?.ruleLabel ?? "rule-based guide")}
            …
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        {answer ? <Answer a={answer} /> : null}
      </div>
    </Card>
  );
}
