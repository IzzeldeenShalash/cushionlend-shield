import {
  checkMarketTx,
  explainMarket,
  type MarketExpectation,
  type Mismatch,
  type TxSummary,
  type XRay,
} from "@cushionlend/shared/xray";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import preprod from "../../../../deployments/preprod.json";
import { ApiFailure, apiGet, apiGetEnvelope, apiPost } from "../../lib/api";
import { type Freshness, useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import { paymentKeyHash } from "../transactions/flow";
import type { WalletSnapshot } from "../wallet/proof";

/**
 * The native lane's custody identity, bundled from the public manifest. The
 * X-Ray compares built outputs with this, not with anything the server says,
 * and the server's own deployment must agree before any build is offered.
 */
export const NATIVE_LANE = {
  vaultAddress: preprod.native.vaultAddress,
  principalUnit: preprod.native.principalUnit,
  ticker: "tUSDM",
} as const;

export type OfferView = {
  ref: string;
  lane: "native" | "programmable";
  lender: string;
  termsHash: string;
  asset: string;
  principal: string;
  interest: string;
  collateralLovelace: string;
  depositLovelace: string;
  durationMs: string;
  expiryMs: string;
  minProtection: string;
  maxProtection: string;
  maxPremium: string;
  allowedBorrower: string | null;
  createdSlot: string;
  status: "open" | "spent";
};
export type ProtectionView = {
  ref: string;
  lane: "native" | "programmable";
  offerRef: string;
  termsHash: string;
  protector: string;
  reserve: string;
  premium: string;
  expiryMs: string;
  depositLovelace: string;
  createdSlot: string;
  status: "open" | "spent";
};
type Page<T> = { items: T[]; nextCursor: string | null; freshness: Freshness };
export type Positions = {
  address: string;
  paymentKeyHash: string;
  openOffers: OfferView[];
  openProtection: ProtectionView[];
  freshness: Freshness;
};

export type OfferFilters = {
  lane?: "native" | "programmable";
  minPrincipal?: string;
  maxPrincipal?: string;
  maxDurationMs?: string;
  maxInterest?: string;
};

function query(params: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const text = q.toString();
  return text ? `?${text}` : "";
}

/** Open offers, paged by the server's opaque cursor. */
export function useOffers(filters: OfferFilters) {
  const scope = useChainScope();
  return useInfiniteQuery({
    queryKey: scope ? chainKeys.offers(scope, filters) : ["chain", "pending"],
    enabled: Boolean(scope),
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      apiGet<Page<OfferView>>(
        `/api/v1/offers${query({ ...filters, limit: "12", cursor: pageParam || undefined })}`,
        signal,
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30_000,
  });
}

export function useOffer(ref: string | null) {
  const scope = useChainScope();
  return useQuery({
    queryKey: scope && ref ? chainKeys.offer(scope, ref) : ["chain", "pending"],
    enabled: Boolean(scope && ref),
    queryFn: ({ signal }) =>
      apiGet<{ offer: OfferView; live: boolean | null; freshness: Freshness }>(
        `/api/v1/offers/${encodeURIComponent(ref ?? "")}`,
        signal,
      ),
    retry: (count, error) =>
      count < 1 && !(error instanceof ApiFailure && error.status === 404),
  });
}

export function useProtections(offerRef: string | null) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && offerRef
        ? chainKeys.protection(scope, offerRef)
        : ["chain", "pending"],
    enabled: Boolean(scope && offerRef),
    queryFn: ({ signal }) =>
      apiGet<Page<ProtectionView>>(
        `/api/v1/protection-offers${query({ offerRef: offerRef ?? undefined, limit: "50" })}`,
        signal,
      ),
  });
}

export function usePositions(address: string | null) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && address
        ? chainKeys.positions(scope, address)
        : ["chain", "pending"],
    enabled: Boolean(scope && address),
    queryFn: ({ signal }) =>
      apiGet<Positions>(
        `/api/v1/wallet/${encodeURIComponent(address ?? "")}/positions`,
        signal,
      ),
    refetchInterval: 20_000,
  });
}

/** Ledger time now, from the provider tip (never the browser clock). */
export async function chainNowMs(): Promise<bigint> {
  const params = await apiGetEnvelope<{ tip: { slot: string } }>(
    "/api/v1/protocol-parameters",
  );
  return (1_655_769_600n + BigInt(params.data.tip.slot) - 86_400n) * 1_000n;
}

export const DEFAULT_MAX_FEE = 2_000_000n;

