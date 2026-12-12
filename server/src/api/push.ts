import { Router } from "express";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { PushService } from "../services/push.js";
import {
  DigestProofBody,
  DigestQuery,
  PushChallengeBody,
  PushDeviceBody,
  PushSubscribeBody,
  PushUnsubscribeBody,
} from "./push-schemas.js";
import { EmptyQuery } from "./schemas.js";

/**
 * Phone push and the weekly digest. Registering a device or opting in needs
 * a CIP-8 proof of the address over a server nonce, like the leaderboard;
 * the digest itself is public index data, like the credit passport.
 * Nothing here signs, holds funds or changes any ledger state.
 */
export function pushRouter(
  network: "preprod" | "devnet",
  push: PushService | null,
  configured: { push: boolean; telegram: boolean },
) {
  const router = Router();
  // Without the index there is nothing to store subscriptions in or to
  // build a digest from; a feature that is not configured is refused by
  // the service itself.
  const need = () => {
    if (!push)
      throw new ApiError(
        503,
        "STALE_INDEX",
        "The chain index is not available.",
        true,
      );
    return push;
  };

  router.get("/api/v1/push/config", (request, response) => {
    parse(EmptyQuery, request.query);
    response.setHeader("Cache-Control", "no-store");
    if (push) {
      const c = push.config();
      return sendOk(response, network, {
        ...c,
        reason: c.push.enabled
          ? null
          : "Phone notifications are not configured on this server.",
      });
    }
    sendOk(response, network, {
      push: { enabled: false, publicKey: null },
      digest: { enabled: false },
      telegram: { enabled: false, bot: null },
      reason:
        configured.push || configured.telegram
          ? "Notifications need the chain index, which is not available."
          : "Phone notifications are not configured on this server.",
    });
  });
  router.post("/api/v1/push/challenges", async (request, response) => {
    const service = need();
    const body = parse(PushChallengeBody, request.body);
    sendOk(
      response,
      network,
      await service.challenge(body.address, body.action),
    );
  });
  router.post("/api/v1/push/subscribe", async (request, response) => {
    const service = need();
    const { subscription, ...proof } = parse(PushSubscribeBody, request.body);
    sendOk(response, network, await service.subscribe(proof, subscription));
  });
  router.post("/api/v1/push/unsubscribe", async (request, response) => {
    const service = need();
    const { endpoint, ...proof } = parse(PushUnsubscribeBody, request.body);
    sendOk(response, network, await service.unsubscribe(proof, endpoint));
  });
  router.post("/api/v1/push/device", async (request, response) => {
    const service = need();
    const body = parse(PushDeviceBody, request.body);
    sendOk(response, network, await service.deviceStatus(body.endpoint));
  });

  router.get("/api/v1/digest", async (request, response) => {
    const service = need();
    const query = parse(DigestQuery, request.query);
    sendOk(response, network, await service.digest(query.address));
  });
  router.get("/api/v1/digest/status", async (request, response) => {
    const service = need();
    const query = parse(DigestQuery, request.query);
    sendOk(response, network, await service.digestStatus(query.address));
  });
  router.post("/api/v1/digest/opt-in", async (request, response) => {
    const service = need();
    const body = parse(DigestProofBody, request.body);
    sendOk(response, network, await service.digestOptIn(body));
  });
  router.post("/api/v1/digest/opt-out", async (request, response) => {
    const service = need();
    const body = parse(DigestProofBody, request.body);
    sendOk(response, network, await service.digestOptOut(body));
  });
  router.post("/api/v1/digest/telegram", async (request, response) => {
    const service = need();
    const body = parse(DigestProofBody, request.body);
    response.setHeader("Cache-Control", "no-store");
    sendOk(response, network, await service.telegramCode(body));
  });
  return router;
}
