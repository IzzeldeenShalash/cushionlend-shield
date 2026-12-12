import express from "express";
import helmet from "helmet";
import { readAiConfig } from "./ai/config.js";
import { CreditWordingService } from "./ai/credit-summary.js";
import { DescribeService } from "./ai/describe.js";
import { DocsIndex } from "./ai/docs-index.js";
import { GuideService } from "./ai/guide-service.js";
import { AssistantService } from "./ai/service.js";
import { analyticsRouter } from "./api/analytics.js";
import { anomalyRouter } from "./api/anomaly.js";
import { assistantRouter } from "./api/assistant.js";
import { buildRouter } from "./api/build.js";
import { chainRouter } from "./api/chain.js";
import { creditWordingRouter } from "./api/credit-wording.js";
import { describeRouter } from "./api/describe.js";
import { eventsRouter } from "./api/events.js";
import { healthRouter } from "./api/health.js";
import { leaderboardRouter } from "./api/leaderboard.js";
import { listingsRouter } from "./api/listings.js";
import { openApiDocument } from "./api/openapi.js";
import { pricingRouter } from "./api/pricing.js";
import { pushRouter } from "./api/push.js";
import {
  type PublicDeployment,
  publicDeployment,
  readRouter,
} from "./api/read.js";
import { requestsRouter } from "./api/requests.js";
import { reservesRouter } from "./api/reserves.js";
import { simulateRouter } from "./api/simulate.js";
import type { ServerConfig } from "./config.js";
import { errorHandler, notFound, requestId } from "./middleware/envelope.js";
import {
  boundedQuery,
  deadline,
  rateLimit,
  scopedCors,
} from "./middleware/guard.js";
import { cachedProvider } from "./provider/cache.js";
import { type ChainProvider, koiosSubsetProvider } from "./provider/preprod.js";
import { AnalyticsService } from "./services/analytics/index.js";
import { PricingService } from "./services/analytics/pricing.js";
import type { BuilderService } from "./services/builder.js";
import { LeaderboardService } from "./services/leaderboard.js";
import { ListingService } from "./services/listings.js";
import { PushService } from "./services/push.js";
import type { ReadService } from "./services/read.js";
import { RequestService } from "./services/requests.js";
import { ReservesService } from "./services/reserves.js";

export type AppOptions = {
  /** Repository root used to resolve the deployment manifest. */
  root: string;
  log?: (error: unknown, requestId: string) => void;
  /** Override the chain provider (tests); defaults to the configured one. */
  provider?: ChainProvider | null;
  /** Indexed read service; null when no MongoDB cache is configured. */
  read?: ReadService | null;
  /** Override the public deployment (tests); defaults to the manifest. */
  deployment?: PublicDeployment | null;
  /** Per-client limits per minute (tests lower them). */
  limits?: { read?: number; evaluate?: number; events?: number };
  events?: Parameters<typeof eventsRouter>[2];
  /** Unsigned marketplace builder; null disables /api/v1/build. */
  builder?: BuilderService | null;
  /**
   * Signed, nonbinding position listings; by default on the read index's
   * database, bound to the configured client origin as the signing domain.
   */
  listings?: ListingService | null;
  /** Opt-in public leaderboard; by default on the read index's database. */
  leaderboard?: LeaderboardService | null;
  /** Loan request board; by default on the read index's database. */
  requests?: RequestService | null;
  /**
   * Phone push and the weekly digest; by default on the read index's
   * database, with the configured VAPID keys (none: push is off).
   */
  push?: PushService | null;
  /** Local AI assistant; defaults to the configured (or disabled) model. */
  assistant?: AssistantService;
  guide?: GuideService;
  /** Rewording of pre-signing summaries; defaults to the assistant's model. */
  describer?: DescribeService;
};

/** The provider selected by configuration, behind the read cache. */
export function configuredProvider(config: ServerConfig): ChainProvider | null {
  if (config.provider === "koios")
    return cachedProvider(
      koiosSubsetProvider({
        baseUrl: "https://preprod.koios.rest/api/v1/",
        token: config.koiosToken,
      }),
    );
  if (config.provider === "gateway")
    return cachedProvider(
      koiosSubsetProvider({ baseUrl: config.gatewayUrl.href }),
    );
  return null;
}

/** Public script identity, or null when the manifest is missing or invalid. */
export function loadPublicDeployment(config: ServerConfig, root: string) {
  try {
    return publicDeployment(root, config.deploymentManifest);
  } catch {
    return null;
  }
}

