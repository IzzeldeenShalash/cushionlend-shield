import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { Router } from "express";
import type { ServerConfig } from "../config.js";
import { ApiError, sendOk } from "../middleware/envelope.js";
import type { ReadService } from "../services/read.js";

/** Public, credential-free view of the configured provider. */
export function providerLabel(config: ServerConfig) {
  return config.provider;
}

/**
 * Liveness (`/health`) reports only that the process serves requests.
 * Readiness (`/health/ready`) additionally requires the deployment manifest
 * and, when a MongoDB index is configured, a reachable and current index:
 * while the database is down or the indexer has stopped advancing, the
 * indexed routes answer STALE_INDEX and readiness says so too.
 */
export function healthRouter(
  config: ServerConfig,
  root: string,
  read: ReadService | null = null,
) {
  const router = Router();
  router.get("/health", (_request, response) => {
    sendOk(response, config.network, {
      status: "ok",
      network: config.network,
      provider: providerLabel(config),
    });
  });
  router.get("/health/ready", async (_request, response, next) => {
    try {
      await access(resolve(root, config.deploymentManifest));
    } catch {
      next(
        new ApiError(
          503,
          "PROVIDER_UNAVAILABLE",
          "The deployment manifest is not available.",
          true,
        ),
      );
      return;
    }
    let index:
      | { indexedHeight: number | null; tipHeight: number | null }
      | "none" = "none";
    if (read) {
      let freshness: Awaited<ReturnType<ReadService["freshness"]>>;
      try {
        freshness = await read.freshness();
      } catch {
        next(
          new ApiError(
            503,
            "STALE_INDEX",
            "The index database is unreachable.",
            true,
          ),
        );
        return;
      }
      if (freshness.stale) {
        next(
          new ApiError(
            503,
            "STALE_INDEX",
            freshness.staleReason ?? "The index is stale.",
            true,
          ),
        );
        return;
      }
      index = {
        indexedHeight: freshness.indexedHeight,
        tipHeight: freshness.tipHeight,
      };
    }
    sendOk(response, config.network, {
      status: "ready",
      network: config.network,
      provider: providerLabel(config),
      deploymentManifest: config.deploymentManifest,
      index,
    });
  });
  return router;
}
