/**
 * Real Preprod marketplace run through the UI: a lender posts an offer, a
 * second key commits protection to it, the protector cancels, then the
 * lender cancels. Every step is built by the server's verified builder,
 * checked by the browser X-Ray, signed by a CIP-30 wallet, submitted to
 * Preprod and shown confirmed only after the ledger includes it.
 * Run by tests/e2e/market/run-real.ps1, which supplies the two test seeds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodeAddress } from "@cushionlend/shared/xray";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { PREPROD_WALLET, TestWallet } from "../wallet/harness";

const lenderSeed = process.env.SHIELD_TEST_WALLET_SEED;
const protectorSeed = process.env.SHIELD_PROTECTOR_SEED;
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";
const evidence = fileURLToPath(
  new URL("../../../evidence/stages/27/", import.meta.url),
);
const shots = `${evidence}screenshots/real/`;
mkdirSync(shots, { recursive: true });

test.skip(
  !lenderSeed || !protectorSeed,
  "run-real.ps1 supplies the two test seeds",
);

type Step = {
  step: string;
  txHash: string;
  pendingSeen: boolean;
  block?: number;
  slot?: number;
};
const steps: Step[] = [];

async function txInfo(hash: string) {
  const response = await fetch(new URL("tx_info", gateway), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _tx_hashes: [hash] }),
  });
  const [row] = (await response.json()) as {
    block_height?: number;
    absolute_slot?: number;
  }[];
  return row;
}

async function session(browser: Browser, seed: string) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  const wallet = new TestWallet(seed, gateway);
  wallet.mode = { ...PREPROD_WALLET };
  await wallet.install(page);
  return { page, wallet, close: () => context.close() };
}

async function connect(page: Page) {
  await page.getByTestId("wallet-button").click();
  await page
    .getByRole("button", { name: "Connect Shield Test Wallet" })
    .click();
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "Preprod wallet verified",
  );
  await page.keyboard.press("Escape");
}

/** Review in the X-Ray, approve, and follow pending to ledger confirmation. */
async function signAndConfirm(
  page: Page,
  scope: ReturnType<Page["locator"]>,
  name: string,
) {
  await expect(scope.getByTestId("xray")).toContainText(
    "This exact transaction matches",
    { timeout: 180_000 },
  );
  // The plain summary is written from the checked expectation.
  await expect(scope.getByTestId("plain-summary")).toHaveAttribute(
    "data-verified",
    "true",
  );
  await page.screenshot({ path: `${shots}${name}-review.png`, fullPage: true });
  await scope
    .getByRole("button", { name: "Approve and sign in wallet" })
    .click();
  const pending = scope.locator('[data-tx-state="pending"]');
  await expect(pending).toBeVisible({ timeout: 120_000 });
  const txHash =
    (await pending.getByTestId("tx-hash").textContent())?.trim() ?? "";
  expect(txHash).toMatch(/^[0-9a-f]{64}$/);
  await page.screenshot({
    path: `${shots}${name}-pending.png`,
    fullPage: true,
  });
  await expect(scope.locator('[data-tx-state="confirmed"]')).toBeVisible({
    timeout: 600_000,
  });
  await page.screenshot({
    path: `${shots}${name}-confirmed.png`,
    fullPage: true,
  });
  const info = await txInfo(txHash);
  steps.push({
    step: name,
    txHash,
    pendingSeen: true,
    block: info?.block_height,
    slot: info?.absolute_slot,
  });
  return txHash;
}

/**
 * Wait until the index lists a locator, reloading as blocks arrive. A reload
 * drops the wallet connection, so wallet-only lists reconnect first.
 */
async function untilIndexed(
  page: Page,
  path: string,
  selector: string,
  wallet = false,
) {
  const end = Date.now() + 900_000;
  for (;;) {
    await page.goto(path);
    if (wallet) await connect(page);
    try {
      await expect(page.locator(selector).first()).toBeVisible({
        timeout: 20_000,
      });
      return;
    } catch (error) {
      if (Date.now() > end) throw error;
    }
  }
}

/** Cancel every remaining open item a key owns (leftovers of an interrupted run). */
async function cancelRemaining(
  page: Page,
  path: string,
  attr: string,
  button: string,
  name: string,
) {
  for (let round = 0; round < 4; round++) {
    await page.goto(path);
    await connect(page);
    await page.waitForLoadState("networkidle");
    const items = page.locator(`[${attr}]`);
    if ((await items.count()) === 0) return;
    const ref = (await items.first().getAttribute(attr)) as string;
    const item = page.locator(`[${attr}="${ref}"]`);
    await item.getByRole("button", { name: button }).click();
    await signAndConfirm(
      page,
      page.locator(`[data-cancel-flow="${ref}"]`),
      `${name}-${round + 1}`,
    );
    // Wait for the index to drop it before looking for the next one.
    const end = Date.now() + 900_000;
    for (;;) {
      await page.goto(path);
      await connect(page);
      await page.waitForLoadState("networkidle");
      if ((await page.locator(`[${attr}="${ref}"]`).count()) === 0) break;
      if (Date.now() > end)
        throw new Error(`${ref} stayed listed after cancellation.`);
      await page.waitForTimeout(15_000);
    }
  }
}

