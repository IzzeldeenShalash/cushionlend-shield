/**
 * Real Preprod borrowing through the UI: a lender posts three offers, up to
 * three distinct protector keys commit reserves, and a borrower accepts them
 * unprotected, with one provider and with three providers. Each step is
 * built by the server's verified builder, checked by the browser X-Ray,
 * signed by a CIP-30 wallet, submitted to Preprod and shown confirmed only
 * after ledger inclusion. The portfolio and agreement pages must then show
 * the indexed state, also after a refresh, and a taken offer must refuse a
 * second acceptance. Run by tests/e2e/borrow/run-real.ps1 with the test seeds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodeAddress } from "@cushionlend/shared/xray";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { PREPROD_WALLET, TestWallet } from "../wallet/harness";

const seeds = {
  lender: process.env.SHIELD_TEST_WALLET_SEED,
  borrower: process.env.SHIELD_BORROWER_SEED,
  p1: process.env.SHIELD_PROTECTOR_SEED,
  p2: process.env.SHIELD_PROTECTOR2_SEED,
  p3: process.env.SHIELD_PROTECTOR3_SEED,
};
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";
const evidence = fileURLToPath(
  new URL("../../../evidence/stages/28/", import.meta.url),
);
const shots = `${evidence}screenshots/real/`;
mkdirSync(shots, { recursive: true });

test.skip(
  Object.values(seeds).some((s) => !s),
  "run-real.ps1 supplies the five test seeds",
);

type Step = { step: string; txHash: string; block?: number; slot?: number };
const steps: Step[] = [];
const loans: {
  label: string;
  loanId: string;
  offerRef: string;
  protections: string[];
  acceptTx: string;
}[] = [];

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

type Session = Awaited<ReturnType<typeof session>>;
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
  await page.screenshot({ path: `${shots}${name}-review.png`, fullPage: true });
  await scope
    .getByRole("button", { name: "Approve and sign in wallet" })
    .click();
  const pending = scope.locator('[data-tx-state="pending"]');
  await expect(pending).toBeVisible({ timeout: 120_000 });
  const txHash =
    (await pending.getByTestId("tx-hash").textContent())?.trim() ?? "";
  expect(txHash).toMatch(/^[0-9a-f]{64}$/);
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
    block: info?.block_height,
    slot: info?.absolute_slot,
  });
  return txHash;
}

/** Reload until the index shows a locator; reloads drop the wallet, so reconnect. */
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

async function postOffer(
  lender: Session,
  name: string,
  t: { min: string; max: string; premium: string },
) {
  await lender.page.goto("/app/market/new");
  await connect(lender.page);
  const form = lender.page.getByRole("form", { name: "Offer terms" });
  for (const [label, value] of [
    [/^Principal/, "100"],
    [/^Interest/, "5"],
    [/^Collateral/, "10"],
    [/^Term/, "2"],
    [/^Offer lifetime/, "6"],
    [/^Minimum protection/, t.min],
    [/^Maximum protection/, t.max],
    [/^Maximum premium/, t.premium],
    [/^Locked ADA/, "3"],
  ] as const)
    await form.getByLabel(label).fill(value);
  await form.getByRole("combobox", { name: "Unit" }).selectOption("days");
  await form.getByRole("button", { name: "Build and review" }).click();
  const hash = await signAndConfirm(
    lender.page,
    lender.page.locator("main"),
    `${name}-offer`,
  );
  return `${hash}#0`;
}

async function commit(
  protector: Session,
  offerRef: string,
  name: string,
  reserve: string,
  premium: string,
) {
  await untilIndexed(
    protector.page,
    `/app/protection?offer=${encodeURIComponent(offerRef)}`,
    '[data-testid="commit-form"]',
    true,
  );
  const form = protector.page.getByTestId("commit-form");
  await form.getByLabel(/^Reserve/).fill(reserve);
  await form.getByLabel(/^Premium/).fill(premium);
  await form.getByLabel(/^Lifetime/).fill("6");
  await form.getByRole("button", { name: "Build and review" }).click();
  const hash = await signAndConfirm(protector.page, form, name);
  return `${hash}#0`;
}

