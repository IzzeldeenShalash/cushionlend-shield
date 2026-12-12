#!/usr/bin/env node
// Machine-generated security report (MCP F18).
//
// Reads one regression run log (Aiken results, node:test and Vitest output,
// the Yaci ledger lifecycles' evidence records and the artifact digests), the
// adversarial Preprod ledger runs, committed evidence records, the
// MCP §12 table and spec/threat-matrix.json. Each T01–T50 check is evaluated
// against that data only: nothing here is asserted by hand. The report is
// keyed by the tested commit, the blueprint and ABI digests and the run IDs,
// and is checked against the code and the deployment it describes.
//
// Usage:
//   node scripts/export-evidence.mjs --log <run.log> --commit <sha>
//        [--ledger evidence/preprod-attacks/core.json]
//        [--ledger-followup evidence/preprod-attacks/extended.json]
//        [--ledger-settlement evidence/preprod-attacks/settlement.json]
//        [--out evidence/preprod-attacks/security-report.json]
//        [--manifest client/public/security-manifest.json]
//   node scripts/export-evidence.mjs --check [--manifest <path>]
// Exit 1 when a contract-critical test fails, evidence does not match the
// code, or (with --check) the manifest is stale.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (p) => readFileSync(resolve(root, p));
const git = (...a) =>
  execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
const MANIFEST = opt("manifest", "client/public/security-manifest.json");
const ONCHAIN_PATHS = [
  "on-chain/validators",
  "on-chain/lib",
  "on-chain/aiken.toml",
  "on-chain/aiken.lock",
  "packages/shared/src/domain",
];

/** Whether the contract sources and digests still match the tested commit. */
function codeMatches(tested) {
  const head = git("rev-parse", "HEAD");
  let unchanged = false;
  try {
    git("merge-base", "--is-ancestor", tested.commit, head);
    unchanged =
      git(
        "diff",
        "--name-only",
        tested.commit,
        head,
        "--",
        ...ONCHAIN_PATHS,
      ) === "";
  } catch {
    unchanged = false;
  }
  const deployment = JSON.parse(read("deployments/preprod.json"));
  const blueprint = existsSync(resolve(root, "blueprint/plutus.json"))
    ? sha256(read("blueprint/plutus.json"))
    : null;
  return {
    headCommit: head,
    contractSourcesUnchangedSinceTested: unchanged,
    blueprintMatchesTested:
      blueprint === null
        ? "blueprint not built"
        : blueprint === tested.blueprintSha256,
    deploymentBlueprintMatchesTested:
      deployment.sha256.blueprint === tested.blueprintSha256,
    deploymentAbiMatchesTested: deployment.sha256.abi === tested.abiSha256,
  };
}

if (args.includes("--check")) {
  const m = JSON.parse(read(MANIFEST));
  const code = codeMatches(m.tested);
  const ok =
    code.contractSourcesUnchangedSinceTested &&
    code.blueprintMatchesTested !== false &&
    code.deploymentBlueprintMatchesTested &&
    code.deploymentAbiMatchesTested;
  console.log(
    JSON.stringify({ manifest: MANIFEST, tested: m.tested, code }, null, 2),
  );
  if (!ok) {
    console.error("The security manifest does not match this code.");
    process.exit(1);
  }
  console.log(
    "The security manifest matches the contract code and deployment.",
  );
  process.exit(0);
}

const logPath = opt("log");
const commit = opt("commit");
if (!logPath || !/^[0-9a-f]{40}$/.test(commit ?? ""))
  throw new Error(
    "usage: export-evidence.mjs --log <run.log> --commit <40-hex sha>",
  );

/* ---------------- The run log ---------------- */
const logBytes = readFileSync(logPath);
let text = logBytes.toString("utf16le");
if (!text.includes("PASS just")) text = logBytes.toString("utf8");
const ESC = String.fromCharCode(27);
text = text
  .replaceAll(new RegExp(`${ESC}\\[[0-9;]*m`, "g"), "")
  .replace(/\r/g, "");
if (!/REGRESSION-EXIT 0/.test(text))
  throw new Error("The run log does not end with REGRESSION-EXIT 0.");

