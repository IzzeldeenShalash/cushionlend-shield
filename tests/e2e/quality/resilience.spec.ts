/**
 * Outage and recovery against the real services. It stops and
 * restarts MongoDB and the Preprod gateway, so it runs alone
 * (SHIELD_QUALITY=resilience) after the sweep. Each case checks the API's
 * answer, what the page shows (an explicit error or stale state, never an
 * empty success), and recovery once the service is back:
 *   1. database loss: indexed reads answer 503 STALE_INDEX, provider reads
 *      still work, the market shows a retry panel, and it recovers;
 *   2. provider outage: provider reads answer PROVIDER_UNAVAILABLE, indexed
 *      reads keep serving the last index, and it recovers;
 *   3. rate limit: the API's own per-client limit answers 429 RATE_LIMITED
 *      with Retry-After, the page shows a retryable error, then recovers;
 *   4. stale UTxO: a build that names a spent input answers 409 UTXO_SPENT;
 *   5. invalid configuration: the server refuses to start on a wrong
 *      network, a non-loopback gateway, an unknown provider, a manifest
 *      path outside deployments/ or a client origin with a path, without
 *      printing a secret; with a missing manifest it starts not ready and
 *      write routes stay disabled.
 * Read-only on chain: no wallet, no seeds, no funds.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const evidence = `${root}evidence/stages/38/`;
mkdirSync(`${evidence}screenshots/`, { recursive: true });
const tools = "D:/Projects/.cushionlend-shield-tools";
const node = `${tools}/node-v22.23.5-win-x64/node.exe`;
const API = "http://127.0.0.1:4011/api/v1";
const live = JSON.parse(
  readFileSync(`${root}evidence/stage34-followup/partial-live.json`, "utf8"),
);
const ps = (command: string) =>
  execFileSync("powershell.exe", ["-NoProfile", "-Command", command], {
    encoding: "utf8",
  });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(
  what: string,
  check: () => Promise<boolean>,
  ms = 180_000,
) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return;
    await sleep(2000);
  }
  throw new Error(`Timed out waiting for ${what}.`);
}
/** The indexed height /health/ready reports, or null without one. */
async function indexedHeight(): Promise<number | null> {
  const r = await fetch(`${API}/../../health/ready`);
  const body = await r.json().catch(() => null);
  const h = body?.data?.index?.indexedHeight;
  return typeof h === "number" ? h : null;
}
async function call(path: string, init?: RequestInit) {
  const t = performance.now();
  const r = await fetch(`${API}${path}`, init);
  const body = await r.json().catch(() => null);
  return {
    status: r.status,
    code: body?.error?.code ?? null,
    retryable: body?.error?.retryable ?? null,
    stale: body?.meta?.stale ?? null,
    retryAfter: r.headers.get("retry-after"),
    ms: Math.round(performance.now() - t),
  };
}
const record: Record<string, unknown> = { startedAt: new Date().toISOString() };

function stopMongo() {
  ps("Stop-Process -Name mongod -Force -ErrorAction SilentlyContinue");
}
function startMongo() {
  ps(
    `Start-Process -WindowStyle Hidden '${tools}/mongodb-9.0.9/bin/mongod.exe' -ArgumentList '--config','${tools}/mongodb-data/mongod.yaml'`,
  );
}
function gatewayPid() {
  return ps(
    "(Get-NetTCPConnection -LocalPort 4888 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess",
  ).trim();
}
function startGateway() {
  const child = spawn(
    node,
    [
      "--import",
      "tsx",
      "scripts/preprod-gateway.ts",
      "http://127.0.0.1:1337",
      "140918404",
      "c2a2173b49116769ade0ee4899781bdf33e1865a211afe614a7499ea856d1ffa",
      "4888",
    ],
    { cwd: root, detached: true, stdio: "ignore", windowsHide: true },
  );
  child.unref();
}

test.afterAll(() => {
  // Leave the services as found, whatever happened.
  if (!ps("Get-Process mongod -ErrorAction SilentlyContinue").trim())
    startMongo();
  if (!gatewayPid()) startGateway();
});

