import { useQuery } from "@tanstack/react-query";
import { apiGet, apiPost } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import { isDemo } from "../demo/demo-mode";
import {
  type Cip30Api,
  HEX,
  WalletError,
  walletError,
  withTimeout,
} from "../wallet/cip30";
import type { WalletSnapshot } from "../wallet/proof";
import {
  type Board,
  DEMO_BOARD,
  isExpectedMessage,
  type LeaderboardAction,
} from "./board";

const SIGN_MS = 300_000;

/** UTF-8 text as the lowercase hex CIP-30 signData takes as its payload. */
const payloadHex = (text: string) =>
  [...new TextEncoder().encode(text)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** The public board; demo mode shows the made-up board instead. */
export function useLeaderboard() {
  const scope = useChainScope();
  const demo = isDemo();
  return useQuery({
    queryKey: scope
      ? [...chainKeys.all(scope), "leaderboard", demo]
      : ["chain", "pending", "leaderboard"],
    enabled: Boolean(scope) || demo,
    queryFn: ({ signal }) =>
      demo
        ? Promise.resolve(DEMO_BOARD)
        : apiGet<Board>("/api/v1/leaderboard", signal),
    refetchInterval: 60_000,
  });
}

export function useOptInStatus(address: string | null) {
  const scope = useChainScope();
  const demo = isDemo();
  return useQuery({
    queryKey:
      scope && address
        ? [...chainKeys.all(scope), "leaderboard-status", address]
        : ["chain", "pending", "leaderboard-status"],
    enabled: Boolean(scope && address) && !demo,
    queryFn: ({ signal }) =>
      apiGet<{ address: string; optedIn: boolean }>(
        `/api/v1/leaderboard/status?address=${encodeURIComponent(address ?? "")}`,
        signal,
      ),
  });
}

type Challenge = {
  nonce: string;
  action: LeaderboardAction;
  message: string;
  expiresAt: string;
};

/**
 * Join or leave the board: ask for a nonce, check the text is exactly the
 * expected message, have the wallet sign it with CIP-30 signData, and send
 * the proof. Nothing is signed if the server asks for any other text.
 */
export async function changeOptIn(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  action: LeaderboardAction,
) {
  const challenge = await apiPost<Challenge>("/api/v1/leaderboard/challenges", {
    address: snapshot.changeAddress,
    action,
  });
  if (
    challenge.action !== action ||
    !isExpectedMessage(action, challenge.nonce, challenge.message)
  )
    throw new WalletError(
      "INVALID_RESPONSE",
      "The server asked to sign unexpected text. Nothing was signed.",
    );
  if (typeof api.signData !== "function")
    throw new WalletError(
      "INVALID_RESPONSE",
      "This wallet cannot sign messages (CIP-30 signData).",
    );
  let proof: unknown;
  try {
    proof = await withTimeout(
      api.signData(snapshot.changeAddressHex, payloadHex(challenge.message)),
      SIGN_MS,
      "the signing request",
    );
  } catch (error) {
    throw walletError(error, "signData");
  }
  const p = proof as { signature?: unknown; key?: unknown } | null;
  if (
    typeof p?.signature !== "string" ||
    typeof p.key !== "string" ||
    !HEX.test(p.signature) ||
    !HEX.test(p.key)
  )
    throw new WalletError(
      "INVALID_RESPONSE",
      "The wallet returned an invalid message signature.",
    );
  return apiPost<{ address: string; optedIn: boolean }>(
    `/api/v1/leaderboard/${action}`,
    {
      address: snapshot.changeAddress,
      nonce: challenge.nonce,
      signature: p.signature.toLowerCase(),
      key: p.key.toLowerCase(),
    },
  );
}