/** Express application: health, read API, evaluation, events and OpenAPI. */
export function createApp(config: ServerConfig, options: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  // Only a proxy on this machine may name the client (TRUST_PROXY=loopback).
  app.set("trust proxy", config.behindProxy ? "loopback" : false);
  app.use(requestId);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: "same-origin" },
    }),
  );
  app.use(scopedCors(config.clientOrigin));
  app.use(express.json({ limit: "64kb", strict: true }));
  app.use(healthRouter(config, options.root, options.read ?? null));

  const provider =
    options.provider === undefined
      ? configuredProvider(config)
      : options.provider;
  const read = options.read ?? null;
  const deployment =
    options.deployment === undefined
      ? loadPublicDeployment(config, options.root)
      : options.deployment;
  const limits = { read: 300, evaluate: 20, events: 30, ...options.limits };
  const listings =
    options.listings !== undefined
      ? options.listings
      : read
        ? new ListingService(read.db, read.scope, config.clientOrigin)
        : null;
  const listingWrites = rateLimit({
    name: "listing",
    limit: limits.evaluate,
    windowMs: 60_000,
  });
  const leaderboard =
    options.leaderboard !== undefined
      ? options.leaderboard
      : read
        ? new LeaderboardService(read.db, read.scope)
        : null;
  const leaderboardWrites = rateLimit({
    name: "leaderboard",
    limit: limits.evaluate,
    windowMs: 60_000,
  });
  const push =
    options.push !== undefined
      ? options.push
      : read
        ? new PushService(read.db, read.scope, {
            vapid: config.push ?? null,
            origin: config.clientOrigin,
          })
        : null;
  const pushWrites = rateLimit({
    name: "push",
    limit: limits.evaluate,
    windowMs: 60_000,
  });

  const requests =
    options.requests !== undefined
      ? options.requests
      : read
        ? new RequestService(read.db, read.scope)
        : null;
  const requestWrites = rateLimit({
    name: "requests",
    limit: limits.evaluate,
    windowMs: 60_000,
  });

  app.use("/api/v1", boundedQuery());
  // Long-lived streams first: they are limited by connection attempts and
  // open streams, not by the request deadline.
  app.use(
    "/api/v1/events",
    rateLimit({ name: "events", limit: limits.events, windowMs: 60_000 }),
  );
  app.use(eventsRouter(config, read, options.events));
  app.use(
    "/api/v1/evaluate",
    rateLimit({ name: "evaluate", limit: limits.evaluate, windowMs: 60_000 }),
  );
  app.use(
    "/api/v1/build",
    rateLimit({ name: "build", limit: limits.evaluate, windowMs: 60_000 }),
    deadline(90_000),
  );
  app.use(/^\/api\/v1\/listing(?:s|-challenges)/, (request, response, next) =>
    request.method === "GET" ? next() : listingWrites(request, response, next),
  );
  app.use("/api/v1/leaderboard", (request, response, next) =>
    request.method === "GET"
      ? next()
      : leaderboardWrites(request, response, next),
  );
  app.use("/api/v1/requests", (request, response, next) =>
    request.method === "GET" ? next() : requestWrites(request, response, next),
  );
  app.use(/^\/api\/v1\/(?:push|digest)/, (request, response, next) =>
    request.method === "GET" ? next() : pushWrites(request, response, next),
  );
  app.use(
    "/api/v1",
    rateLimit({ name: "read", limit: limits.read, windowMs: 60_000 }),
  );
  // The local model may take longer than a read; it has its own timeout.
  app.use(
    "/api/v1/assistant/explain",
    rateLimit({ name: "assistant", limit: limits.evaluate, windowMs: 60_000 }),
  );
  app.use(/^\/api\/v1\/(?!build\/|assistant\/explain)/, deadline(20_000));
  const spec = openApiDocument();
  app.get("/api/v1/openapi.json", (_request, response) => {
    response.json(spec);
  });
  app.use(chainRouter(config, provider));
  app.use(readRouter(config, deployment, read, provider));
  app.use(buildRouter(config.network, options.builder ?? null));
  app.use(listingsRouter(config.network, listings));
  app.use(leaderboardRouter(config.network, leaderboard));
  app.use(requestsRouter(config.network, requests));
  app.use(
    pushRouter(config.network, push, {
      push: Boolean(config.push),
      telegram: Boolean(config.telegram),
    }),
  );
  app.use(simulateRouter(config.network));
  const assistant =
    options.assistant ??
    new AssistantService(config.ai ?? readAiConfig({ AI_ENABLED: "false" }));
  const analytics = read
    ? new AnalyticsService(read.db, read.scope, read)
    : null;
  const guide =
    options.guide ??
    new GuideService(
      assistant.config,
      analytics
        ? async () => {
            const a = await analytics.overview();
            return {
              agreementsOpened: a.agreements.originated,
              agreementsActive: a.agreements.active,
              agreementsRepaid: a.agreements.repaid,
              agreementsDefaulted: a.agreements.defaulted,
              agreementsRefinanced: a.agreements.refinanced,
              openOffers: a.openOffers,
              openProtection: a.openProtection,
              collateralLockedAda: (
                Number(a.activeCollateralLovelace) / 1e6
              ).toFixed(6),
              indexComplete: a.coverage.complete,
            };
          }
        : null,
      DocsIndex.load(options.root),
    );
  for (const path of ["/api/v1/assistant/explain", "/api/v1/assistant/ask"])
    app.use(path, deadline(assistant.config.timeoutMs + 10_000));
  app.use(assistantRouter(config.network, assistant, guide));
  app.use(
    "/api/v1/assistant/describe",
    deadline(assistant.config.timeoutMs + 10_000),
  );
  app.use(
    describeRouter(
      config.network,
      options.describer ?? new DescribeService(assistant.config),
    ),
  );
  app.use(analyticsRouter(config.network, analytics));
  app.use(
    pricingRouter(
      config.network,
      analytics ? new PricingService(analytics) : null,
    ),
  );
  app.use(
    creditWordingRouter(
      config.network,
      new CreditWordingService(assistant.config),
    ),
  );
  app.use(anomalyRouter(config.network, analytics));
  app.use(
    reservesRouter(
      config.network,
      read ? new ReservesService(read.db, read.scope, read, deployment) : null,
    ),
  );
  app.use(notFound);
  app.use(errorHandler(options.log ?? (() => undefined)));
  return app;
}
