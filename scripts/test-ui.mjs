// `just test-ui <suite>`: one Playwright browser suite (MCP §13.5).
//
// The mocked suites serve the built client and intercept the API with
// recorded fixtures; `quality` and the real-chain specs need the live stack
// (see docs/operations/quality.md and docs/operations/preprod.md).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const SUITES = {
  market: "../tests/e2e/market/playwright.config.mjs",
  borrow: "../tests/e2e/borrow/playwright.config.mjs",
  repay: "../tests/e2e/repayment/playwright.config.mjs",
  refinance: "../tests/e2e/refinance-ui/playwright.config.mjs",
  positions: "../tests/e2e/positions/playwright.config.mjs",
  explorer: "../tests/e2e/explorer/playwright.config.mjs",
  risk: "../tests/e2e/risk/playwright.config.mjs",
  visualizer: "../tests/e2e/visualizer/playwright.config.mjs",
  ai: "../tests/e2e/assistant/playwright.config.mjs",
  pwa: "../tests/e2e/pwa/playwright.config.mjs",
  security: "../tests/e2e/security/playwright.config.mjs",
  shell: "e2e/playwright.config.mjs",
  dashboard: "../tests/e2e/dashboard/playwright.config.mjs",
  quality: "../tests/e2e/quality/playwright.config.mjs",
};
const suite = process.argv[2] ?? "";
const config = SUITES[suite];
if (!config) {
  console.error(
    `Unknown UI suite "${suite}"; use one of ${Object.keys(SUITES).join(", ")}.`,
  );
  process.exit(2);
}
const run = (args) =>
  spawnSync(process.execPath, args, {
    cwd: `${root}client`,
    stdio: "inherit",
  }).status ?? 1;
if (suite === "shell") {
  const code = run(["e2e/build-invalid.mjs"]);
  if (code !== 0) process.exit(code);
}
process.exit(
  run([
    `${root}node_modules/@playwright/test/cli.js`,
    "test",
    "-c",
    config,
    ...process.argv.slice(3),
  ]),
);
