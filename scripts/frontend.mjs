// `just frontend`: the API and the client in one command (MCP §13.5).
//
// Reads the root .env, validates it the same way the server does
// (`check:env`), then starts the built API on PORT and the Vite client on
// 5173 with its same-origin proxy pointed at that API. No secret is copied
// into the client: the browser only talks to the Vite origin, and provider
// tokens stay in the server process. Ctrl-C stops both.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const envFile = `${root}.env`;
const fileEnv = existsSync(envFile)
  ? parseEnv(readFileSync(envFile, "utf8"))
  : {};
const env = { ...fileEnv, ...process.env };
const port = env.PORT ?? "4000";
const origin = env.CLIENT_ORIGIN ?? "http://localhost:5173";
if (!/^https?:\/\/(localhost|127\.0\.0\.1):5173$/.test(origin))
  console.warn(
    `CLIENT_ORIGIN is ${origin}; the Vite client serves http://127.0.0.1:5173.`,
  );

if (!existsSync(`${root}server/dist/index.js`)) {
  console.error("No server build. Run `just build-app` first.");
  process.exit(1);
}
const check = spawnSync(process.execPath, ["server/dist/check-env.js"], {
  cwd: root,
  env,
  stdio: "inherit",
});
if (check.status !== 0) process.exit(check.status ?? 1);

const children = [
  spawn(process.execPath, ["server/dist/index.js"], {
    cwd: root,
    env,
    stdio: "inherit",
  }),
  spawn(
    process.execPath,
    [`${root}node_modules/vite/bin/vite.js`, "--config", "vite.config.mjs"],
    {
      cwd: `${root}client`,
      env: { ...env, SHIELD_API_ORIGIN: `http://127.0.0.1:${port}` },
      stdio: "inherit",
    },
  ),
];
console.log(
  `CushionLend Shield: API on http://127.0.0.1:${port}, client on http://127.0.0.1:5173`,
);
let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill();
  process.exitCode = code;
};
for (const c of children) c.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
