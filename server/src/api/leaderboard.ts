import { Router } from "express";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { LeaderboardService } from "../services/leaderboard.js";
import {
  EmptyQuery,
  LeaderboardChallengeBody,
  LeaderboardProofBody,
  LeaderboardStatusQuery,
} from "./schemas.js";

const unavailable = () =>
  new ApiError(
    503,
    "STALE_INDEX",
    "The leaderboard index is not available.",
    true,
  );

/**
 * The opt-in public leaderboard. Joining or leaving needs a CIP-8 proof of
 * the address over a server nonce; reading is public. Nothing here signs,
 * holds funds or changes any ledger state.
 */
export function leaderboardRouter(
  network: "preprod" | "devnet",
  leaderboard: LeaderboardService | null,
) {
  const router = Router();
  const need = () => {
    if (!leaderboard) throw unavailable();
    return leaderboard;
  };
  router.get("/api/v1/leaderboard", async (request, response) => {
    const service = need();
    parse(EmptyQuery, request.query);
    sendOk(response, network, await service.board());
  });
  router.get("/api/v1/leaderboard/status", async (request, response) => {
    const service = need();
    const query = parse(LeaderboardStatusQuery, request.query);
    sendOk(response, network, await service.status(query.address));
  });
  router.post("/api/v1/leaderboard/challenges", async (request, response) => {
    const service = need();
    const body = parse(LeaderboardChallengeBody, request.body);
    sendOk(
      response,
      network,
      await service.challenge(body.address, body.action),
    );
  });
  router.post("/api/v1/leaderboard/opt-in", async (request, response) => {
    const service = need();
    const body = parse(LeaderboardProofBody, request.body);
    sendOk(response, network, await service.optIn(body));
  });
  router.post("/api/v1/leaderboard/opt-out", async (request, response) => {
    const service = need();
    const body = parse(LeaderboardProofBody, request.body);
    sendOk(response, network, await service.optOut(body));
  });
  return router;
}
