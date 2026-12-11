import { Router } from "express";
import { DescribeBody, type DescribeService } from "../ai/describe.js";
import { sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import { EmptyQuery } from "./schemas.js";

/**
 * Plain rewording of a pre-signing summary by the local model. Read-only: it
 * sees the browser's own summary text and figures, never an address, a hash
 * or the transaction body, and it cannot act.
 */
export function describeRouter(
  network: "preprod" | "devnet",
  describer: DescribeService,
) {
  const router = Router();
  router.post("/api/v1/assistant/describe", async (request, response) => {
    parse(EmptyQuery, request.query);
    const body = parse(DescribeBody, request.body);
    sendOk(response, network, await describer.describe(body));
  });
  return router;
}
