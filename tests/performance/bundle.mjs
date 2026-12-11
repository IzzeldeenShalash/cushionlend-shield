#!/usr/bin/env node
// Bundle profile of the production client build.
// The initial load is what client/dist/app/index.html fetches before any
// route renders: the entry script, its modulepreloads and the stylesheet.
// Every other chunk loads on demand. Sizes are measured with Node's zlib at
// the default gzip level and Brotli quality 11, on the built files.
// Usage: node tests/performance/bundle.mjs [out.json]
// Exits 1 when the initial load exceeds 500 kB gzip or a heavy feature
// (3D, AI assistant, Risk Lab charts) is part of it.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "../..");
const dist = resolve(root, "client/dist/app");
const html = readFileSync(resolve(dist, "index.html"), "utf8");
const initial = new Set(
  [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g)].map(
    (m) => m[1],
  ),
);
const size = (file) => {
  const bytes = readFileSync(resolve(dist, file));
  return {
    file,
    raw: bytes.length,
    gzip: gzipSync(bytes).length,
    brotli: brotliCompressSync(bytes, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    }).length,
  };
};
const all = readdirSync(resolve(dist, "assets"))
  .filter((f) => /\.(js|css)$/.test(f))
  .map((f) => size(`assets/${f}`));
const sum = (rows, k) => rows.reduce((t, r) => t + r[k], 0);
const core = all.filter((r) => initial.has(r.file));
const lazy = all
  .filter((r) => !initial.has(r.file))
  .sort((a, b) => b.gzip - a.gzip);
const HEAVY = /three-vendor|scene3d|assistant|risk|recharts|visualizer/i;
const heavyInCore = core.filter((r) => HEAVY.test(r.file)).map((r) => r.file);
const report = {
  measuredAt: new Date().toISOString(),
  method: "zlib gzip (default level) and Brotli q11 of client/dist/app",
  initial: {
    files: core.length,
    raw: sum(core, "raw"),
    gzip: sum(core, "gzip"),
    brotli: sum(core, "brotli"),
    targetGzip: 500_000,
    heavyFeaturesInInitial: heavyInCore,
  },
  lazy: {
    files: lazy.length,
    gzip: sum(lazy, "gzip"),
    largest: lazy.slice(0, 12),
  },
  initialFiles: core,
};
const out = process.argv[2];
if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `initial ${core.length} files: ${(report.initial.gzip / 1000).toFixed(1)} kB gzip, ${(report.initial.brotli / 1000).toFixed(1)} kB brotli (raw ${(report.initial.raw / 1000).toFixed(1)} kB); ${lazy.length} lazy chunks, largest ${lazy[0]?.file} ${(lazy[0]?.gzip / 1000).toFixed(1)} kB gzip; heavy in initial: ${heavyInCore.length ? heavyInCore.join(", ") : "none"}`,
);
if (report.initial.gzip > 500_000 || heavyInCore.length) process.exit(1);
