import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { createApp, loadPublicDeployment } from "./app.js";
import { readServerConfig } from "./config.js";
import { createLogger } from "./logger.js";
import { BuilderService } from "./services/builder.js";
import { ReadService } from "./services/read.js";

const log = createLogger();
try {
  const config = readServerConfig(process.env);
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const deployment = loadPublicDeployment(config, root);
  // The index is an optional read cache. The driver connects lazily and
  // reconnects; while it is down, index routes answer STALE_INDEX.
  const read =
    config.mongodb && deployment
      ? new ReadService(
          new MongoClient(config.mongodb.uri, {
            serverSelectionTimeoutMS: 3_000,
          }).db(config.mongodb.db),
          { network: config.network, deploymentId: deployment.deploymentId },
        )
      : null;
  // Unsigned marketplace bodies come from the verified off-chain builders,
  // which read Preprod through the same configured provider.
  const builder =
    config.network === "preprod" &&
    deployment &&
    (config.provider === "gateway" || config.provider === "koios")
      ? new BuilderService(root, config.deploymentManifest)
      : null;
  const app = createApp(config, {
    root,
    deployment,
    read,
    builder,
    log: (error, requestId) =>
      log.error(
        { requestId, err: error instanceof Error ? error.name : "unknown" },
        "request failed",
      ),
  });
  // Bind to loopback; the Vite dev server proxies same-origin /api and /health.
  app.listen(config.port, "127.0.0.1", () =>
    log.info(
      {
        port: config.port,
        network: config.network,
        provider: config.provider,
        index: read ? "mongodb" : "none",
        builder: builder ? "preprod" : "none",
      },
      "server listening",
    ),
  );
} catch (error) {
  log.fatal(
    {
      reason: error instanceof Error ? error.message : "invalid configuration",
    },
    "server failed to start",
  );
  process.exitCode = 1;
}
