import { Router } from "express";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { ListingService } from "../services/listings.js";
import {
  CreateListingBody,
  DeleteListingBody,
  Hash32,
  ListingChallengeBody,
  ListingsQuery,
} from "./schemas.js";

const unavailable = () =>
  new ApiError(503, "STALE_INDEX", "The listing index is not available.", true);

/**
 * Nonbinding position listings: signed metadata only. Nothing here holds
 * funds, signs, submits or changes any ledger state.
 */
export function listingsRouter(
  network: "preprod" | "devnet",
  listings: ListingService | null,
) {
  const router = Router();
  const need = () => {
    if (!listings) throw unavailable();
    return listings;
  };
  router.post("/api/v1/listing-challenges", async (request, response) => {
    const service = need();
    const body = parse(ListingChallengeBody, request.body);
    sendOk(
      response,
      network,
      await service.challenge(body.wallet, body.action, body.listingId),
    );
  });
  router.post("/api/v1/listings", async (request, response) => {
    const service = need();
    const body = parse(CreateListingBody, request.body);
    const role =
      body.role === "lender"
        ? body.index === null
          ? ({ role: "lender", index: null } as const)
          : null
        : body.index === null
          ? null
          : ({ role: "protector", index: body.index } as const);
    if (!role)
      throw Object.assign(
        new ApiError(
          400,
          "INVALID_INPUT",
          "A protector listing needs a slot; a lender listing none.",
        ),
        { field: "index" },
      );
    if (BigInt(body.price) <= 0n)
      throw Object.assign(
        new ApiError(400, "INVALID_INPUT", "The price must be positive."),
        { field: "price" },
      );
    response.status(201);
    sendOk(response, network, await service.create({ ...body, ...role }));
  });
  router.get("/api/v1/listings", async (request, response) => {
    const service = need();
    const query = parse(ListingsQuery, request.query);
    sendOk(response, network, {
      items: await service.list({
        ...query,
        includeStale: query.includeStale === "true",
      }),
    });
  });
  router.get("/api/v1/listings/:id", async (request, response) => {
    const service = need();
    const id = parse(Hash32, request.params.id);
    sendOk(response, network, await service.get(id));
  });
  router.delete("/api/v1/listings/:id", async (request, response) => {
    const service = need();
    const id = parse(Hash32, request.params.id);
    const body = parse(DeleteListingBody, request.body);
    sendOk(response, network, await service.remove(id, body));
  });
  return router;
}
