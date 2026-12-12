// Renders the README banner, the social preview card and the data charts
// under docs/images/ from the repository's own records: the security
// manifest, the Preprod lifecycle record and the worked example of the
// specification. Run after the security report changes:
//
//   node scripts/readme-art.mjs
//
// Needs the Playwright Chromium build used by the browser suites.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const out = resolve(root, "docs/images");
mkdirSync(out, { recursive: true });
const read = (p) => readFileSync(resolve(root, p));
const json = (p) => JSON.parse(read(p).toString("utf8"));
const dataUri = (p, type) =>
  `data:${type};base64,${read(p).toString("base64")}`;

const font = dataUri(
  "client/src/assets/fonts/inter-latin-opsz.woff2",
  "font/woff2",
);
const art = {
  hero: dataUri("client/src/assets/dashboard/home-hero.webp", "image/webp"),
  security: dataUri(
    "client/src/assets/dashboard/security-hero.webp",
    "image/webp",
  ),
  xray: dataUri("client/src/assets/dashboard/xray-hero.webp", "image/webp"),
  risk: dataUri("client/src/assets/dashboard/risk-hero.webp", "image/webp"),
  lend: dataUri("client/src/assets/dashboard/lend-hero.webp", "image/webp"),
};

// Brand and chart roles. The three series hues pass the categorical
// validator (lightness band, chroma, CVD and normal-vision separation, 3:1
// contrast on white) for every pair.
const C = {
  ink: "#2a0710",
  text: "#3b2a2e",
  muted: "#7a6468",
  grid: "#f0e4e7",
  axis: "#d9c5ca",
  surface: "#ffffff",
  wash: "#fdf3f6",
  brand: "#9e0f2c",
  s1: "#9e0f2c",
  s2: "#e3849e",
  s3: "#5c0a1c",
};

const base = `
@font-face { font-family: Inter; src: url(${font}) format("woff2"); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: transparent; }
body { font-family: Inter, "Segoe UI", sans-serif; color: ${C.text}; -webkit-font-smoothing: antialiased; }
.card { background: ${C.surface}; border: 1px solid #f1dde3; border-radius: 28px; padding: 52px 56px 40px; box-shadow: 0 1px 0 rgba(158,15,44,.03); }
.head { padding-bottom: 26px; border-bottom: 1px solid ${C.grid}; }
.foot { display: flex; align-items: center; gap: 24px; margin-top: 30px; padding-top: 20px; border-top: 1px solid ${C.grid}; }
.foot .note { margin: 0; flex: 1; }
.foot .mark { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 760; color: #5c0a1c; white-space: nowrap; }
.bars { display: grid; grid-template-columns: max-content 1fr; column-gap: 28px; align-items: center; }
.bars .bl { font-size: 17px; color: ${C.text}; font-weight: 560; line-height: 1.25; padding: 9px 0; }
.bars .bt { position: relative; height: 100%; }
.bars .area { position: absolute; left: 0; top: 0; bottom: 0; right: 76px; }
.bars .bar { position: relative; border-radius: 0 6px 6px 0; }
.bars .bar span { position: absolute; left: calc(100% + 10px); top: 50%; transform: translateY(-50%); font-size: 15px; font-weight: 700; color: ${C.ink}; white-space: nowrap; }
.bars .tick { position: absolute; top: 0; font-size: 13px; color: ${C.muted}; transform: translateX(-50%); }
.eyebrow { font-size: 15px; font-weight: 650; letter-spacing: .08em; text-transform: uppercase; color: ${C.brand}; }
h1.t { font-size: 34px; line-height: 1.15; font-weight: 760; color: ${C.ink}; margin-top: 8px; letter-spacing: -.01em; }
p.sub { font-size: 18px; color: ${C.muted}; margin-top: 8px; line-height: 1.45; }
.legend { display: flex; gap: 22px; margin-top: 20px; font-size: 16px; color: ${C.text}; }
.legend i { display: inline-block; width: 14px; height: 14px; border-radius: 4px; margin-right: 8px; vertical-align: -2px; }
.note { font-size: 14.5px; color: ${C.muted}; margin-top: 18px; line-height: 1.5; }
.math { font-family: "Cambria Math", Cambria, "Times New Roman", serif; color: ${C.ink}; }
.math .eq { display: flex; align-items: center; font-size: 30px; line-height: 1; height: 54px; }
.math .eq.sm { font-size: 19px; height: 40px; color: ${C.text}; }
.math i { font-style: italic; }
.math sup { display: inline-flex; align-items: center; font-size: .64em; margin-left: 3px; transform: translateY(-.58em); }
.math .neg { margin-right: 2px; }
.math .fr { display: inline-flex; flex-direction: column; align-items: center; vertical-align: middle; margin: 0 3px; }
.math .fr > span { padding: 0 4px; line-height: 1.18; }
.math .fr > span:first-child { border-bottom: 1.4px solid currentColor; }
svg text { font-family: Inter, "Segoe UI", sans-serif; }
`;

const fmt = (n) => n.toLocaleString("en-US");
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* ---------------- Data ---------------- */

const manifest = json("client/public/security-manifest.json");
const lifecycle = json("deployments/preprod.lifecycle.json");
const s = manifest.summary;
const attacks = manifest.preprodLedgerRuns.reduce((n, r) => n + r.attacks, 0);
const rejected = manifest.preprodLedgerRuns.reduce(
  (n, r) => n + r.rejectedInPhase2,
  0,
);
const controls = manifest.preprodLedgerRuns.reduce(
  (n, r) => n + r.controls.length,
  0,
);
const lifecycleTxs =
  Object.keys(lifecycle.native.transactions).length +
  Object.keys(lifecycle.programmable.transactions).length;

/* ---------------- Horizontal bar chart ---------------- */

/**
 * rows: [{ label, values: [n, ...], note? }]; series: [{ name, color }].
 * Bars start at the baseline with a 4px rounded data end; values are
 * labelled at the bar end in the text ink.
 */
// A "nice" axis maximum just above the largest value, with 4 to 6 ticks.
function niceAxis(maxValue) {
  const raw = maxValue / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10]
      .map((m) => m * mag)
      .find((st) => Math.ceil(maxValue / st) <= 5) ?? 10 * mag;
  const ticks = Math.ceil(maxValue / step);
  return { max: ticks * step, step, ticks };
}

function hbar({
  rows,
  series,
  unit = "",
  barH = 22,
  gap = 4,
  rowPad = 10,
  valueFmt = fmt,
  tickFmt = valueFmt,
}) {
  const all = rows.flatMap((r) => r.values);
  const { max, step, ticks } = niceAxis(Math.max(...all));
  const pct = (v) => `${(100 * v) / max}%`;
  const gridBg = `background-image:repeating-linear-gradient(to right, ${C.grid} 0 1px, transparent 1px ${100 / ticks}%);background-size:100% 100%;border-left:1.5px solid ${C.axis}`;
  let html = "";
  rows.forEach((r) => {
    const groupH = series.length * barH + (series.length - 1) * gap;
    html += `<div class="bl">${esc(r.label)}</div><div class="bt" style="height:${groupH + 2 * rowPad}px"><div class="area" style="${gridBg}"><div style="position:absolute;left:0;right:0;top:${rowPad}px">${r.values
      .map(
        (v, j) =>
          `<div class="bar" style="width:${pct(v)};min-width:4px;height:${barH}px;margin-top:${j ? gap : 0}px;background:${r.color ?? series[j].color}"><span>${valueFmt(v)}${unit}</span></div>`,
      )
      .join("")}</div></div></div>`;
  });
  let tickRow = "";
  for (let k = 0; k <= ticks; k++)
    tickRow += `<span class="tick" style="top:8px;left:${(100 * k) / ticks}%">${tickFmt(step * k)}${unit}</span>`;
  html += `<div></div><div class="bt" style="height:30px"><div class="area" style="border-top:1.5px solid ${C.axis}">${tickRow}</div></div>`;
  return `<div class="bars">${html}</div>`;
}

const legend = (series) =>
  series.length > 1
    ? `<div class="legend">${series.map((x) => `<span><i style="background:${x.color}"></i>${esc(x.name)}</span>`).join("")}</div>`
    : "";

const footMark = () =>
  `<span class="mark"><svg width="22" height="22" viewBox="0 0 100 100">${brandMark}</svg>CushionLend Shield</span>`;

function chartCard({
  eyebrow,
  title,
  sub,
  svg,
  series = [],
  note = "",
  width = 1200,
}) {
  return `<div class="card" style="width:${width}px">
    <div class="head">
      <div class="eyebrow">${esc(eyebrow)}</div>
      <h1 class="t">${esc(title)}</h1>
      ${sub ? `<p class="sub">${esc(sub)}</p>` : ""}
      ${legend(series)}
    </div>
    <div style="margin-top:30px">${svg}</div>
    <div class="foot">${note ? `<p class="note">${esc(note)}</p>` : `<span style="flex:1"></span>`}${footMark()}</div>
  </div>`;
}

/* ---------------- Charts ---------------- */