const digest = (file) =>
  text.match(new RegExp(`([0-9a-f]{64})  ${file.replace(".", "\\.")}`))?.[1] ??
  null;
const tested = {
  commit,
  blueprintSha256: digest("blueprint/plutus.json"),
  abiSha256: digest("blueprint/shield-abi.json"),
  mcpSha256: digest("MCP.md"),
  runLogSha256: sha256(logBytes),
  ledgerRunId: null,
  followupLedgerRunId: null,
  settlementLedgerRunId: null,
};
if (!tested.blueprintSha256 || !tested.abiSha256)
  throw new Error("The run log has no artifact digests.");

// Aiken: every test object in `aiken check` JSON output.
const aiken = new Map();
for (const m of text.matchAll(
  /"title":\s*"([^"]+)",\s*"status":\s*"(\w+)"(?:,\s*"on_failure":\s*"\w+")?(?:,\s*"execution_units":\s*\{\s*"mem":\s*(\d+),\s*"cpu":\s*(\d+))?/g,
)) {
  const prior = aiken.get(m[1]);
  aiken.set(m[1], {
    status: prior && prior.status !== "pass" ? prior.status : m[2],
    mem: m[3] ? Number(m[3]) : null,
    cpu: m[4] ? Number(m[4]) : null,
  });
}
// node:test (TAP).
const node = new Map();
for (const m of text.matchAll(/^\s*(not ok|ok) \d+ - (.+?)(\s+# SKIP.*)?$/gm)) {
  const name = m[2].trim();
  const status = m[1] === "ok" ? (m[3] ? "skipped" : "pass") : "fail";
  if (node.get(name) !== "fail") node.set(name, status);
}
// Vitest files.
const vitest = new Map();
for (const m of text.matchAll(
  /^\s*([✓✔×✗❯])\s+(\S+\.test\.ts)\s+\((\d+) tests?/gm,
))
  vitest.set(m[2], {
    status: /[✓✔]/.test(m[1]) ? "pass" : "fail",
    tests: Number(m[3]),
  });
// Yaci ledger lifecycle evidence.
const devnet = {};
for (const m of text.matchAll(/^Shield ([a-z ]+?) evidence (\{.*\})\s*$/gm))
  devnet[m[1]] = JSON.parse(m[2]);

/* ---------------- Other inputs ---------------- */
const loadRun = (path) =>
  existsSync(resolve(root, path)) ? JSON.parse(read(path)) : null;
// The adversarial ledger run, the follow-up run that added ledger
// rejections for the tests the first run proved with Aiken contexts only,
// and the settlement run (early claim, late repayment, wrong-role claim).
const ledger = loadRun(opt("ledger", "evidence/preprod-attacks/core.json"));
const followup = loadRun(
  opt("ledger-followup", "evidence/preprod-attacks/extended.json"),
);
const settlement = loadRun(
  opt("ledger-settlement", "evidence/preprod-attacks/settlement.json"),
);
tested.ledgerRunId = ledger?.runId ?? null;
tested.followupLedgerRunId = followup?.runId ?? null;
tested.settlementLedgerRunId = settlement?.runId ?? null;
const runs = [ledger, followup, settlement].filter(Boolean);
// A superseded attempt was replaced by a corrected one (it never reached
// the validators in phase 2 because of a harness defect); it is reported,
// never counted as a pass.
const live = (run) => (run?.attacks ?? []).filter((a) => !a.supersededBy);
const current = runs.flatMap(live);
const matrix = JSON.parse(read("spec/threat-matrix.json"));
const acceptance = new Set(matrix.acceptanceTests ?? []);
const mcp = read("MCP.md").toString("utf8");
const table = {};
for (const m of mcp.matchAll(/^\| (T\d\d) \| (.+?) \| (.+?) \| (.+?) \|$/gm))
  table[m[1]] = { attack: m[2], expected: m[3], invariants: m[4].split(",") };

const at = (obj, path) =>
  path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
const expect = (value, equals) =>
  equals === "present"
    ? value !== undefined && value !== null
    : value === equals;

/* ---------------- Budgets (T50) ---------------- */
function budgets() {
  const rows = [];
  const walk = (o, path) => {
    if (!o || typeof o !== "object") return;
    if ("maxMem" in o && "mem" in o && "steps" in o)
      rows.push({
        transaction: path.join("."),
        signedBytes: Number(o.signedBytes),
        mem: Number(o.mem),
        steps: Number(o.steps),
        maxTxSize: Number(o.maxTxSize),
        maxMem: Number(o.maxMem),
        maxSteps: Number(o.maxSteps),
      });
    for (const [k, v] of Object.entries(o)) walk(v, [...path, k]);
  };
  for (const [section, record] of Object.entries(devnet))
    walk(record, [section]);
  const share = (r) =>
    Math.max(
      r.signedBytes / r.maxTxSize,
      r.mem / r.maxMem,
      r.steps / r.maxSteps,
    );
  const within = rows.every(
    (r) =>
      r.signedBytes <= r.maxTxSize &&
      r.mem <= r.maxMem &&
      r.steps <= r.maxSteps,
  );
  const max = (k) => Math.max(...rows.map((r) => r[k]));
  // Fees of every transaction the ledger lifecycles confirmed.
  const fees = [];
  const feeWalk = (o, path) => {
    if (!o || typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) {
      if (k === "fee" && /^\d+$/.test(String(v)))
        fees.push({ transaction: path.join("."), lovelace: Number(v) });
      else feeWalk(v, [...path, k]);
    }
  };
  for (const [section, record] of Object.entries(devnet))
    feeWalk(record, [section]);
  fees.sort((a, b) => b.lovelace - a.lovelace);
  return {
    fees: {
      measured: fees.length,
      maxLovelace: fees[0]?.lovelace ?? null,
      maxTransaction: fees[0]?.transaction ?? null,
      medianLovelace: fees.length
        ? fees[Math.floor(fees.length / 2)].lovelace
        : null,
      largest: fees.slice(0, 5),
    },
    measured: rows.length,
    withinLimits: within,
    largest: {
      signedBytes: max("signedBytes"),
      mem: max("mem"),
      steps: max("steps"),
    },
    limits: rows[0]
      ? {
          maxTxSize: rows[0].maxTxSize,
          maxMem: rows[0].maxMem,
          maxSteps: rows[0].maxSteps,
        }
      : null,
    highestShare: rows.length
      ? Number(Math.max(...rows.map(share)).toFixed(4))
      : null,
    transactions: rows.map((r) => ({
      ...r,
      share: Number(share(r).toFixed(4)),
    })),
  };
}
const budget = budgets();

/* ---------------- Evaluate the matrix ---------------- */
function evaluate(check) {
  if ("aiken" in check) {
    const t = aiken.get(check.aiken);
    return {
      layer: "aiken-context",
      ref: check.aiken,
      result: t ? (t.status === "pass" ? "pass" : "fail") : "missing",
      detail: t ? { mem: t.mem, cpu: t.cpu } : null,
    };
  }
  if ("devnet" in check) {
    const [section = "", ...path] = check.devnet.split(".");
    const sectionName = section in devnet ? section : undefined;
    const value = sectionName
      ? at(devnet[sectionName], path.join("."))
      : undefined;
    const layers = {
      "ledger-rejection": "devnet-ledger",
      "node-evaluation": "devnet-evaluation",
      "builder-refusal": "offchain-builder",
      observation: "devnet-observation",
      "ledger-acceptance": "devnet-acceptance",
      "provider-identity": "offchain-identity",
    };
    if (!(check.proves in layers))
      throw new Error(
        `Devnet check ${check.devnet} must state what it proves.`,
      );
    return {
      layer: layers[check.proves],
      ref: check.devnet,
      result:
        sectionName === undefined
          ? "missing"
          : expect(value, check.equals)
            ? "pass"
            : "fail",
      detail: {
        expected: check.equals,
        observed: typeof value === "object" ? "present" : (value ?? null),
      },
    };
  }
  if ("ledger" in check) {
    const a = current.find((x) => x.id === check.ledger);
    return {
      layer: "preprod-ledger",
      ref: check.ledger,
      result: !runs.length
        ? "not-run"
        : !a
          ? "missing"
          : a.verdict === "rejected-phase-2"
            ? "pass"
            : "fail",
      detail: a
        ? {
            mutation: a.mutation,
            bodyHash: a.bodyHash,
            evaluation: a.evaluation.code,
            failedValidators: a.evaluation.failed,
            submit: a.submit.code,
            targetStillLive: a.targetStillLive,
          }
        : null,
    };
  }
  if ("node" in check) {
    const s = node.get(check.node);
    return {
      layer: "offchain-test",
      ref: check.node,
      result: s === undefined ? "missing" : s === "pass" ? "pass" : s,
      detail: null,
    };
  }
  if ("vitest" in check) {
    const v = vitest.get(check.vitest);
    return {
      layer: "offchain-test",
      ref: check.vitest,
      result: v ? v.status : "missing",
      detail: v ? { tests: v.tests } : null,
    };
  }
  if ("evidence" in check) {
    const listed = existsSync(resolve(root, check.evidence));
    let value;
    if (existsSync(resolve(root, check.evidence))) {
      const raw = read(check.evidence).toString("utf8");
      const records = check.evidence.endsWith(".jsonl")
        ? raw
            .split("\n")
            .filter((l) => l.trim())
            .map((l) => JSON.parse(l))
        : [JSON.parse(raw)];
      const match = records.find((r) =>
        Object.entries(check.where ?? {}).every(([k, v]) => r[k] === v),
      );
      value = match ? at(match, check.path) : undefined;
    }
    return {
      layer:
        check.proves === "ledger-rejection" ||
        check.evidence.includes("ledger-rejection")
          ? "preprod-ledger"
          : "verified-evidence",
      ref: `${check.evidence}${check.where ? ` ${JSON.stringify(check.where)}` : ""} ${check.path}`,
      result: !listed
        ? "missing"
        : expect(value, check.equals)
          ? "pass"
          : "fail",
      detail: {
        sha256: listed ? sha256(read(check.evidence)) : null,
        expected: check.equals,
        observed:
          typeof value === "object" && value !== null
            ? "present"
            : (value ?? null),
      },
    };
  }
  if ("budget" in check)
    return {
      layer: "devnet-budget",
      ref: "execution budgets of every measured transaction",
      result:
        budget.measured > 0 && budget.withinLimits
          ? "pass"
          : budget.measured
            ? "fail"
            : "missing",
      detail: { measured: budget.measured, highestShare: budget.highestShare },
    };
  throw new Error(`Unknown check ${JSON.stringify(check)}`);
}

const tests = Object.keys(table)
  .sort()
  .map((id) => {
    const checks = (matrix.tests[id] ?? []).map(evaluate);
    const results = checks.map((c) => c.result);
    const result = !checks.length
      ? "missing"
      : results.includes("fail")
        ? "fail"
        : results.every((r) => r === "pass")
          ? "pass"
          : "incomplete";
    const layers = [
      ...new Set(checks.filter((c) => c.result === "pass").map((c) => c.layer)),
    ];
    return {
      id,
      ...table[id],
      contractCritical: matrix.contractCritical.includes(id),
      acceptance: acceptance.has(id),
      result,
      layers,
      ledgerRejection: checks.some(
        (c) =>
          c.result === "pass" && /ledger/.test(c.layer) && !("budget" in c),
      ),
      checks,
    };
  });

const findings = tests
  .filter((t) => t.result !== "pass")
  .map((t) => ({
    test: t.id,
    severity:
      t.result === "fail"
        ? t.contractCritical
          ? "critical"
          : "high"
        : "medium",
    summary:
      t.result === "fail"
        ? `A check for ${t.id} did not hold.`
        : `${t.id} has checks that were not run or not found: ${t.checks
            .filter((c) => c.result !== "pass")
            .map((c) => `${c.layer} ${c.ref} (${c.result})`)
            .join("; ")}`,
  }));

const code = codeMatches(tested);
const report = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  tested,
  code,
  deployment: (() => {
    const d = JSON.parse(read("deployments/preprod.json"));
    return {
      network: "preprod",
      vaultAddress: d.native.vaultAddress,
      loanAuthPolicy: d.native.loanAuthPolicy,
      blueprintSha256: d.sha256.blueprint,
    };
  })(),
  sources: {
    aikenTests: aiken.size,
    nodeTests: node.size,
    vitestFiles: vitest.size,
    devnetSections: Object.keys(devnet).length,
    preprodAttacks: current.length,
    preprodControls: runs.reduce((n, r) => n + r.controls.length, 0),
  },
  summary: {
    total: tests.length,
    pass: tests.filter((t) => t.result === "pass").length,
    fail: tests.filter((t) => t.result === "fail").length,
    incomplete: tests.filter((t) => t.result === "incomplete").length,
    missing: tests.filter((t) => t.result === "missing").length,
    contractCritical: tests.filter((t) => t.contractCritical).length,
    // Acceptance tests expect a valid transaction or an equal result; a
    // ledger rejection applies to the rest.
    contractCriticalRejectionTests: tests.filter(
      (t) => t.contractCritical && !acceptance.has(t.id),
    ).length,
    contractCriticalWithLedgerRejection: tests.filter(
      (t) => t.contractCritical && !acceptance.has(t.id) && t.ledgerRejection,
    ).length,
    contractCriticalAcceptanceTests: tests
      .filter((t) => t.contractCritical && acceptance.has(t.id))
      .map((t) => t.id),
    withoutLedgerRejection: tests
      .filter(
        (t) =>
          t.contractCritical && !acceptance.has(t.id) && !t.ledgerRejection,
      )
      .map((t) => t.id),
    unresolvedCriticalOrHigh: findings.filter((f) => f.severity !== "medium")
      .length,
  },
  budgets: budget,
  preprodLedgerRun: ledger ? runSummary(ledger, "Core attack suite") : null,
  preprodLedgerRuns: [
    ...(ledger ? [runSummary(ledger, "Core attack suite")] : []),
    ...(followup
      ? [
          runSummary(
            followup,
            "Extended attack suite: mint and token structure, refinance, input accounting and the maturity boundary",
          ),
        ]
      : []),
    ...(settlement
      ? [
          runSummary(
            settlement,
            "Settlement suite: early default claim, late repayment and a claim by the wrong party",
          ),
        ]
      : []),
  ],
  findings,
  tests,
};

function runSummary(run, label) {
  const attacks = live(run);
  return {
    label,
    runId: run.runId,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    attacks: attacks.length,
    rejectedInPhase2: attacks.filter((a) => a.verdict === "rejected-phase-2")
      .length,
    resumedAt: run.resumedAt ?? [],
    superseded: run.attacks
      .filter((a) => a.supersededBy)
      .map((a) => ({
        id: a.id,
        bodyHash: a.bodyHash,
        evaluation: a.evaluation.code,
        submit: a.submit.code,
        supersededBy: a.supersededBy,
        reason: a.supersededReason,
      })),
    phase1Contrast: run.phase1Contrast,
    ...(run.boundaryControl ? { boundaryControl: run.boundaryControl } : {}),
    controls: run.controls,
  };
}

const outPath = opt("out", "evidence/preprod-attacks/security-report.json");
const json = `${JSON.stringify(report, null, 2)}\n`;
writeFileSync(resolve(root, outPath), json);
writeFileSync(resolve(root, MANIFEST), json);
console.log(
  `T01–T50: ${report.summary.pass} pass, ${report.summary.fail} fail, ${report.summary.incomplete} incomplete, ${report.summary.missing} missing; ` +
    `${report.summary.contractCriticalWithLedgerRejection}/${report.summary.contractCriticalRejectionTests} contract-critical rejection tests with a ledger rejection (without: ${report.summary.withoutLedgerRejection.join(",") || "none"}); ` +
    `budgets ${budget.measured} measured, highest share ${budget.highestShare}; unresolved critical/high ${report.summary.unresolvedCriticalOrHigh}`,
);
console.log(`code ${JSON.stringify(code)}`);
const codeOk =
  code.blueprintMatchesTested !== false &&
  code.deploymentBlueprintMatchesTested &&
  code.deploymentAbiMatchesTested;
if (report.summary.unresolvedCriticalOrHigh > 0 || !codeOk) process.exit(1);