test("create and cancel a lending offer and a protection commitment on Preprod", async ({
  browser,
}) => {
  const lender = await session(browser, lenderSeed as string);
  const protector = await session(browser, protectorSeed as string);
  try {
    // 1. The lender posts an offer.
    await lender.page.goto("/app/market/new");
    await connect(lender.page);
    const form = lender.page.getByRole("form", { name: "Offer terms" });
    for (const [label, value] of [
      [/^Principal/, "100"],
      [/^Interest/, "5"],
      [/^Collateral/, "10"],
      [/^Term/, "1"],
      [/^Offer lifetime/, "6"],
      [/^Minimum protection/, "0"],
      [/^Maximum protection/, "50"],
      [/^Maximum premium/, "2"],
      [/^Locked ADA/, "3"],
    ] as const)
      await form.getByLabel(label).fill(value);
    await expect(lender.page.getByTestId("offer-summary")).toContainText(
      "You lend 100 tUSDM",
    );
    await form.getByRole("button", { name: "Build and review" }).click();
    const postHash = await signAndConfirm(
      lender.page,
      lender.page.locator("main"),
      "offer-create",
    );
    const offerRef = `${postHash}#0`;

    // 2. The offer appears in the market from the index.
    await untilIndexed(
      lender.page,
      "/app/market",
      `[data-offer="${offerRef}"]`,
    );
    await lender.page.screenshot({
      path: `${shots}market-with-offer.png`,
      fullPage: true,
    });

    // 3. A different key commits protection to that exact offer.
    await protector.page.goto(
      `/app/protection?offer=${encodeURIComponent(offerRef)}`,
    );
    await connect(protector.page);
    const commit = protector.page.getByTestId("commit-form");
    await commit.getByLabel(/^Reserve/).fill("50");
    await commit.getByLabel(/^Premium/).fill("2");
    await commit.getByLabel(/^Lifetime/).fill("3");
    await commit.getByRole("button", { name: "Build and review" }).click();
    const commitHash = await signAndConfirm(
      protector.page,
      commit,
      "protection-create",
    );
    const commitRef = `${commitHash}#0`;

    // 4. The protector cancels the commitment.
    await untilIndexed(
      protector.page,
      "/app/protection",
      `[data-own-commitment="${commitRef}"]`,
      true,
    );
    const own = protector.page.locator(`[data-own-commitment="${commitRef}"]`);
    await own.getByRole("button", { name: "Cancel commitment" }).click();
    await signAndConfirm(
      protector.page,
      protector.page.locator(`[data-cancel-flow="${commitRef}"]`),
      "protection-cancel",
    );

    // 5. The lender cancels the offer.
    await untilIndexed(
      lender.page,
      "/app/market",
      `[data-own-offer="${offerRef}"]`,
      true,
    );
    const mine = lender.page.locator(`[data-own-offer="${offerRef}"]`);
    await mine.getByRole("button", { name: "Cancel offer" }).click();
    await signAndConfirm(
      lender.page,
      lender.page.locator(`[data-cancel-flow="${offerRef}"]`),
      "offer-cancel",
    );

    // 6. Once indexed, the cancelled offer is gone from the market.
    const end = Date.now() + 600_000;
    for (;;) {
      await lender.page.goto("/app/market");
      await lender.page.waitForLoadState("networkidle");
      if (
        (await lender.page.locator(`[data-offer="${offerRef}"]`).count()) === 0
      )
        break;
      if (Date.now() > end)
        throw new Error("The cancelled offer stayed listed.");
      await lender.page.waitForTimeout(15_000);
    }
    expect(lender.wallet.calls.filter((c) => c === "signTx")).toHaveLength(2);
    expect(protector.wallet.calls.filter((c) => c === "signTx")).toHaveLength(
      2,
    );

    // 7. Leftovers of an interrupted earlier run are cancelled the same way.
    await cancelRemaining(
      protector.page,
      "/app/protection",
      "data-own-commitment",
      "Cancel commitment",
      "cleanup-protection-cancel",
    );
    await cancelRemaining(
      lender.page,
      "/app/market",
      "data-own-offer",
      "Cancel offer",
      "cleanup-offer-cancel",
    );
  } finally {
    writeFileSync(
      `${evidence}real-chain.json`,
      `${JSON.stringify({ network: "preprod", observedAt: new Date().toISOString(), lender: encodeAddress(lender.wallet.addressBytes(0)), protector: encodeAddress(protector.wallet.addressBytes(0)), steps }, null, 2)}\n`,
    );
    await lender.close();
    await protector.close();
  }
});
