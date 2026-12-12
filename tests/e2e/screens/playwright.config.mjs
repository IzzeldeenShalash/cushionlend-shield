import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

// The README screens: the built client against the dashboard suite's mocked
// API and test wallet, on a laptop-sized window and on a phone.
export default defineConfig({
  testDir: ".",
  testMatch: /(screens|features|explore)\.spec\.ts$/,
  outputDir: "../../../node_modules/.cache/readme-screens",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:4195", trace: "off", colorScheme: "light" },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: Number(process.env.SCREENS_DSF ?? 1.25),
      },
    },
    {
      name: "mobile",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
      },
    },
  ],
  webServer: [
    {
      command: "npx vite preview --port 4195 --bypass-lock",
      cwd: path("../../../client/"),
      env: { SHIELD_API_ORIGIN: "http://127.0.0.1:9" },
      url: "http://127.0.0.1:4195/",
      reuseExistingServer: false,
    },
  ],
});
