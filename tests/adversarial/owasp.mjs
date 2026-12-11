#!/usr/bin/env node
// OWASP-oriented checks of the running product.
//   A. Secrets: no key, seed, mnemonic, token or private path in any file
//      Git tracks (evidence included), and no server setting in the bundle.
//   B. HTTP hardening on the real server: security headers, no framework
//      banner, CORS answered only for the configured client origin, no
//      credentials mode.
//   C. Injection and error handling: NoSQL operators, prototype keys,
//      script payloads, path traversal and oversized bodies are refused with
//      the sanitized envelope; no stack trace or internal path is echoed.
//   D. Dependencies: npm audit (all workspaces) reports no vulnerability.
// Usage: node tests/adversarial/owasp.mjs [out.json]
//   SHIELD_API (default http://127.0.0.1:4011), SHIELD_CLIENT_ORIGIN
//   (default http://127.0.0.1:4187). Exits 1 on any finding.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const API = process.env.SHIELD_API ?? "http://127.0.0.1:4011";
const ORIGIN = process.env.SHIELD_CLIENT_ORIGIN ?? "http://127.0.0.1:4187";
const findings = [];
const report = { checkedAt: new Date().toISOString(), sections: {} };
const finding = (section, what) => findings.push({ section, what });

/* A. Secrets */
const SECRET = [
  [
    "extended private key",
    /\b(xprv|xsk1|addr_xsk|acct_xsk|root_xsk)[0-9a-z]{20,}/,
  ],
  ["ed25519 signing key", /ed25519_sk1[0-9a-z]{20,}/],
  ["PEM private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  [
    "Blockfrost project ID",
    /\bpreprod[A-Za-z0-9]{32}\b|\bmainnet[A-Za-z0-9]{32}\b/,
  ],
  ["bearer token", /Bearer [A-Za-z0-9._-]{20,}/],
  ["seed variable with a value", /SHIELD_[A-Z_]*SEED\s*=\s*["']?[0-9a-f]{32,}/],
  ["24-word mnemonic", /\b(?:[a-z]{3,8} ){23}[a-z]{3,8}\b/],
  ["user profile path", /[A-Z]:[\\/]Users[\\/][A-Za-z]/],
];
const tracked = execFileSync("git", ["ls-files", "-z"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\0")
  .filter((f) => f && !/\.(png|jpg|ico|woff2?|tar|gz|wasm|plutus)$/i.test(f))
  .filter((f) => !f.startsWith("tests/adversarial/owasp.mjs"));
let scanned = 0;
for (const f of tracked) {
  const p = resolve(root, f);
  let size;
  try {
    size = statSync(p).size;
  } catch {
    continue;
  }
  if (size > 5_000_000) continue;
  const text = readFileSync(p, "utf8");
  scanned++;
  for (const [name, re] of SECRET) {
    const m = text.match(re);
    // The word list of BIP-39 English contains "abandon"; ordinary prose has
    // no 24 consecutive lowercase short words, so a hit is reported.
    if (m) finding("A", `${name} pattern in ${f}`);
  }
}
const assets = resolve(root, "client/dist/app/assets");
const bundle = readdirSync(assets)
  .filter((f) => f.endsWith(".js"))
  .map((f) => readFileSync(resolve(assets, f), "utf8"))
  .join("\n");
const SERVER_NAMES = [
  "KOIOS_API_TOKEN",
  "PREPROD_GATEWAY_URL",
  "BLOCKFROST_PROJECT_ID",
  "MONGODB_URI",
  "OLLAMA_BASE_URL",
  "DEPLOYMENT_MANIFEST",
];
const inBundle = SERVER_NAMES.filter((n) => bundle.includes(n));
for (const n of inBundle)
  finding("A", `server setting name ${n} in the client bundle`);
report.sections.secrets = {
  trackedFilesScanned: scanned,
  patterns: SECRET.map(([n]) => n),
  serverNamesInBundle: inBundle,
};

/* B. HTTP hardening */
const health = await fetch(`${API}/api/v1/network`, {
  headers: { Origin: ORIGIN },
});
const h = Object.fromEntries(health.headers);
const want = {
  "content-security-policy": /default-src 'none'.*frame-ancestors 'none'/,
  "x-content-type-options": /^nosniff$/,
  "x-frame-options": /SAMEORIGIN|DENY/,
  "referrer-policy": /no-referrer/,
  "cross-origin-resource-policy": /same-origin/,
  "strict-transport-security": /max-age=/,
};
const headers = {};
for (const [k, re] of Object.entries(want)) {
  headers[k] = h[k] ?? null;
  if (!h[k] || !re.test(h[k]))
    finding("B", `header ${k} is ${h[k] ?? "missing"}`);
}
if (h["x-powered-by"]) finding("B", "x-powered-by is sent");
if (h["access-control-allow-origin"] !== ORIGIN)
  finding("B", "the configured client origin is not allowed");
if (h["access-control-allow-credentials"])
  finding("B", "credentials mode is allowed");
const foreign = await fetch(`${API}/api/v1/network`, {
  headers: { Origin: "https://attacker.example" },
});
const preflight = await fetch(`${API}/api/v1/build/offer`, {
  method: "OPTIONS",
  headers: {
    Origin: "https://attacker.example",
    "Access-Control-Request-Method": "POST",
  },
});
if (foreign.headers.get("access-control-allow-origin"))
  finding("B", "a foreign origin is allowed");
if (preflight.headers.get("access-control-allow-origin"))
  finding("B", "a foreign preflight is allowed");
report.sections.http = {
  headers,
  xPoweredBy: h["x-powered-by"] ?? null,
  allowedOrigin: h["access-control-allow-origin"] ?? null,
  foreignOriginAllowed: foreign.headers.get("access-control-allow-origin"),
  foreignPreflightStatus: preflight.status,
};

/* C. Injection and error handling */
const LEAK =
  /at [\w.<>]+ \(|node_modules|[A-Z]:\\|\/home\/|\/mnt\/|stack|mongodb:\/\/|Error: /;
const cases = [
  ["NoSQL operator in query", "GET", "/api/v1/loans?status[$ne]=closed"],
  ["prototype key in query", "GET", "/api/v1/offers?__proto__[x]=1"],
  [
    "script payload in path",
    "GET",
    "/api/v1/loans/%3Cscript%3Ealert(1)%3C%2Fscript%3E",
  ],
  ["path traversal", "GET", "/api/v1/loans/..%2F..%2F..%2Fetc%2Fpasswd"],
  ["unknown query key", "GET", "/api/v1/offers?limit=5&admin=true"],
  [
    "NoSQL operator in body",
    "POST",
    "/api/v1/build/offer",
    { wallet: { $where: "1" } },
  ],
  [
    "prototype pollution body",
    "POST",
    "/api/v1/build/offer",
    JSON.parse('{"__proto__":{"admin":true}}'),
  ],
  [
    "oversized body",
    "POST",
    "/api/v1/build/offer",
    { pad: "x".repeat(70_000) },
  ],
  ["malformed JSON", "POST", "/api/v1/build/offer", "{not json"],
  [
    "caller-chosen provider host",
    "GET",
    "/api/v1/utxos/http%3A%2F%2F169.254.169.254%2F",
  ],
];
const rows = [];
for (const [name, method, path, body] of cases) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body:
      body === undefined
        ? undefined
        : typeof body === "string"
          ? body
          : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  const row = {
    name,
    status: r.status,
    code: json?.error?.code ?? null,
    envelope: json?.ok === false && typeof json?.error?.requestId === "string",
    echoed: /<script|__proto__|\$where|\$ne|passwd|169\.254/.test(text),
    leaked: LEAK.test(text),
  };
  rows.push(row);
  if (r.status < 400) finding("C", `${name} was accepted (${r.status})`);
  if (!row.envelope) finding("C", `${name} did not answer the error envelope`);
  if (row.echoed) finding("C", `${name} echoed the payload`);
  if (row.leaked) finding("C", `${name} leaked internals`);
}
report.sections.injection = rows;

/* D. Dependencies */
let audit;
try {
  audit = JSON.parse(
    execFileSync(
      "npm",
      ["audit", "--json", "--workspaces", "--include-workspace-root"],
      {
        cwd: root,
        encoding: "utf8",
        shell: true,
        stdio: ["ignore", "pipe", "ignore"],
      },
    ),
  );
} catch (e) {
  audit = JSON.parse(e.stdout || "{}");
}
const vulns = audit?.metadata?.vulnerabilities ?? null;
const total = vulns
  ? Object.values(vulns).reduce((a, b) => a + b, 0) - (vulns.total ?? 0)
  : null;
if (total === null) finding("D", "npm audit gave no result");
else if (vulns.total > 0) finding("D", `npm audit: ${JSON.stringify(vulns)}`);
report.sections.dependencies = {
  npmAudit: vulns,
  dependencies: audit?.metadata?.dependencies ?? null,
};

report.findings = findings;
const out = process.argv[2];
if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `secrets: ${scanned} tracked files, ${findings.filter((f) => f.section === "A").length} findings; http: ${findings.filter((f) => f.section === "B").length}; injection: ${rows.length} cases, ${findings.filter((f) => f.section === "C").length} findings; npm audit: ${JSON.stringify(vulns)}`,
);
for (const f of findings) console.log(`FINDING ${f.section}: ${f.what}`);
if (findings.length) process.exit(1);
