import {
  bytesToHex,
  type ListingStatement,
  listingPayload,
  utf8,
  verifyWitnessSet,
} from "@cushionlend/shared/xray";
import { useQuery } from "@tanstack/react-query";
import { apiGet, apiPost, apiSend } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import type { LoanView } from "../loans/model";
import {
  type Cip30Api,
  HEX,
  WalletError,
  walletError,
  withTimeout,
} from "../wallet/cip30";
import type { WalletSnapshot } from "../wallet/proof";

export type Listing = {
  listingId: string;
  loanId: string;
  stateVersion: string;
  currentRef: string;
  role: "lender" | "protector";
  index: number | null;
  seller: string;
  sellerAddress: string;
  asset: string;
  price: string;
  expiresAtMs: string;
  createdAt: string;
  status: "listed" | "withdrawn" | "filled" | "expired";
  validity: "valid" | "stale" | "closed" | "expired" | "withdrawn" | "filled";
  verified: true;
  holdsFunds: false;
};

type Challenge = {
  nonce: string;
  domain: string;
  network: string;
  deploymentId: string;
  expiresAt: string;
};

const SIGN_MS = 300_000;

export function useListings(filter: {
  seller?: string;
  includeStale?: boolean;
}) {
  const scope = useChainScope();
  const params = new URLSearchParams({ limit: "100" });
  if (filter.seller) params.set("seller", filter.seller);
  if (filter.includeStale) params.set("includeStale", "true");
  return useQuery({
    queryKey: scope
      ? [...chainKeys.all(scope), "listings", params.toString()]
      : ["chain", "pending"],
    enabled: Boolean(scope),
    queryFn: ({ signal }) =>
      apiGet<{ items: Listing[] }>(`/api/v1/listings?${params}`, signal),
    refetchInterval: 15_000,
  });
}

export function useListing(id: string | undefined) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && id
        ? [...chainKeys.all(scope), "listing", id]
        : ["chain", "pending"],
    enabled: Boolean(scope && id && /^[0-9a-f]{64}$/.test(id)),
    queryFn: ({ signal }) => apiGet<Listing>(`/api/v1/listings/${id}`, signal),
    refetchInterval: 15_000,
  });
}

/**
 * Ask the wallet to sign one canonical statement with CIP-30 signData. The
 * text shown to the user is exactly the text signed.
 */
async function signStatement(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  statement: ListingStatement,
) {
  if (typeof api.signData !== "function")
    throw new WalletError(
      "INVALID_RESPONSE",
      "This wallet cannot sign messages (CIP-30 signData).",
    );
  const payload = bytesToHex(utf8(listingPayload(statement)));
  let proof: unknown;
  try {
    proof = await withTimeout(
      api.signData(snapshot.changeAddressHex, payload),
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
  return { signature: p.signature.toLowerCase(), key: p.key.toLowerCase() };
}

export type ListingTermsInput = {
  loan: LoanView;
  role: "lender" | "protector";
  index: number | null;
  price: bigint;
  lifetimeMs: bigint;
  nowMs: bigint;
};

/** The statement a create proof signs (shown before signing). */
export function createStatement(
  challenge: Challenge,
  seller: string,
  t: ListingTermsInput,
): ListingStatement {
  return {
    action: "create-listing",
    domain: challenge.domain,
    network: challenge.network,
    deploymentId: challenge.deploymentId,
    seller,
    nonce: challenge.nonce,
    loanId: t.loan.loanId,
    stateVersion: t.loan.version,
    currentRef: t.loan.currentRef,
    role: t.role,
    index: t.index,
    price: t.price.toString(),
    asset: t.loan.principalAsset,
    expiresAt: expiryFor(t).toString(),
  };
}

/** A listing ends after its lifetime or at maturity, whichever is first. */
export function expiryFor(t: ListingTermsInput): bigint {
  const end = t.nowMs + t.lifetimeMs;
  const maturity = BigInt(t.loan.maturityMs);
  return end < maturity ? end : maturity;
}

export async function publishListing(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  t: ListingTermsInput,
) {
  const challenge = await apiPost<Challenge>("/api/v1/listing-challenges", {
    wallet: snapshot.changeAddress,
    action: "create-listing",
    listingId: null,
  });
  if (challenge.domain !== window.location.origin)
    throw new WalletError(
      "INVALID_RESPONSE",
      "The server's signing domain is not this site. Nothing was signed.",
    );
  const statement = createStatement(challenge, snapshot.changeAddress, t);
  const proof = await signStatement(api, snapshot, statement);
  if (statement.action !== "create-listing") throw new Error("unreachable");
  return apiPost<Listing>("/api/v1/listings", {
    seller: snapshot.changeAddress,
    loanId: statement.loanId,
    stateVersion: statement.stateVersion,
    currentRef: statement.currentRef,
    role: statement.role,
    index: statement.index,
    price: statement.price,
    expiresAt: statement.expiresAt,
    nonce: challenge.nonce,
    ...proof,
  });
}

export async function withdrawListing(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  listingId: string,
) {
  const challenge = await apiPost<Challenge>("/api/v1/listing-challenges", {
    wallet: snapshot.changeAddress,
    action: "delete-listing",
    listingId,
  });
  if (challenge.domain !== window.location.origin)
    throw new WalletError(
      "INVALID_RESPONSE",
      "The server's signing domain is not this site. Nothing was signed.",
    );
  const proof = await signStatement(api, snapshot, {
    action: "delete-listing",
    domain: challenge.domain,
    network: challenge.network,
    deploymentId: challenge.deploymentId,
    seller: snapshot.changeAddress,
    nonce: challenge.nonce,
    listingId,
  });
  return apiSend<{ listingId: string; status: "withdrawn" }>(
    "DELETE",
    `/api/v1/listings/${listingId}`,
    { seller: snapshot.changeAddress, nonce: challenge.nonce, ...proof },
  );
}

// ── Assignment session ───────────────────────────────────────────────────────

/**
 * What the buyer shares with the seller and the borrower: the exact
 * unsigned body and the sale it claims to be. Every party re-derives and
 * checks everything from the bytes; the packet is not trusted.
 */
export type Packet = {
  v: 1;
  listingId: string;
  buyer: string;
  purchase: string;
  cbor: string;
};

const b64url = {
  encode: (text: string) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(text)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, ""),
  decode: (text: string) =>
    new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
      ),
    ),
};

