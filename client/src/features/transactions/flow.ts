import {
  type ApprovedIntent,
  approvalCovers,
  approveBody,
  attachWitnesses,
  buildConsolidation,
  buildSelfPayment,
  bytesToHex,
  compareIntent,
  decodeTransaction,
  hexToBytes,
  type Mismatch,
  type TxSummary,
  verifyWitnessSet,
  type XRay,
} from "@cushionlend/shared/xray";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiFailure,
  type ApiParams,
  type ApiTx,
  type ApiUtxos,
  apiGet,
} from "../../lib/api";
import { HEX, WalletError, walletError, withTimeout } from "../wallet/cip30";
import { useWallet } from "../wallet/wallet-context";

export type Review = {
  cbor: string;
  /** Independent check of decoded bytes against what the user asked for. */
  verify: (xray: XRay) => Mismatch[];
  xray: XRay;
  mismatches: Mismatch[];
  session: number;
  /** Plain-language account of what the user asked for, when one was written. */
  summary?: TxSummary | null;
};

export type FlowState =
  | { step: "idle" }
  | { step: "building" }
  | { step: "review"; review: Review; notice?: string }
  | { step: "signing"; review: Review }
  | { step: "submitting"; review: Review }
  | {
      step: "pending";
      txHash: string;
      since: number;
      /** Last slot the ledger may include it in; past that it never will. */
      upperSlot?: number;
    }
  | { step: "confirmed"; txHash: string; confirmations: number }
  | { step: "failed"; code: string; message: string };

/**
 * Every reviewed flow reports its step on the window, so the Shield
 * Assistant can follow a transaction it prepared; and it listens for the
 * assistant's "approve" request, which only the flow holding a review acts
 * on. Signing still happens in the user's wallet.
 */
export const FLOW_EVENT = "shield-flow";
export const FLOW_APPROVE = "shield-flow-approve";
export type FlowSignal = {
  step: FlowState["step"];
  path: string;
  fee?: string;
  mismatches?: number;
  txHash?: string;
  message?: string;
};

const SIGN_MS = 300_000;
/** Slots past a transaction's upper bound before it is reported expired. */
const EXPIRY_MARGIN_SLOTS = 60;

/** Payment key hash of a key-based Shelley address (types 0, 2, 4, 6). */
export function paymentKeyHash(addressHex: string): string | null {
  const bytes = hexToBytes(addressHex);
  const type = (bytes[0] ?? 0xff) >> 4;
  if (type > 7 || type % 2 === 1 || bytes.length < 29) return null;
  return bytesToHex(bytes.subarray(1, 29));
}

/** What a builder hands the flow: exact bytes and the user's own expectation. */
export type Draft = {
  cbor: string;
  verify: (xray: XRay) => Mismatch[];
  summary?: TxSummary | null;
};

/** A small payment to the connected wallet itself, reviewed through X-Ray. */
export function useSelfPaymentFlow() {
  const flow = useReviewedFlow();
  const { begin } = flow;
  const build = useCallback(
    (amountLovelace: bigint) =>
      begin(async (wallet) => {
        const params = await apiGet<ApiParams>("/api/v1/protocol-parameters");
        const snapshot = wallet.snapshot;
        const built = buildSelfPayment({
          utxos: snapshot.utxos.filter(
            (u) => u.output.address === snapshot.changeAddress,
          ),
          changeAddressHex: snapshot.changeAddressHex,
          amount: amountLovelace,
          tipSlot: Number(params.tip.slot),
          params: {
            minFeeA: BigInt(params.minFeeA),
            minFeeB: BigInt(params.minFeeB),
            coinsPerUtxoByte: BigInt(params.coinsPerUtxoByte),
            maxTxSize: params.maxTxSize,
          },
        });
        const intent: ApprovedIntent = built.intent;
        return {
          cbor: built.cbor,
          verify: (xray: XRay) => compareIntent(xray, intent),
        };
      }),
    [begin],
  );
  return { ...flow, build };
}

/**
 * Move the wallet's tagged payout outputs into one plain output, so protocol
 * builders (which fund only from plain outputs) can use them. Built and
 * checked in the browser; the server is not involved.
 */
