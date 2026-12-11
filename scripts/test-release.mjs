// `just test-release`: the release gate (MCP §13.5).
//
//   node scripts/test-release.mjs [--profile ledger|browser|all] [--out <dir>]
//
// Run it in a fresh clone of the commit under test (with history: the
// security-manifest check compares the contract sources with the tested
// commit). Every step runs, in order, with its full output in <out>/NN-step.log
// and a summary in <out>/release.json; the first failure fails the gate but
// the remaining steps still run so the summary is complete.
//
// Profiles. Yaci DevKit runs only on Linux and the browser suites run where
// Playwright's browsers are installed, so the gate is split by host:
//   ledger   setup, build, lint, `just test` (Aiken, unit, API, indexer with
//            MongoDB, and every real Yaci lifecycle), npm audit
//   browser  setup, build, lint, the deterministic app tests, every browser
//            suite, the browser matrix over the live Preprod index, Preprod
//            deployment verification against the configured provider
//   all      both, on one host that has everything
// Both profiles also check the security manifest and run a secret scan. A release needs green runs of both profiles on
// the same commit (spec/RELEASE.md); a profile never reports a step it did not
// run as passed.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
};
const profile = arg(
  "--profile",
  process.platform === "linux" ? "ledger" : "browser",
);
if (!["ledger", "browser", "all"].includes(profile)) {
  console.error(`Unknown profile ${profile}; use ledger, browser or all.`);
  process.exit(2);
}
const out = arg(
  "--out",
  join(
    tmpdir(),
    `shield-release-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  ),
);
mkdirSync(out, { recursive: true });

const UI_SUITES = [
  "shell",
  "dashboard",
  "market",
  "borrow",
  "repay",
  "refinance",
  "positions",
  "explorer",
  "risk",
  "visualizer",
  "ai",
  "pwa",
  "security",
];
const ledger = profile !== "browser";
const browser = profile !== "ledger";
const steps = [
  ["setup", "just setup"],
  ["build", "just build"],
  ["lint", "just lint"],
  ...(ledger ? [["test", "just test"]] : []),
  ...(browser && !ledger
    ? [
        ["test-on-chain", "just test-on-chain"],
        ["contract-checks", "just test-abi"],
        ["math-parity", "node on-chain/tests/check-math-parity.mjs"],
        ["test-app", "npm run --silent test:app"],
      ]
    : []),
  ...(browser
    ? [
        ...UI_SUITES.map((s) => [`ui-${s}`, `node scripts/test-ui.mjs ${s}`]),
        ["ui-quality", "node scripts/test-ui.mjs quality"],
        [
          "verify-deployment",
          "just verify-deployment deployments/preprod.json",
        ],
      ]
    : []),
  ...(ledger ? [["npm-audit", "npm audit --audit-level=moderate"]] : []),
  ["security-manifest", "node scripts/export-evidence.mjs --check"],
  ["secret-scan", null],
];

/** No key material, provider token or personal path in the checkout. */
function secretScan() {
  const pattern =
    /xprv|xsk1|ed25519_sk|addr_xsk|acct_xsk|root_xsk|PRIVATE KEY|Bearer [A-Za-z0-9]|preprod[A-Za-z0-9]{32}|SHIELD_\w*SEED=\S|C:\\Users\\|C:\/Users\//;
  // Files that name the patterns to detect, redact or document them.
  const allowed = new Set([
    "tests/adversarial/owasp.mjs",
    "tests/ai/guide.test.mjs",
    "scripts/test-release.mjs",
    "server/src/ai/guard.ts",
    "devnet/scripts/sanitize-yaci-log.mjs",
    "docs/operations/preprod.md",
    "off-chain/REPAYMENT_CLI.md",
  ]);
  const skip = new Set([
    "evidence",
    "node_modules",
    ".git",
    "dist",
    "build",
    "playwright-output",
    "test-results",
    ".mongo",
    ".yaci-cli",
  ]);
  const hits = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name)) continue;
      const path = join(dir, name);
      const st = statSync(path);
      if (st.isDirectory()) walk(path);
      else if (st.size < 4_000_000) {
        const rel = relative(root, path).split("\\").join("/");
        if (
          allowed.has(rel) ||
          /\.(png|jpg|webp|woff2?|ico|gz|wasm)$/.test(rel)
        )
          continue;
        const text = readFileSync(path, "latin1");
        if (pattern.test(text)) hits.push(rel);
      }
    }
  };
  walk(root);
  return hits.length
    ? { ok: false, log: `Possible secrets in:\n${hits.join("\n")}` }
    : {
        ok: true,
        log: "No key material, provider token or personal path found.",
      };
}

const commit = (() => {
  if (process.env.SHIELD_RELEASE_COMMIT)
    return process.env.SHIELD_RELEASE_COMMIT;
  const r = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  return r.status === 0 ? r.stdout.trim() : null;
})();
if (existsSync(join(root, ".git"))) {
  const dirty = spawnSync("git", ["status", "--porcelain"], {
    cwd: root,
    encoding: "utf8",
  }).stdout.trim();
  if (dirty) {
    console.error("test-release needs a clean checkout; the tree has changes.");
    process.exit(1);
  }
}

const results = [];
let index = 0;
for (const [name, command] of steps) {
  index += 1;
  const file = join(out, `${String(index).padStart(2, "0")}-${name}.log`);
  const started = Date.now();
  let code;
  let log;
  if (command === null) {
    const r = secretScan();
    code = r.ok ? 0 : 1;
    log = r.log;
  } else {
    const r = spawnSync(command, {
      cwd: root,
      shell: true,
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
      env: { ...process.env, FORCE_COLOR: "0" },
    });
    code = r.status ?? 1;
    log = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  }
  writeFileSync(file, `> ${command ?? name}\n${log}\nEXIT ${code}\n`);
  const seconds = Math.round((Date.now() - started) / 1000);
  results.push({
    step: name,
    command: command ?? `(built-in ${name})`,
    exit: code,
    seconds,
  });
  console.log(`${code === 0 ? "PASS" : "FAIL"} ${name} (${seconds}s)`);
}
const passed = results.every((r) => r.exit === 0);
const summary = {
  commit,
  profile,
  host: { platform: process.platform, node: process.version },
  finishedAt: new Date().toISOString(),
  result: passed ? "pass" : "fail",
  steps: results,
};
writeFileSync(
  join(out, "release.json"),
  `${JSON.stringify(summary, null, 2)}\n`,
);
console.log(`test-release ${profile}: ${passed ? "PASS" : "FAIL"} (${out})`);
process.exit(passed ? 0 : 1);
