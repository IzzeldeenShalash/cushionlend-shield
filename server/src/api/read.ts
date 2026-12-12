import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { interestComparison, simulateRisk } from "@cushionlend/shared";
import { bech32 } from "@scure/base";
import { type Response, Router } from "express";
import type { ServerConfig } from "../config.js";
import { loadDeployment } from "../indexer/lanes.js";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { boundedQuery, parse } from "../middleware/guard.js";
import type { ChainProvider } from "../provider/preprod.js";
import type { ReadService } from "../services/read.js";
import { testPaymentAddress } from "./chain.js";
import {
  EmptyQuery,
  EvaluateBody,
  Hash32,
  LoansQuery,
  OffersQuery,
  OutputRef,
  ProtectionQuery,
  SimulateBody,
} from "./schemas.js";

export type PublicDeployment = {
  deploymentId: string;
  lanes: {
    lane: "native" | "programmable";
    vaultAddress: string;
    loanAuthPolicy: string;
    principalUnit: string | null;
  }[];
};

/** Public script identity from the verified manifest; nothing secret is in it. */
export function publicDeployment(
  root: string,
  manifestPath: string,
): PublicDeployment {
  const deployment = loadDeployment(root, manifestPath);
  const manifest = JSON.parse(
    readFileSync(resolve(root, manifestPath), "utf8"),
  ) as Record<string, { principalUnit?: string } | undefined>;
  return {
    deploymentId: deployment.deploymentId,
    lanes: deployment.lanes.map((lane) => ({
      lane: lane.name,
      vaultAddress: lane.custodyAddress,
      loanAuthPolicy: lane.identity.scriptHash,
      principalUnit: manifest[lane.name]?.principalUnit ?? null,
    })),
  };
}

/** Payment key hash of a canonical test address; script payment parts are refused. */
export function paymentKeyHash(address: string): string {
  testPaymentAddress(address);
  const bytes = bech32.fromWords(
    bech32.decode(address as `${string}1${string}`, 200).words,
  );
  if (((bytes[0] ?? 0) >> 4) & 1)
    throw new ApiError(
      400,
      "INVALID_INPUT",
      "Expected a key-hash payment address.",
    );
  return Buffer.from(bytes.slice(1, 29)).toString("hex");
}

const indexMissing = () =>
  new ApiError(503, "STALE_INDEX", "The chain index is not available.", true);

export function readRouter(
  config: ServerConfig,
  deployment: PublicDeployment | null,
  read: ReadService | null,
  provider: ChainProvider | null,
) {
  const router = Router();
  router.use("/api/v1", boundedQuery());
  const need = () => {
    if (!read) throw indexMissing();
    return read;
  };
  const answer = async <T>(
    response: Response,
    data: T,
    withFreshness = true,
  ) => {
    const freshness = withFreshness && read ? await read.freshness() : null;
    sendOk(
      response,
      config.network,
      freshness ? { ...data, freshness } : data,
      freshness ? { stale: freshness.stale } : undefined,
    );
  };

  router.get("/api/v1/network", async (request, response) => {
    parse(EmptyQuery, request.query);
    if (!deployment)
      throw new ApiError(
        503,
        "PROVIDER_UNAVAILABLE",
        "The deployment manifest is not available.",
        true,
      );
    const freshness = read
      ? await read.freshness()
      : {
          indexedHeight: null,
          tipHeight: null,
          stale: true,
          staleReason: "The chain index is not available.",
          coverageStartHeight: null,
        };
    // The indexed block's slot and hash, for "data as of block N" labels.
    const index = read ? await read.indexTip() : null;
    sendOk(
      response,
      config.network,
      {
        network: config.network,
        provider: config.provider,
        ...deployment,
        freshness,
        index,
      },
      { stale: freshness.stale },
    );
  });

  router.get("/api/v1/offers", async (request, response) => {
    const query = parse(OffersQuery, request.query);
    await answer(response, await need().offers(query));
  });

  router.get("/api/v1/offers/:ref", async (request, response) => {
    parse(EmptyQuery, request.query);
    const ref = parse(OutputRef, request.params.ref);
    const offer = await need().offer(ref);
    if (!offer)
      throw new ApiError(404, "NOT_FOUND", "No indexed offer at that output.");
    // Current existence is checked on chain; an indexed open offer can be spent already.
    let live: boolean | null = null;
    if (provider && offer.status === "open") {
      try {
        live = await provider.outputExists(ref);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status === 400) throw error;
      }
    }
    await answer(response, { offer, live });
  });

  router.get("/api/v1/protection-offers", async (request, response) => {
    const query = parse(ProtectionQuery, request.query);
    await answer(response, await need().protection(query));
  });

  router.get("/api/v1/loans", async (request, response) => {
    const query = parse(LoansQuery, request.query);
    if (query.role && !query.address)
      throw Object.assign(
        new ApiError(400, "INVALID_INPUT", "A role filter needs an address."),
        { field: "address" },
      );
    const credential = query.address ? paymentKeyHash(query.address) : null;
    await answer(response, await need().loans(query, credential));
  });

  router.get("/api/v1/loans/:id", async (request, response) => {
    parse(EmptyQuery, request.query);
    const id = parse(Hash32, request.params.id);
    const loan = await need().loan(id);
    if (!loan)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "No indexed agreement with that ID.",
      );
    await answer(response, loan);
  });

  router.get("/api/v1/wallet/:address/positions", async (request, response) => {
    parse(EmptyQuery, request.query);
    const address = request.params.address;
    const credential = paymentKeyHash(address);
    await answer(response, {
      address,
      paymentKeyHash: credential,
      ...(await need().positions(credential)),
    });
  });

  router.post("/api/v1/evaluate", async (request, response) => {
    parse(EmptyQuery, request.query);
    const body = parse(EvaluateBody, request.body);
    if (!provider)
      throw new ApiError(
        503,
        "PROVIDER_UNAVAILABLE",
        "No chain provider is configured.",
        true,
      );
    // The CBOR is evaluated only: never signed, stored or logged.
    sendOk(response, config.network, {
      budgets: await provider.evaluate(body.cbor),
    });
  });

  router.post("/api/v1/simulate", (request, response) => {
    parse(EmptyQuery, request.query);
    const body = parse(SimulateBody, request.body);
    let risk: ReturnType<typeof simulateRisk>;
    try {
      risk = simulateRisk({
        ...body,
        debt: BigInt(body.debt),
        collateralLovelace: BigInt(body.collateralLovelace),
        protectors: body.protectors.map((p) => ({
          ...p,
          remainingReserve: BigInt(p.remainingReserve),
          premium: BigInt(p.premium),
        })),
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
    sendOk(response, config.network, {
      risk,
      assumptions: [
        "Values are in one quote currency at the given prices and are never used for settlement.",
        "Collateral recovery applies the haircut to the ADA value.",
        "Protector reserves pay up to the remaining debt; at most three protectors.",
      ],
    });
  });

  return router;
}

export { interestComparison };
