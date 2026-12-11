import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

// The Risk Lab is a pure model: risk.spec.ts needs only the built client,
// with the API mocked in the page for the shell and the chain-data panel.
export default defineConfig({
  testDir: ".",
  testMatch: /risk\.spec\.ts$/,
  outputDir: "../../../evidence/stages/33/playwright-output",
  fullyParallel: false,
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4182",
    trace: "off",
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
  },
  webServer: [
    {
      command: "npx vite preview --port 4182 --bypass-lock",
      cwd: path("../../../client/"),
      env: { SHIELD_API_ORIGIN: "http://127.0.0.1:9" },
      url: "http://127.0.0.1:4182/",
      reuseExistingServer: false,
    },
  ],
});
