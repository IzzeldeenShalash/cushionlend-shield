import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import {
  attachWitnesses,
  buildSelfPayment,
  decodeWalletUtxo,
} from "@cushionlend/shared/xray";
import { expect, type Page, test } from "@playwright/test";
import { settled } from "../fixtures/settled";
import { PREPROD_WALLET, TestWallet, type WalletMode } from "./harness";

const seed = process.env.SHIELD_TEST_WALLET_SEED;
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";
const evidence = fileURLToPath(
  new URL("../../../evidence/stages/24/", import.meta.url),
);
const shots = `${evidence}screenshots/`;
mkdirSync(shots, { recursive: true });
const results: Record<string, unknown>[] = [];

test.skip(
  !seed,
  "SHIELD_TEST_WALLET_SEED is required (run-wallet-e2e.ps1 provides it)",
);

async function rpc(path: string, body: object) {
  const response = await fetch(new URL(path, gateway), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as Record<string, unknown>[];
}

async function confirmed(hash: string, timeoutMs = 300_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const [row] = await rpc("tx_info", { _tx_hashes: [hash] });
    if (row?.block_hash) return row;
    await new Promise((r) => setTimeout(r, 4_000));
  }
  throw new Error(`Transaction ${hash} was not confirmed in time`);
}

async function open(page: Page, mode: Partial<WalletMode>) {
  const wallet = new TestWallet(seed as string, gateway);
  wallet.mode = { ...PREPROD_WALLET, ...mode };
  await wallet.install(page);
  await page.goto("/app");
  await page.getByTestId("wallet-button").click();
  return wallet;
}

async function connect(page: Page) {
  await page
    .getByRole("button", { name: "Connect Shield Test Wallet" })
    .click();
}

const buildButton = (page: Page) =>
  page.getByRole("button", { name: "Build and review" });

test("rejected consent leaves the wallet disconnected with a clear reason", async ({
  page,
}) => {
  const wallet = await open(page, { refuseConsent: true });
  await connect(page);
  await expect(page.getByRole("alert")).toHaveAttribute(
    "data-error-code",
    "REFUSED",
  );
  await expect(
    page.getByRole("button", { name: "Connect Shield Test Wallet" }),
  ).toBeEnabled();
  expect(wallet.submitted).toEqual([]);
  results.push({ case: "rejected consent", outcome: "REFUSED, not connected" });
});

for (const [name, mode, reason, freshKey] of [
  ["Mainnet wallet", { networkId: 1 }, "Wrong network", false],
  [
    "Preview wallet with the same CIP-30 testnet ID",
    { utxos: "other-testnet" },
    "Wrong network",
    false,
  ],
  // Same seed on Preview: same address, but none of its Preprod outputs.
  [
    "Unfunded wallet whose Preprod address holds funds",
    { utxos: "empty" },
    "Wrong network",
    false,
  ],
  ["empty Preprod wallet", { utxos: "empty" }, "No funds on this wallet", true],
] as const) {
  test(`${name}: spending stays disabled`, async ({ page }) => {
    const wallet = await open(page, mode as Partial<WalletMode>);
    if (freshKey) wallet.switchAccount();
    await connect(page);
    await expect(page.getByTestId("wallet-readiness")).toHaveText(reason, {
      timeout: 90_000,
    });
    await expect(buildButton(page)).toBeDisabled();
    await page.screenshot({
      path: `${shots}${name.split(" ")[0]?.toLowerCase()}-wallet.png`,
    });
    results.push({ case: name, readiness: reason, spending: "disabled" });
  });
}

test("funded Preprod wallet: proof, balance, collateral warning, account switch and disconnect", async ({
  page,
}) => {
  const wallet = await open(page, { collateral: false });
  await connect(page);
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "Preprod wallet verified",
  );
  const rows = await wallet.chainRows(true);
  const lovelace = rows.reduce((n, r) => n + BigInt(r.value), 0n);
  await expect(page.getByTestId("wallet-balance")).toContainText(
    `${(lovelace / 1_000_000n).toLocaleString("en-US")}.${(lovelace % 1_000_000n).toString().padStart(6, "0")} ADA`,
  );
  await expect(page.getByTestId("collateral-note")).toBeVisible();
  await expect(buildButton(page)).toBeEnabled();
  await settled(page);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
  await page.screenshot({ path: `${shots}preprod-wallet-no-collateral.png` });

  // Build a review, then switch accounts: the review must be discarded.
  await buildButton(page).click();
  await expect(page.getByTestId("xray")).toBeVisible({ timeout: 60_000 });
  const before = await page.getByTestId("wallet-address").textContent();
  wallet.switchAccount();
  await expect(page.getByTestId("wallet-address")).not.toHaveText(
    before ?? "",
    { timeout: 90_000 },
  );
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "No funds on this wallet",
  );
  await expect(page.getByRole("alert")).toHaveAttribute(
    "data-error-code",
    "SESSION_EXPIRED",
  );
  await expect(page.getByTestId("xray")).toHaveCount(0);
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(
    page.getByRole("button", { name: "Connect Shield Test Wallet" }),
  ).toBeVisible();
  await expect(page.getByTestId("wallet-balance")).toHaveCount(0);
  results.push({
    case: "funded Preprod wallet",
    balanceLovelace: lovelace.toString(),
    outputs: rows.length,
    collateralMissing: "warned, script actions noted",
    accountSwitch:
      "review discarded (SESSION_EXPIRED), balance and address refreshed",
    disconnect: "wallet scope cleared",
    axeViolations: 0,
  });
});

