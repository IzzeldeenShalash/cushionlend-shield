import { readAppNetwork } from "@cushionlend/shared";
import { type AiConfig, readAiConfig } from "./ai/config.js";
import {
  type PushConfig,
  readPushConfig,
  readTelegramConfig,
  type TelegramConfig,
} from "./push/config.js";

type Provider =
  | { network: "preprod"; provider: "koios"; koiosToken?: string }
  | { network: "preprod"; provider: "gateway"; gatewayUrl: URL }
  | { network: "devnet"; provider: "yaci"; indexerUrl: URL };

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

export type ServerConfig = Provider & {
  port: number;
  clientOrigin: string;
  deploymentManifest: string;
  /** Optional read cache. Without it, direct provider reads still work. */
  mongodb: { uri: string; db: string } | null;
  /** Local AI assistant settings; absent means disabled. */
  ai?: AiConfig;
  /** Phone push (VAPID keys); absent or null means disabled. */
  push?: PushConfig | null;
  /** Telegram digest bot; absent or null means disabled. */
  telegram?: TelegramConfig | null;
  /**
   * True when a reverse proxy on this machine forwards every request. Client
   * addresses then come from the proxy's X-Forwarded-For, trusted only from a
   * loopback peer; otherwise that header is ignored.
   */
  behindProxy?: boolean;
};

/** TRUST_PROXY: blank or "false" (direct), or "loopback" (a local proxy). */
function readBehindProxy(env: Readonly<NodeJS.ProcessEnv>) {
  const value = env.TRUST_PROXY?.trim() ?? "";
  if (value === "" || value === "false") return false;
  if (value === "loopback") return true;
  throw new Error('TRUST_PROXY must be blank, "false" or "loopback".');
}

/** Loopback MongoDB only; credentials or remote hosts are refused. */
function readMongo(env: Readonly<NodeJS.ProcessEnv>) {
  const uri = env.MONGODB_URI?.trim();
  if (!uri) return null;
  if (
    !/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?\/(\?[\w=&.-]*)?$/.test(
      uri,
    )
  )
    throw new Error(
      "MONGODB_URI must be a loopback mongodb:// URI without credentials.",
    );
  const db = env.MONGODB_DB?.trim() || "cushionlend_shield";
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(db))
    throw new Error("MONGODB_DB must be a plain database name.");
  return { uri, db };
}

function readHttpUrl(value: string | undefined, field: string): URL {
  const url = URL.parse(value ?? "");
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error(
      `${field} must be an HTTP or HTTPS URL without credentials.`,
    );
  }
  return url;
}

function readProvider(env: Readonly<NodeJS.ProcessEnv>): Provider {
  const network = readAppNetwork(env.APP_NETWORK);
  if (network === "devnet" && env.PROVIDER === "yaci") {
    const indexerUrl = readHttpUrl(env.INDEXER_URL, "INDEXER_URL");
    if (!LOOPBACK.includes(indexerUrl.hostname)) {
      throw new Error("INDEXER_URL must point to the local devnet.");
    }
    return { network, provider: "yaci", indexerUrl };
  }
  if (network === "preprod" && env.PROVIDER === "koios") {
    // Optional server-side Koios account token; never sent to the client.
    const koiosToken = env.KOIOS_API_TOKEN?.trim() || undefined;
    if (koiosToken && !/^[A-Za-z0-9._-]{16,2048}$/.test(koiosToken)) {
      throw new Error("KOIOS_API_TOKEN must be a bearer token.");
    }
    return { network, provider: "koios", koiosToken };
  }
  if (network === "preprod" && env.PROVIDER === "gateway") {
    const gatewayUrl = readHttpUrl(
      env.PREPROD_GATEWAY_URL,
      "PREPROD_GATEWAY_URL",
    );
    if (
      gatewayUrl.protocol !== "http:" ||
      !LOOPBACK.includes(gatewayUrl.hostname)
    ) {
      throw new Error(
        "PREPROD_GATEWAY_URL must point to the loopback Preprod gateway.",
      );
    }
    return { network, provider: "gateway", gatewayUrl };
  }
  throw new Error(
    "PROVIDER must be yaci for devnet, or koios or gateway for Preprod.",
  );
}

export function readServerConfig(
  env: Readonly<NodeJS.ProcessEnv>,
): ServerConfig {
  const provider = readProvider(env);
  if (env.VITE_APP_NETWORK && env.VITE_APP_NETWORK !== provider.network) {
    throw new Error("VITE_APP_NETWORK must match APP_NETWORK.");
  }
  const rawPort = env.PORT ?? "4000";
  const port = Number(rawPort);
  if (!/^\d{1,5}$/.test(rawPort) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535.");
  }
  const clientOrigin = readHttpUrl(
    env.CLIENT_ORIGIN ?? "http://localhost:5173",
    "CLIENT_ORIGIN",
  );
  if (
    clientOrigin.pathname !== "/" ||
    clientOrigin.search ||
    clientOrigin.hash
  ) {
    throw new Error("CLIENT_ORIGIN must contain only an HTTP or HTTPS origin.");
  }
  const deploymentManifest = env.DEPLOYMENT_MANIFEST;
  if (
    !deploymentManifest ||
    !/^deployments\/[\w-]+\.json$/.test(deploymentManifest)
  ) {
    throw new Error(
      "DEPLOYMENT_MANIFEST must identify a JSON file in deployments/.",
    );
  }
  return {
    ...provider,
    port,
    clientOrigin: clientOrigin.origin,
    deploymentManifest,
    mongodb: readMongo(env),
    ai: readAiConfig(env),
    push: readPushConfig(env),
    telegram: readTelegramConfig(env),
    behindProxy: readBehindProxy(env),
  };
}
