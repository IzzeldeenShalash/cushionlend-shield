import { Router } from "express";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { AnalyticsService } from "../services/analytics/index.js";
import { type Badge, badgeOf, badgeSvg, UNAVAILABLE } from "./badge.js";
import { paymentKeyHash } from "./read.js";
import { EmptyQuery, Hash32 } from "./schemas.js";

/**
 * Explorer, credit passport and analytics reads: recomputed from the index
 * on every request, with their coverage. Without the index they answer
 * STALE_INDEX instead of any figure.
 */
export function analyticsRouter(
  network: "preprod" | "devnet",
  analytics: AnalyticsService | null,
) {
  const router = Router();
  const need = () => {
    if (!analytics)
      throw new ApiError(
        503,
        "STALE_INDEX",
        "Analytics need the chain index, which is not available.",
        true,
      );
    return analytics;
  };
  const send = <T extends { coverage: { stale: boolean } }>(
    response: Parameters<typeof sendOk>[0],
    data: T,
  ) => sendOk(response, network, data, { stale: data.coverage.stale });
  router.get("/api/v1/analytics", async (request, response) => {
    parse(EmptyQuery, request.query);
    send(response, await need().overview());
  });
  // The embeddable badge: an image other sites may show, so it is served
  // cross-origin with a short cache. Query strings (cache busters) are ignored.
  router.get("/api/v1/credit/:address/badge.svg", async (request, response) => {
    const credential = paymentKeyHash(request.params.address);
    const svg = (status: number, badge: Badge, cache: string) =>
      response
        .status(status)
        .set({
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": cache,
          "Cross-Origin-Resource-Policy": "cross-origin",
        })
        .send(badgeSvg(badge));
    if (!analytics) return void svg(503, UNAVAILABLE, "no-store");
    const record = await analytics.credit(credential);
    svg(
      200,
      badgeOf(record.borrower),
      record.coverage.stale ? "public, max-age=60" : "public, max-age=300",
    );
  });
  router.get("/api/v1/credit/:address", async (request, response) => {
    parse(EmptyQuery, request.query);
    const address = request.params.address;
    const credential = paymentKeyHash(address);
    send(response, { address, ...(await need().credit(credential)) });
  });
  router.get("/api/v1/explorer/tx/:hash", async (request, response) => {
    parse(EmptyQuery, request.query);
    const hash = parse(Hash32, request.params.hash);
    const service = need();
    const [events, coverage] = await Promise.all([
      service.tx(hash),
      service.coverage(),
    ]);
    send(response, { txHash: hash, events, coverage });
  });
  return router;
}
