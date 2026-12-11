// Real-wallet check: drives an unmodified Eternl extension, restored
// on Preprod in a disposable Chromium profile, against the running app.
//
//   ETERNL_EXT=<unpacked extension> ETERNL_PROFILE=<profile dir>
//   ETERNL_SPENDING_PASSWORD=<profile spending password>
//   APP_URL=http://127.0.0.1:4175/app GATEWAY=http://127.0.0.1:4888/api/v1/
//   node real-wallet.mjs <out.json> <shots dir> [decline] [sign] | [wrongnet]
//
// wrongnet expects Eternl switched to another network (Preview) and checks
// that the app refuses spending although CIP-30 reports testnet ID 0.
//
// It never reads input values and records only public chain data.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const [out, shots, ...cases] = process.argv.slice(2);
if (!out || !shots || cases.length === 0) {
  throw new Error("usage: real-wallet.mjs <out.json> <shots dir> <case>...");
}
const ext = process.env.ETERNL_EXT;
const profile = process.env.ETERNL_PROFILE;
const password = process.env.ETERNL_SPENDING_PASSWORD;
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:4175/app";
const gateway = process.env.GATEWAY ?? "http://127.0.0.1:4888/api/v1/";
if (!ext || !profile) throw new Error("Set ETERNL_EXT and ETERNL_PROFILE.");
mkdirSync(shots, { recursive: true });

const results = { wallet: "Eternl", network: "preprod", cases: [] };
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: process.env.HEADED !== "1",
  viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});

/** Visible text of a page (no input values) and its buttons. */
async function describe(page) {
  const text = (
    await page
      .locator("body")
      .innerText()
      .catch(() => "")
  )
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const buttons = await page
    .locator("button")
    .evaluateAll((es) =>
      es
        .filter((e) => e.offsetParent !== null)
        .map((e) =>
          (e.getAttribute("aria-label") || e.textContent || "").trim(),
        )
        .filter(Boolean),
    )
    .catch(() => []);
  return { url: page.url(), text, buttons };
}

/** Waits for an Eternl window (any extension page but the app). */
async function walletWindow(urlPart, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    for (const p of ctx.pages()) {
      if (!p.isClosed() && p.url().includes(urlPart)) {
        await p.waitForLoadState("domcontentloaded").catch(() => {});
        await p.waitForTimeout(2500);
        return p;
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

async function confirmedOnChain(hash, timeoutMs = 300_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const res = await fetch(new URL("tx_info", gateway), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ _tx_hashes: [hash] }),
    }).catch(() => null);
    const rows = res?.ok ? await res.json() : [];
    if (rows[0]?.block_hash) return rows[0];
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`${hash} not confirmed in time`);
}

const app = await ctx.newPage();
await app.goto(appUrl);
await app.waitForTimeout(4000);
results.injected = await app.evaluate(() => Object.keys(window.cardano ?? {}));
await app.getByTestId("wallet-button").click();
await app.getByRole("button", { name: /Connect eternl/i }).click();
const consent = await walletWindow("enable.html", 20_000);
if (consent) {
  results.consent = await describe(consent);
  await consent.getByRole("button", { name: "Grant access" }).click();
}
if (cases.includes("wrongnet")) {
  const readiness = app.getByTestId("wallet-readiness");
  await readiness
    .filter({ hasText: "Wrong network" })
    .waitFor({ timeout: 120_000 });
  const networkId = await app.evaluate(async () => {
    const api = await window.cardano.eternl.enable();
    return api.getNetworkId();
  });
  const buildDisabled = await app
    .getByRole("button", { name: "Build and review" })
    .isDisabled()
    .catch(() => true);
  await app.screenshot({
    path: `${shots}/eternl-wrong-network.png`,
    fullPage: true,
  });
  results.network = "preview";
  results.cases.push({
    case: "Eternl on Preview (CIP-30 network ID 0, same as Preprod)",
    cip30NetworkId: networkId,
    readiness: ((await readiness.textContent()) ?? "").trim(),
    spending: buildDisabled ? "disabled" : "ENABLED",
  });
  if (!buildDisabled) process.exitCode = 1;
  writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);
  await ctx.close();
  console.log(`REAL-WALLET-EXIT ${process.exitCode ?? 0}`);
  process.exit();
}
await app
  .getByTestId("wallet-readiness")
  .filter({ hasText: "Preprod wallet verified" })
  .waitFor({ timeout: 120_000 });
