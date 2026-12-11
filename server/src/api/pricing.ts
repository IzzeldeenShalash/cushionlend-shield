import { Router } from "express";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { PricingService } from "../services/analytics/pricing.js";
import { PricingQuery } from "./schemas.js";

/**
 * Pricing history for lenders and protectors: rates of comparable indexed
 * agreements by outcome, computed per request with coverage. Without the
 * index it answers STALE_INDEX instead of any figure.
 */
export function pricingRouter(
  network: "preprod" | "devnet",
  pricing: PricingService | null,
) {
  const router = Router();
  router.get("/api/v1/analytics/pricing", async (request, response) => {
    const query = parse(PricingQuery, request.query);
    if (!pricing)
      throw new ApiError(
        503,
        "STALE_INDEX",
        "Pricing history needs the chain index, which is not available.",
        true,
      );
    const data = await pricing.history(query.unit, query.termDays);
    sendOk(response, network, data, { stale: data.coverage.stale });
  });
  return router;
}