export function useConsolidationFlow() {
  const flow = useReviewedFlow();
  const { begin } = flow;
  const build = useCallback(
    () =>
      begin(async (wallet) => {
        const params = await apiGet<ApiParams>("/api/v1/protocol-parameters");
        const snapshot = wallet.snapshot;
        const built = buildConsolidation({
          utxos: snapshot.utxos,
          changeAddressHex: snapshot.changeAddressHex,
          exclude: snapshot.collateral.map((u) => u.ref),
          tipSlot: Number(params.tip.slot),
          params: {
            minFeeA: BigInt(params.minFeeA),
            minFeeB: BigInt(params.minFeeB),
            coinsPerUtxoByte: BigInt(params.coinsPerUtxoByte),
            maxTxSize: params.maxTxSize,
          },
        });
        const intent: ApprovedIntent = built.intent;
        return {
          cbor: built.cbor,
          verify: (xray: XRay) => compareIntent(xray, intent),
        };
      }),
    [begin],
  );
  return { ...flow, build };
}

type ConnectedWallet = Extract<
  ReturnType<typeof useWallet>["state"],
  { status: "connected" }
>;

/**
 * Review, sign and submit any transaction draft. The approval binds to the
 * exact body hash; the wallet signs and submits it; only the ledger confirms.
 */
