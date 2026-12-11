import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts$/,
  outputDir: "../../../evidence/stages/24/playwright-output",
  fullyParallel: false,
  workers: 1,
  timeout: 600_000,
  // Wallet reads may hit a by-address ledger scan (~11 s) without the index.
  expect: { timeout: 90_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4175",
    trace: "off",
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
  },
  webServer: [
    {
      command: "node server/dist/index.js",
      cwd: path("../../../"),
      env: {
        APP_NETWORK: "preprod",
        PROVIDER: "gateway",
        PREPROD_GATEWAY_URL: gateway,
        PORT: "4010",
        DEPLOYMENT_MANIFEST: "deployments/preprod.json",
        LOG_LEVEL: "silent",
      },
      url: "http://127.0.0.1:4010/health",
      reuseExistingServer: false,
    },
    {
      command: "npx vite preview --port 4175 --bypass-lock",
      cwd: path("../../../client/"),
      env: { SHIELD_API_ORIGIN: "http://127.0.0.1:4010" },
      url: "http://127.0.0.1:4175/",
      reuseExistingServer: false,
    },
  ],
});
