import { Router } from "express";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import {
  type AnomalyOptions,
  AnomalyService,
} from "../services/analytics/anomaly.js";
import type { AnalyticsService } from "../services/analytics/index.js";
import { EmptyQuery, Hash32 } from "./schemas.js";

/**
 * The X-Ray's learned anomaly check: one indexed transaction scored by an
 * isolation forest trained lazily on the index and cached. Without the
 * index it answers STALE_INDEX; with too little history it says so.
 */
export function anomalyRouter(
  network: "preprod" | "devnet",
  analytics: AnalyticsService | null,
  options: AnomalyOptions = {},
) {
  const router = Router();
  const service = analytics
    ? new AnomalyService(
        analytics.db,
        analytics.scope,
        () => analytics.coverage(),
        options,
      )
    : null;
  router.get("/api/v1/analytics/anomaly/:hash", async (request, response) => {
    parse(EmptyQuery, request.query);
    const hash = parse(Hash32, request.params.hash);
    if (!service)
      throw new ApiError(
        503,
        "STALE_INDEX",
        "Analytics need the chain index, which is not available.",
        true,
      );
    const data = await service.check(hash);
    sendOk(response, network, data, { stale: data.coverage.stale });
  });
  return router;
}
