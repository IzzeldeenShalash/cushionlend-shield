import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const real = process.env.SHIELD_ASSISTANT_REAL === "1";
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";

// assistant.spec.ts and loan-coach.spec.ts mock the API in the page (facts
// still come from the server's deterministic code); real.spec.ts runs the
// server against the pinned local Ollama model.
export default defineConfig({
  testDir: ".",
  testMatch: real ? /real\.spec\.ts$/ : /\.spec\.ts$/,
  testIgnore: real ? [] : /real\.spec\.ts$/,
  outputDir: "../../../evidence/stages/35/playwright-output",
  fullyParallel: false,
  workers: 1,
  timeout: real ? 900_000 : 120_000,
  expect: { timeout: real ? 180_000 : 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4184",
    trace: "off",
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
  },
  webServer: [
    ...(real
      ? [
          {
            command: "node server/dist/index.js",
            cwd: path("../../../"),
            env: {
              APP_NETWORK: "preprod",
              PROVIDER: "gateway",
              PREPROD_GATEWAY_URL: gateway,
              PORT: "4011",
              DEPLOYMENT_MANIFEST: "deployments/preprod.json",
              LOG_LEVEL: "silent",
              CLIENT_ORIGIN: "http://127.0.0.1:4184",
              OLLAMA_BASE_URL: "http://127.0.0.1:11434",
              OLLAMA_MODEL: process.env.OLLAMA_MODEL ?? "qwen3:8b",
              OLLAMA_MODEL_DIGEST:
                process.env.OLLAMA_MODEL_DIGEST ??
                "500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41",
              AI_TIMEOUT_MS: "120000",
            },
            url: "http://127.0.0.1:4011/health",
            reuseExistingServer: false,
          },
        ]
      : []),
    {
      command: "npx vite preview --port 4184 --bypass-lock",
      cwd: path("../../../client/"),
      env: {
        SHIELD_API_ORIGIN: real
          ? "http://127.0.0.1:4011"
          : "http://127.0.0.1:9",
      },
      url: "http://127.0.0.1:4184/",
      reuseExistingServer: false,
    },
  ],
});
