import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readServerConfig } from "../dist/config.js";

const devnet = {
  APP_NETWORK: "devnet",
  PROVIDER: "yaci",
  INDEXER_URL: "http://localhost:8080/api/v1/",
  DEPLOYMENT_MANIFEST: "deployments/devnet.json",
};

test("server validates devnet and Preprod provider configurations", () => {
  assert.equal(readServerConfig(devnet).provider, "yaci");
  assert.equal(
    readServerConfig({
      APP_NETWORK: "preprod",
      PROVIDER: "koios",
      DEPLOYMENT_MANIFEST: "deployments/preprod.json",
    }).network,
    "preprod",
  );
  assert.equal(
    readServerConfig({
      APP_NETWORK: "preprod",
      PROVIDER: "gateway",
      PREPROD_GATEWAY_URL: "http://127.0.0.1:4888/api/v1/",
      DEPLOYMENT_MANIFEST: "deployments/preprod.json",
    }).provider,
    "gateway",
  );
});

test("server rejects wrong network, provider, endpoints, origins, port and manifest path", () => {
  const cases = [
    [{ APP_NETWORK: "mainnet" }, /APP_NETWORK/],
    [{ APP_NETWORK: "preview" }, /APP_NETWORK/],
    [{ VITE_APP_NETWORK: "preprod" }, /VITE_APP_NETWORK/],
    [{ PROVIDER: "blockfrost" }, /PROVIDER/],
    [
      {
        APP_NETWORK: "preprod",
        PROVIDER: "koios",
        KOIOS_API_TOKEN: "bad token",
      },
      /KOIOS_API_TOKEN/,
    ],
    [
      {
        APP_NETWORK: "preprod",
        PROVIDER: "gateway",
        PREPROD_GATEWAY_URL: "https://preprod.koios.rest/api/v1/",
      },
      /PREPROD_GATEWAY_URL/,
    ],
    [{ INDEXER_URL: "https://example.invalid/api" }, /INDEXER_URL/],
    [{ INDEXER_URL: "http://user@localhost" }, /INDEXER_URL/],
    [
      { DEPLOYMENT_MANIFEST: "deployments/../other.json" },
      /DEPLOYMENT_MANIFEST/,
    ],
    [{ CLIENT_ORIGIN: "http://localhost:5173/app" }, /CLIENT_ORIGIN/],
    [{ PORT: "0" }, /PORT/],
  ];
  for (const [overrides, pattern] of cases) {
    assert.throws(() => readServerConfig({ ...devnet, ...overrides }), pattern);
  }
});

test("configuration entry point exits nonzero and omits supplied credential values", () => {
  const entry = fileURLToPath(new URL("../dist/check-env.js", import.meta.url));
  const env = {
    ...process.env,
    ...devnet,
    APP_NETWORK: "mainnet",
    KOIOS_API_TOKEN: "fixtureDoNotPrintToken",
  };
  const result = spawnSync(process.execPath, [entry], {
    env,
    encoding: "utf-8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /APP_NETWORK/);
  assert.doesNotMatch(result.stderr + result.stdout, /fixtureDoNotPrintToken/);
});