test("a failed Preprod lookup at connect is retried until the wallet is verified", async ({
  page,
}) => {
  await open(page, {});
  let failed = 0;
  await page.route("**/api/v1/utxos/**", (route) => {
    if (failed < 2) {
      failed++;
      return route.fulfill({
        status: 503,
        json: {
          ok: false,
          error: {
            code: "PROVIDER_UNAVAILABLE",
            message: "The provider is unavailable.",
            retryable: true,
            requestId: "fixture-0003",
          },
        },
      });
    }
    return route.continue();
  });
  await connect(page);
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "Network not yet verified",
  );
  await expect(buildButton(page)).toBeDisabled();
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "Preprod wallet verified",
    { timeout: 30_000 },
  );
  expect(failed).toBe(2);
  results.push({
    case: "provider lookup failed twice at connect",
    readiness: "unverified, then verified by the account poll",
  });
});

test("declined signature sends nothing", async ({ page }) => {
  const wallet = await open(page, { declineSign: true });
  await connect(page);
  await buildButton(page).click();
  await page
    .getByRole("button", { name: "Approve and sign in wallet" })
    .click();
  await expect(page.getByRole("alert")).toHaveAttribute(
    "data-error-code",
    "USER_DECLINED",
  );
  expect(wallet.submitted).toEqual([]);
  results.push({
    case: "declined signature",
    outcome: "USER_DECLINED, nothing submitted",
  });
});

test("a signature over a different body is refused and never submitted", async ({
  page,
}) => {
  const wallet = await open(page, { signOtherBody: true });
  await connect(page);
  await buildButton(page).click();
  await page
    .getByRole("button", { name: "Approve and sign in wallet" })
    .click();
  await expect(page.getByRole("alert")).toHaveAttribute(
    "data-error-code",
    "INVALID_WITNESS",
  );
  expect(wallet.submitted).toEqual([]);
  results.push({
    case: "witness for another body",
    outcome: "INVALID_WITNESS, nothing submitted",
  });
});

test("stale inputs: an input spent after review blocks signing", async ({
  page,
}) => {
  const wallet = await open(page, {});
  await connect(page);
  await buildButton(page).click();
  const reviewed = await page
    .getByTestId("xray")
    .locator("li[title*='#']")
    .first()
    .getAttribute("title");
  expect(reviewed).toMatch(/^[0-9a-f]{64}#\d+$/);
  // Spend exactly that input on Preprod from outside the app.
  const utxos = ((await wallet.call("getUtxos", [])) as string[]).map(
    decodeWalletUtxo,
  );
  const target = utxos.filter(
    (u) => `${u.ref.txHash}#${u.ref.outputIndex}` === reviewed,
  );
  expect(target).toHaveLength(1);
  const tip = (await (await fetch(new URL("tip", gateway))).json()) as {
    abs_slot: number;
  }[];
  const spend = buildSelfPayment({
    utxos: target,
    changeAddressHex: wallet.address,
    amount: 3_000_000n,
    tipSlot: Number(tip[0]?.abs_slot),
    params: {
      minFeeA: 44n,
      minFeeB: 155381n,
      coinsPerUtxoByte: 4310n,
      maxTxSize: 16384,
    },
  });
  const witness = (await wallet.call("signTx", [spend.cbor])) as string;
  const outside = (await wallet.call("submitTx", [
    attachWitnesses(spend.cbor, witness),
  ])) as string;
  await confirmed(outside);
  await page
    .getByRole("button", { name: "Approve and sign in wallet" })
    .click();
  await expect(page.getByRole("alert")).toHaveAttribute(
    "data-error-code",
    "UTXO_SPENT",
  );
  expect(wallet.submitted).toEqual([outside]);
  results.push({
    case: "stale input",
    spentElsewhere: outside,
    outcome: "UTXO_SPENT before the wallet was asked to sign",
  });
});

test("actual Preprod transaction: exact X-Ray, explicit approval, pending then confirmed", async ({
  page,
}) => {
  const wallet = await open(page, {});
  await connect(page);
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "Preprod wallet verified",
    { timeout: 90_000 },
  );
  await buildButton(page).click();
  const xray = page.getByTestId("xray");
  await expect(xray.getByRole("status")).toContainText(
    "matches what you asked for",
  );
  await expect(xray.getByText("Your wallet")).toHaveCount(2);
  await expect(xray.getByText("External recipient")).toHaveCount(0);
  const bodyHash =
    (await page.getByTestId("body-hash").textContent())?.trim() ?? "";
  expect(bodyHash).toMatch(/^[0-9a-f]{64}$/);
  // Nothing is signed or sent until the user approves.
  expect(wallet.submitted).toEqual([]);
  await page.screenshot({ path: `${shots}xray-review.png`, fullPage: true });
  await settled(page);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
  await page
    .getByRole("button", { name: "Approve and sign in wallet" })
    .click();
  await expect(page.locator("[data-tx-state='pending']")).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator("[data-tx-state='pending']")).toContainText(
    bodyHash,
  );
  await page.screenshot({ path: `${shots}pending.png` });
  expect(wallet.submitted).toEqual([bodyHash]);
  await expect(page.locator("[data-tx-state='confirmed']")).toBeVisible({
    timeout: 300_000,
  });
  await page.screenshot({ path: `${shots}confirmed.png` });
  const row = await confirmed(bodyHash);
  results.push({
    case: "actual Preprod transaction",
    txHash: bodyHash,
    blockHash: row.block_hash,
    blockHeight: row.block_height,
    outcome: "pending shown, then confirmed from the ledger",
  });
});

test.afterAll(() => {
  writeFileSync(
    `${evidence}wallet-e2e-results.json`,
    `${JSON.stringify({ gateway: "self-hosted Preprod relay", results }, null, 2)}\n`,
  );
});
