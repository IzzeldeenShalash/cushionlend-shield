import {
  type LabInput,
  labPoint,
  payoffCurve,
  recoveryCurve,
} from "@cushionlend/shared";
import { Router } from "express";
import type { z } from "zod";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import { EmptyQuery, LabBody } from "./schemas.js";

export const LAB_ASSUMPTIONS = [
  "Model inputs only: no live price, prediction or chain data is used, and nothing here is used for settlement.",
  "All values are in one quote currency; base units are converted with the stated decimals before any price is applied.",
  "On default the lender takes the collateral and the reserves in kind; selling the ADA costs the haircut (slippage and fees).",
  "The borrower pays the protection premiums; protector payoffs subtract the stated costs.",
  "A strategic default can be rational when the collateral is worth less than the debt; an over-recovering lender keeps the surplus.",
];

/** The validated request body as the shared math's input. */
export function labInput(body: z.infer<typeof LabBody>): LabInput {
  return {
    ...body,
    principal: BigInt(body.principal),
    debt: BigInt(body.debt),
    collateralLovelace: BigInt(body.collateralLovelace),
    protectors: body.protectors.map((p) => ({
      ...p,
      remainingReserve: BigInt(p.remainingReserve),
      premium: BigInt(p.premium),
    })),
  };
}

/** POST /api/v1/simulate/lab: the Risk Lab point and curves (MCP F15). */
export function simulateRouter(network: "preprod" | "devnet") {
  const router = Router();
  router.post("/api/v1/simulate/lab", (request, response) => {
    parse(EmptyQuery, request.query);
    const body = parse(LabBody, request.body);
    const input = labInput(body);
    try {
      sendOk(response, network, {
        point: labPoint(input),
        recovery: recoveryCurve(input),
        payoff: payoffCurve(input),
        assumptions: LAB_ASSUMPTIONS,
      });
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
