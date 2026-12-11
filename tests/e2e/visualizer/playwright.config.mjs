import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
// SHIELD_VISUALIZER_PARTIAL=1 runs the live partly-repaid follow-up, which
// signs real Preprod transactions with the test seeds (run-partial.ps1).
const partial = process.env.SHIELD_VISUALIZER_PARTIAL === "1";
const real = partial || process.env.SHIELD_VISUALIZER_REAL === "1";
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";

// visualizer.spec.ts mocks the API in the page; real-chain.spec.ts needs the
// server with the live gateway and the MongoDB index.
export default defineConfig({
  testDir: ".",
  testMatch: partial
    ? /partial-live\.spec\.ts$/
    : real
      ? /real-chain\.spec\.ts$/
      : /visualizer\.spec\.ts$/,
  outputDir: partial
    ? "../../../evidence/stage34-followup/playwright-output"
    : "../../../evidence/stages/34/playwright-output",
  fullyParallel: false,
  workers: 1,
  timeout: real ? 3_600_000 : 120_000,
  expect: { timeout: real ? 120_000 : 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4183",
    trace: "off",
    ...devices["Desktop Chrome"],
    // Software WebGL (SwiftShader) so the 3D scene renders headless.
    launchOptions: {
      args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    },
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
              // The listing signing domain is the page origin the browser sees.
              CLIENT_ORIGIN: "http://127.0.0.1:4183",
            },
            url: "http://127.0.0.1:4011/health",
            reuseExistingServer: false,
          },
        ]
      : []),
    {
      command: "npx vite preview --port 4183 --bypass-lock",
      cwd: path("../../../client/"),
      env: {
        SHIELD_API_ORIGIN: real
          ? "http://127.0.0.1:4011"
          : "http://127.0.0.1:9",
      },
      url: "http://127.0.0.1:4183/",
      reuseExistingServer: false,
    },
  ],
});
