#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
// Latency of the real API server. Indexed reads come from the
// MongoDB index; provider-backed reads go to the Preprod gateway and are
// reported separately. Requests are sequential and paced under the API's own
// per-client read limit (300 per minute), so the limiter never answers.
// Usage: node tests/performance/api-latency.mjs [out.json]
//   SHIELD_API (default http://127.0.0.1:4011)
import { cpus, platform, release, totalmem } from "node:os";

const API = process.env.SHIELD_API ?? "http://127.0.0.1:4011";
const PACE_MS = 220; // about 270 requests a minute
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (path) => {
  const t = performance.now();
  const r = await fetch(`${API}${path}`);
  await r.arrayBuffer();
  return { ms: performance.now() - t, status: r.status };
};
const pct = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

async function measure(path, n) {
  await get(path); // warm
  await sleep(PACE_MS);
  const samples = [];
  const statuses = {};
  for (let i = 0; i < n; i++) {
    const { ms, status } = await get(path);
    samples.push(ms);
    statuses[status] = (statuses[status] ?? 0) + 1;
    await sleep(PACE_MS);
  }
  const s = [...samples].sort((a, b) => a - b);
  const r = (x) => Number(x.toFixed(1));
  return {
    path,
    n,
    statuses,
    p50: r(pct(s, 50)),
    p95: r(pct(s, 95)),
    max: r(s.at(-1)),
  };
}

const loans = (await (await fetch(`${API}/api/v1/loans?limit=5`)).json()).data;
const loanId = loans.items?.[0]?.loanId ?? loans[0]?.loanId;
const net = (await (await fetch(`${API}/api/v1/network`)).json()).data;
const vault = net.lanes[0].vaultAddress;
const offers = (await (await fetch(`${API}/api/v1/offers?limit=1`)).json())
  .data;
// With no open offer, the recorded Preprod offer still exercises the query.
const recorded = JSON.parse(
  readFileSync(
    new URL("./fixtures/partial-live.json", import.meta.url),
    "utf8",
  ),
).offer;
const offerRef = encodeURIComponent(offers.items?.[0]?.ref ?? recorded);
const indexed = [
  "/api/v1/network",
  "/api/v1/offers?limit=20",
  `/api/v1/protection-offers?offerRef=${offerRef}&limit=20`,
  "/api/v1/loans?limit=20",
  `/api/v1/loans/${loanId}`,
  "/api/v1/analytics",
  "/api/v1/listings?limit=20",
  "/health/ready",
];
const provider = ["/api/v1/protocol-parameters", `/api/v1/utxos/${vault}`];
const report = {
  measuredAt: new Date().toISOString(),
  hardware: {
    cpu: cpus()[0]?.model,
    cores: cpus().length,
    memoryGb: Math.round(totalmem() / 2 ** 30),
    os: `${platform()} ${release()}`,
  },
  method: `sequential GETs after one warm-up, ${PACE_MS} ms apart, from the same host (loopback); server, MongoDB and gateway on this machine`,
  targetP95Ms: 500,
  indexed: [],
  provider: [],
};
for (const p of indexed) report.indexed.push(await measure(p, 60));
for (const p of provider) report.provider.push(await measure(p, 15));
report.indexedWorstP95 = Math.max(...report.indexed.map((r) => r.p95));
report.allOk = [...report.indexed, ...report.provider].every((r) =>
  Object.keys(r.statuses).every((s) => s === "200"),
);
const out = process.argv[2];
if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
for (const r of [...report.indexed, ...report.provider])
  console.log(
    `${r.path.padEnd(48)} p50 ${r.p50} ms  p95 ${r.p95} ms  max ${r.max} ms  ${JSON.stringify(r.statuses)}`,
  );
console.log(
  `indexed worst p95 ${report.indexedWorstP95} ms (target < 500 ms); all 200: ${report.allOk}`,
);
if (!report.allOk || report.indexedWorstP95 >= 500) process.exit(1);