results.readiness = (await describe(app)).text.filter((l) =>
  /verified|Balance|ADA|Collateral|addr_test/.test(l),
);
await app.screenshot({ path: `${shots}/eternl-connected.png`, fullPage: true });

async function review() {
  await app.getByRole("button", { name: "Build and review" }).click();
  const xray = app.getByTestId("xray");
  await xray
    .getByRole("status")
    .filter({ hasText: "matches what you asked for" })
    .waitFor({ timeout: 90_000 });
  const bodyHash = (
    (await app.getByTestId("body-hash").textContent()) ?? ""
  ).trim();
  if (!/^[0-9a-f]{64}$/.test(bodyHash)) throw new Error("no body hash");
  await app.getByRole("button", { name: "Approve and sign in wallet" }).click();
  const sign = await walletWindow("chrome-extension://", 60_000);
  if (!sign) throw new Error("Eternl opened no signing window");
  return { bodyHash, sign };
}

for (const name of cases) {
  if (name === "decline") {
    const { bodyHash, sign } = await review();
    const shown = await describe(sign);
    await sign.screenshot({ path: `${shots}/eternl-sign-request.png` });
    await sign
      .getByRole("button", { name: /^(cancel|reject|decline)$/i })
      .last()
      .click();
    const alert = app.getByRole("alert");
    await alert.waitFor({ timeout: 60_000 });
    const code = await alert.getAttribute("data-error-code");
    const pending = await app.locator("[data-tx-state='pending']").count();
    await app.screenshot({
      path: `${shots}/eternl-declined.png`,
      fullPage: true,
    });
    results.cases.push({
      case: "declined signature in Eternl",
      bodyHash,
      signWindow: shown,
      errorCode: code,
      submitted: pending > 0,
    });
    if (code !== "USER_DECLINED" || pending > 0) process.exitCode = 1;
  }
  if (name === "sign") {
    if (!password) throw new Error("Set ETERNL_SPENDING_PASSWORD.");
    const { bodyHash, sign } = await review();
    const shown = await describe(sign);
    await sign.screenshot({ path: `${shots}/eternl-sign-request.png` });
    // Eternl asks for the spending password, then signs.
    const field = sign
      .locator("input[type=password]")
      .filter({ visible: true });
    if ((await field.count()) === 0) {
      await sign
        .getByRole("button", { name: /^(sign|confirm)/i })
        .last()
        .click();
    }
    await field.first().waitFor({ timeout: 20_000 });
    await field.first().pressSequentially(password, { delay: 15 });
    await sign
      .getByRole("button", { name: /^(sign|confirm|next)/i })
      .last()
      .click();
    const pending = app.locator("[data-tx-state='pending']");
    await pending.waitFor({ timeout: 90_000 });
    const pendingShowsHash = ((await pending.textContent()) ?? "").includes(
      bodyHash,
    );
    await app.screenshot({
      path: `${shots}/eternl-pending.png`,
      fullPage: true,
    });
    await app
      .locator("[data-tx-state='confirmed']")
      .waitFor({ timeout: 300_000 });
    await app.screenshot({
      path: `${shots}/eternl-confirmed.png`,
      fullPage: true,
    });
    const row = await confirmedOnChain(bodyHash);
    results.cases.push({
      case: "transaction signed in Eternl",
      txHash: bodyHash,
      signWindow: shown,
      pendingShowsHash,
      blockHash: row.block_hash,
      blockHeight: row.block_height,
      outcome: "pending shown, then confirmed from the ledger",
    });
    if (!pendingShowsHash) process.exitCode = 1;
  }
}

writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);
await ctx.close();
console.log(`REAL-WALLET-EXIT ${process.exitCode ?? 0}`);