test("1. database loss: STALE_INDEX, provider reads still work, then recovery", async ({
  page,
}) => {
  expect((await call("/loans?limit=1")).status).toBe(200);
  const heightBefore = await indexedHeight();
  expect(heightBefore, "indexed height before the outage").not.toBeNull();
  stopMongo();
  await until(
    "STALE_INDEX",
    async () => (await call("/loans?limit=1")).code === "STALE_INDEX",
    60_000,
  );
  const during = {
    loans: await call("/loans?limit=1"),
    offers: await call("/offers?limit=1"),
    loan: await call(`/loans/${live.loanId}`),
    protocolParameters: await call("/protocol-parameters"),
    ready: await call("/../../health/ready"),
  };
  expect(during.loans).toMatchObject({
    status: 503,
    code: "STALE_INDEX",
    retryable: true,
  });
  expect(during.loan.code).toBe("STALE_INDEX");
  expect(during.protocolParameters.status).toBe(200);
  // Readiness reports the outage too.
  expect(during.ready).toMatchObject({ status: 503, code: "STALE_INDEX" });
  await page.goto("/app/market");
  const alert = page.getByRole("alert").first();
  await expect(alert).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Try again" }).first(),
  ).toBeVisible();
  // Never an empty success while the index is down.
  await expect(page.getByText(/No (open )?offers/i)).toHaveCount(0);
  await page.screenshot({ path: `${evidence}screenshots/db-loss.png` });

  startMongo();
  await until(
    "index back",
    async () => (await call("/loans?limit=1")).status === 200,
  );
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 30_000 });
  await page.screenshot({ path: `${evidence}screenshots/db-recovered.png` });
  const readyAfter = await call("/../../health/ready");
  expect(readyAfter.status).toBe(200);
  // The indexer process outlived the outage: it keeps indexing new blocks.
  let heightAfter: number | null = null;
  await until(
    "the indexer to index a block after recovery",
    async () => {
      heightAfter = await indexedHeight();
      return heightAfter !== null && heightAfter > (heightBefore as number);
    },
    300_000,
  );
  record.databaseLoss = {
    during,
    after: await call("/loans?limit=1"),
    readyAfter,
    indexer: { heightBefore, heightAfter, keptRunning: true },
  };
});

