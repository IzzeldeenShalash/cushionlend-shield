import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";

/**
 * The learned anomaly check for one transaction (GET
 * /api/v1/analytics/anomaly/{hash}): an isolation forest trained on the
 * indexed protocol transactions. Experimental and informational; it never
 * changes the X-Ray's rule-based score.
 */
export type LearnedCheck = {
  txHash: string;
  status: "scored" | "insufficient-data" | "not-indexed";
  minimumTrainingSize: number;
  trainingSize: number;
  trainedAt: string | null;
  truncated: boolean;
  score: number | null;
  percentile: number | null;
  verdict: "typical" | "unusual" | null;
  contributions: { feature: string; detail: string; weight: number }[];
  note: string;
};

export function useLearnedCheck(hash: string | null) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && hash
        ? [...chainKeys.all(scope), "xray-anomaly", hash]
        : ["chain", "pending"],
    enabled: Boolean(scope && hash),
    retry: false,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      apiGet<LearnedCheck>(`/api/v1/analytics/anomaly/${hash}`, signal),
  });
}
