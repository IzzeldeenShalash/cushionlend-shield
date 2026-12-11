import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const real = true;
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";

// The cleanup run needs the server with the live gateway and the MongoDB
// index; it only runs from run-real.ps1 with the test seeds.
export default defineConfig({
  testDir: ".",
  testMatch: /cleanup\.spec\.ts$/,
  outputDir: "../../../evidence/cleanup/playwright-output",
  fullyParallel: false,
  workers: 1,
  timeout: real ? 3_600_000 : 120_000,
  expect: { timeout: real ? 120_000 : 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4179",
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
              MONGODB_URI: "mongodb://127.0.0.1:27017/?replicaSet=rs0",
              MONGODB_DB:
                process.env.MONGODB_DB ?? "cushionlend_shield_preprod",
              LOG_LEVEL: "silent",
            },
            url: "http://127.0.0.1:4011/health",
            reuseExistingServer: false,
          },
        ]
      : []),
    {
      command: "npx vite preview --port 4179 --bypass-lock",
      cwd: path("../../../client/"),
      env: {
        SHIELD_API_ORIGIN: real
          ? "http://127.0.0.1:4011"
          : "http://127.0.0.1:9",
      },
      url: "http://127.0.0.1:4179/",
      reuseExistingServer: false,
    },
  ],
});
