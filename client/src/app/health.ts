import type { AppNetwork } from "@cushionlend/shared/network";
import { useQuery } from "@tanstack/react-query";
import { useClientConfig } from "./config-context";

export type Health = { status: "ok"; network: AppNetwork; provider: string };

export class HealthError extends Error {}

async function fetchHealth(signal: AbortSignal): Promise<Health> {
  const response = await fetch("/health", {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new HealthError(`HTTP ${response.status}`);
  const body = (await response.json()) as { ok?: boolean; data?: unknown };
  const data = body.data as Partial<Health> | undefined;
  if (
    body.ok !== true ||
    data?.status !== "ok" ||
    (data.network !== "preprod" && data.network !== "devnet") ||
    typeof data.provider !== "string"
  )
    throw new HealthError("Malformed health response");
  return data as Health;
}

/** Server health, keyed by the client's own network identity. */
export function useHealth() {
  const { network } = useClientConfig();
  return useQuery({
    queryKey: ["health", network],
    queryFn: ({ signal }) => fetchHealth(signal),
    refetchInterval: 30_000,
    retry: 1,
  });
}