async function borrow(
  borrower: Session,
  label: string,
  offerRef: string,
  protections: string[],
) {
  const path = `/app/borrow/${encodeURIComponent(offerRef)}`;
  await untilIndexed(
    borrower.page,
    path,
    protections.length
      ? `[data-provider="${protections.at(-1)}"]`
      : '[data-testid="no-providers"]',
    true,
  );
  for (const ref of protections)
    await borrower.page
      .locator(`[data-provider="${ref}"]`)
      .getByRole("checkbox")
      .check();
  await borrower.page.getByTestId("risk-ack").check();
  await expect(borrower.page.getByTestId("borrow-blockers")).toHaveCount(0);
  await borrower.page.getByRole("button", { name: "Build and review" }).click();
  const acceptTx = await signAndConfirm(
    borrower.page,
    borrower.page.getByTestId("borrow-flow"),
    `${label}-accept`,
  );
  const href =
    (await borrower.page.getByTestId("new-loan-link").getAttribute("href")) ??
    "";
  const loanId = href.split("/").pop() ?? "";
  expect(loanId).toMatch(/^[0-9a-f]{64}$/);
  loans.push({ label, loanId, offerRef, protections, acceptTx });

  // The portfolio lists it once indexed; the agreement page shows its state.
  await untilIndexed(
    borrower.page,
    "/app/portfolio",
    `[data-loan="${loanId}"]`,
    true,
  );
  await borrower.page.screenshot({
    path: `${shots}${label}-portfolio.png`,
    fullPage: true,
  });
  await borrower.page.goto(`/app/loans/${loanId}`);
  await connect(borrower.page);
  const check = async () => {
    await expect(borrower.page.getByTestId("remaining-debt")).toHaveText(
      "105 tUSDM",
    );
    await expect(borrower.page.getByTestId("remaining-collateral")).toHaveText(
      "10.000000 ADA",
    );
    await expect(borrower.page.getByTestId("current-ref")).toContainText(
      acceptTx.slice(0, 8),
    );
    await expect(borrower.page.getByTestId("loan-state")).toContainText(
      "version 0",
    );
    if (protections.length)
      await expect(
        borrower.page.getByTestId("loan-protectors").locator("li"),
      ).toHaveCount(protections.length);
  };
  await check();
  await expect(borrower.page.getByText("You are the borrower.")).toBeVisible();
  await borrower.page.screenshot({
    path: `${shots}${label}-loan.png`,
    fullPage: true,
  });
  // Refresh: the same state comes back from the index.
  await borrower.page.reload();
  await check();
  return loanId;
}

test("borrow unprotected, with one provider and with three providers on Preprod", async ({
  browser,
}) => {
  const lender = await session(browser, seeds.lender as string);
  const borrower = await session(browser, seeds.borrower as string);
  const p = [
    await session(browser, seeds.p1 as string),
    await session(browser, seeds.p2 as string),
    await session(browser, seeds.p3 as string),
  ];
  try {
    // 1. Unprotected.
    const a = await postOffer(lender, "unprotected", {
      min: "0",
      max: "50",
      premium: "2",
    });
    await borrow(borrower, "unprotected", a, []);

    // 2. A taken offer refuses a second acceptance.
    await borrower.page.goto(`/app/borrow/${encodeURIComponent(a)}`);
    await connect(borrower.page);
    await borrower.page.getByTestId("risk-ack").check();
    await expect(borrower.page.getByTestId("borrow-blockers")).toContainText(
      "no longer live on Preprod",
      { timeout: 120_000 },
    );
    await expect(
      borrower.page.getByRole("button", { name: "Build and review" }),
    ).toBeDisabled();
    await borrower.page.screenshot({
      path: `${shots}stale-offer.png`,
      fullPage: true,
    });

    // 3. One provider.
    const b = await postOffer(lender, "protected", {
      min: "30",
      max: "50",
      premium: "3",
    });
    const b1 = await commit(
      p[0] as Session,
      b,
      "protected-commit-1",
      "40",
      "2",
    );
    await borrow(borrower, "protected", b, [b1]);

    // 4. Three distinct providers.
    const c = await postOffer(lender, "three", {
      min: "60",
      max: "100",
      premium: "6",
    });
    const cs: string[] = [];
    for (const [i, s] of p.entries())
      cs.push(await commit(s, c, `three-commit-${i + 1}`, "30", "2"));
    await borrow(borrower, "three", c, cs);

    // 5. The lender sees all three agreements under Lending.
    await untilIndexed(
      lender.page,
      "/app/portfolio",
      '[data-tab="lending"]',
      true,
    );
    await lender.page.locator('[data-tab="lending"]').click();
    for (const loan of loans)
      await expect(
        lender.page.locator(`[data-loan="${loan.loanId}"]`),
      ).toBeVisible();
    await lender.page.screenshot({
      path: `${shots}lender-portfolio.png`,
      fullPage: true,
    });
    expect(borrower.wallet.calls.filter((x) => x === "signTx")).toHaveLength(3);
  } finally {
    writeFileSync(
      `${evidence}real-chain.json`,
      `${JSON.stringify(
        {
          network: "preprod",
          observedAt: new Date().toISOString(),
          lender: encodeAddress(lender.wallet.addressBytes(0)),
          borrower: encodeAddress(borrower.wallet.addressBytes(0)),
          protectors: p.map((s) => encodeAddress(s.wallet.addressBytes(0))),
          loans,
          steps,
        },
        null,
        2,
      )}\n`,
    );
    for (const s of [lender, borrower, ...p]) await s.close();
  }
});
