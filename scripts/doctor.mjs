import { execSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { parseEnv } from "node:util";

const root = new URL("../", import.meta.url);
const manifest = JSON.parse(
  readFileSync(new URL("package.json", root), "utf8"),
);
const pins = JSON.parse(readFileSync(new URL("toolchain.json", root), "utf8"));
const requiredLedger = process.argv.includes("--ledger");
const problems = [];

function checkVersion(tool, expected, readVersion) {
  try {
    const current = readVersion();
    if (current !== expected) {
      problems.push(`${tool}: expected ${expected}, got ${current}.`);
    } else {
      console.log(`${tool} ${current}`);
    }
  } catch {
    problems.push(`${tool} ${expected} is required on PATH.`);
  }
}

function commandVersion(command) {
  const result = spawnSync(command, ["--version"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) throw new Error("Version command failed");
  const output = result.stdout + result.stderr;
  return output.match(/\d+\.\d+\.\d+\b/)?.[0] ?? "unknown";
}

function yaciVersion() {
  for (const directory of (process.env.PATH ?? "")
    .split(delimiter)
    .filter(Boolean)) {
    const entryPoint = join(directory, "yaci-devkit");
    if (existsSync(entryPoint)) {
      const packagePath = join(
        dirname(realpathSync(entryPoint)),
        "package.json",
      );
      const installed = JSON.parse(readFileSync(packagePath, "utf8"));
      if (installed.name === "@bloxbean/yaci-devkit") return installed.version;
    }
  }
  throw new Error("Yaci npm launcher unavailable");
}

checkVersion("Node.js", manifest.engines.node, () => process.versions.node);
checkVersion("npm", manifest.engines.npm, () =>
  execSync("npm --version", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim(),
);
checkVersion("Aiken", pins.aiken, () => commandVersion("aiken"));
checkVersion("Just", pins.just, () => commandVersion("just"));

// Yaci DevKit is needed only by the ledger tests: required with --ledger,
// version-checked when installed, and otherwise reported as optional.
let installedYaci = null;
try {
  installedYaci = yaciVersion() ?? null;
} catch {
  installedYaci = null;
}
if (requiredLedger || installedYaci !== null) {
  checkVersion("Yaci", pins.yaciDevKit, yaciVersion);
} else {
  console.log(
    `Yaci ${pins.yaciDevKit}: not installed; only the ledger tests need it.`,
  );
}

if (!existsSync(new URL("package-lock.json", root))) {
  problems.push("The root npm lockfile is missing.");
}

const envFile = new URL(".env", root);
const env = {
  ...(existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {}),
  ...process.env,
};
for (const field of [
  "APP_NETWORK",
  "PROVIDER",
  "DEPLOYMENT_MANIFEST",
  "CARDANO_NETWORK",
  "INDEXER_URL",
  "PREPROD_GATEWAY_URL",
  "KOIOS_API_TOKEN",
  "MNEMONIC",
]) {
  console.log(`${field}: ${env[field]?.trim() ? "set" : "unset"}`);
}
for (const field of ["APP_NETWORK", "CARDANO_NETWORK"]) {
  if (env[field] && !["devnet", "preprod"].includes(env[field])) {
    problems.push(`${field} must be devnet or preprod.`);
  }
}
console.log("Ledger runner: standalone Yaci. Docker is excluded.");
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
