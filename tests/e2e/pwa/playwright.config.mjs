import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const real = process.env.SHIELD_PWA_REAL === "1";
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";

// pwa.spec.ts mocks the API in the page (the production build and its
// service worker are real); real-chain.spec.ts needs the server with the
// live gateway, the MongoDB index and its live event stream.
export default defineConfig({
  testDir: ".",
  testMatch: real ? /real-chain\.spec\.ts$/ : /pwa\.spec\.ts$/,
  outputDir: "../../../evidence/stages/36/playwright-output",
  fullyParallel: false,
  workers: 1,
  timeout: real ? 600_000 : 120_000,
  expect: { timeout: real ? 60_000 : 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4185",
    trace: "off",
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
    serviceWorkers: "allow",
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
              MONGODB_URI: "mongodb://127.0.0.1:27017/?replicaSet=rs0",
              MONGODB_DB:
                process.env.MONGODB_DB ?? "cushionlend_shield_preprod",
              LOG_LEVEL: "silent",
              CLIENT_ORIGIN: "http://127.0.0.1:4185",
            },
            url: "http://127.0.0.1:4011/health",
            reuseExistingServer: false,
          },
        ]
      : []),
    {
      command: "npx vite preview --port 4185 --bypass-lock",
      cwd: path("../../../client/"),
      env: {
        SHIELD_API_ORIGIN: real
          ? "http://127.0.0.1:4011"
          : "http://127.0.0.1:9",
      },
      url: "http://127.0.0.1:4185/",
      reuseExistingServer: false,
    },
  ],
});
