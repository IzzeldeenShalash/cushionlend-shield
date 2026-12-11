import { Loader2 } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { FlowState } from "./flow";
import { PlainSummary } from "./plain-summary";
import { XRayReview } from "./xray-review";

/** One reviewed transaction: X-Ray, explicit approval, pending, ledger confirmation. */
export function TxPanel({
  state,
  ownAddress,
  onApprove,
  onReset,
  confirmedNote,
}: {
  state: FlowState;
  ownAddress: string;
  onApprove: () => void;
  onReset: () => void;
  confirmedNote?: string;
}) {
  if (state.step === "idle") return null;
  return (
    <div className="mt-4" data-flow-step={state.step}>
      {state.step === "failed" ? (
        <div
          role="alert"
          data-error-code={state.code}
          className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger"
        >
          <p>{state.message}</p>
          <Button variant="secondary" className="mt-2" onClick={onReset}>
            Dismiss
          </Button>
        </div>
      ) : null}
      {state.step === "building" ? (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Loader2 aria-hidden className="size-4 animate-spin" /> Building the
          exact transaction from live chain data…
        </p>
      ) : null}
      {state.step === "review" ||
      state.step === "signing" ||
      state.step === "submitting" ? (
        <div>
          {state.review.summary ? (
            <PlainSummary
              summary={state.review.summary}
              verified={state.review.mismatches.length === 0}
            />
          ) : null}
          <XRayReview
            xray={state.review.xray}
            mismatches={state.review.mismatches}
            ownAddress={ownAddress}
          />
          {state.review.mismatches.length ? (
            <ul
              className="mt-2 space-y-1 text-xs text-danger"
              data-testid="mismatches"
            >
              {state.review.mismatches.map((m) => (
                <li key={m.field}>
                  {m.field}: expected {m.expected}, found {m.actual}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              disabled={
                state.step !== "review" || state.review.mismatches.length > 0
              }
              onClick={onApprove}
            >
              {state.step === "signing"
                ? "Waiting for your wallet…"
                : state.step === "submitting"
                  ? "Submitting…"
                  : "Approve and sign in wallet"}
            </Button>
            <Button
              variant="secondary"
              disabled={state.step !== "review"}
              onClick={onReset}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {state.step === "pending" ? (
        <div
          role="status"
          data-tx-state="pending"
          className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"
        >
          <p className="flex items-center gap-2 font-medium">
            <Loader2 aria-hidden className="size-4 animate-spin" /> Submitted,
            not yet confirmed
          </p>
          <p className="figures mt-1 break-all text-xs" data-testid="tx-hash">
            {state.txHash}
          </p>
          <p className="mt-1 text-xs">
            The ledger has not included it in a block yet. It is not final until
            it is.
          </p>
        </div>
      ) : null}
      {state.step === "confirmed" ? (
        <div
          role="status"
          data-tx-state="confirmed"
          className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success"
        >
          <p className="font-medium">
            Confirmed on Preprod · {state.confirmations} block(s)
          </p>
          <p className="figures mt-1 break-all text-xs" data-testid="tx-hash">
            {state.txHash}
          </p>
          {confirmedNote ? (
            <p className="mt-1 text-xs">{confirmedNote}</p>
          ) : null}
          <Button variant="secondary" className="mt-2" onClick={onReset}>
            Done
          </Button>
        </div>
      ) : null}
    </div>
  );
}
