// Deletes this deployment's chain-derived index (never listings or
// challenges) and, with --rebuild, re-indexes from the deployment block.
// Usage: node scripts/reset-index.mjs [--rebuild]   (reads the root .env)
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const server = fileURLToPath(new URL("../server/", import.meta.url));
const args = [
  "--env-file-if-exists=../.env",
  "dist/indexer/main.js",
  "--reset",
];
if (process.argv.includes("--rebuild")) args.push("--once", "--reconcile");
const run = spawnSync(process.execPath, args, {
  cwd: server,
  stdio: "inherit",
});
process.exit(run.status ?? 1);