export const encodePacket = (p: Packet) => b64url.encode(JSON.stringify(p));

export function decodePacket(text: string): Packet | null {
  try {
    if (text.length > 60_000) return null;
    const p = JSON.parse(b64url.decode(text)) as Partial<Packet>;
    if (
      p.v !== 1 ||
      typeof p.listingId !== "string" ||
      !/^[0-9a-f]{64}$/.test(p.listingId) ||
      typeof p.buyer !== "string" ||
      !/^addr_test1[0-9a-z]{20,200}$/.test(p.buyer) ||
      typeof p.purchase !== "string" ||
      !/^[1-9]\d{0,18}$/.test(p.purchase) ||
      typeof p.cbor !== "string" ||
      !/^(?:[0-9a-f]{2}){10,20000}$/.test(p.cbor)
    )
      return null;
    return p as Packet;
  } catch {
    return null;
  }
}

/** A witness as one party shares it: "<key hash>:<witness set hex>". */
export const witnessText = (keyHash: string, witness: string) =>
  `${keyHash}:${witness}`;

export type WitnessCheck =
  | { ok: true; keyHash: string; witness: string }
  | { ok: false; reason: string };

/**
 * Check one shared witness against the exact body: it must verify over the
 * body hash, come from exactly one key, and that key must be a required
 * signer of the body.
 */
export function checkWitness(
  text: string,
  bodyHash: string,
  requiredSigners: readonly string[],
): WitnessCheck {
  const match = /^([0-9a-f]{56}):((?:[0-9a-f]{2}){40,2000})$/.exec(
    text.trim().toLowerCase(),
  );
  if (!match)
    return { ok: false, reason: "This is not a witness from this page." };
  const [, claimed, witness] = match as unknown as [string, string, string];
  let keys: string[];
  try {
    keys = verifyWitnessSet(witness, bodyHash).map((w) => w.keyHash);
  } catch {
    return {
      ok: false,
      reason:
        "This signature is not over this exact transaction body. It was discarded.",
    };
  }
  if (keys.length !== 1 || keys[0] !== claimed)
    return { ok: false, reason: "The witness is not from the key it names." };
  if (!requiredSigners.includes(claimed))
    return {
      ok: false,
      reason:
        "This key is not one of the three signers this sale needs. It was discarded.",
    };
  return { ok: true, keyHash: claimed, witness };
}
