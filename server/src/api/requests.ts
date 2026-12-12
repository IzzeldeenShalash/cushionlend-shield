import { Router } from "express";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { RequestService } from "../services/requests.js";
import {
  CancelRequestBody,
  CreateRequestBody,
  RequestChallengeBody,
  RequestId,
  RequestsQuery,
} from "./schemas.js";

const unavailable = () =>
  new ApiError(
    503,
    "STALE_INDEX",
    "The loan request board is not available.",
    true,
  );

/**
 * The loan request board: borrowers' nonbinding, off-chain requests.
 * Reading is public; posting and cancelling need a CIP-8 proof of the
 * address over a server nonce. Nothing here signs, holds funds or changes
 * any ledger state.
 */
export function requestsRouter(
  network: "preprod" | "devnet",
  requests: RequestService | null,
) {
  const router = Router();
  const need = () => {
    if (!requests) throw unavailable();
    return requests;
  };
  router.get("/api/v1/requests", async (request, response) => {
    const service = need();
    const query = parse(RequestsQuery, request.query);
    sendOk(response, network, await service.list(query));
  });
  router.post("/api/v1/requests/challenges", async (request, response) => {
    const service = need();
    const body = parse(RequestChallengeBody, request.body);
    sendOk(
      response,
      network,
      await service.challenge(
        body.address,
        body.action,
        body.terms,
        body.requestId,
      ),
    );
  });
  router.post("/api/v1/requests", async (request, response) => {
    const service = need();
    const { terms, ...proof } = parse(CreateRequestBody, request.body);
    const created = await service.create(proof, terms);
    response.status(201);
    sendOk(response, network, created);
  });
  router.delete("/api/v1/requests/:id", async (request, response) => {
    const service = need();
    const id = parse(RequestId, request.params.id);
    const body = parse(CancelRequestBody, request.body);
    sendOk(response, network, await service.cancel(id, body));
  });
  return router;
}
