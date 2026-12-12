import { useInfiniteQuery } from "@tanstack/react-query";
import { apiGet } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import type { ReserveKind, Reserves } from "./model";

/**
 * The protocol's script outputs, a page at a time (newest first), with the
 * totals over all of them on every page. `kind` narrows the list only.
 */
export function useReserves(kind: ReserveKind | null) {
  const scope = useChainScope();
  return useInfiniteQuery({
    queryKey: scope
      ? [...chainKeys.all(scope), "reserves", kind ?? "all"]
      : ["chain", "pending", "reserves"],
    enabled: Boolean(scope),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const q = new URLSearchParams({ limit: "25" });
      if (kind) q.set("kind", kind);
      if (pageParam) q.set("cursor", pageParam);
      return apiGet<Reserves>(`/api/v1/reserves?${q}`, signal);
    },
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: 60_000,
  });
}
