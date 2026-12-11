import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const root = new URL("../../", import.meta.url);
const serverEnv = {
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  PORT: "4000",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  LOG_LEVEL: "silent",
};

export default defineConfig({
  testDir: ".",
  outputDir: "../../evidence/stages/23/playwright-output",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:4173", trace: "off" },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 860 },
      },
    },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "node server/dist/index.js",
      // fileURLToPath decodes the path; URL.pathname keeps "%20" for spaces.
      cwd: fileURLToPath(root),
      env: serverEnv,
      url: "http://127.0.0.1:4000/health",
      reuseExistingServer: false,
    },
    {
      command: "npx vite preview --port 4173",
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      url: "http://127.0.0.1:4173/",
      reuseExistingServer: false,
    },
    {
      command:
        "npx vite preview --port 4174 --outDir dist/app-invalid --bypass-lock",
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      url: "http://127.0.0.1:4174/",
      reuseExistingServer: false,
    },
  ],
});
