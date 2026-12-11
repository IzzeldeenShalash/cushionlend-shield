// Build a fixture bundle with an unsupported public network for the
// missing/invalid-configuration screen test.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const client = fileURLToPath(new URL("../", import.meta.url));
const result = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url)),
    "build",
    "--outDir",
    "dist/app-invalid",
    "--emptyOutDir",
  ],
  {
    cwd: client,
    env: { ...process.env, VITE_APP_NETWORK: "mainnet" },
    stdio: "inherit",
  },
);
process.exit(result.status ?? 1);
