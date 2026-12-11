import { Router } from "express";
import type { CreditWordingService } from "../ai/credit-summary.js";
import { sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import { CreditWordingBody, EmptyQuery } from "./schemas.js";

/**
 * Opt-in wording of a credit passport summary by the local model. The body
 * is a strict object of bounded counts, amounts and asset names: an
 * address, a hash or any extra field is refused before anything runs. It
 * sits under /assistant/explain so it shares that route's limit and model
 * deadline.
 */
export function creditWordingRouter(
  network: "preprod" | "devnet",
  wording: CreditWordingService,
) {
  const router = Router();
  router.post(
    "/api/v1/assistant/explain/credit-summary",
    async (request, response) => {
      parse(EmptyQuery, request.query);
      const body = parse(CreditWordingBody, request.body);
      sendOk(
        response,
        network,
        await wording.word(body.summary, body.useModel),
      );
    },
  );
  return router;
}
