import { Loader2 } from "lucide-react";
import { Button } from "../../components/ui/button";
import { useWallet } from "../wallet/wallet-context";
import { useSelfPaymentFlow } from "./flow";
import { XRayReview } from "./xray-review";

/** Lazy: carries the X-Ray decoder and witness verifier. */
export default function PaymentFlow() {
  const { state: wallet } = useWallet();
  const { state, build, approveAndSign, reset } = useSelfPaymentFlow();
  if (wallet.status !== "connected") return null;
  const enabled = wallet.readiness.state === "ready";
  return (
    <section
      aria-labelledby="probe-title"
      className="mt-5 border-t border-line pt-4"
    >
      <h3 id="probe-title" className="font-medium">
        Test transaction
      </h3>
      <p className="mt-1 text-sm text-ink-muted">
        Send 2 test ADA to your own wallet to see how every transaction is
        checked before you sign. Only the network fee is spent.
      </p>
      {state.step === "idle" || state.step === "failed" ? (
        <>
          {state.step === "failed" ? (
            <p
              role="alert"
              data-error-code={state.code}
              className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger"
            >
              {state.message}
            </p>
          ) : null}
          <Button
            className="mt-3"
            disabled={!enabled}
            onClick={() => void build(2_000_000n)}
          >
            Build and review
          </Button>
          {!enabled ? (
            <p className="mt-2 text-xs text-ink-muted">
              Available once a funded Preprod wallet is verified.
            </p>
          ) : null}
        </>
      ) : null}
      {state.step === "building" ? (
        <p role="status" className="mt-3 flex items-center gap-2 text-sm">
          <Loader2 aria-hidden className="size-4 animate-spin" /> Building the
          exact transaction…
        </p>
      ) : null}
      {state.step === "review" ||
      state.step === "signing" ||
      state.step === "submitting" ? (
        <div className="mt-3">
          <XRayReview
            xray={state.review.xray}
            mismatches={state.review.mismatches}
            ownAddress={wallet.snapshot.changeAddress}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              disabled={
                state.step !== "review" || state.review.mismatches.length > 0
              }
              onClick={() => void approveAndSign()}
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
              onClick={reset}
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
          className="mt-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"
        >
          <p className="flex items-center gap-2 font-medium">
            <Loader2 aria-hidden className="size-4 animate-spin" /> Submitted,
            not yet confirmed
          </p>
          <p className="figures mt-1 break-all text-xs">{state.txHash}</p>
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
          className="mt-3 rounded-lg bg-success-soft px-3 py-2 text-sm text-success"
        >
          <p className="font-medium">
            Confirmed on Preprod · {state.confirmations} block(s)
          </p>
          <p className="figures mt-1 break-all text-xs">{state.txHash}</p>
          <Button variant="secondary" className="mt-2" onClick={reset}>
            Done
          </Button>
        </div>
      ) : null}
    </section>
  );
}
