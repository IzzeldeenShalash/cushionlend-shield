import { Router } from "express";
import type { GuideService } from "../ai/guide-service.js";
import type { AssistantService } from "../ai/service.js";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import { AssistantBody, EmptyQuery, GuideBody } from "./schemas.js";
import { labInput } from "./simulate.js";

/**
 * Local AI Risk Assistant (MCP F21). Read-only: it explains one scenario
 * from deterministic facts. It has no tools, no signing, no wallet data and
 * no network beyond the loopback model.
 */
export function assistantRouter(
  network: "preprod" | "devnet",
  assistant: AssistantService,
  guide: GuideService,
) {
  const router = Router();
  // The Shield Assistant: the app's guide, from public facts only.
  router.post("/api/v1/assistant/ask", async (request, response) => {
    parse(EmptyQuery, request.query);
    const body = parse(GuideBody, request.body);
    sendOk(
      response,
      network,
      await guide.ask(body.question, body.page, body.useModel, body.history),
    );
  });
  router.get("/api/v1/assistant/status", async (request, response) => {
    parse(EmptyQuery, request.query);
    sendOk(response, network, await assistant.status());
  });
  router.post("/api/v1/assistant/explain", async (request, response) => {
    parse(EmptyQuery, request.query);
    const body = parse(AssistantBody, request.body);
    try {
      sendOk(
        response,
        network,
        await assistant.explain(
          body.question,
          labInput(body.scenario),
          body.useModel,
        ),
      );
    } catch (error) {
      if (error instanceof RangeError || error instanceof TypeError)
        throw new ApiError(
          422,
          "INVALID_INPUT",
          "The scenario is outside the protocol bounds.",
        );
      throw error;
    }
  });
  return router;
}
