import { useQuery } from "@tanstack/react-query";
import { useHealth } from "../../app/health";
import { type ApiParams, apiGetEnvelope } from "../../lib/api";
import { useChainScope, useNetworkInfo } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import { CONTRACTS, useSecurityReport } from "../contracts/contracts-view";

/**
 * The live checks behind "Operational": shared by Protocol Status and the
 * home page so both report the same state.
 */

export type Check = "healthy" | "degraded" | "down" | "checking";

const n = (x: number) => x.toLocaleString("en-US");

/** The chain tip as the provider reports it. */
export function useTip() {
  const scope = useChainScope();
  return useQuery({
    queryKey: scope ? [...chainKeys.all(scope), "tip"] : ["chain", "pending"],
    enabled: Boolean(scope),
    queryFn: async ({ signal }) =>
      (await apiGetEnvelope<ApiParams>("/api/v1/protocol-parameters", signal))
        .data.tip,
    refetchInterval: 15_000,
    retry: 1,
  });
}

export function useStatusChecks() {
  const health = useHealth();
  const info = useNetworkInfo();
  const tip = useTip();
  const report = useSecurityReport();
  const fresh = info.data?.freshness;
  const lag =
    fresh?.tipHeight != null && fresh.indexedHeight != null
      ? Math.max(0, fresh.tipHeight - fresh.indexedHeight)
      : null;
  const verified = CONTRACTS.filter((c) => c.verified).length;
  const s = report.data?.summary;
  const state = (
    pending: boolean,
    ok: boolean | null,
    error: boolean,
  ): Check =>
    error ? "down" : pending ? "checking" : ok ? "healthy" : "degraded";
  const checks: { id: string; label: string; detail: string; state: Check }[] =
    [
      {
        id: "api",
        label: "API Gateway",
        detail: health.data
          ? `Serving ${health.data.network}`
          : "The app's server",
        state: state(health.isPending, Boolean(health.data), health.isError),
      },
      {
        id: "provider",
        label: "Chain Provider",
        detail: tip.data
          ? `Tip at block ${n(tip.data.height)}`
          : "Ledger reads",
        state: state(tip.isPending, Boolean(tip.data), tip.isError),
      },
      {
        id: "index",
        label: "Chain Index",
        detail:
          fresh?.staleReason ??
          (lag != null ? `${lag} blocks behind the tip` : "Indexed history"),
        state: state(info.isPending, fresh ? !fresh.stale : null, info.isError),
      },
      {
        id: "deployment",
        label: "Deployment",
        detail: info.data
          ? `${info.data.lanes.length} lanes configured`
          : "Deployment manifest",
        state: state(
          info.isPending,
          Boolean(info.data?.deploymentId),
          info.isError,
        ),
      },
      {
        id: "contracts",
        label: "Contract Verification",
        detail: `${verified} / ${CONTRACTS.length} scripts verified`,
        state: verified === CONTRACTS.length ? "healthy" : "degraded",
      },
      {
        id: "tests",
        label: "Security Tests",
        detail: s
          ? `${s.pass} / ${s.total} requirements pass`
          : "Security report",
        state: state(report.isPending, s ? !s.fail : null, report.isError),
      },
    ];
  const issues = checks.filter(
    (c) => c.state === "degraded" || c.state === "down",
  ).length;
  const checking = checks.some((c) => c.state === "checking");
  return {
    health,
    info,
    tip,
    report,
    fresh,
    lag,
    verified,
    checks,
    issues,
    checking,
  };
}
