import type { AppNetwork } from "@cushionlend/shared";
import { type Response, Router } from "express";
import type { z } from "zod";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type {
  AcceptRequest,
  BuilderService,
  LoanTarget,
  WalletRequest,
} from "../services/builder.js";
import { paymentKeyHash } from "./read.js";
import {
  BuildAcceptBody,
  BuildAssignBody,
  BuildCancelBody,
  BuildLoanBody,
  BuildOfferBody,
  BuildPartialBody,
  BuildProtectionBody,
  BuildRefinanceBody,
  type WalletPlanBody,
} from "./schemas.js";

const MAX_FEE_CAP = 5_000_000n;

const ref = (text: string) => {
  const [txHash, index] = text.split("#");
  return { txHash: txHash as string, outputIndex: Number(index) };
};

function wallet(body: z.infer<typeof WalletPlanBody>): WalletRequest {
  paymentKeyHash(body.changeAddress);
  const maxFee = BigInt(body.maxFee);
  if (maxFee < 150_000n || maxFee > MAX_FEE_CAP)
    throw Object.assign(
      new ApiError(400, "INVALID_INPUT", "The fee cap must be 0.15 to 5 ADA."),
      { field: "wallet.maxFee" },
    );
  const funding = body.funding.map(ref);
  const collateral = body.collateral.map(ref);
  const keys = new Set([...body.funding, ...body.collateral]);
  if (keys.size !== body.funding.length + body.collateral.length)
    throw new ApiError(400, "INVALID_INPUT", "Funding and collateral overlap.");
  return { changeAddress: body.changeAddress, funding, collateral, maxFee };
}

const none = { kind: "None" } as const;

function acceptance(
  a: z.infer<typeof BuildAcceptBody>["acceptance"],
): AcceptRequest {
  const refs = [a.offerRef, ...a.protections.map((p) => p.ref)];
  const keys = a.protections.map((p) => p.protector);
  if (new Set(refs).size !== refs.length || new Set(keys).size !== keys.length)
    throw new ApiError(
      400,
      "INVALID_INPUT",
      "Offer and protection references and providers must be distinct.",
    );
  return {
    offer: ref(a.offerRef),
    termsHash: a.termsHash,
    stateDeposit: BigInt(a.stateDeposit),
    protections: a.protections.map((p) => ({
      ref: ref(p.ref),
      protector: p.protector,
      reserve: BigInt(p.reserve),
      premium: BigInt(p.premium),
    })),
  };
}

function loan(l: z.infer<typeof BuildLoanBody>["loan"]): LoanTarget {
  return { ref: ref(l.loanRef), loanId: l.loanId, version: BigInt(l.version) };
}

/**
 * Unsigned marketplace and agreement bodies for the connected wallet. The server never
 * signs, submits, stores or logs them; the browser's X-Ray inspects the exact
 * bytes against what the user entered before any signing request.
 */
export function buildRouter(
  network: AppNetwork,
  builder: BuilderService | null,
) {
  const router = Router();
  const need = (response: Response) => {
    if (!builder)
      throw new ApiError(
        503,
        "FEATURE_NOT_VERIFIED",
        "Transaction building is unavailable on this server.",
        true,
      );
    response.setHeader("Cache-Control", "no-store");
    return builder;
  };
  router.post("/api/v1/build/offer", async (request, response) => {
    const service = need(response);
    const body = parse(BuildOfferBody, request.body);
    const t = body.terms;
    sendOk(
      response,
      network,
      await service.postOffer(wallet(body.wallet), {
        seed_ref: none,
        principal: BigInt(t.principal),
        interest: BigInt(t.interest),
        collateral_ada: BigInt(t.collateralLovelace),
        duration_ms: BigInt(t.durationMs),
        expiry_ms: BigInt(t.expiryMs),
        min_protection: BigInt(t.minProtection),
        max_protection: BigInt(t.maxProtection),
        max_premium: BigInt(t.maxPremium),
        allowed_borrower: t.allowedBorrower
          ? { kind: "Some", value: t.allowedBorrower }
          : none,
        deposit_lovelace: BigInt(t.depositLovelace),
      }),
    );
  });
  router.post("/api/v1/build/protection", async (request, response) => {
    const service = need(response);
    const body = parse(BuildProtectionBody, request.body);
    sendOk(
      response,
      network,
      await service.postProtection(wallet(body.wallet), {
        lenderOffer: ref(body.offerRef),
        expectedTermsHash: body.termsHash,
        terms: {
          reserve: BigInt(body.reserve),
          premium: BigInt(body.premium),
          expiry_ms: BigInt(body.expiryMs),
          deposit_lovelace: BigInt(body.depositLovelace),
        },
      }),
    );
  });
  for (const role of ["offer", "protection"] as const)
    router.post(`/api/v1/build/${role}-cancel`, async (request, response) => {
      const service = need(response);
      const body = parse(BuildCancelBody, request.body);
      sendOk(
        response,
        network,
        await service.cancel(role, wallet(body.wallet), ref(body.target)),
      );
    });
  router.post("/api/v1/build/accept", async (request, response) => {
    const service = need(response);
    const body = parse(BuildAcceptBody, request.body);
    sendOk(
      response,
      network,
      await service.accept(wallet(body.wallet), acceptance(body.acceptance)),
    );
  });
  for (const action of ["repay", "claim"] as const)
    router.post(`/api/v1/build/${action}`, async (request, response) => {
      const service = need(response);
      const body = parse(BuildLoanBody, request.body);
      sendOk(
        response,
        network,
        await service[action](wallet(body.wallet), loan(body.loan)),
      );
    });
  router.post("/api/v1/build/partial", async (request, response) => {
    const service = need(response);
    const body = parse(BuildPartialBody, request.body);
    const payment = BigInt(body.payment);
    if (payment <= 0n)
      throw new ApiError(400, "INVALID_INPUT", "The payment must be positive.");
    sendOk(
      response,
      network,
      await service.partial(wallet(body.wallet), loan(body.loan), payment),
    );
  });
  router.post("/api/v1/build/assign", async (request, response) => {
    const service = need(response);
    const body = parse(BuildAssignBody, request.body);
    const purchase = BigInt(body.purchase);
    if (purchase <= 0n)
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "The purchase must be positive.",
      );
    sendOk(
      response,
      network,
      await service.assign(
        wallet(body.wallet),
        loan(body.loan),
        body.position,
        purchase,
      ),
    );
  });
  router.post("/api/v1/build/refinance", async (request, response) => {
    const service = need(response);
    const body = parse(BuildRefinanceBody, request.body);
    sendOk(
      response,
      network,
      await service.refinance(
        wallet(body.wallet),
        loan(body.loan),
        acceptance(body.acceptance),
      ),
    );
  });
  return router;
}
