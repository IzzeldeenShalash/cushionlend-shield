import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { apiGet, apiPost, apiSend } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { type ChainScope, chainKeys } from "../../query-keys";
import {
  type Cip30Api,
  HEX,
  WalletError,
  walletError,
  withTimeout,
} from "../wallet/cip30";
import type { WalletSnapshot } from "../wallet/proof";
import {
  isExpectedCancel,
  isExpectedPost,
  type LoanRequest,
  type RequestAction,
  type RequestsPage,
  type RequestTerms,
} from "./board";

const SIGN_MS = 300_000;
const PAGE = "12";

/** Board filters, as the API's query parameters (exact decimal strings). */
export type RequestFilters = {
  minPrincipal?: string;
  maxPrincipal?: string;
  maxTermDays?: string;
  minRateBps?: string;
  protection?: "wanted" | "not-needed";
};

const query = (params: Record<string, string | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const text = q.toString();
  return text ? `?${text}` : "";
};

/** Every request query of one scope starts with this key. */
export const requestsKey = (scope: ChainScope) =>
  [...chainKeys.all(scope), "requests"] as const;

/** Open requests on the board, newest first, paged by the server's cursor. */
export function useRequests(filters: RequestFilters) {
  const scope = useChainScope();
  return useInfiniteQuery({
    queryKey: scope
      ? [...requestsKey(scope), "board", filters]
      : ["chain", "pending", "requests"],
    enabled: Boolean(scope),
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      apiGet<RequestsPage>(
        `/api/v1/requests${query({ ...filters, limit: PAGE, cursor: pageParam || undefined })}`,
        signal,
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30_000,
  });
}

/** The connected wallet's own open requests (at most three). */
export function useMyRequests(address: string | null) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && address
        ? [...requestsKey(scope), "mine", address]
        : ["chain", "pending", "my-requests"],
    enabled: Boolean(scope && address),
    queryFn: ({ signal }) =>
      apiGet<RequestsPage>(
        `/api/v1/requests${query({ borrower: address ?? undefined, limit: "10" })}`,
        signal,
      ),
    refetchInterval: 30_000,
  });
}

type Challenge = {
  nonce: string;
  action: RequestAction;
  message: string;
  expiresAt: string;
};

/** UTF-8 text as the lowercase hex CIP-30 signData takes as its payload. */
const payloadHex = (text: string) =>
  [...new TextEncoder().encode(text)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/**
 * Ask for a nonce, check the text is exactly the expected one, and have
 * the wallet sign it with CIP-30 signData. Nothing is signed if the server
 * asks for any other text.
 */
async function signChallenge(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  body: Record<string, unknown>,
  expected: (c: Challenge) => boolean,
) {
  const challenge = await apiPost<Challenge>("/api/v1/requests/challenges", {
    address: snapshot.changeAddress,
    ...body,
  });
  if (challenge.action !== body.action || !expected(challenge))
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
  return {
    address: snapshot.changeAddress,
    nonce: challenge.nonce,
    signature: p.signature.toLowerCase(),
    key: p.key.toLowerCase(),
  };
}

/** Post a request: the wallet signs the text naming its exact terms. */
export async function postRequest(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  terms: RequestTerms,
) {
  const proof = await signChallenge(
    api,
    snapshot,
    { action: "post", terms },
    (c) => isExpectedPost(terms, c.nonce, c.message),
  );
  return apiPost<LoanRequest>("/api/v1/requests", { ...proof, terms });
}

/** Cancel one of the wallet's own requests with a signed cancel text. */
export async function cancelRequest(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  requestId: string,
) {
  const proof = await signChallenge(
    api,
    snapshot,
    { action: "cancel", requestId },
    (c) => isExpectedCancel(requestId, c.nonce, c.message),
  );
  return apiSend<{ requestId: string; status: "cancelled" }>(
    "DELETE",
    `/api/v1/requests/${encodeURIComponent(requestId)}`,
    proof,
  );
}
