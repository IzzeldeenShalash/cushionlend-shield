import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

// The dashboard against a mocked API and the fixed test wallet, at the
// reference design's size (design/dashboard-reference.png) and on a phone.
export default defineConfig({
  testDir: ".",
  testMatch: /dashboard\.spec\.ts$/,
  outputDir: "../../../design/playwright-output",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:4190", trace: "off" },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1672, height: 941 },
        // Captured like a high-density display, so small text is sharp.
        deviceScaleFactor: 2,
      },
    },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "npx vite preview --port 4190 --bypass-lock",
      cwd: path("../../../client/"),
      env: { SHIELD_API_ORIGIN: "http://127.0.0.1:9" },
      url: "http://127.0.0.1:4190/",
      reuseExistingServer: false,
    },
  ],
});