/** The wallet's spendable outputs and collateral, as the builder request. */
export function walletPlan(snapshot: WalletSnapshot, maxFee = DEFAULT_MAX_FEE) {
  const key = (r: { txHash: string; outputIndex: number }) =>
    `${r.txHash}#${r.outputIndex}`;
  // Builders take only plain ADA-only collateral; a tagged output is refused.
  const collateral = snapshot.collateral
    .filter((u) => !u.output.datum && !u.output.referenceScriptHash)
    .slice(0, 1)
    .map((u) => key(u.ref));
  const funding = snapshot.utxos
    .filter(
      (u) =>
        u.output.address === snapshot.changeAddress &&
        // Settlement refunds carry a tag datum; the builder funds only plain
        // key outputs, so tagged ones stay in the wallet untouched.
        !u.output.datum &&
        !u.output.referenceScriptHash &&
        !collateral.includes(key(u.ref)),
    )
    .slice(0, 40)
    .map((u) => key(u.ref));
  return {
    changeAddress: snapshot.changeAddress,
    funding,
    collateral,
    maxFee: maxFee.toString(),
  };
}

export type BuildResult = {
  cbor: string;
  bodyHash: string;
  validity: { lowerSlot: number; upperSlot: number };
  vaultAddress: string;
  principalUnit: string;
  ref?: string;
  termsHash?: string;
  refundTopUp?: string;
};

export function ownerOf(snapshot: WalletSnapshot): string {
  const owner = paymentKeyHash(snapshot.changeAddressHex);
  if (!owner)
    throw new ApiFailure(
      400,
      "WALLET_REQUIRED",
      "This wallet has no key payment address.",
      false,
    );
  return owner;
}

/** Common facts the X-Ray holds on its own for every market transaction. */
export function common(snapshot: WalletSnapshot, maxFee = DEFAULT_MAX_FEE) {
  return {
    walletUtxos: [...snapshot.utxos, ...snapshot.collateral].map((u) => u.ref),
    changeAddress: snapshot.changeAddress,
    ownerKeyHash: ownerOf(snapshot),
    vaultAddress: NATIVE_LANE.vaultAddress,
    principalUnit: NATIVE_LANE.principalUnit,
    maxFee,
  };
}

/** Build on the server, then hand the flow the bytes and an independent check. */
export async function draft(
  path: string,
  body: unknown,
  expectation: MarketExpectation,
): Promise<{
  cbor: string;
  verify: (x: XRay) => Mismatch[];
  summary: TxSummary | null;
  result: BuildResult;
}> {
  const result = await apiPost<BuildResult>(path, body);
  if (
    result.vaultAddress !== NATIVE_LANE.vaultAddress ||
    result.principalUnit !== NATIVE_LANE.principalUnit
  )
    throw new ApiFailure(
      409,
      "WRONG_NETWORK",
      "The server built for a different deployment.",
      false,
    );
  return {
    cbor: result.cbor,
    verify: (x) => checkMarketTx(x, expectation),
    summary: summarise(() =>
      explainMarket(expectation, { ticker: NATIVE_LANE.ticker }),
    ),
    result,
  };
}

/** A summary is a help, never a gate: one that cannot be written is left out. */
export function summarise(write: () => TxSummary): TxSummary | null {
  try {
    return write();
  } catch {
    return null;
  }
}

export const refParts = (ref: string) => {
  const [txHash, index] = ref.split("#");
  return { txHash: txHash as string, outputIndex: Number(index) };
};

export function units(value: string): string {
  return `${BigInt(value).toLocaleString("en-US")} ${NATIVE_LANE.ticker}`;
}

export function duration(ms: string): string {
  const minutes = Number(BigInt(ms) / 60_000n);
  if (minutes < 120) return `${minutes} min`;
  const hours = minutes / 60;
  if (hours < 72) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} days`;
}

export function when(ms: string): string {
  // "YYYY-MM-DD hh:mm:ss UTC"; whole minutes drop their ":00".
  const iso = new Date(Number(ms)).toISOString().slice(0, 19).replace("T", " ");
  return `${iso.endsWith(":00") ? iso.slice(0, 16) : iso} UTC`;
}

/** Interest as a share of principal, two decimals, from exact integers. */
export function rate(interest: string, principal: string): string {
  const p = BigInt(principal);
  if (p === 0n) return "—";
  const bp = (BigInt(interest) * 10_000n) / p;
  return `${bp / 100n}.${(bp % 100n).toString().padStart(2, "0")}%`;
}
