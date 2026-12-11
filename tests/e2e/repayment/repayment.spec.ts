/**
 * Repayment, partial repayment and the matured claim with a mocked API:
 * exact released values, wrong role and wrong time disabled, and a state
 * that changed on chain refused before any signing request. The real
 * Preprod lifecycle lives in real-chain.spec.ts.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import {
  accessible,
  connect,
  fail,
  fixedWallet,
  freshness,
  loanView,
  mockApi,
  NOW_MS,
  UNIT,
} from "../borrow/mock";

const shots = fileURLToPath(
  new URL("../../../evidence/stages/29/screenshots/", import.meta.url),
);
mkdirSync(shots, { recursive: true });

const P1 = "33".repeat(28);
const detail = (loan: ReturnType<typeof loanView>) => ({
  loan,
  transitions: [],
  successor: null,
  freshness: freshness(),
});

async function open(page: Page, loan: ReturnType<typeof loanView>, mode = "") {
  await page.goto(
    `/app/loans/${loan.loanId}/repay${mode ? `?mode=${mode}` : ""}`,
  );
  await connect(page);
}

test("full repayment shows every exact payout and builds the live version", async ({
  page,
}) => {
  const { key, refs, wallet } = await fixedWallet(page);
  const loan = loanView({
    borrower: key,
    protectors: [{ key: P1, reserve: 300n, premium: 20n }],
  });
  const requests = await mockApi(page, {
    utxoRefs: refs,
    loans: { [loan.loanId]: detail(loan) },
    build: () =>
      fail(
        409,
        "UTXO_SPENT",
        "That agreement output is no longer unspent.",
        true,
      ),
  });
  await open(page, loan);
  const r = page.getByTestId("releases");
  await expect(r.locator('[data-release="repayment"]')).toContainText(
    "1,050 tUSDM",
  );
  await expect(r.locator('[data-release="collateral returned"]')).toContainText(
    "20.000000 ADA",
  );
  await expect(r.locator('[data-release="reserve returned"]')).toContainText(
    "300 tUSDM",
  );
  await expect(
    r.locator('[data-release="state deposit refund"]'),
  ).toContainText("3.000000 ADA");
  await expect(page.getByTestId("maturity-status")).toHaveAttribute(
    "data-state",
    "running",
  );
  await accessible(page);
  await page.screenshot({ path: `${shots}repay-full.png`, fullPage: true });
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "no longer unspent" }),
  ).toBeVisible();
  const sent = requests.find((x) => x.path === "/api/v1/build/repay")?.body as {
    loan: { loanRef: string; loanId: string; version: string };
  };
  expect(sent.loan).toEqual({
    loanRef: loan.currentRef,
    loanId: loan.loanId,
    version: "1",
  });
  expect(wallet.calls).not.toContain("signTx");
});

test("a partial payment releases collateral and reserves by the validator formula", async ({
  page,
}) => {
  const { key, refs } = await fixedWallet(page);
  const loan = loanView({
    borrower: key,
    protectors: [{ key: P1, reserve: 300n, premium: 20n }],
  });
  const requests = await mockApi(page, {
    utxoRefs: refs,
    loans: { [loan.loanId]: detail(loan) },
    build: () =>
      fail(
        503,
        "PROVIDER_UNAVAILABLE",
        "The chain provider did not answer.",
        true,
      ),
  });
  await open(page, loan, "partial");
  await page.getByLabel(/^Payment/).fill("1050");
  await expect(page.getByTestId("repay-blockers")).toContainText(
    "below the remaining 1,050 tUSDM",
  );
  await page.getByLabel(/^Payment/).fill("525");
  await expect(page.getByTestId("repay-blockers")).toHaveCount(0);
  const r = page.getByTestId("releases");
  await expect(r.locator('[data-release="partial repayment"]')).toContainText(
    "525 tUSDM",
  );
  await expect(r.locator('[data-release="collateral released"]')).toContainText(
    "10.000000 ADA",
  );
  await expect(r.locator('[data-release="reserve released"]')).toContainText(
    "150 tUSDM",
  );
  await expect(page.getByTestId("next-state")).toHaveText(
    "Afterwards: debt 525 tUSDM, collateral 10.000000 ADA, version 2.",
  );
  await page.screenshot({ path: `${shots}repay-partial.png`, fullPage: true });
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "did not answer" }),
  ).toBeVisible();
  const sent = requests.find((x) => x.path === "/api/v1/build/partial")
    ?.body as { payment: string };
  expect(sent.payment).toBe("525");
});

test("the wrong role cannot repay or claim", async ({ page }) => {
  const { key, refs } = await fixedWallet(page);
  const theirs = loanView({
    id: "e1".repeat(32),
    borrower: "22".repeat(28),
    lender: "44".repeat(28),
  });
  const mine = loanView({
    id: "e2".repeat(32),
    borrower: key,
    maturityMs: BigInt(NOW_MS - 60_000),
  });
  const requests = await mockApi(page, {
    utxoRefs: refs,
    loans: { [theirs.loanId]: detail(theirs), [mine.loanId]: detail(mine) },
  });
  await open(page, theirs);
  await expect(page.getByTestId("repay-blockers")).toContainText(
    "Only the borrower can repay.",
  );
  await expect(
    page.getByRole("button", { name: "Build and review" }),
  ).toBeDisabled();
  await open(page, mine, "claim");
  await expect(page.getByTestId("repay-blockers")).toContainText(
    "Only the lender can claim.",
  );
  await expect(
    page.getByRole("button", { name: "Build and review" }),
  ).toBeDisabled();
  await page.screenshot({ path: `${shots}wrong-role.png`, fullPage: true });
  expect(requests.filter((x) => x.path.startsWith("/api/v1/build/"))).toEqual(
    [],
  );
});

test("the wrong time is disabled on both sides of maturity", async ({
  page,
}) => {
  const { key, refs } = await fixedWallet(page);
  const matured = loanView({
    id: "f1".repeat(32),
    borrower: key,
    maturityMs: BigInt(NOW_MS - 60_000),
  });
  const boundary = loanView({
    id: "f2".repeat(32),
    borrower: key,
    maturityMs: BigInt(NOW_MS + 30_000),
  });
  const early = loanView({
    id: "f3".repeat(32),
    borrower: "22".repeat(28),
    lender: key,
  });
  const lenderMatured = loanView({
    id: "f4".repeat(32),
    borrower: "22".repeat(28),
    lender: key,
    maturityMs: BigInt(NOW_MS - 60_000),
    protectors: [{ key: P1, reserve: 300n, premium: 20n }],
  });
  await mockApi(page, {
    utxoRefs: refs,
    loans: Object.fromEntries(
      [matured, boundary, early, lenderMatured].map((l) => [
        l.loanId,
        detail(l),
      ]),
    ),
  });
  await open(page, matured);
  await expect(page.getByTestId("repay-blockers")).toContainText(
    "repayment is no longer accepted",
  );
  await expect(page.getByTestId("maturity-status")).toHaveAttribute(
    "data-state",
    "claimable",
  );
  await open(page, boundary, "partial");
  await expect(page.getByTestId("repay-blockers")).toContainText(
    "Too close to maturity",
  );
  await open(page, early, "claim");
  await expect(page.getByTestId("repay-blockers")).toContainText(
    "Claims open at maturity",
  );
  await expect(
    page.getByRole("button", { name: "Build and review" }),
  ).toBeDisabled();
  await page.screenshot({
    path: `${shots}claim-too-early.png`,
    fullPage: true,
  });
  await open(page, lenderMatured, "claim");
  await expect(page.getByTestId("repay-blockers")).toHaveCount(0);
  await expect(
    page
      .getByTestId("releases")
      .locator('[data-release="collateral and remaining reserves"]'),
  ).toContainText("300 tUSDM + 20.000000 ADA");
  await expect(
    page.getByRole("button", { name: "Build and review" }),
  ).toBeEnabled();
  await accessible(page);
  await page.screenshot({ path: `${shots}claim-matured.png`, fullPage: true });
});

test("a state that changed on chain is refused before building or signing", async ({
  page,
}) => {
  const { key, refs, wallet } = await fixedWallet(page);
  const loan = loanView({ borrower: key });
  const loans: Record<string, unknown> = { [loan.loanId]: detail(loan) };
  const requests = await mockApi(page, { utxoRefs: refs, loans });
  await open(page, loan);
  await expect(page.getByTestId("releases")).toContainText("1,050 tUSDM");
  // Another transaction moves the agreement to its next version.
  loans[loan.loanId] = detail({
    ...loan,
    version: "2",
    currentRef: `${"7".repeat(64)}#0`,
  });
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "changed on chain" }),
  ).toHaveAttribute("data-error-code", "UTXO_SPENT");
  expect(requests.filter((x) => x.path.startsWith("/api/v1/build/"))).toEqual(
    [],
  );
  expect(wallet.calls).not.toContain("signTx");
  await page.screenshot({
    path: `${shots}changed-on-chain.png`,
    fullPage: true,
  });
});

test("tUSDM held in tagged payouts is moved to a plain output before repaying", async ({
  page,
}) => {
  // 60 plain tUSDM cannot pay 1,050; 1,000 more sit in a tagged payout.
  const { key, refs, wallet } = await fixedWallet(page, 40_000_000n, 60n);
  const tagged = {
    tx_hash: "d".repeat(64),
    tx_index: 2,
    value: "1280000",
    asset_list: [
      {
        policy_id: UNIT.slice(0, 56),
        asset_name: UNIT.slice(56),
        quantity: "1000",
      },
    ],
    inline_datum: { bytes: "d8799f4100ff" },
  };
  wallet.fixedRows = [...wallet.fixedRows, tagged];
  wallet.mode = { ...wallet.mode, declineSign: true };
  const loan = loanView({ borrower: key });
  const requests = await mockApi(page, {
    utxoRefs: [...refs, `${"d".repeat(64)}#2`],
    loans: { [loan.loanId]: detail(loan) },
  });
  await open(page, loan);
  await expect(page.getByTestId("repay-blockers")).toContainText(
    "Your wallet holds 60 tUSDM",
  );
  const box = page.getByTestId("consolidate");
  await expect(box).toContainText("1 payout output in your wallet");
  await expect(box).toContainText("1,000 tUSDM");
  await box
    .getByRole("button", { name: "Move payouts to a plain output" })
    .click();
  // Built in the browser: the server builds nothing for it.
  await expect(box.getByTestId("xray")).toContainText(
    "This exact transaction matches",
    { timeout: 30_000 },
  );
  expect(requests.some((r) => r.path.startsWith("/api/v1/build"))).toBe(false);
  await accessible(page);
  await page.screenshot({
    path: `${shots}consolidate-review.png`,
    fullPage: true,
  });
  await box.getByRole("button", { name: "Approve and sign in wallet" }).click();
  await expect(box.locator('[data-error-code="USER_DECLINED"]')).toBeVisible();
  expect(wallet.calls).not.toContain("submitTx");
});

test("every page that funds a new position offers to move tagged payouts", async ({
  page,
}) => {
  // A lender after a claim, or a protector after a cancel: the refunds sit
  // in tagged outputs that builders do not spend.
  const { refs, wallet } = await fixedWallet(page, 40_000_000n, 60n);
  wallet.fixedRows = [
    ...wallet.fixedRows,
    {
      tx_hash: "e".repeat(64),
      tx_index: 1,
      value: "13000000",
      asset_list: [],
      inline_datum: { bytes: "d8799f4100ff" },
    },
  ];
  await mockApi(page, { utxoRefs: [...refs, `${"e".repeat(64)}#1`] });
  for (const path of ["/app/market/new", "/app/protection", "/app/portfolio"]) {
    await page.goto(path);
    await connect(page);
    const box = page.getByTestId("consolidate");
    await expect(box, path).toContainText("1 payout output in your wallet");
    await expect(
      box.getByRole("button", { name: "Move payouts to a plain output" }),
    ).toBeEnabled();
  }
});
