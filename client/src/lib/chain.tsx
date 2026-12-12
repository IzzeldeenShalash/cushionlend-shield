import { useQuery } from "@tanstack/react-query";
import { useClientConfig } from "../app/config-context";
import { type ChainScope, networkKey } from "../query-keys";
import { ApiFailure, apiGetEnvelope } from "./api";

export type Freshness = {
  indexedHeight: number | null;
  tipHeight: number | null;
  stale: boolean;
  staleReason: string | null;
  coverageStartHeight: number | null;
};

export type NetworkInfo = {
  network: "preprod" | "devnet";
  deploymentId: string;
  provider: string;
  lanes: {
    lane: "native" | "programmable";
    vaultAddress: string;
    loanAuthPolicy: string;
    principalUnit: string | null;
  }[];
  freshness: Freshness;
  /** The indexed block and its newest protocol transition (newer servers). */
  index?: IndexTip | null;
};

export type IndexTip = {
  height: number;
  slot: string | null;
  blockHash: string | null;
  updatedAt: string | null;
  lastTransition: {
    txHash: string;
    action: string;
    kind: string;
    loanId: string | null;
    blockHeight: number;
    slot: string;
  } | null;
};

/** The server's network, deployment and index freshness. */
export function useNetworkInfo() {
  const { network } = useClientConfig();
  return useQuery({
    queryKey: networkKey(network),
    queryFn: async ({ signal }) => {
      const { data } = await apiGetEnvelope<NetworkInfo>(
        "/api/v1/network",
        signal,
      );
      if (data.network !== network)
        throw new ApiFailure(
          409,
          "WRONG_NETWORK",
          "The server serves another network.",
          false,
        );
      if (!/^[a-f0-9]{64}$/.test(data.deploymentId))
        throw new ApiFailure(
          503,
          "PROVIDER_UNAVAILABLE",
          "The server returned no deployment.",
          true,
        );
      return data;
    },
    refetchInterval: 30_000,
    retry: 1,
  });
}

/** Chain identity for query keys, once the server has confirmed it. */
export function useChainScope(): ChainScope | null {
  const info = useNetworkInfo().data;
  return info
    ? { network: info.network, deploymentId: info.deploymentId }
    : null;
}
