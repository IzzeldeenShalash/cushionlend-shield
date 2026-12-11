import { afterEach, expect, it, vi } from "vitest";
import { createProvider, loadEnv } from "./node.js";

afterEach(() => vi.unstubAllEnvs());

it("rejects explicit mainnet and non-Preprod credentials at configuration entry points", () => {
  vi.stubEnv("CARDANO_NETWORK", "mainnet");
  vi.stubEnv("INDEXER_URL", undefined);
  vi.stubEnv("BLOCKFROST_PROJECT_ID", "mainnetFixtureOnly");
  const result = loadEnv([]);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.missing.join(" ")).toContain("CARDANO_NETWORK");
    expect(result.missing.join(" ")).toContain("BLOCKFROST_PROJECT_ID");
  }
  expect(() =>
    createProvider({
      kind: "blockfrost",
      projectId: "mainnetFixtureOnly",
    }),
  ).toThrow("Preprod");
});

it("rejects non-local Yaci URLs and conflicting network configuration", () => {
  vi.stubEnv("CARDANO_NETWORK", "preprod");
  vi.stubEnv("INDEXER_URL", "http://example.invalid/api/v1");
  const result = loadEnv([]);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.missing.join(" ")).toContain("CARDANO_NETWORK");
    expect(result.missing.join(" ")).toContain("INDEXER_URL");
  }
  expect(() =>
    createProvider({ kind: "yaci", url: "http://example.invalid/api/v1" }),
  ).toThrow("local");
});