test("2. provider outage: PROVIDER_UNAVAILABLE, the index keeps serving, then recovery", async ({
  page,
}) => {
  const pid = gatewayPid();
  expect(pid).not.toBe("");
  ps(`Stop-Process -Id ${pid} -Force`);
  await until(
    "provider down",
    async () => (await call("/protocol-parameters")).status >= 500,
    60_000,
  );
  const during = {
    protocolParameters: await call("/protocol-parameters"),
    tx: await call(`/tx/${"0".repeat(64)}`),
    loans: await call("/loans?limit=1"),
    loan: await call(`/loans/${live.loanId}`),
  };
  expect(during.protocolParameters).toMatchObject({
    code: "PROVIDER_UNAVAILABLE",
    retryable: true,
  });
  expect(during.loans.status).toBe(200);
  await page.goto(`/app/loans/${live.loanId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.screenshot({
    path: `${evidence}screenshots/provider-outage.png`,
    fullPage: true,
  });

  startGateway();
  await until(
    "gateway tip",
    async () =>
      (await fetch("http://127.0.0.1:4888/api/v1/tip")).status === 200,
    600_000,
  );
  await until(
    "provider back",
    async () => (await call("/protocol-parameters")).status === 200,
  );
  record.providerOutage = { during, after: await call("/protocol-parameters") };
});

test("3. rate limit: 429 RATE_LIMITED with Retry-After, shown on the page, then recovery", async ({
  page,
}) => {
  // Start a fresh window, then exhaust the 300 reads a minute.
  await sleep(61_000);
  let first: Awaited<ReturnType<typeof call>> | null = null;
  let n = 0;
  while (!first && n < 400) {
    n++;
    const r = await call("/network");
    if (r.status === 429) first = r;
  }
  expect(first).toMatchObject({
    status: 429,
    code: "RATE_LIMITED",
    retryable: true,
  });
  expect(Number(first?.retryAfter)).toBeGreaterThan(0);
  await page.goto("/app/analytics");
  await expect(page.getByRole("alert").first()).toBeVisible();
  await page.screenshot({ path: `${evidence}screenshots/rate-limited.png` });
  await sleep(Number(first?.retryAfter ?? 60) * 1000 + 1000);
  const after = await call("/network");
  expect(after.status).toBe(200);
  record.rateLimit = { limitedAfterRequests: n, first, after };
});

test("4. stale UTxO: a build naming a spent input answers UTXO_SPENT", async () => {
  // The partial-repayment run's offer was consumed by its acceptance.
  const r = await call("/build/protection", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      wallet: {
        changeAddress: live.protector,
        funding: [live.commitment],
        // Posting protection runs no script; overlapping inputs are refused.
        collateral: [],
        maxFee: "3000000",
      },
      offerRef: live.offer,
      termsHash: "0".repeat(64),
      reserve: "40",
      premium: "2",
      expiryMs: String(Date.now() + 3_600_000),
      depositLovelace: "3000000",
    }),
  });
  expect(r.status).toBe(409);
  expect(r.code).toBe("UTXO_SPENT");
  record.staleUtxo = r;
});

test("5. invalid configuration: the server refuses to start and prints no secret", async () => {
  const base = {
    PATH: process.env.PATH ?? "",
    SYSTEMROOT: process.env.SYSTEMROOT ?? "",
    APP_NETWORK: "preprod",
    PROVIDER: "gateway",
    PREPROD_GATEWAY_URL: "http://127.0.0.1:4888/api/v1/",
    PORT: "4099",
    DEPLOYMENT_MANIFEST: "deployments/preprod.json",
    CLIENT_ORIGIN: "http://127.0.0.1:4187",
    KOIOS_API_TOKEN: "canary-secret-7f3a91",
  };
  const cases: [string, Record<string, string>][] = [
    ["mainnet network", { APP_NETWORK: "mainnet" }],
    [
      "non-loopback gateway",
      { PREPROD_GATEWAY_URL: "http://203.0.113.9:4888/api/v1/" },
    ],
    ["unknown provider", { PROVIDER: "blockfrost-mainnet" }],
    [
      "manifest outside deployments/",
      { DEPLOYMENT_MANIFEST: "../secrets.json" },
    ],
    [
      "client origin with a path",
      { CLIENT_ORIGIN: "http://127.0.0.1:4187/app" },
    ],
  ];
  const rows = [];
  for (const [name, env] of cases) {
    const r = spawnSync(node, ["server/dist/index.js"], {
      cwd: root,
      env: { ...base, ...env },
      encoding: "utf8",
      timeout: 15_000,
    });
    const output = `${r.stdout}${r.stderr}`;
    const reason = output.match(/"reason":"([^"]{0,200})"/)?.[1] ?? null;
    rows.push({
      name,
      exitCode: r.status,
      startedListening: /server listening/.test(output),
      reason,
      leakedSecret: output.includes("canary-secret-7f3a91"),
    });
  }
  record.invalidConfiguration = rows;
  // A missing manifest is not fatal: reads work, readiness and builds refuse.
  const child = spawn(node, ["server/dist/index.js"], {
    cwd: root,
    env: { ...base, DEPLOYMENT_MANIFEST: "deployments/missing.json" },
    stdio: "ignore",
  });
  try {
    await until(
      "server on 4099",
      async () => (await fetch("http://127.0.0.1:4099/health")).ok,
      30_000,
    );
    const ready = await fetch("http://127.0.0.1:4099/health/ready");
    const build = await fetch("http://127.0.0.1:4099/api/v1/build/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const buildBody = await build.json().catch(() => null);
    record.missingManifest = {
      readyStatus: ready.status,
      buildStatus: build.status,
      buildCode: buildBody?.error?.code ?? null,
    };
    expect(ready.status).toBe(503);
    expect(build.status).toBeGreaterThanOrEqual(400);
  } finally {
    child.kill();
  }
  for (const row of rows) {
    expect(row.leakedSecret, row.name).toBe(false);
    expect(row.startedListening, row.name).toBe(false);
    expect(row.exitCode, row.name).not.toBe(0);
  }
  record.finishedAt = new Date().toISOString();
  writeFileSync(
    `${evidence}resilience.json`,
    `${JSON.stringify(record, null, 2)}\n`,
  );
});
