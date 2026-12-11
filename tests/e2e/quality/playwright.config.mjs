import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";

// Quality sweep over the real server, the real Preprod index and the
// production build, in a browser matrix. No wallet, no seeds, no funds.
// The resilience suite (resilience.spec.ts) stops and restarts services, so
// it runs alone: SHIELD_QUALITY=resilience.
const resilience = process.env.SHIELD_QUALITY === "resilience";
const desktop = { viewport: { width: 1280, height: 900 } };
export default defineConfig({
  testDir: ".",
  testMatch: resilience ? /resilience\.spec\.ts$/ : /sweep\.spec\.ts$/,
  outputDir: "../../../evidence/stages/38/playwright-output",
  fullyParallel: false,
  workers: 1,
  timeout: 900_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4187",
    trace: "off",
    serviceWorkers: "block",
  },
  projects: resilience
    ? [{ name: "chromium", use: { ...devices["Desktop Chrome"], ...desktop } }]
    : [
        { name: "chromium", use: { ...devices["Desktop Chrome"], ...desktop } },
        { name: "firefox", use: { ...devices["Desktop Firefox"], ...desktop } },
        { name: "webkit", use: { ...devices["Desktop Safari"], ...desktop } },
        { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
        { name: "mobile-webkit", use: { ...devices["iPhone 14"] } },
      ],
  webServer: [
    {
      command: "node server/dist/index.js",
      cwd: path("../../../"),
      env: {
        APP_NETWORK: "preprod",
        PROVIDER: "gateway",
        PREPROD_GATEWAY_URL: gateway,
        PORT: "4011",
        DEPLOYMENT_MANIFEST: "deployments/preprod.json",
        MONGODB_URI: "mongodb://127.0.0.1:27017/?replicaSet=rs0",
        MONGODB_DB: process.env.MONGODB_DB ?? "cushionlend_shield_preprod",
        OLLAMA_MODEL: process.env.OLLAMA_MODEL ?? "",
        LOG_LEVEL: "silent",
        CLIENT_ORIGIN: "http://127.0.0.1:4187",
      },
      url: "http://127.0.0.1:4011/health",
      reuseExistingServer: false,
    },
    {
      command: "npx vite preview --port 4187 --bypass-lock",
      cwd: path("../../../client/"),
      env: { SHIELD_API_ORIGIN: "http://127.0.0.1:4011" },
      url: "http://127.0.0.1:4187/",
      reuseExistingServer: false,
    },
  ],
});
