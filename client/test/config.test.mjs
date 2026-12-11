import assert from "node:assert/strict";
import { test } from "node:test";
import { readClientConfig } from "../dist/config.js";

test("client configuration emits only the public network and API path", () => {
  assert.deepEqual(readClientConfig({ BLOCKFROST_PROJECT_ID: "unused" }), {
    network: "preprod",
    apiBase: "/api/v1",
  });
  assert.deepEqual(
    readClientConfig({
      VITE_APP_NETWORK: "devnet",
      VITE_API_BASE: "/api/devnet",
    }),
    {
      network: "devnet",
      apiBase: "/api/devnet",
    },
  );
});

test("client rejects mainnet and cross-origin or ambiguous API paths", () => {
  assert.throws(
    () => readClientConfig({ VITE_APP_NETWORK: "mainnet" }),
    /VITE_APP_NETWORK/,
  );
  for (const path of [
    "https://example.invalid/api",
    "//example.invalid",
    "/api/../other",
    "/api\\other",
  ]) {
    assert.throws(
      () => readClientConfig({ VITE_API_BASE: path }),
      /VITE_API_BASE/,
    );
  }
});