function recoveryChart() {
  // Worked example (MCP.md and README): P0 1,000 + I0 50 = D0 1,050;
  // C0 10,000 ADA; protector reserves 150 + 100 = 250 (USD-pegged).
  const debt = 1050;
  const collateral = 10000;
  const reserve = 250;
  const W = 1088;
  const H = 470;
  const L = 74;
  const R = 170;
  const T = 20;
  const B = 56;
  const pw = W - L - R;
  const ph = H - T - B;
  const p0 = 0.03;
  const p1 = 0.15;
  const ymax = 1800;
  const x = (p) => L + ((p - p0) / (p1 - p0)) * pw;
  const y = (v) => T + ph - (v / ymax) * ph;
  let g = "";
  for (let v = 0; v <= ymax; v += 300) {
    g += `<line x1="${L}" x2="${L + pw}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? C.grid : C.axis}"/>`;
    g += `<text x="${L - 14}" y="${y(v) + 5}" font-size="14" fill="${C.muted}" text-anchor="end">$${fmt(v)}</text>`;
  }
  for (let p = 0.03; p <= 0.1501; p += 0.02) {
    g += `<text x="${x(p)}" y="${T + ph + 28}" font-size="14" fill="${C.muted}" text-anchor="middle">$${p.toFixed(2)}</text>`;
  }
  g += `<text x="${L + pw / 2}" y="${H - 4}" font-size="15" fill="${C.text}" text-anchor="middle" font-weight="560">ADA price at default (USD)</text>`;
  const line = (f, color, dash = "") => {
    const pts = [];
    for (let p = p0; p <= p1 + 1e-9; p += 0.001)
      pts.push(`${x(p).toFixed(1)},${y(f(p)).toFixed(1)}`);
    return `<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" ${dash ? `stroke-dasharray="${dash}"` : ""}/>`;
  };
  // Shortfall the reserve covers, shaded between the two lines.
  const band = [];
  for (let p = p0; p <= p1 + 1e-9; p += 0.002)
    band.push(`${x(p).toFixed(1)},${y(collateral * p + reserve).toFixed(1)}`);
  for (let p = p1; p >= p0 - 1e-9; p -= 0.002)
    band.push(`${x(p).toFixed(1)},${y(collateral * p).toFixed(1)}`);
  g += `<polygon points="${band.join(" ")}" fill="${C.s1}" opacity="0.08"/>`;
  g += line(() => debt, C.muted, "7 6");
  g += line((p) => collateral * p, C.s2);
  g += line((p) => collateral * p + reserve, C.s1);
  // Direct labels at the line ends.
  g += `<text x="${L + pw + 12}" y="${y(debt) + 5}" font-size="15" fill="${C.text}" font-weight="600">Debt owed $1,050</text>`;
  g += `<text x="${L + pw + 12}" y="${y(collateral * p1 + reserve) + 5}" font-size="15" fill="${C.text}" font-weight="600">With Shield</text>`;
  g += `<text x="${L + pw + 12}" y="${y(collateral * p1) + 18}" font-size="15" fill="${C.text}" font-weight="600">Collateral only</text>`;
  // The example point.
  const px = x(0.07);
  g += `<line x1="${px}" x2="${px}" y1="${y(950) - 30}" y2="${y(0)}" stroke="${C.axis}" stroke-dasharray="3 4"/>`;
  g += `<circle cx="${px}" cy="${y(700)}" r="6" fill="${C.s2}" stroke="#fff" stroke-width="2"/>`;
  g += `<circle cx="${px}" cy="${y(950)}" r="6" fill="${C.s1}" stroke="#fff" stroke-width="2"/>`;
  g += `<text x="${px + 12}" y="${y(950) + 22}" font-size="15" fill="${C.ink}" font-weight="700">$950</text>`;
  g += `<text x="${px + 12}" y="${y(700) + 24}" font-size="15" fill="${C.text}" font-weight="650">$700</text>`;
  const cx = x(0.032);
  g += `<text x="${cx}" y="${y(1700)}" font-size="16" fill="${C.ink}" font-weight="760">At $0.07 per ADA</text>`;
  g += `<text x="${cx}" y="${y(1700) + 26}" font-size="15" fill="${C.text}">With Shield: $950 recovered</text>`;
  g += `<text x="${cx}" y="${y(1700) + 50}" font-size="15" fill="${C.text}">Collateral only: $700</text>`;
  g += `<text x="${cx}" y="${y(1700) + 76}" font-size="15" fill="${C.brand}" font-weight="700">71% of the $350 shortfall covered</text>`;
  const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${g}</svg>`;
  return chartCard({
    eyebrow: "Economics",
    title: "Protection reserves close most of the gap when collateral falls",
    sub: "Lender recovery at maturity in the worked example: 1,000 lent for 50 interest against 10,000 ADA, with 250 of reserves.",
    svg,
    series: [
      { name: "Collateral plus protection reserves", color: C.s1 },
      { name: "Collateral only (unprotected loan)", color: C.s2 },
    ],
    note: "Recovery is paid in kind on chain at maturity: no oracle, auction or keeper. Above about $0.105 per ADA the collateral alone exceeds the debt, a trade-off the Risk Lab models.",
  });
}

function budgetChart() {
  const pick = [
    ["accept three-protector programmable loan", "Accept, three protectors"],
    ["refinance programmable loan", "Atomic refinance"],
    [
      "accept protected programmable loan for repayment",
      "Accept, one protector",
    ],
    [
      "partially repay protected programmable loan",
      "Partial repayment, protected",
    ],
    ["accept unprotected programmable loan", "Accept, unprotected"],
    [
      "repay protected programmable loan with borrower only",
      "Full repayment, protected",
    ],
    ["assign programmable protector position", "Protector position sale"],
    ["assign programmable lender position", "Lender position sale"],
    ["partially repay programmable loan", "Partial repayment"],
    ["repay unprotected programmable loan", "Full repayment"],
    ["claim matured protected programmable loan", "Default claim, protected"],
    ["claim matured unprotected programmable loan", "Default claim"],
    ["cancel programmable lender offer", "Cancel an offer"],
  ];
  const txs = lifecycle.native.transactions;
  const rows = pick.map(([k, label]) => {
    const b = txs[k].budget;
    return {
      label,
      values: [
        (100 * Number(b.mem)) / Number(b.maxMem),
        (100 * Number(b.steps)) / Number(b.maxSteps),
      ],
    };
  });
  const series = [
    { name: "Script memory, % of the per-transaction limit", color: C.s1 },
    { name: "Script CPU steps, % of the per-transaction limit", color: C.s2 },
  ];
  return chartCard({
    eyebrow: "Execution budgets on Preprod",
    title: "The heaviest action uses under a fifth of a transaction's budget",
    sub: "Measured on confirmed Preprod transactions of the native lane; limits are the protocol's per-transaction maximums.",
    svg: hbar({
      rows,
      series,
      unit: "%",
      barH: 15,
      gap: 3,
      rowPad: 8,
      valueFmt: (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)),
    }),
    series,
    note: `Source: deployments/preprod.lifecycle.json (${lifecycleTxs} confirmed transactions across both lanes).`,
  });
}

function securityChart() {
  const names = {
    "aiken-context": "Aiken validator tests with full script contexts",
    "preprod-ledger": "Rejected by the Preprod ledger in phase 2",
    "offchain-builder": "Refused by the transaction builders",
    "offchain-test": "Off-chain and API tests",
    "devnet-observation": "Observed on the Yaci ledger",
    "devnet-acceptance": "Accepted by the Yaci ledger (valid paths)",
    "devnet-ledger": "Rejected by the Yaci ledger",
  };
  const count = {};
  for (const t of manifest.tests)
    for (const l of t.layers) count[l] = (count[l] ?? 0) + 1;
  const rows = Object.entries(names)
    .filter(([k]) => count[k])
    .map(([k, label]) => ({ label, values: [count[k]] }))
    .sort((a, b) => b.values[0] - a.values[0]);
  return chartCard({
    eyebrow: "Threat checks T01 to T50",
    title: `${s.pass} of ${s.total} threat checks pass, ${s.contractCriticalWithLedgerRejection} of ${s.contractCriticalRejectionTests} with a real ledger rejection`,
    sub: "How many of the 50 threat checks each verification layer proves. Most checks are proved by two or three layers at once.",
    svg: hbar({
      rows,
      series: [
        { name: "Checks", color: "linear-gradient(90deg,#7c0a22,#c2264d)" },
      ],
      barH: 22,
    }),
    note: `Machine-made report: client/public/security-manifest.json. ${attacks} balanced malicious transactions were submitted to Preprod and ${rejected} were rejected in phase 2; ${controls} honest control transactions confirmed.`,
  });
}

/** The 45 product features by area, as FEATURES.md groups them. */
function featureAreasChart() {
  const rows = [
    { label: "Sharing, alerts and growth", values: [9] },
    { label: "Portfolio and accounting", values: [7] },
    { label: "AI assistant and help", values: [6] },
    { label: "Borrowing", values: [6] },
    { label: "Lending and the market", values: [6] },
    { label: "Credit and reputation", values: [4] },
    { label: "Trust and transparency", values: [4] },
    { label: "Protection", values: [3] },
  ];
  return chartCard({
    eyebrow: "Product",
    title: "45 features on top of the protocol",
    sub: "By area, as FEATURES.md groups them. Each has unit tests, desktop and mobile browser tests, and none changes the validators.",
    svg: hbar({
      rows,
      series: [
        { name: "Features", color: "linear-gradient(90deg,#7c0a22,#c2264d)" },
      ],
      barH: 22,
    }),
    note: "Plus the interface in 20 languages, with on-device translation for any other.",
  });
}

/** The interface languages: curated translations by script direction. */
function languagesPie() {
  return donutCard(
    "Languages",
    "The app in 20 languages",
    "English plus 19 curated translations; any other language is translated on the device by the browser and labelled machine-translated.",
    donut({
      center: "20",
      caption: "languages",
      slices: [
        {
          label: "Left to right (English, Spanish, Chinese, Hindi and 12 more)",
          value: 16,
        },
        { label: "Right to left (Arabic, Persian, Hebrew, Urdu)", value: 4 },
      ],
    }),
    "Amounts, tickers, addresses and hashes are never translated: a figure reads the same in every language.",
  );
}

function testsChart() {
  const rows = [
    {
      label: "Browser tests (Playwright, 13 suites, desktop and mobile)",
      values: [255],
    },
    { label: "Client feature logic (node:test)", values: [357] },
    { label: "Server and API (node:test)", values: [195] },
    { label: "Shared math, ABI and X-Ray (Vitest)", values: [117] },
    { label: "Aiken validator tests", values: [manifest.sources.aikenTests] },
    { label: "Malicious transactions on Preprod", values: [attacks] },
    {
      label: "Confirmed Preprod lifecycle transactions",
      values: [lifecycleTxs],
    },
    { label: "Client components (Vitest)", values: [14] },
  ].sort((a, b) => b.values[0] - a.values[0]);
  return chartCard({
    eyebrow: "Verification",
    title: "Tested from the validator up to the wallet",
    sub: "Automated tests and real transactions behind the release, by layer. Every count comes from a passing run.",
    svg: hbar({
      rows,
      series: [
        { name: "Count", color: "linear-gradient(90deg,#7c0a22,#c2264d)" },
      ],
      barH: 22,
    }),
    note: "Plus 11 real Yaci DevKit ledger lifecycles (offers, protection, origination, repayment, default, partial, refinance, assignment, multi-party and the CIP-113 lane) on every CI run.",
  });
}

function codebaseChart() {
  const parts = [
    ["client", "Web app (React, Vite)"],
    ["tests", "Test suites"],
    ["server", "API server and indexer"],
    ["off-chain", "Off-chain builders and CLI (MeshJS)"],
    ["packages", "Shared math, ABI, X-Ray"],
    ["on-chain", "Validators (Aiken)"],
    ["scripts", "Tooling and Preprod harnesses"],
  ];
  const rows = parts.map(([dir, label]) => {
    const files = execFileSync("git", ["ls-files", dir], {
      cwd: root,
      encoding: "utf8",
    })
      .split("\n")
      .filter(
        (f) =>
          /\.(ak|ts|tsx|mjs|js|css|sh|ps1|py)$/.test(f) &&
          !/generated|openapi\.json/.test(f),
      );
    let lines = 0;
    for (const f of files) lines += read(f).toString("utf8").split("\n").length;
    return { label, values: [Math.round(lines / 100) / 10] };
  });
  rows.sort((a, b) => b.values[0] - a.values[0]);
  return chartCard({
    eyebrow: "Codebase",
    title: "One workspace, seven parts, joined only by the blueprint and .env",
    sub: "Thousands of lines of source per part (code, styles and scripts; generated files excluded).",
    svg: hbar({
      rows,
      series: [
        { name: "k lines", color: "linear-gradient(90deg,#5c0a1c,#9e0f2c)" },
      ],
      unit: "k",
      barH: 22,
      valueFmt: (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)),
    }),
  });
}

/* ---------------- Banner, stats and social card ---------------- */

const bannerCss = `
.banner { position: relative; overflow: hidden; border-radius: 32px; background:
  radial-gradient(900px 520px at 78% 40%, #ffd6e2 0%, rgba(255,214,226,0) 70%),
  radial-gradient(700px 400px at 10% 110%, #ffe7ee 0%, rgba(255,231,238,0) 70%),
  linear-gradient(120deg, #fff9fb 0%, #fdeef3 55%, #fbe1ea 100%); border: 1px solid #f3d5de; }
.banner .wave { position: absolute; inset: 0; opacity: .55; }
.banner h1 { font-weight: 820; letter-spacing: -.025em; color: ${C.ink}; line-height: .98; }
.banner .tag { color: ${C.brand}; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.banner .lead { color: #4a3036; line-height: 1.4; font-weight: 480; }
.chip { display: inline-block; padding: 9px 16px; border-radius: 999px; background: #fff; border: 1px solid #f0cfd8; color: ${C.brand}; font-weight: 650; font-size: 17px; margin: 0 10px 10px 0; box-shadow: 0 2px 10px rgba(158,15,44,.06); }
.logo { display: inline-flex; align-items: center; gap: 12px; font-weight: 760; color: ${C.ink}; }
.logo b { width: 44px; height: 44px; border-radius: 12px; background: linear-gradient(135deg, #c8163f, #7c0a22); display: inline-grid; place-items: center; box-shadow: 0 6px 18px rgba(158,15,44,.25); }
`;
// The stacked-layers CushionLend mark (client/src/components/brand.tsx),
// read from the component so the README uses the app's own logo.
const brandMark = (() => {
  const tsx = read("client/src/components/brand.tsx").toString("utf8");
  const body = tsx.slice(tsx.indexOf("<defs>"), tsx.indexOf("</svg>"));
  return body
    .replace(/\{`\$\{id\}-([a-z]+)`\}/g, '"m-$1"')
    .replace(/\{g\("([a-z]+)"\)\}/g, '"url(#m-$1)"')
    .replace(/"var\(--tc-([0-9a-f]{6})\)"/g, '"#$1"')
    .replace(/stopColor=/g, "stop-color=")
    .replace(/strokeOpacity=/g, "stroke-opacity=")
    .replace(/strokeWidth=/g, "stroke-width=")
    .replace(/strokeLinejoin=/g, "stroke-linejoin=")
    .replace(/\{\/\*[^*]*\*\/\}/g, "")
    .replace(/=\{?"([^"]*)"\}?/g, '="$1"');
})();
const logo = (size, text = 26) =>
  `<div style="display:inline-flex;align-items:center;gap:${Math.round(size * 0.22)}px"><svg width="${size}" height="${size}" viewBox="0 0 100 100">${brandMark}</svg><div style="font-size:${text}px;line-height:1.02;font-weight:820;color:#5c0a1c;letter-spacing:-.015em">CushionLend<br/>Shield</div></div>`;
const waves = (w, h) =>
  `<svg class="wave" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="M0 ${h * 0.78} C ${w * 0.25} ${h * 0.6}, ${w * 0.45} ${h * 1.02}, ${w * 0.7} ${h * 0.74} S ${w} ${h * 0.5}, ${w} ${h * 0.56} V ${h} H0Z" fill="#f9c9d7" opacity=".45"/><path d="M0 ${h * 0.9} C ${w * 0.3} ${h * 0.75}, ${w * 0.55} ${h * 1.05}, ${w} ${h * 0.7} V ${h} H0Z" fill="#f4a9bf" opacity=".28"/></svg>`;

const dots = (w, h) =>
  `<svg class="wave" viewBox="0 0 ${w} ${h}"><defs><pattern id="dp" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill="#e9b3c2" opacity=".55"/></pattern><radialGradient id="dm" cx="72%" cy="45%" r="60%"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><mask id="dk"><rect width="${w}" height="${h}" fill="url(#dm)"/></mask></defs><rect width="${w}" height="${h}" fill="url(#dp)" mask="url(#dk)"/></svg>`;

// A small glass card that shows one protected loan, as the app does.
const loanCard = (
  scale = 1,
) => `<div style="position:absolute;transform:scale(${scale});transform-origin:top left;width:330px;padding:20px 22px;border-radius:22px;background:rgba(255,255,255,.82);border:1px solid #f3d0da;box-shadow:0 24px 60px rgba(158,15,44,.18);backdrop-filter:blur(6px)">
  <div style="display:flex;align-items:center;justify-content:space-between">
    <span style="font-size:13px;font-weight:760;letter-spacing:.08em;color:${C.brand}">PROTECTED LOAN</span>
    <span style="font-size:12.5px;font-weight:700;color:#04663f;background:#e3f6ec;border-radius:999px;padding:4px 10px">Active</span>
  </div>
  <div style="font-size:34px;font-weight:820;color:${C.ink};margin-top:10px;letter-spacing:-.02em">1,000 <span style="font-size:18px;font-weight:700;color:${C.muted}">tUSDM</span></div>
  <div style="font-size:14px;color:${C.muted};margin-top:2px">10,000 ADA collateral · 5% fixed</div>
  <div style="display:flex;gap:8px;margin-top:14px">
    ${["Protector A · 150", "Protector B · 100"].map((t) => `<span style="font-size:12.5px;font-weight:650;color:#7c0a22;background:#fdebf0;border-radius:10px;padding:6px 9px">${t}</span>`).join("")}
  </div>
  <div style="height:8px;border-radius:99px;background:#f6dfe6;margin-top:16px;overflow:hidden"><div style="width:90%;height:100%;background:linear-gradient(90deg,#b3123a,#e0456b)"></div></div>
  <div style="display:flex;justify-content:space-between;font-size:12.5px;color:${C.muted};margin-top:7px"><span>Default with ADA at $0.07</span><b style="color:${C.ink}">90% recovered</b></div>
</div>`;

const statRow = (items, size = 40) =>
  `<div style="display:flex;gap:0;margin-top:34px">${items
    .map(
      ([v, l], i) =>
        `<div style="padding:0 ${i === items.length - 1 ? 0 : 28}px 0 ${i ? 28 : 0}px;${i ? "border-left:1.5px solid #efc9d4;" : ""}"><div style="font-size:${size}px;font-weight:820;color:${C.brand};letter-spacing:-.02em;line-height:1">${esc(v)}</div><div style="font-size:${Math.round(size * 0.38)}px;color:#4a3036;margin-top:8px;font-weight:560">${esc(l)}</div></div>`,
    )
    .join("")}</div>`;

function banner() {
  return `<div class="banner" style="width:1600px;height:640px;padding:60px 80px">
    ${dots(1600, 640)}
    ${waves(1600, 640)}
    <div style="position:absolute;right:120px;top:40px;width:560px;height:560px;border-radius:50%;background:radial-gradient(circle,#ffc4d4 0%,rgba(255,196,212,0) 68%)"></div>
    <img src="${art.hero}" style="position:absolute;right:150px;top:46px;width:470px;filter:drop-shadow(0 30px 50px rgba(158,15,44,.25))"/>
    <div style="position:absolute;left:1060px;top:352px">${loanCard(0.92)}</div>
    <div style="position:relative;width:820px">
      ${logo(72, 28)}
      <div class="tag" style="font-size:16px;margin-top:28px">Protected fixed-term lending on Cardano</div>
      <h1 style="font-size:82px;margin-top:12px">Credit, with<br/>a cushion.</h1>
      <p class="lead" style="font-size:22px;margin-top:18px;width:760px">Isolated per-loan eUTxOs, up to three independent protectors with prefunded reserves, and no oracles, pools or batchers.</p>
      ${statRow(
        [
          [`${s.pass}/${s.total}`, "threat checks pass"],
          [String(rejected), "attacks refused on Preprod"],
          [String(lifecycleTxs), "live Preprod transactions"],
        ],
        38,
      )}
    </div>
  </div>`;
}

function social() {
  return `<div class="banner" style="width:1280px;height:640px;padding:58px 66px;border-radius:0;border:0">
    ${dots(1280, 640)}
    ${waves(1280, 640)}
    <div style="position:absolute;right:30px;top:30px;width:560px;height:560px;border-radius:50%;background:radial-gradient(circle,#ffc4d4 0%,rgba(255,196,212,0) 68%)"></div>
    <img src="${art.hero}" style="position:absolute;right:60px;top:40px;width:430px;filter:drop-shadow(0 30px 50px rgba(158,15,44,.28))"/>
    <div style="position:absolute;left:748px;top:338px">${loanCard(0.86)}</div>
    <div style="position:relative;width:700px">
      ${logo(70, 27)}
      <h1 style="font-size:80px;margin-top:40px">Credit, with<br/>a cushion.</h1>
      <p class="lead" style="font-size:24px;margin-top:20px;width:560px">Non-custodial fixed-term lending on Cardano, with independently funded default protection.</p>
      ${statRow(
        [
          [`${s.pass}/${s.total}`, "threat checks"],
          [String(rejected), "attacks refused"],
          ["0", "oracles or pools"],
        ],
        36,
      )}
    </div>
    <div style="position:absolute;left:66px;bottom:30px;font-size:15px;font-weight:650;color:#8a5a66;letter-spacing:.02em">Aiken · Plutus V3 · MeshJS · Live on Cardano Preprod</div>
  </div>`;
}

function stats() {
  const tiles = [
    [`${s.pass}/${s.total}`, "threat checks pass"],
    [
      `${s.contractCriticalWithLedgerRejection}/${s.contractCriticalRejectionTests}`,
      "critical checks rejected by the real ledger",
    ],
    [String(attacks), "malicious transactions refused on Preprod"],
    [String(lifecycleTxs), "confirmed lifecycle transactions on Preprod"],
    ["0", "oracles, pools, batchers or admin UTxOs"],
  ];
  return `<div class="card" style="width:1600px;padding:34px 40px;display:grid;grid-template-columns:repeat(5,1fr);gap:0;background:linear-gradient(120deg,#fffafb,#fdf0f4)">
    ${tiles
      .map(
        (
          [v, l],
          i,
        ) => `<div style="padding:6px 26px;${i ? "border-left:1px solid #f0d6de;" : ""}">
          <div style="font-size:52px;font-weight:800;color:${C.brand};letter-spacing:-.02em">${esc(v)}</div>
          <div style="font-size:18px;color:${C.text};margin-top:6px;line-height:1.35;font-weight:520">${esc(l)}</div>
        </div>`,
      )
      .join("")}
  </div>`;
}

function featureStrip() {
  const items = [
    [
      art.lend,
      "Lend and protect",
      "Fixed-term offers, 0 to 3 protectors, atomic origination",
    ],
    [
      art.xray,
      "Transaction X-Ray",
      "Every unsigned body decoded and explained before you sign",
    ],
    [
      art.risk,
      "Risk Lab",
      "ADA shocks, break-even default pricing, strategic default",
    ],
    [
      art.security,
      "Security Inspector",
      "T01 to T50 report, script hashes, measured budgets",
    ],
  ];
  return `<div style="width:1600px;display:grid;grid-template-columns:repeat(4,1fr);gap:22px">
    ${items
      .map(
        ([
          img,
          t,
          d,
        ]) => `<div class="card" style="padding:26px 28px;text-align:center;background:linear-gradient(180deg,#fff,#fdf2f6)">
          <img src="${img}" style="height:170px;object-fit:contain"/>
          <div style="font-size:24px;font-weight:760;color:${C.ink};margin-top:12px">${esc(t)}</div>
          <div style="font-size:17px;color:${C.muted};margin-top:8px;line-height:1.4">${esc(d)}</div>
        </div>`,
      )
      .join("")}
  </div>`;
}

/* ---------------- Donut charts ---------------- */

// Categorical order for slices (validated adjacent-pair order, light mode).
const SLICES = [
  "#5c0a1c",
  "#7c0a22",
  "#9e0f2c",
  "#b81840",
  "#d13f63",
  "#e06a89",
  "#eb94ac",
  "#f3bccb",
];

function donut({ slices, center, caption, size = 360 }) {
  const total = slices.reduce((n, x) => n + x.value, 0);
  const r = size / 2 - 6;
  const inner = r * 0.62;
  const cx = size / 2;
  let a = -Math.PI / 2;
  let g = "";
  slices.forEach((x, i) => {
    const sweep = (x.value / total) * Math.PI * 2;
    const a1 = a + sweep;
    const large = sweep > Math.PI ? 1 : 0;
    const p = (ang, rad) =>
      `${(cx + rad * Math.cos(ang)).toFixed(2)} ${(cx + rad * Math.sin(ang)).toFixed(2)}`;
    g += `<path d="M${p(a, r)} A${r} ${r} 0 ${large} 1 ${p(a1, r)} L${p(a1, inner)} A${inner} ${inner} 0 ${large} 0 ${p(a, inner)} Z" fill="${x.color ?? SLICES[i]}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>`;
    a = a1;
  });
  g += `<text x="${cx}" y="${cx + 4}" text-anchor="middle" font-size="54" font-weight="800" fill="${C.ink}">${esc(center)}</text>`;
  g += `<text x="${cx}" y="${cx + 36}" text-anchor="middle" font-size="17" fill="${C.muted}">${esc(caption)}</text>`;
  const svg = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${g}</svg>`;
  const rows = slices
    .map(
      (
        x,
        i,
      ) => `<div style="display:flex;align-items:center;gap:12px;padding:7px 0;border-bottom:1px solid ${C.grid}">
        <i style="width:16px;height:16px;border-radius:5px;background:${x.color ?? SLICES[i]};flex:none"></i>
        <span style="flex:1;font-size:18px;color:${C.text}">${esc(x.label)}</span>
        <b style="font-size:18px;color:${C.ink};min-width:48px;text-align:right">${fmt(x.value)}</b>
        <span style="font-size:16px;color:${C.muted};min-width:52px;text-align:right">${Math.round((100 * x.value) / total)}%</span>
      </div>`,
    )
    .join("");
  return `<div style="display:flex;gap:44px;align-items:center">${svg}<div style="flex:1">${rows}</div></div>`;
}

function donutCard(eyebrow, title, sub, chart, note = "") {
  return chartCard({ eyebrow, title, sub, svg: chart, note, width: 1120 });
}

function activityPie() {
  const n = {
    offer: 0,
    protection: 0,
    accept: 0,
    repay: 0,
    partial: 0,
    claim: 0,
    assign: 0,
    other: 0,
  };
  for (const lane of ["native", "programmable"])
    for (const k of Object.keys(lifecycle[lane].transactions)) {
      if (k.startsWith("post") && k.endsWith("lender offer")) n.offer++;
      else if (k.startsWith("post")) n.protection++;
      else if (k.startsWith("accept")) n.accept++;
      else if (k.startsWith("repay")) n.repay++;
      else if (k.startsWith("partially")) n.partial++;
      else if (k.startsWith("claim")) n.claim++;
      else if (k.startsWith("assign")) n.assign++;
      else n.other++;
    }
  return donutCard(
    "Activity on Preprod",
    "Every kind of transaction, confirmed on the public testnet",
    "The two lanes' recorded lifecycle (native tUSDM and the CIP-113 programmable asset), by action.",
    donut({
      center: String(lifecycleTxs),
      caption: "transactions",
      slices: [
        { label: "Lending offers posted", value: n.offer },
        { label: "Protection commitments", value: n.protection },
        { label: "Loans originated", value: n.accept },
        { label: "Full repayments", value: n.repay },
        { label: "Partial repayments", value: n.partial },
        { label: "Default claims at maturity", value: n.claim },
        { label: "Position sales", value: n.assign },
        { label: "Refinances and cancellations", value: n.other },
      ],
    }),
    "Source: deployments/preprod.lifecycle.json. Every transaction is confirmed in a recorded block; 4 settlements went through the standalone CLI with no server.",
  );
}

function attackPie() {
  const n = {};
  for (const r of manifest.tests)
    for (const c of r.checks)
      if (c.layer === "preprod-ledger" && c.detail?.bodyHash) n[c.ref] = c;
  const by = {};
  const action = (ref) => ref.split("-")[0];
  for (const ref of Object.keys(n))
    by[action(ref)] = (by[action(ref)] ?? 0) + 1;
  const names = {
    accept: "Origination",
    repay: "Full repayment",
    claim: "Default claim",
    partial: "Partial repayment",
    refinance: "Refinance",
    assign: "Position sale",
  };
  const slices = Object.entries(names)
    .filter(([k]) => by[k])
    .map(([k, label]) => ({ label, value: by[k] }))
    .sort((a, b) => b.value - a.value);
  const total = slices.reduce((t, x) => t + x.value, 0);
  return donutCard(
    "Attacks on the real ledger",
    "Which transactions the malicious bodies targeted",
    "Distinct attacks cited by the threat checks, by the action whose honest body was altered. Each one was rejected in phase 2.",
    donut({ center: String(total), caption: "attacks", slices }),
    `${rejected} of ${attacks} submitted attacks were rejected in phase 2 across ${manifest.preprodLedgerRuns.length} runs; the target output stayed unspent every time.`,
  );
}

function depthPie() {
  const by = { 1: 0, 2: 0, 3: 0 };
  for (const t of manifest.tests) by[Math.min(3, t.layers.length)]++;
  return donutCard(
    "Defense in depth",
    "Most threats are proved by more than one independent layer",
    "Threat checks T01 to T50 by how many verification layers prove each one.",
    donut({
      center: String(manifest.tests.length),
      caption: "threat checks",
      slices: [
        { label: "Three or more layers", value: by[3], color: "#7c0a22" },
        { label: "Two layers", value: by[2], color: "#c2264d" },
        { label: "One layer", value: by[1], color: "#eda5b8" },
      ],
    }),
  );
}

function recoveryPie() {
  return donutCard(
    "Where the recovery comes from",
    "At USD 0.07 per ADA, protectors supply a quarter of the lender's recovery",
    "Lender recovery at default in the worked example (debt 1,050).",
    donut({
      center: "$950",
      caption: "recovered",
      slices: [
        {
          label: "Collateral: 10,000 ADA at USD 0.07",
          value: 700,
          color: "#5c0a1c",
        },
        { label: "Protector A reserve", value: 150, color: "#c2264d" },
        { label: "Protector B reserve", value: 100, color: "#eda5b8" },
      ],
    }),
    "Without protection the lender would recover USD 700 and lose USD 350. The reserves cover USD 250 of that loss: 71%.",
  );
}

/* ---------------- Money flow (Sankey) ---------------- */

function moneyFlow() {
  // Values in USD at 0.07 USD per ADA (the worked example's stress price).
  const W = 1500;
  const H = 650;
  const k = 0.24; // px per USD
  const colX = [40, 620, 1200];
  const nodeW = 22;
  const gap = 26;
  const left = [
    {
      id: "lender",
      label: "Lender",
      sub: "principal 1,000",
      v: 1000,
      color: "#d9708d",
    },
    {
      id: "prem",
      label: "Borrower",
      sub: "premiums 15",
      v: 15,
      color: "#e3849e",
    },
    {
      id: "coll",
      label: "Borrower",
      sub: "10,000 ADA collateral ($700)",
      v: 700,
      color: "#5c0a1c",
    },
    {
      id: "ra",
      label: "Protector A",
      sub: "reserve 150",
      v: 150,
      color: "#b3123a",
    },
    {
      id: "rb",
      label: "Protector B",
      sub: "reserve 100",
      v: 100,
      color: "#eda5b8",
    },
  ];
  const mid = [
    {
      id: "borrower",
      label: "Borrower receives",
      sub: "1,000 at once",
      v: 1000,
    },
    {
      id: "protectors",
      label: "Protectors earn",
      sub: "premiums 9 + 6",
      v: 15,
    },
    {
      id: "vault",
      label: "Agreement vault",
      sub: "950 locked under LoanAuth",
      v: 950,
    },
  ];
  const right = [
    {
      id: "claim",
      label: "Lender claims at maturity",
      sub: "950 instead of 700",
      v: 950,
    },
  ];
  const place = (nodes, x) => {
    let y = 40;
    for (const n of nodes) {
      n.x = x;
      n.y = y;
      n.h = Math.max(n.v * k, 6);
      n.in = n.y;
      n.out = n.y;
      y += n.h + gap;
    }
  };
  place(left, colX[0]);
  place(mid, colX[1]);
  // Center the single right node on the vault.
  const vault = mid[2];
  right[0].x = colX[2];
  right[0].y = vault.y;
  right[0].h = vault.h;
  right[0].in = vault.y;
  const byId = Object.fromEntries(
    [...left, ...mid, ...right].map((n) => [n.id, n]),
  );
  const links = [
    ["lender", "borrower", 1000, "#d9708d"],
    ["prem", "protectors", 15, "#e3849e"],
    ["coll", "vault", 700, "#5c0a1c"],
    ["ra", "vault", 150, "#b3123a"],
    ["rb", "vault", 100, "#eda5b8"],
    ["vault", "claim", 950, "#9e0f2c"],
  ];
  let g = "";
  for (const [a, b, v, color] of links) {
    const s = byId[a];
    const t = byId[b];
    const h = v * k;
    const x0 = s.x + nodeW;
    const x1 = t.x;
    const y0 = s.out;
    const y1 = t.in;
    s.out += h;
    t.in += h;
    const mx = (x0 + x1) / 2;
    g += `<path d="M${x0} ${y0} C${mx} ${y0} ${mx} ${y1} ${x1} ${y1} L${x1} ${y1 + h} C${mx} ${y1 + h} ${mx} ${y0 + h} ${x0} ${y0 + h} Z" fill="${color}" opacity=".28"/>`;
  }
  for (const n of [...left, ...mid, ...right]) {
    g += `<rect x="${n.x}" y="${n.y}" width="${nodeW}" height="${n.h}" rx="4" fill="${n.color ?? "#9e0f2c"}"/>`;
    const tx =
      n.x === colX[0]
        ? n.x + nodeW + 14
        : n.x === colX[2]
          ? n.x - 14
          : n.x + nodeW + 14;
    const anchor = n.x === colX[2] ? "end" : "start";
    const ty = n.y + n.h / 2;
    g += `<text x="${tx}" y="${ty - 2}" font-size="18" font-weight="720" fill="${C.ink}" text-anchor="${anchor}">${esc(n.label)}</text>`;
    g += `<text x="${tx}" y="${ty + 20}" font-size="15" fill="${C.muted}" text-anchor="${anchor}">${esc(n.sub)}</text>`;
  }
  g += `<text x="${colX[0]}" y="22" font-size="14" font-weight="700" fill="${C.brand}" letter-spacing="1.5">ORIGINATION, ONE TRANSACTION</text>`;
  g += `<text x="${colX[1]}" y="22" font-size="14" font-weight="700" fill="${C.brand}" letter-spacing="1.5">DURING THE TERM</text>`;
  g += `<text x="${colX[2] + nodeW}" y="22" font-size="14" font-weight="700" fill="${C.brand}" letter-spacing="1.5" text-anchor="end">DEFAULT AT MATURITY</text>`;
  const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${g}</svg>`;
  return chartCard({
    eyebrow: "Follow the money",
    title: "A protected loan, from origination to a default claim",
    sub: `The worked example in USD at 0.07 per ADA. Band widths are to scale. If the borrower repays instead, the lender gets 1,050 and the vault returns the collateral and the reserves.`,
    svg,
    width: 1616,
  });
}

/* ---------------- Model diagrams ---------------- */

function llmNetwork() {
  // Read from the reference model's GGUF metadata (ollama show qwen3:8b):
  // 36 blocks, grouped-query attention, embedding 4,096, FFN 12,288.
  const W = 1500;
  const H = 790;
  let g = "";
  const box = (x, y, w, h, fill, stroke, title, sub = "", tc = C.ink) => {
    g += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
    g += `<text x="${x + w / 2}" y="${y + h / 2 - (sub ? 4 : -6)}" text-anchor="middle" font-size="17" font-weight="720" fill="${tc}">${esc(title)}</text>`;
    if (sub)
      g += `<text x="${x + w / 2}" y="${y + h / 2 + 18}" text-anchor="middle" font-size="14" fill="${tc === C.ink ? C.muted : tc}">${esc(sub)}</text>`;
  };
  const arrow = (x0, y0, x1, y1) => {
    g += `<line x1="${x0}" y1="${y0}" x2="${x1 - 8}" y2="${y1}" stroke="${C.axis}" stroke-width="2.5"/><path d="M${x1} ${y1} l-10 -6 v12z" fill="${C.axis}"/>`;
  };
  // Top row: the pipeline.
  const y = 40;
  box(20, y, 190, 86, "#fff5f8", "#f0cfd8", "Prompt", "facts JSON + question");
  arrow(212, y + 43, 250, y + 43);
  box(250, y, 190, 86, "#fff5f8", "#f0cfd8", "Tokenizer", "about 152k tokens");
  arrow(442, y + 43, 480, y + 43);
  box(480, y, 200, 86, "#fdf1f4", "#efc3cf", "Embedding", "4,096 dimensions");
  arrow(682, y + 43, 716, y + 43);
  // 32 layers as bars.
  const lx = 716;
  for (let i = 0; i < 36; i++) {
    g += `<rect x="${lx + i * 13.3}" y="${y - 4}" width="9.5" height="94" rx="3" fill="${i % 2 ? "#b3123a" : "#d9708d"}"/>`;
  }
  g += `<text x="${lx + 240}" y="${y + 118}" text-anchor="middle" font-size="15" fill="${C.text}" font-weight="650">36 identical transformer layers</text>`;
  arrow(lx + 36 * 13.3 + 2, y + 43, lx + 36 * 13.3 + 40, y + 43);
  box(
    1238,
    y,
    240,
    86,
    "#fff5f8",
    "#f0cfd8",
    "RMSNorm + output head",
    "next-token scores",
  );
  // Zoom lines into one block.
  g += `<path d="M${lx + 45} ${y + 92} L120 300 M${lx + 59} ${y + 92} L1380 300" stroke="${C.axis}" stroke-dasharray="4 5" fill="none"/>`;
  // Block detail.
  g += `<rect x="60" y="300" width="1380" height="380" rx="22" fill="#fffafb" stroke="#f0d6de"/>`;
  g += `<text x="90" y="336" font-size="15" font-weight="700" letter-spacing="1.5" fill="${C.brand}">ONE LAYER, REPEATED 36 TIMES WITH A RESIDUAL PATH</text>`;
  box(90, 380, 150, 70, "#ffffff", "#e5d3d8", "RMSNorm");
  arrow(242, 415, 280, 415);
  g += `<rect x="280" y="355" width="400" height="124" rx="14" fill="#fdf1f4" stroke="#efc3cf" stroke-width="1.5"/>`;
  g += `<text x="480" y="384" text-anchor="middle" font-size="17" font-weight="720" fill="${C.ink}">Grouped-query self-attention</text>`;
  g += `<text x="480" y="412" text-anchor="middle" font-size="14" fill="#7c0a22">32 query heads share 8 key/value heads</text>`;
  g += `<text x="480" y="436" text-anchor="middle" font-size="14" fill="#7c0a22">head size 128, causal mask</text>`;
  g += `<text x="480" y="460" text-anchor="middle" font-size="13" fill="${C.muted}">rotary positions, base 1,000,000</text>`;
  arrow(682, 415, 720, 415);
  box(720, 380, 150, 70, "#ffffff", "#e5d3d8", "RMSNorm");
  arrow(872, 415, 910, 415);
  // Feed-forward as a small neural network: 4096 -> 12288 -> 4096.
  const cols = [
    { x: 960, n: 6, label: "4,096" },
    { x: 1140, n: 10, label: "12,288" },
    { x: 1320, n: 6, label: "4,096" },
  ];
  const pts = cols.map((c) =>
    Array.from({ length: c.n }, (_, i) => ({
      x: c.x,
      y: 415 + (i - (c.n - 1) / 2) * 21,
    })),
  );
  for (let a = 0; a < 2; a++)
    for (const p of pts[a])
      for (const q of pts[a + 1])
        g += `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" stroke="#b3123a" stroke-opacity=".12"/>`;
  pts.forEach((col, i) => {
    for (const p of col)
      g += `<circle cx="${p.x}" cy="${p.y}" r="8" fill="${i === 1 ? "#b3123a" : "#d9708d"}" stroke="#fff" stroke-width="2"/>`;
  });

  cols.forEach((c) => {
    g += `<text x="${c.x}" y="${c.n === 10 ? 540 : 502}" text-anchor="middle" font-size="14" fill="${C.text}" font-weight="650">${c.label}</text>`;
  });
  g += `<text x="1140" y="575" text-anchor="middle" font-size="15" fill="${C.text}" font-weight="700">Gated feed-forward network</text>`;
  g += `<path d="M90 450 V640 H1400 V430 H1360" fill="none" stroke="#c2264d" stroke-width="2" stroke-dasharray="6 6"/>`;
  g += `<text x="110" y="628" font-size="14" fill="#7c0a22" font-weight="650">residual connection: each layer adds its output to its input</text>`;
  // Footer facts.
  const facts = [
    ["8.2B", "parameters"],
    ["Q4_K_M", "4-bit quantized weights"],
    ["4,096", "context tokens used"],
    ["400", "output tokens at most"],
    ["0", "temperature, fixed seed"],
  ];
  facts.forEach(([v, l], i) => {
    const fx = 60 + i * 280;
    g += `<text x="${fx}" y="740" font-size="30" font-weight="800" fill="${C.brand}">${esc(v)}</text>`;
    g += `<text x="${fx}" y="768" font-size="15" fill="${C.text}">${esc(l)}</text>`;
  });
  const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${g}</svg>`;
  return chartCard({
    eyebrow: "Model 1 · the language model",
    title: "Qwen3 8B, running locally through Ollama",
    sub: `A decoder-only transformer, the reference model for the assistant. It only rewords facts the app computed; the guards check every word that comes out.`,
    svg,
    note: `Architecture from the model file's own metadata. Any Ollama model can be configured; it is pinned by digest, reached on loopback only, and nothing leaves the machine.`,
    width: 1616,
  });
}

function forestDiagram() {
  const W = 1500;
  const H = 600;
  let g = "";
  // Feature column.
  const feats = [
    "Amount (log)",
    "ADA in new outputs (log)",
    "Protocol events",
    "Time since last transition",
    "Transitions in the last day",
    "Unclassified settlement tag",
    "Action type (10, one-hot)",
  ];
  g += `<text x="30" y="34" font-size="14" font-weight="700" letter-spacing="1.5" fill="${C.brand}">16 FEATURES PER TRANSACTION</text>`;
  feats.forEach((f, i) => {
    g += `<rect x="30" y="${56 + i * 56}" width="280" height="42" rx="10" fill="#fdf1f4" stroke="#efc3cf"/>`;
    g += `<text x="46" y="${83 + i * 56}" font-size="15" fill="#7c0a22" font-weight="600">${esc(f)}</text>`;
  });
  // Trees.
  g += `<text x="420" y="34" font-size="14" font-weight="700" letter-spacing="1.5" fill="${C.brand}">100 ISOLATION TREES, 256 ROWS EACH, DEPTH AT MOST 8</text>`;
  const tree = (ox, oy, path) => {
    const lv = [
      [0],
      [-1, 1],
      [-1.5, -0.5, 0.5, 1.5],
      [-1.75, -1.25, -0.75, -0.25, 0.25, 0.75, 1.25, 1.75],
    ];
    const pos = (d, i) => ({ x: ox + lv[d][i] * 70, y: oy + d * 70 });
    for (let d = 0; d < 3; d++)
      for (let i = 0; i < lv[d].length; i++)
        for (const c of [2 * i, 2 * i + 1]) {
          const a = pos(d, i);
          const b = pos(d + 1, c);
          const on = path[d] === i && path[d + 1] === c;
          g += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${on ? "#b3123a" : C.axis}" stroke-width="${on ? 4 : 2}"/>`;
        }
    for (let d = 0; d < 4; d++)
      for (let i = 0; i < lv[d].length; i++) {
        const p = pos(d, i);
        const on = path[d] === i;
        const leaf = on && d === path.length - 1;
        g += `<circle cx="${p.x}" cy="${p.y}" r="${leaf ? 11 : 8}" fill="${on ? "#b3123a" : "#ffffff"}" stroke="${on ? "#b3123a" : "#cdb7bd"}" stroke-width="2"/>`;
      }
  };
  tree(520, 90, [0, 0, 0]);
  tree(820, 90, [0, 1, 3, 6]);
  tree(1120, 90, [0, 1, 2]);
  g += `<text x="820" y="350" text-anchor="middle" font-size="16" fill="${C.text}">An unusual transaction is isolated in few random splits (short crimson paths);</text>`;
  g += `<text x="820" y="374" text-anchor="middle" font-size="16" fill="${C.text}">a typical one needs many.</text>`;
  // Score formula and output.
  g += `<rect x="420" y="410" width="500" height="168" rx="16" fill="#fff5f8" stroke="#f0cfd8"/>`;
  g += `<text x="445" y="446" font-size="14" font-weight="700" letter-spacing="1.5" fill="${C.brand}">SCORE</text>`;
  g += `<foreignObject x="440" y="456" width="470" height="100"><div xmlns="http://www.w3.org/1999/xhtml" class="math">
    <div class="eq"><i>s</i>(<i>x</i>,&#8202;<i>n</i>) = 2<sup><span class="neg">&minus;</span><span class="fr"><span><i>E</i>[<i>h</i>(<i>x</i>)]</span><span><i>c</i>(<i>n</i>)</span></span></sup></div>
    <div class="eq sm"><i>c</i>(<i>n</i>) = 2&#8202;<i>H</i>(<i>n</i>&minus;1) &minus; <span class="fr"><span>2(<i>n</i>&minus;1)</span><span><i>n</i></span></span>, &nbsp;<i>n</i> = 256</div>
  </div></foreignObject>`;
  g += `<text x="445" y="566" font-size="14" fill="${C.muted}">E[h(x)]: mean path length over the 100 trees · H: harmonic number</text>`;
  g += `<rect x="960" y="410" width="520" height="168" rx="16" fill="#fbf3f5" stroke="#e6bcc7"/>`;
  g += `<text x="985" y="446" font-size="14" font-weight="700" letter-spacing="1.5" fill="#7c0a22">WHAT THE X-RAY SHOWS</text>`;
  g += `<text x="985" y="482" font-size="16" fill="${C.text}">"Unusual" above the 95th percentile of training scores</text>`;
  g += `<text x="985" y="510" font-size="16" fill="${C.text}">The features that isolated it earliest, in plain words</text>`;
  g += `<text x="985" y="538" font-size="16" fill="${C.text}">Advisory only: the rule-based Risk Score stays primary</text>`;
  // Every feature feeds every tree.
  for (let i = 0; i < 7; i++)
    g += `<path d="M312 ${77 + i * 56} H340" stroke="${C.axis}" stroke-width="2"/>`;
  g += `<path d="M340 77 V${77 + 6 * 56}" stroke="${C.axis}" stroke-width="2"/>`;
  g += `<path d="M340 245 H392" stroke="${C.axis}" stroke-width="2.5"/><path d="M402 245 l-10 -6 v12z" fill="${C.axis}"/>`;
  const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${g}</svg>`;
  return chartCard({
    eyebrow: "Model 2 · the learned anomaly check",
    title: "An isolation forest trained on the protocol's own transactions",
    sub: `Unsupervised, so it needs no labelled attacks. Retrained every 10 minutes on up to 5,000 indexed transactions with a fixed seed: the same data always gives the same model.`,
    svg,
    width: 1616,
  });
}

/* ---------------- Connection diagrams ---------------- */

const KIND = {
  role: { f: "#fff6f8", s: "#efc3cf", t: C.ink, sub: C.muted, a: "#9e0f2c" },
  svc: {
    f: "#fdf1f4",
    s: "#e6b3c1",
    t: "#5c0a1c",
    sub: "#8a5a66",
    a: "#d13f63",
  },
  db: {
    f: "#fbf3f5",
    s: "#dcb2bd",
    t: "#4a0a18",
    sub: "#7d5560",
    a: "#7c0a22",
  },
  chain: {
    f: "#f6e8ec",
    s: "#cf9aaa",
    t: "#3d0613",
    sub: "#74424f",
    a: "#5c0a1c",
  },
  seam: {
    f: "#9e0f2c",
    s: "#9e0f2c",
    t: "#ffffff",
    sub: "#ffd7e1",
    a: "#ffffff",
  },
  vault: {
    f: "#fff8f0",
    s: "#e8c9a0",
    t: "#5a3410",
    sub: "#8a6440",
    a: "#b0742a",
  },
};

function diagram({ W, H, groups = [], nodes, edges }) {
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  for (const gr of groups) byId[gr.id] = gr;
  const anchor = (n, side, off = 0) => {
    if (side === "l") return [n.x, n.y + n.h / 2 + off];
    if (side === "r") return [n.x + n.w, n.y + n.h / 2 + off];
    if (side === "t") return [n.x + n.w / 2 + off, n.y];
    return [n.x + n.w / 2 + off, n.y + n.h];
  };
  const dir = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] };
  let back = "";
  let mid = "";
  let front = "";
  const colors = new Set();
  for (const gr of groups) {
    back += `<rect x="${gr.x}" y="${gr.y}" width="${gr.w}" height="${gr.h}" rx="24" fill="${gr.fill ?? "#fcf8f9"}" stroke="${gr.stroke ?? "#ecdce1"}" stroke-width="1.5" stroke-dasharray="${gr.dash ?? "0"}"/>`;
    back += `<text x="${gr.x + 24}" y="${gr.y + 34}" font-size="13.5" font-weight="760" letter-spacing="1.4" fill="${gr.color ?? C.brand}">${esc(gr.label.toUpperCase())}</text>`;
    if (gr.sub)
      back += `<text x="${gr.x + 24}" y="${gr.y + 54}" font-size="13" fill="${C.muted}">${esc(gr.sub)}</text>`;
  }
  for (const e of edges) {
    const [fa, fs, fo = 0] = e.from;
    const [ta, ts, to = 0] = e.to;
    const p0 = anchor(byId[fa], fs, fo);
    const p1 = anchor(byId[ta], ts, to);
    const dist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d = e.bend ?? Math.max(28, Math.min(150, dist * 0.45));
    const c0 = [p0[0] + dir[fs][0] * d, p0[1] + dir[fs][1] * d];
    const c1 = [p1[0] + dir[ts][0] * d, p1[1] + dir[ts][1] * d];
    const color = e.color ?? "#b98d99";
    colors.add(color);
    const id = color.slice(1);
    mid += `<path d="M${p0[0]} ${p0[1]} C${c0[0]} ${c0[1]} ${c1[0]} ${c1[1]} ${p1[0]} ${p1[1]}" fill="none" stroke="${color}" stroke-width="${e.width ?? 2.2}" ${e.dash ? 'stroke-dasharray="7 6"' : ""} marker-end="url(#ah-${id})" ${e.both ? `marker-start="url(#ah-${id})"` : ""}/>`;
    if (e.label) {
      const t = e.at ?? 0.5;
      const u = 1 - t;
      const bx =
        u ** 3 * p0[0] +
        3 * u * u * t * c0[0] +
        3 * u * t * t * c1[0] +
        t ** 3 * p1[0];
      const by =
        u ** 3 * p0[1] +
        3 * u * u * t * c0[1] +
        3 * u * t * t * c1[1] +
        t ** 3 * p1[1];
      const lines = e.label.split("\n");
      const lw = Math.max(...lines.map((l) => l.length)) * 7.1 + 24;
      const lh = lines.length * 18 + 12;
      const lx = bx + (e.dx ?? 0);
      const ly = by + (e.dy ?? 0);
      front += `<rect x="${lx - lw / 2}" y="${ly - lh / 2}" width="${lw}" height="${lh}" rx="${Math.min(lh / 2, 12)}" fill="#ffffff" stroke="${color}" stroke-opacity=".55"/>`;
      lines.forEach((l, i) => {
        front += `<text x="${lx}" y="${ly - lh / 2 + 21 + i * 18}" text-anchor="middle" font-size="13" font-weight="620" fill="${C.text}">${esc(l)}</text>`;
      });
    }
  }
  for (const n of nodes) {
    const k = KIND[n.kind ?? "svc"];
    const r = n.round ?? 16;
    front += `<rect x="${n.x}" y="${n.y + 3}" width="${n.w}" height="${n.h}" rx="${r}" fill="${k.s}" opacity=".35"/>`;
    front += `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${r}" fill="${k.f}" stroke="${k.s}" stroke-width="1.5"/>`;
    if (n.kind !== "seam")
      front += `<rect x="${n.x + 14}" y="${n.y + 14}" width="5" height="${n.h - 28}" rx="2.5" fill="${k.a}"/>`;
    const subs = n.sub ? n.sub.split("\n") : [];
    const total = 22 + subs.length * 19;
    const tx = n.kind === "seam" || n.center ? n.x + n.w / 2 : n.x + 32;
    const anchorTxt = n.kind === "seam" || n.center ? "middle" : "start";
    let ty = n.y + n.h / 2 - total / 2 + 17;
    front += `<text x="${tx}" y="${ty}" text-anchor="${anchorTxt}" font-size="${n.fs ?? 17}" font-weight="760" fill="${k.t}">${esc(n.title)}</text>`;
    for (const sl of subs) {
      ty += 20;
      front += `<text x="${tx}" y="${ty}" text-anchor="${anchorTxt}" font-size="13.5" fill="${k.sub}">${esc(sl)}</text>`;
    }
  }
  const defs = [...colors]
    .map(
      (c) =>
        `<marker id="ah-${c.slice(1)}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${c}"/></marker>`,
    )
    .join("");
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${back}${mid}${front}</svg>`;
}

const RED = "#9e0f2c";
const BLUE = "#d9708d";
const GREEN = "#c2264d";
const VIOLET = "#5c0a1c";

function valueFlowDiagram() {
  const h = 88;
  const ys = [20, 140, 260, 380];
  const nodes = [
    {
      id: "L",
      x: 0,
      y: ys[0],
      w: 300,
      h,
      kind: "role",
      title: "Lender",
      sub: "lending offer UTxO\nprincipal P0",
    },
    {
      id: "B",
      x: 0,
      y: ys[1],
      w: 300,
      h,
      kind: "role",
      title: "Borrower",
      sub: "collateral C0\nplus premiums Q",
    },
    {
      id: "P1",
      x: 0,
      y: ys[2],
      w: 300,
      h,
      kind: "role",
      title: "Protector 1",
      sub: "protection commitment\nreserve R0[1]",
    },
    {
      id: "P2",
      x: 0,
      y: ys[3],
      w: 300,
      h,
      kind: "role",
      title: "Protector 2",
      sub: "protection commitment\nreserve R0[2]",
    },
    {
      id: "TX",
      x: 590,
      y: 20,
      w: 300,
      h: 448,
      kind: "seam",
      title: "Origination",
      sub: "one atomic transaction\n\nmints one LoanAuth token\nchecks every amount,\nsigner and validity window\n\nall or nothing",
    },
    {
      id: "oB",
      x: 1180,
      y: ys[0],
      w: 300,
      h,
      kind: "role",
      title: "Borrower",
      sub: "receives principal P0\nat once",
    },
    {
      id: "oP1",
      x: 1180,
      y: ys[1],
      w: 300,
      h,
      kind: "role",
      title: "Protector 1",
      sub: "earns premium Q[1]\nupfront",
    },
    {
      id: "oP2",
      x: 1180,
      y: ys[2],
      w: 300,
      h,
      kind: "role",
      title: "Protector 2",
      sub: "earns premium Q[2]\nupfront",
    },
    {
      id: "AG",
      x: 1180,
      y: ys[3],
      w: 300,
      h,
      kind: "vault",
      title: "Agreement eUTxO",
      sub: "C0 + R0[1..3] locked\nunder LoanAuth until T",
    },
  ];
  const ins = [
    ["L", "P0", BLUE],
    ["B", "C0 + Q", VIOLET],
    ["P1", "R0[1]", RED],
    ["P2", "R0[2]", RED],
  ];
  const outs = [
    ["oB", "P0", BLUE],
    ["oP1", "Q[1]", "#d9708d"],
    ["oP2", "Q[2]", "#d9708d"],
    ["AG", "C0 + R0", "#9e0f2c"],
  ];
  const edges = [
    ...ins.map(([id, label, color], i) => ({
      from: [id, "r"],
      to: ["TX", "l", -150 + i * 100],
      label,
      color,
    })),
    ...outs.map(([id, label, color], i) => ({
      from: ["TX", "r", -150 + i * 100],
      to: [id, "l"],
      label,
      color,
    })),
  ];
  return chartCard({
    eyebrow: "Value flow",
    title: "Three parties, one atomic origination",
    sub: "Who puts in what, and where it goes. Either every leg settles in the same transaction, or none does.",
    svg: diagram({ W: 1480, H: 490, nodes, edges }),
    width: 1600,
  });
}

function architectureDiagram() {
  const vx = (i) => 24 + (i % 4) * 216;
  const vy = (i) => 76 + Math.floor(i / 4) * 78;
  const validators = [
    ["offer_vault", "lending offers"],
    ["protected_origin", "protection commitments"],
    ["agreement_vault", "active agreements"],
    ["agreement_auth", "LoanAuth mint"],
    ["partial_repayment", "pro-rata release"],
    ["default_claim", "claim at maturity"],
    ["assignment", "position sales"],
    ["programmable_vault", "CIP-113 lane"],
  ].map(([t, sub], i) => ({
    id: `v${i}`,
    x: vx(i),
    y: vy(i),
    w: 204,
    h: 62,
    kind: "role",
    title: t,
    sub,
    fs: 15.5,
  }));
  const groups = [
    {
      id: "OC",
      x: 0,
      y: 0,
      w: 900,
      h: 238,
      label: "on-chain/ · Aiken, Plutus V3",
      sub: "",
    },
  ];
  const nodes = [
    ...validators,
    {
      id: "DEV",
      x: 1120,
      y: 76,
      w: 360,
      h: 90,
      kind: "chain",
      title: "devnet/",
      sub: "Yaci DevKit: a local chain\nfor integration tests",
    },
    {
      id: "SH",
      x: 0,
      y: 330,
      w: 320,
      h: 96,
      kind: "db",
      title: "packages/shared",
      sub: "exact economics, ABI codec,\nX-Ray decoder and summary",
    },
    {
      id: "BP",
      x: 420,
      y: 340,
      w: 330,
      h: 76,
      kind: "seam",
      title: "blueprint/plutus.json",
      sub: "CIP-57 blueprint + Shield ABI",
    },
    {
      id: "ENV",
      x: 1120,
      y: 340,
      w: 360,
      h: 76,
      kind: "seam",
      title: ".env",
      sub: "INDEXER_URL, OGMIOS_URL, ...",
    },
    {
      id: "CL",
      x: 0,
      y: 540,
      w: 320,
      h: 96,
      kind: "svc",
      title: "client/",
      sub: "React PWA: lend, borrow,\nX-Ray, Risk Lab, assistant",
    },
    {
      id: "SV",
      x: 420,
      y: 540,
      w: 330,
      h: 96,
      kind: "svc",
      title: "server/",
      sub: "Express API, MongoDB\nindexer, local AI",
    },
    {
      id: "OF",
      x: 1120,
      y: 540,
      w: 360,
      h: 96,
      kind: "svc",
      title: "off-chain/",
      sub: "MeshJS builders, providers\nand the standalone CLI",
    },
  ];
  const edges = [
    {
      from: ["OC", "b", 120],
      to: ["BP", "t"],
      label: "aiken build",
      color: RED,
    },
    {
      from: ["DEV", "b"],
      to: ["ENV", "t"],
      label: "writes endpoints",
      color: VIOLET,
    },
    {
      from: ["BP", "b"],
      to: ["SV", "t"],
      label: "script bytes, params",
      color: RED,
    },
    { from: ["BP", "r", 14], to: ["OF", "t", -110], color: RED, bend: 120 },
    { from: ["ENV", "b"], to: ["OF", "t"], label: "connection", color: VIOLET },
    { from: ["ENV", "l", 14], to: ["SV", "t", 110], color: VIOLET, bend: 120 },
    { from: ["SH", "b"], to: ["CL", "t"], label: "same math", color: GREEN },
    { from: ["SH", "r", 20], to: ["SV", "t", -110], color: GREEN, bend: 90 },
    { from: ["CL", "r"], to: ["SV", "l"], label: "HTTPS + SSE", color: BLUE },
    {
      from: ["OF", "l"],
      to: ["SV", "r"],
      label: "transaction builders",
      color: BLUE,
    },
  ];
  return chartCard({
    eyebrow: "Architecture",
    title: "Components meet only at the blueprint and .env",
    sub: "Each part builds and tests on its own. The validators publish their interface once; everything else reads it.",
    svg: diagram({ W: 1480, H: 650, groups, nodes, edges }),
    width: 1600,
  });
}

function networkDiagram() {
  const groups = [
    { id: "U", x: 0, y: 60, w: 300, h: 520, label: "User device" },
    { id: "HOST", x: 400, y: 60, w: 560, h: 520, label: "Shield host" },
    { id: "CH", x: 1040, y: 60, w: 560, h: 520, label: "Chain access" },
  ];
  const nodes = [
    {
      id: "BR",
      x: 28,
      y: 140,
      w: 244,
      h: 88,
      kind: "role",
      title: "Browser",
      sub: "React PWA, installable",
    },
    {
      id: "WL",
      x: 28,
      y: 440,
      w: 244,
      h: 88,
      kind: "role",
      title: "CIP-30 wallet",
      sub: "keys never leave it",
    },
    {
      id: "API",
      x: 428,
      y: 140,
      w: 240,
      h: 88,
      kind: "svc",
      title: "Shield API",
      sub: "Express, read + build",
    },
    {
      id: "AI",
      x: 428,
      y: 296,
      w: 240,
      h: 76,
      kind: "svc",
      title: "Ollama",
      sub: "loopback only",
    },
    {
      id: "IDX",
      x: 428,
      y: 440,
      w: 240,
      h: 88,
      kind: "svc",
      title: "Indexer",
      sub: "rollback-safe",
    },
    {
      id: "DB",
      x: 720,
      y: 290,
      w: 212,
      h: 88,
      kind: "db",
      title: "MongoDB",
      sub: "replica set",
    },
    {
      id: "GW",
      x: 1064,
      y: 140,
      w: 170,
      h: 388,
      kind: "chain",
      title: "Gateway",
      sub: "loopback\nprovider\nAPI",
    },
    {
      id: "OG",
      x: 1268,
      y: 140,
      w: 168,
      h: 88,
      kind: "chain",
      title: "Ogmios v7",
      sub: "JSON-RPC",
      fs: 16,
    },
    {
      id: "ND",
      x: 1268,
      y: 440,
      w: 168,
      h: 88,
      kind: "chain",
      title: "cardano-node",
      sub: "relay",
      fs: 16,
    },
    {
      id: "KO",
      x: 1462,
      y: 140,
      w: 120,
      h: 88,
      kind: "chain",
      title: "Koios",
      sub: "alternative",
    },
    {
      id: "NET",
      x: 0,
      y: 640,
      w: 1600,
      h: 64,
      kind: "seam",
      title: "Cardano Preprod peer-to-peer network",
      sub: "",
    },
  ];
  const edges = [
    {
      from: ["BR", "r"],
      to: ["API", "l"],
      label: "HTTPS + SSE",
      color: BLUE,
      both: true,
    },
    {
      from: ["BR", "b"],
      to: ["WL", "t"],
      label: "sign",
      color: RED,
      both: true,
    },
    { from: ["API", "b"], to: ["AI", "t"], color: BLUE },
    { from: ["API", "r", 22], to: ["DB", "t"], color: GREEN },
    { from: ["IDX", "r", -22], to: ["DB", "b"], color: GREEN },
    {
      from: ["API", "r", -14],
      to: ["GW", "l", -150],
      label: "queries, evaluate, submit",
      color: VIOLET,
      at: 0.42,
    },
    {
      from: ["IDX", "r", 14],
      to: ["GW", "l", 150],
      label: "chain sync",
      color: VIOLET,
      at: 0.42,
    },
    { from: ["GW", "r", -150], to: ["OG", "l"], color: VIOLET },
    {
      from: ["OG", "b"],
      to: ["ND", "t"],
      label: "node-to-client",
      color: VIOLET,
    },
    {
      from: ["ND", "b"],
      to: ["NET", "t", 552],
      label: "peers",
      color: RED,
      both: true,
    },
    {
      from: ["WL", "b"],
      to: ["NET", "t", -650],
      label: "submit signed tx",
      color: RED,
    },
    { from: ["KO", "b"], to: ["NET", "t", 722], color: "#c9a0aa", dash: true },
    {
      from: ["API", "t"],
      to: ["KO", "t"],
      label: "or public Koios",
      color: "#c9a0aa",
      dash: true,
      bend: 120,
      at: 0.5,
    },
  ];
  return chartCard({
    eyebrow: "Network topology",
    title: "How a Preprod deployment is wired",
    sub: "Keys stay in the wallet, provider tokens stay on the server, and the model is reachable only on loopback.",
    svg: diagram({ W: 1600, H: 710, groups, nodes, edges }),
    width: 1720,
  });
}

function devnetDiagram() {
  const groups = [
    {
      id: "LX",
      x: 0,
      y: 0,
      w: 600,
      h: 330,
      label: "Linux or WSL · Yaci DevKit",
    },
  ];
  const nodes = [
    {
      id: "YN",
      x: 28,
      y: 122,
      w: 220,
      h: 88,
      kind: "chain",
      title: "cardano-node",
      sub: "throwaway devnet",
    },
    {
      id: "YO",
      x: 350,
      y: 60,
      w: 220,
      h: 88,
      kind: "chain",
      title: "Ogmios",
      sub: "evaluate, submit",
    },
    {
      id: "YS",
      x: 350,
      y: 210,
      w: 220,
      h: 88,
      kind: "chain",
      title: "Yaci Store",
      sub: "indexer",
    },
    {
      id: "ENV",
      x: 700,
      y: 128,
      w: 280,
      h: 76,
      kind: "seam",
      title: ".env",
      sub: "INDEXER_URL, OGMIOS_URL",
    },
    {
      id: "T",
      x: 1080,
      y: 102,
      w: 400,
      h: 128,
      kind: "svc",
      title: "Ledger lifecycle tests",
      sub: "offers, origination, repay, default,\npartial, refinance, assignment,\nmulti-party and the CIP-113 lane",
    },
  ];
  const edges = [
    { from: ["YN", "r", -20], to: ["YO", "l"], color: VIOLET },
    { from: ["YN", "r", 20], to: ["YS", "l"], color: VIOLET },
    { from: ["LX", "r"], to: ["ENV", "l"], label: "devnet dev", color: RED },
    { from: ["ENV", "r"], to: ["T", "l"], label: "read", color: RED },
    {
      from: ["T", "t"],
      to: ["YO", "t"],
      label: "submit, evaluate",
      color: BLUE,
      bend: 90,
    },
    {
      from: ["T", "b"],
      to: ["YS", "b"],
      label: "query",
      color: BLUE,
      bend: 90,
    },
  ];
  return chartCard({
    eyebrow: "Local devnet",
    title: "Every CI run replays the lifecycle on a real ledger",
    sub: "The devnet writes its endpoints into .env; the tests read them and never hard-code a URL.",
    svg: diagram({ W: 1480, H: 420, groups, nodes, edges }).replace(
      'viewBox="0 0 1480 420"',
      'viewBox="0 -40 1480 420"',
    ),
    width: 1600,
  });
}

function agentDiagram() {
  const nodes = [
    {
      id: "U",
      x: 0,
      y: 150,
      w: 230,
      h: 96,
      kind: "role",
      title: "You ask",
      sub: '"cheapest offers\nfor 500 tUSDM"',
    },
    {
      id: "P",
      x: 300,
      y: 150,
      w: 250,
      h: 96,
      kind: "svc",
      title: "Understand",
      sub: "local model proposes;\nfixed patterns cross-check",
    },
    {
      id: "V",
      x: 620,
      y: 150,
      w: 260,
      h: 96,
      kind: "seam",
      title: "Check the action",
      sub: "13 known actions only\nevery number typed by you",
    },
    {
      id: "R",
      x: 960,
      y: 30,
      w: 250,
      h: 96,
      kind: "db",
      title: "Read actions",
      sub: "open, search, rank, filter,\ncards, live checks: run now",
    },
    {
      id: "C",
      x: 960,
      y: 270,
      w: 250,
      h: 96,
      kind: "role",
      title: "Change actions",
      sub: "theme, wallet, offer, repay:\nwait for your Allow",
    },
    {
      id: "T",
      x: 1280,
      y: 30,
      w: 200,
      h: 96,
      kind: "svc",
      title: "Task panel",
      sub: "status of every\nstep, in order",
    },
    {
      id: "S",
      x: 1280,
      y: 270,
      w: 200,
      h: 96,
      kind: "chain",
      title: "Reviewed screen",
      sub: "build, X-Ray,\nthen your wallet",
    },
    {
      id: "X",
      x: 620,
      y: 330,
      w: 260,
      h: 80,
      kind: "role",
      title: "Refused, with a reason",
      sub: "secrets, advice, unknown asks",
    },
    {
      id: "W",
      x: 620,
      y: 450,
      w: 860,
      h: 62,
      kind: "seam",
      title:
        "Only your wallet signs. The assistant never builds, signs or submits a transaction.",
      sub: "",
      fs: 16,
    },
  ];
  const edges = [
    { from: ["U", "r"], to: ["P", "l"], color: RED },
    { from: ["P", "r"], to: ["V", "l"], label: "action", color: RED },
    { from: ["V", "r", -20], to: ["R", "l"], color: GREEN },
    { from: ["V", "r", 20], to: ["C", "l"], color: RED },
    { from: ["R", "r"], to: ["T", "l"], color: GREEN },
    { from: ["C", "r"], to: ["S", "l"], label: "Allow", color: RED },
    { from: ["S", "t"], to: ["T", "b"], label: "progress", color: BLUE },
    { from: ["S", "b"], to: ["W", "t", 330], color: VIOLET },
    { from: ["V", "b"], to: ["X", "t"], color: "#c9a0aa", dash: true },
  ];
  return chartCard({
    eyebrow: "The AI agent",
    title: "The Shield Assistant acts in the app, never on your funds",
    sub: "Requests become tasks from a closed list. Reads run at once; anything that changes something waits for you, and money still goes through the reviewed screens.",
    svg: diagram({ W: 1480, H: 520, nodes, edges }),
    width: 1600,
  });
}

/* ---------------- Business ---------------- */
// Every figure below is from BUSINESS_MODEL.md and BUSINESS_MODEL_EVIDENCE.md
// (DeFiLlama Cardano dashboard snapshot cited there).

const HOT = "linear-gradient(90deg,#7c0a22,#c2264d)";
const COOL = "linear-gradient(90deg,#e8b4c3,#f3cdd8)";

function marketChart() {
  const rows = [
    { label: "Stablecoins on Cardano", values: [54.35], color: HOT },
    { label: "All Cardano DeFi TVL", values: [37.86], color: COOL },
    { label: "Minswap (largest DEX)", values: [9.81], color: COOL },
    { label: "Liqwid (largest lender)", values: [4.93], color: COOL },
    { label: "Surf Lending", values: [2.12], color: COOL },
    { label: "FluidTokens", values: [1.82], color: COOL },
    { label: "Indigo", values: [1.72], color: COOL },
  ];
  return chartCard({
    eyebrow: "The opportunity",
    title: "USD 54M of stablecoins, waiting for a safe place to earn",
    sub: "Cardano holds 43.5% more in stablecoins than in all of its DeFi combined. Credit that lenders can trust is the missing product.",
    svg: hbar({
      rows,
      series: [{ name: "USD millions", color: HOT }],
      barH: 30,
      rowPad: 9,
      valueFmt: (v) => `$${v.toFixed(2)}M`,
      tickFmt: (v) => (v ? `$${v}M` : "$0"),
    }),
    note: "Source: DeFiLlama Cardano dashboard, as cited in BUSINESS_MODEL_EVIDENCE.md. Values in USD millions.",
  });
}

function feesChart() {
  const per = (fee, tvl) => Math.round(fee / tvl);
  const rows = [
    { label: "Liqwid, pooled lending", values: [per(20276, 4.93)], color: HOT },
    {
      label: "Indigo, CDP",
      values: [per(5936, 1.72)],
      color: "linear-gradient(90deg,#b81840,#d9708d)",
    },
    { label: "Minswap, DEX", values: [per(11765, 9.81)], color: COOL },
    {
      label: "FluidTokens, P2P lending",
      values: [per(737, 1.82)],
      color: COOL,
    },
  ];
  return chartCard({
    eyebrow: "Why credit",
    title: "Credit earns 3.4x more per dollar locked than the largest DEX",
    sub: "Daily fees for every USD 1M of TVL. Liqwid alone generates USD 20,276 a day in fees on USD 4.93M, more than Minswap on twice the TVL.",
    svg: hbar({
      rows,
      series: [{ name: "USD a day", color: HOT }],
      barH: 34,
      rowPad: 12,
      valueFmt: (v) => `$${fmt(v)}`,
    }),
    note: "Daily fees divided by TVL in USD millions; DeFiLlama figures cited in BUSINESS_MODEL_EVIDENCE.md.",
  });
}

function drawdownChart() {
  const rows = [
    ["Indigo, CDP", 48.39],
    ["Liqwid, pooled lending", 47.98],
    ["Yamfore, no-margin-call lending", 38.35],
    ["Lenfi, isolated pools", 36.97],
    ["Surf Lending, pooled", 30.1],
    ["Minswap, DEX", 29.65],
    ["FluidTokens, P2P and pools", 25.33],
  ].map(([label, v], i) => ({
    label,
    values: [v],
    color: i < 2 ? HOT : "linear-gradient(90deg,#d9708d,#eda5b8)",
  }));
  return chartCard({
    eyebrow: "The problem with pools",
    title: "Pooled protocols lost up to 48% of their TVL in a single month",
    sub: "Shared pools pass bad debt, oracle lag and liquidation slippage to every depositor, so capital runs when ADA moves. A Shield loan is its own UTxO: one default cannot touch another lender.",
    svg: hbar({
      rows,
      series: [{ name: "30-day TVL change", color: HOT }],
      barH: 26,
      rowPad: 8,
      valueFmt: (v) => `−${v.toFixed(2)}%`,
      tickFmt: (v) => (v ? `−${v}%` : "0%"),
    }),
    note: "30-day TVL change from the DeFiLlama snapshot cited in BUSINESS_MODEL_EVIDENCE.md.",
  });
}

function revenueChart() {
  const rows = [
    {
      name: "Conservative",
      d: "5% of idle stablecoins · 6x turnover",
      credit: "USD 2.7M",
      vol: "USD 16.2M",
      lo: 75,
      hi: 95,
      mix: "25 bps + 2 desks",
    },
    {
      name: "Base",
      d: "15% of idle stablecoins · 8x turnover",
      credit: "USD 8.1M",
      vol: "USD 64.8M",
      lo: 280,
      hi: 380,
      mix: "25 bps + 6 desks + API",
    },
    {
      name: "Growth",
      d: "30% plus native tokens · 10x turnover",
      credit: "USD 18.0M",
      vol: "USD 180M",
      lo: 800,
      hi: 1200,
      mix: "25 bps + 15 desks + routing",
    },
  ];
  const max = 1250;
  const pct = (v) => `${(100 * v) / max}%`;
  const grid = `background-image:repeating-linear-gradient(to right, ${C.grid} 0 1px, transparent 1px 20%);border-left:1.5px solid ${C.axis}`;
  let html = "";
  rows.forEach((r, i) => {
    const fill = [
      "linear-gradient(90deg,#e3849e,#eda5b8)",
      "linear-gradient(90deg,#b81840,#d9708d)",
      "linear-gradient(90deg,#5c0a1c,#9e0f2c)",
    ][i];
    html += `<div style="padding:14px 0">
      <div style="font-size:21px;font-weight:760;color:${C.ink}">${r.name}</div>
      <div style="font-size:14.5px;color:${C.muted};margin-top:4px">${esc(r.d)}</div>
      <div style="font-size:14.5px;color:${C.text};margin-top:6px">Credit <b>${r.credit}</b> · Volume <b>${r.vol}</b></div>
    </div>
    <div style="position:relative;height:100%;${grid}">
      <div style="position:absolute;top:50%;transform:translateY(-50%);left:${pct(r.lo)};width:calc(${pct(r.hi - r.lo)} + 6px);height:40px;border-radius:8px;background:${fill}"></div>
      <div style="position:absolute;top:50%;transform:translateY(-50%);left:calc(${pct(r.hi)} + 18px);white-space:nowrap">
        <div style="font-size:22px;font-weight:800;color:${C.ink}">$${r.lo}K – ${r.hi >= 1000 ? `$${r.hi / 1000}M+` : `$${r.hi}K`}</div>
        <div style="font-size:13.5px;color:${C.muted}">${esc(r.mix)}</div>
      </div>
    </div>`;
  });
  let ticks = "";
  for (let k = 0; k <= 5; k++) {
    const v = k * 250;
    ticks += `<span style="position:absolute;top:8px;left:${pct(v)};transform:translateX(-50%);font-size:13px;color:${C.muted}">${v === 0 ? "$0" : v >= 1000 ? `$${v / 1000}M` : `$${v}K`}</span>`;
  }
  html += `<div></div><div style="position:relative;height:30px;border-top:1.5px solid ${C.axis}">${ticks}</div>`;
  return chartCard({
    eyebrow: "Revenue model",
    title: "From USD 75K to over USD 1.2M a year, without a token",
    sub: "Illustrative annual revenue if Shield captures a share of Cardano's existing stablecoins, from a 25 bps protocol fee plus Treasury Desk and API subscriptions.",
    svg: `<div style="display:grid;grid-template-columns:330px 1fr;column-gap:30px;padding-right:200px">${html}</div>`,
    note: "Scenarios from BUSINESS_MODEL.md, section 4. Core V1 contracts stay fee-free; revenue comes from opt-in V2 fees and paid services.",
    width: 1360,
  });
}

function streamsCard() {
  const items = [
    [
      "01",
      "Protocol fee",
      "Opt-in V2, fixed in each loan's datum at origination",
      "15–30 bps",
      "on origination, plus 15–25 bps on matched reserves",
      "Lenders and borrowers",
    ],
    [
      "02",
      "Treasury Desk",
      "White-label Risk Lab, X-Ray and credit routing SDK",
      "$1.5K–5K",
      "a month per desk",
      "DAOs, issuers, market makers",
    ],
    [
      "03",
      "Protection API",
      "Order-book telemetry, break-even pricing feeds, matching",
      "$299–1.5K",
      "a month, tiered",
      "Institutional underwriters",
    ],
    [
      "04",
      "Secondary routing",
      "Position sales and one-transaction refinancing",
      "5–15 bps",
      "per routed assignment or refinance",
      "Traders and active borrowers",
    ],
  ];
  const cards = items
    .map(
      (
        [n, name, what, price, unit, who],
        i,
      ) => `<div style="flex:1;border-radius:20px;padding:26px 24px;background:${i === 0 ? "linear-gradient(160deg,#5c0a1c,#9e0f2c)" : "#fdf3f6"};border:1px solid ${i === 0 ? "#5c0a1c" : "#f3d6de"};color:${i === 0 ? "#fff" : C.text}">
        <div style="font-size:14px;font-weight:700;letter-spacing:.1em;color:${i === 0 ? "#f3bccb" : C.brand}">STREAM ${n}</div>
        <div style="font-size:24px;font-weight:780;margin-top:10px;color:${i === 0 ? "#fff" : C.ink}">${esc(name)}</div>
        <div style="font-size:15px;line-height:1.45;margin-top:8px;min-height:66px;color:${i === 0 ? "#f8dde5" : C.muted}">${esc(what)}</div>
        <div style="font-size:40px;font-weight:820;margin-top:18px;letter-spacing:-.02em;color:${i === 0 ? "#fff" : C.ink}">${esc(price)}</div>
        <div style="font-size:14.5px;margin-top:4px;min-height:42px;color:${i === 0 ? "#f8dde5" : C.muted}">${esc(unit)}</div>
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid ${i === 0 ? "rgba(255,255,255,.25)" : "#f0dbe1"};font-size:14.5px;font-weight:650;color:${i === 0 ? "#fff" : "#7c0a22"}">${esc(who)}</div>
      </div>`,
    )
    .join("");
  const events = [
    "Origination",
    "Protection matching",
    "Atomic refinance",
    "Position sale",
  ]
    .map(
      (e, i) =>
        `<div style="display:flex;align-items:center;gap:12px"><span style="width:34px;height:34px;border-radius:50%;background:${SLICES[i * 2]};color:#fff;font-weight:800;display:grid;place-items:center;font-size:15px">${i + 1}</span><span style="font-size:17px;font-weight:650;color:${C.ink}">${e}</span></div>`,
    )
    .join(
      `<span style="flex:1;height:2px;background:linear-gradient(90deg,#e3849e,#f3bccb);margin:0 14px"></span>`,
    );
  return chartCard({
    eyebrow: "Four revenue streams",
    title: "Four ways to earn, while the core stays free for users",
    sub: "Plain peer-to-peer lending earns once, at origination. A Shield loan creates four events that can each carry a fee.",
    svg: `<div style="display:flex;gap:18px">${cards}</div>
      <div style="margin-top:28px;padding:20px 26px;border-radius:18px;border:1px dashed #e8b4c3;display:flex;align-items:center">${events}</div>`,
    note: "Pricing from BUSINESS_MODEL.md, section 3. Repay and default exits from the CLI stay free and need no paid service.",
    width: 1480,
  });
}

function flywheel() {
  const W = 760;
  const cx = W / 2;
  const cy = 335;
  const R = 255;
  const H = 625;
  const steps = [
    ["Protectors lock reserves", "and earn a premium upfront"],
    ["Lenders get a funded cushion", "950 back instead of 700 at default"],
    ["Idle stablecoins start lending", "USD 54M is waiting today"],
    ["Borrowers get fixed terms", "no liquidation during the term"],
    ["More loans, more premiums", "four fee events per loan"],
  ];
  const n = steps.length;
  const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  let g = `<defs><marker id="fw" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#9e0f2c"/></marker>
    <radialGradient id="hub" cx="50%" cy="40%"><stop offset="0" stop-color="#b3123a"/><stop offset="1" stop-color="#5c0a1c"/></radialGradient></defs>`;
  g += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#f3d6de" stroke-width="22"/>`;
  for (let i = 0; i < n; i++) {
    const a0 = ang(i) + 0.5;
    const a1 = ang(i + 1) - 0.52;
    const p = (a) =>
      `${(cx + R * Math.cos(a)).toFixed(1)} ${(cy + R * Math.sin(a)).toFixed(1)}`;
    g += `<path d="M${p(a0)} A${R} ${R} 0 0 1 ${p(a1)}" fill="none" stroke="#9e0f2c" stroke-width="4" stroke-linecap="round" marker-end="url(#fw)"/>`;
  }
  g += `<circle cx="${cx}" cy="${cy}" r="118" fill="url(#hub)"/>`;
  g += `<text x="${cx}" y="${cy - 14}" text-anchor="middle" font-size="16" font-weight="700" fill="#f3bccb" letter-spacing="2">THE SHIELD</text>`;
  g += `<text x="${cx}" y="${cy + 22}" text-anchor="middle" font-size="34" font-weight="820" fill="#fff">Flywheel</text>`;
  let labels = "";
  steps.forEach(([t, d], i) => {
    const a = ang(i);
    const x = cx + R * Math.cos(a);
    const y = cy + R * Math.sin(a);
    labels += `<div style="position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);width:230px;text-align:center;background:#fff;border:1.5px solid #f0c7d2;border-radius:16px;padding:12px 12px;box-shadow:0 6px 18px rgba(92,10,28,.08)">
      <div style="width:28px;height:28px;margin:-26px auto 6px;border-radius:50%;background:${SLICES[i + 1]};color:#fff;font-weight:800;font-size:14px;display:grid;place-items:center">${i + 1}</div>
      <div style="font-size:16.5px;font-weight:760;color:${C.ink};line-height:1.25">${esc(t)}</div>
      <div style="font-size:13.5px;color:${C.muted};margin-top:4px;line-height:1.35">${esc(d)}</div></div>`;
  });
  const wheel = `<div style="position:relative;width:${W}px;height:${H}px;flex:none"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0">${g}</svg>${labels}</div>`;
  const side = `<div style="flex:1;display:flex;flex-direction:column;gap:16px;justify-content:center">
    ${[
      [
        "Network effect",
        "Every protector who joins makes every loan safer, which brings more lenders, which brings more premiums for protectors.",
      ],
      [
        "No token needed",
        "Growth comes from real fees on real loans, not emissions. The core contracts stay free and permissionless.",
      ],
      [
        "Scales without contention",
        "Each loan is its own UTxO, so ten times the loans adds no shared pool, batcher or queue.",
      ],
    ]
      .map(
        ([h, b]) =>
          `<div style="border-left:4px solid #9e0f2c;padding:6px 0 6px 18px"><div style="font-size:20px;font-weight:760;color:${C.ink}">${h}</div><div style="font-size:16px;color:${C.muted};margin-top:6px;line-height:1.5">${b}</div></div>`,
      )
      .join("")}</div>`;
  return chartCard({
    eyebrow: "Growth loop",
    title:
      "Protection brings lenders, lenders bring loans, loans pay protectors",
    sub: "",
    svg: `<div style="display:flex;gap:40px;align-items:center">${wheel}${side}</div>`,
    width: 1400,
  });
}

function winnersCard() {
  const roles = [
    [
      "Borrower",
      "0",
      "liquidations during the term",
      "1,000 tUSDM at once, and the ADA stays theirs for the upside. A price wick changes nothing until maturity.",
    ],
    [
      "Lender",
      "950",
      "recovered at default, not 700",
      "36% more than the collateral alone in the worked example, prefunded and paid on chain with no auction.",
    ],
    [
      "Protector",
      "6%",
      "premium, paid at origination",
      "9 tUSDM on a 150 reserve, earned the moment the loan starts. Sell the position any time before maturity.",
    ],
    [
      "DAO treasury",
      "5%",
      "fixed yield, known worst case",
      "Fixed-term credit for idle stablecoins, modelled first in the Risk Lab and checked byte by byte in the X-Ray.",
    ],
  ];
  const cards = roles
    .map(
      (
        [r, big, unit, body],
        i,
      ) => `<div style="flex:1;border-radius:22px;padding:28px 26px;background:${i === 1 ? "linear-gradient(160deg,#5c0a1c,#9e0f2c)" : "#fff"};border:1.5px solid ${i === 1 ? "#5c0a1c" : "#f0d3db"};box-shadow:0 8px 24px rgba(92,10,28,.06)">
        <div style="font-size:14px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${i === 1 ? "#f3bccb" : C.brand}">${r}</div>
        <div style="font-size:72px;font-weight:840;letter-spacing:-.03em;line-height:1;margin-top:16px;color:${i === 1 ? "#fff" : C.ink}">${big}</div>
        <div style="font-size:17px;font-weight:650;margin-top:8px;color:${i === 1 ? "#fff" : "#7c0a22"}">${esc(unit)}</div>
        <div style="font-size:15px;line-height:1.5;margin-top:14px;color:${i === 1 ? "#f8dde5" : C.muted}">${esc(body)}</div>
      </div>`,
    )
    .join("");
  const zeros = [
    ["0", "oracles in settlement"],
    ["0", "shared pools"],
    ["0", "admin keys"],
    ["0", "liquidation bots"],
    ["1", "atomic transaction to originate"],
  ]
    .map(
      ([n, l]) =>
        `<div style="flex:1;text-align:center"><div style="font-size:34px;font-weight:820;color:#9e0f2c">${n}</div><div style="font-size:14.5px;color:${C.text};margin-top:2px">${l}</div></div>`,
    )
    .join(
      `<span style="width:1px;align-self:stretch;background:#f0d3db"></span>`,
    );
  return chartCard({
    eyebrow: "Who wins",
    title: "Everyone at the table gets something pooled lending cannot give",
    sub: "Figures from the worked example: 1,000 tUSDM at 5% against 10,000 ADA, protected by 150 + 100 in reserves, defaulting with ADA at USD 0.07.",
    svg: `<div style="display:flex;gap:18px">${cards}</div><div style="display:flex;margin-top:26px;padding:22px 10px;border-radius:18px;background:#fdf3f6">${zeros}</div>`,
    width: 1480,
  });
}

function journeyCard() {
  const steps = [
    [
      "Discover",
      "Try it before connecting",
      "Demo mode opens a full account with no wallet and no sign-up. Install it as an app.",
    ],
    [
      "Understand",
      "Ask, then stress-test",
      "The Shield Assistant explains in plain words; the Risk Lab plays out an ADA crash before you commit.",
    ],
    [
      "First loan",
      "Sign what you can read",
      "Guided first steps, then the X-Ray shows the exact transaction in plain words before the wallet opens.",
    ],
    [
      "Earn",
      "Lend or protect",
      "Pricing hints show what the market charges; protectors earn a premium the moment a loan starts.",
    ],
    [
      "Come back",
      "A record that pays",
      "Each repaid loan builds the public credit passport; refinance in one transaction at maturity.",
    ],
    [
      "Bring others",
      "Positions change hands",
      "Lender and protector positions sell to new buyers, and a good credit record is one link away for any lender.",
    ],
  ];
  const cols = steps
    .map(
      ([h, t, b], i) => `<div style="flex:1;position:relative">
        <div style="display:flex;align-items:center;margin-bottom:18px">
          <span style="width:46px;height:46px;border-radius:50%;background:${SLICES[i]};color:#fff;font-size:18px;font-weight:820;display:grid;place-items:center;flex:none;box-shadow:0 0 0 6px #fff,0 0 0 7px #f0d3db">${i + 1}</span>
          ${i < steps.length - 1 ? `<span style="flex:1;height:3px;margin-left:10px;background:linear-gradient(90deg,${SLICES[i]},${SLICES[i + 1]});border-radius:2px"></span>` : ""}
        </div>
        <div style="padding-right:18px">
          <div style="font-size:13.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${C.brand}">${esc(h)}</div>
          <div style="font-size:19px;font-weight:760;color:${C.ink};margin-top:6px;line-height:1.25">${esc(t)}</div>
          <div style="font-size:14.5px;color:${C.muted};margin-top:8px;line-height:1.5">${esc(b)}</div>
        </div>
      </div>`,
    )
    .join("");
  return chartCard({
    eyebrow: "The customer journey",
    title: "From first click to telling a friend, every step is already built",
    sub: "Each stage is powered by a feature in the app today, so a newcomer never has to trust what they cannot see.",
    svg: `<div style="display:flex">${cols}</div>`,
    width: 1600,
  });
}

/* ---------------- Render ---------------- */

const jobs = [
  [
    "logo.png",
    () =>
      `<svg width="120" height="120" viewBox="0 0 100 100">${brandMark}</svg>`,
    2,
    0,
  ],
  ["banner.png", banner, 1.25, 0],
  ["social-preview.png", social, 1, 0],
  ["at-a-glance.png", stats, 1.25, 0],
  ["features.png", featureStrip, 1.25, 0],
  ["chart-recovery.png", recoveryChart, 1.5, 0],
  ["chart-security.png", securityChart, 1.5, 0],
  ["chart-budgets.png", budgetChart, 1.5, 0],
  ["chart-tests.png", testsChart, 1.5, 0],
  ["chart-features.png", featureAreasChart, 1.5, 0],
  ["pie-languages.png", languagesPie, 1.5, 0],
  ["chart-codebase.png", codebaseChart, 1.5, 0],
  ["pie-activity.png", activityPie, 1.5, 0],
  ["pie-attacks.png", attackPie, 1.5, 0],
  ["pie-depth.png", depthPie, 1.5, 0],
  ["pie-recovery.png", recoveryPie, 1.5, 0],
  ["money-flow.png", moneyFlow, 1.25, 0],
  ["model-llm.png", llmNetwork, 1.25, 0],
  ["model-forest.png", forestDiagram, 1.25, 0],
  ["diagram-value-flow.png", valueFlowDiagram, 1.25, 0],
  ["diagram-architecture.png", architectureDiagram, 1.25, 0],
  ["diagram-network.png", networkDiagram, 1.25, 0],
  ["diagram-devnet.png", devnetDiagram, 1.25, 0],
  ["diagram-agent.png", agentDiagram, 1.25, 0],
  ["biz-winners.png", winnersCard, 1.25, 0],
  ["biz-market.png", marketChart, 1.5, 0],
  ["biz-fees.png", feesChart, 1.5, 0],
  ["biz-drawdown.png", drawdownChart, 1.5, 0],
  ["biz-streams.png", streamsCard, 1.25, 0],
  ["biz-revenue.png", revenueChart, 1.5, 0],
  ["biz-flywheel.png", flywheel, 1.25, 0],
  ["biz-journey.png", journeyCard, 1.25, 0],
];
const only = process.argv.slice(2);
const browser = await chromium.launch();
try {
  for (const [file, make, scale] of jobs) {
    if (only.length && !only.includes(file)) continue;
    const page = await browser.newPage({
      deviceScaleFactor: scale,
      viewport: { width: 1700, height: 1000 },
    });
    await page.setContent(
      `<!doctype html><html><head><style>${base}${bannerCss}</style></head><body><div id="r" style="display:inline-block;padding:${file === "social-preview.png" ? 0 : 2}px">${make()}</div></body></html>`,
    );
    await page.evaluate(() => document.fonts.ready);
    const el = await page.$(file === "social-preview.png" ? "#r > div" : "#r");
    await el.screenshot({
      path: resolve(out, file),
      omitBackground: file !== "social-preview.png",
    });
    await page.close();
    console.log(`docs/images/${file}`);
  }
} finally {
  await browser.close();
}