export function useReviewedFlow() {
  const { state: wallet, refresh } = useWallet();
  const [state, setState] = useState<FlowState>({ step: "idle" });
  const flowSession = useRef<number | null>(null);
  const session = wallet.status === "connected" ? wallet.session : -1;

  // Any account, network or connection change voids the review and signature.
  useEffect(() => {
    if (flowSession.current === null || flowSession.current === session) return;
    flowSession.current = null;
    setState((now) =>
      now.step === "review" || now.step === "signing" || now.step === "building"
        ? {
            step: "failed",
            code: "SESSION_EXPIRED",
            message:
              "Your wallet changed. The review was discarded; build it again.",
          }
        : now,
    );
  }, [session]);

  const begin = useCallback(
    async (make: (wallet: ConnectedWallet) => Promise<Draft>) => {
      if (wallet.status !== "connected" || wallet.readiness.state !== "ready")
        return;
      setState({ step: "building" });
      try {
        const draft = await make(wallet);
        const xray = decodeTransaction(draft.cbor);
        flowSession.current = wallet.session;
        setState({
          step: "review",
          review: {
            ...draft,
            xray,
            mismatches: draft.verify(xray),
            session: wallet.session,
          },
        });
      } catch (error) {
        const code =
          typeof (error as { code?: unknown }).code === "string"
            ? (error as { code: string }).code
            : "BUILD_FAILED";
        setState({
          step: "failed",
          code,
          message: (error as Error).message.slice(0, 200),
        });
      }
    },
    [wallet],
  );

  const approveAndSign = useCallback(async () => {
    if (state.step !== "review" || wallet.status !== "connected") return;
    const { review } = state;
    if (review.session !== wallet.session)
      return setState({
        step: "failed",
        code: "SESSION_EXPIRED",
        message: "Your wallet changed. Build the transaction again.",
      });
    try {
      // Re-decode the exact bytes about to be sent: the approval binds to them.
      const fresh = decodeTransaction(review.cbor);
      const approval = approveBody(fresh, review.verify(fresh));
      // Stale inputs: every input must still be unspent on Preprod right now.
      const live = await apiGet<ApiUtxos>(
        `/api/v1/utxos/${encodeURIComponent(wallet.snapshot.changeAddress)}`,
      );
      const unspent = new Set(
        live.utxos.map((u) => `${u.txHash}#${u.outputIndex}`),
      );
      const own = new Set(
        wallet.snapshot.utxos.map(
          (u) => `${u.ref.txHash}#${u.ref.outputIndex}`,
        ),
      );
      if (
        !fresh.inputs.every((i) => {
          const key = `${i.txHash}#${i.outputIndex}`;
          // Script inputs are checked by the builder and the ledger; the
          // wallet's own inputs must still be unspent right now.
          return !own.has(key) || unspent.has(key);
        })
      ) {
        flowSession.current = null;
        void refresh();
        return setState({
          step: "failed",
          code: "UTXO_SPENT",
          message:
            "An input in this transaction was spent elsewhere. Nothing was signed; build it again.",
        });
      }
      setState({ step: "signing", review });
      let witness: unknown;
      try {
        witness = await withTimeout(
          wallet.api.signTx(review.cbor, true),
          SIGN_MS,
          "the signing request",
        );
      } catch (error) {
        throw walletError(error, "sign");
      }
      if (typeof witness !== "string" || !HEX.test(witness))
        throw new WalletError(
          "INVALID_RESPONSE",
          "The wallet returned an invalid signature.",
        );
      let signers: string[];
      try {
        signers = verifyWitnessSet(witness, approval.bodyHash).map(
          (w) => w.keyHash,
        );
      } catch {
        return setState({
          step: "failed",
          code: "INVALID_WITNESS",
          message:
            "The wallet's signature does not match the transaction you approved. It was discarded and nothing was sent.",
        });
      }
      const owner = paymentKeyHash(wallet.snapshot.changeAddressHex);
      if (!owner || !signers.includes(owner))
        return setState({
          step: "failed",
          code: "INVALID_WITNESS",
          message:
            "The wallet did not sign with the key that controls these inputs. Nothing was sent.",
        });
      const signed = attachWitnesses(review.cbor, witness);
      if (!approvalCovers(approval, decodeTransaction(signed)))
        return setState({
          step: "failed",
          code: "TX_BODY_MISMATCH",
          message: "The signed body differs from the approved body.",
        });
      if (flowSession.current !== wallet.session)
        return setState({
          step: "failed",
          code: "SESSION_EXPIRED",
          message: "Your wallet changed while signing. Nothing was sent.",
        });
      setState({ step: "submitting", review });
      let submitted: unknown;
      try {
        submitted = await withTimeout(
          wallet.api.submitTx(signed),
          60_000,
          "the submission",
        );
      } catch (error) {
        throw walletError(error, "submit");
      }
      if (submitted !== approval.bodyHash)
        throw new WalletError(
          "INVALID_RESPONSE",
          "The wallet reported a different transaction ID.",
        );
      flowSession.current = null;
      setState({
        step: "pending",
        txHash: approval.bodyHash,
        since: Date.now(),
        upperSlot: fresh.validity.upperSlot,
      });
    } catch (error) {
      // Wallet calls already throw WalletError; anything else failed here,
      // before submission, and must not be blamed on the wallet.
      if (error instanceof WalletError)
        return setState({
          step: "failed",
          code: error.code,
          message: error.message,
        });
      if (error instanceof ApiFailure)
        return setState({
          step: "failed",
          code: error.code,
          message: `${error.message} Nothing was sent.`,
        });
      setState({
        step: "failed",
        code: "INTERNAL",
        message:
          "This transaction could not be prepared for submission. Nothing was sent.",
      });
    }
  }, [state, wallet, refresh]);

  // Pending stays distinct from confirmed: only the provider's block inclusion confirms.
  useEffect(() => {
    if (state.step !== "pending") return;
    const { txHash, upperSlot } = state;
    const timer = setInterval(async () => {
      try {
        const tx = await apiGet<ApiTx>(`/api/v1/tx/${txHash}`);
        if (tx.status === "confirmed") {
          setState({
            step: "confirmed",
            txHash,
            confirmations: tx.confirmations ?? 1,
          });
          void refresh();
          return;
        }
        if (upperSlot === undefined) return;
        // Past its validity window (with a margin for indexing) the ledger
        // can no longer include it: say so instead of pending forever.
        const params = await apiGet<ApiParams>("/api/v1/protocol-parameters");
        if (Number(params.tip.slot) > upperSlot + EXPIRY_MARGIN_SLOTS) {
          setState({
            step: "failed",
            code: "TX_EXPIRED",
            message:
              "The network did not include this transaction before its validity window closed, so nothing changed. Build it again.",
          });
          void refresh();
        }
      } catch {
        // Keep polling; the pending state already says confirmation is not yet known.
      }
    }, 5_000);
    return () => clearInterval(timer);
  }, [state, refresh]);

  const reset = useCallback(() => {
    flowSession.current = null;
    setState({ step: "idle" });
  }, []);

  useEffect(() => {
    const detail: FlowSignal = {
      step: state.step,
      path: window.location.pathname,
    };
    if (
      state.step === "review" ||
      state.step === "signing" ||
      state.step === "submitting"
    ) {
      detail.fee = state.review.xray.fee;
      detail.mismatches = state.review.mismatches.length;
    }
    if (state.step === "pending" || state.step === "confirmed")
      detail.txHash = state.txHash;
    if (state.step === "failed") detail.message = state.message;
    window.dispatchEvent(new CustomEvent(FLOW_EVENT, { detail }));
  }, [state]);
  useEffect(() => {
    const approve = () => void approveAndSign();
    window.addEventListener(FLOW_APPROVE, approve);
    return () => window.removeEventListener(FLOW_APPROVE, approve);
  }, [approveAndSign]);

  return { state, begin, approveAndSign, reset };
}
