/**
 * Borrowing, portfolio and agreement screens with a mocked API: immutable
 * terms, provider limits, wrong inputs, stale offers, races, a hostile body
 * the X-Ray refuses, role views and gated actions. The real Preprod borrows
 * live in real-chain.spec.ts.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSelfPayment, decodeWalletUtxo } from "@cushionlend/shared/xray";
import { expect, test } from "@playwright/test";
import {
  accessible,
  commitment,
  connect,
  fail,
  fixedWallet,
  freshness,
  loanView,
  mockApi,
  NOW_MS,
  offer,
  ok,
  TIP_SLOT,
  UNIT,
  VAULT,
} from "./mock";

const shots = fileURLToPath(
  new URL("../../../evidence/stages/28/screenshots/", import.meta.url),
);
mkdirSync(shots, { recursive: true });

const live =
  (o: ReturnType<typeof offer>, isLive: boolean | null = true) =>
  () => ({
    body: ok({ offer: o, live: isLive, freshness: freshness() }),
  });
const build = () => "Build and review";

test("the borrow page shows fixed terms and guides a new borrower", async ({
  page,
}) => {
  const o = offer();
  await mockApi(page, { offer: live(o), protections: [commitment(o.ref, 0)] });
  await page.goto(`/app/borrow/${encodeURIComponent(o.ref)}`);
  await expect(page.getByTestId("total-debt")).toHaveText("1,050 tUSDM");
  await expect(page.getByTestId("borrow-terms")).toContainText("20.000000 ADA");
  await expect(page.getByTestId("onboarding")).toContainText(
    "Connect a CIP-30 wallet",
  );
  await expect(page.getByTestId("onboarding")).not.toContainText("Hold tUSDM");
  await expect(page.getByRole("button", { name: build() })).toBeDisabled();
  await accessible(page);
  await page.screenshot({ path: `${shots}borrow-terms.png`, fullPage: true });
});

test("provider choices are held to the lender's limits", async ({ page }) => {
  const { refs } = await fixedWallet(page);
  const o = offer({
    minProtection: "300",
    maxProtection: "600",
    maxPremium: "25",
  });
  const cs = [0, 1, 2, 3].map((i) => commitment(o.ref, i));
  await mockApi(page, { offer: live(o), protections: cs, utxoRefs: refs });
  await page.goto(`/app/borrow/${encodeURIComponent(o.ref)}`);
  await connect(page);
  await page.getByTestId("risk-ack").check();
  const blockers = page.getByTestId("borrow-blockers");
  await expect(blockers).toContainText("at least 300 tUSDM of protection");
  const box = (i: number) =>
    page.locator(`[data-provider="${cs[i]?.ref}"]`).getByRole("checkbox");
  await box(0).check();
  await box(1).check();
  await expect(page.getByTestId("selection-totals")).toHaveText(
    "Reserve 400 tUSDM · premiums 20 tUSDM",
  );
  await expect(blockers).toHaveCount(0);
  await expect(page.getByRole("button", { name: build() })).toBeEnabled();
  await box(2).check();
  await expect(blockers).toContainText("Premiums may total at most 25 tUSDM");
  await expect(box(3)).toBeDisabled();
  await page.screenshot({ path: `${shots}borrow-limits.png`, fullPage: true });
});

test("wrong inputs are refused before any build", async ({ page }) => {
  const { refs, key } = await fixedWallet(page);
  const own = offer({ lender: "" });
  own.lender = key;
  const reserved = offer({ allowedBorrower: "9".repeat(56) });
  const costly = offer({ collateralLovelace: "100000000" });
  const requests = await mockApi(page, { utxoRefs: refs });
  const cases: [ReturnType<typeof offer>, string][] = [
    [own, "You cannot borrow from your own offer."],
    [reserved, "This offer is reserved for another borrower."],
    [costly, "Your wallet needs"],
  ];
  for (const [o, text] of cases) {
    await page.unroute("**/api/v1/**");
    await mockApi(page, { offer: live(o), utxoRefs: refs });
    await page.goto(`/app/borrow/${encodeURIComponent(o.ref)}`);
    await connect(page);
    await page.getByTestId("risk-ack").check();
    await expect(page.getByTestId("borrow-blockers")).toContainText(text);
    await expect(page.getByRole("button", { name: build() })).toBeDisabled();
  }
  expect(requests.filter((r) => r.path.startsWith("/api/v1/build/"))).toEqual(
    [],
  );
  await page.screenshot({
    path: `${shots}borrow-wrong-input.png`,
    fullPage: true,
  });
});

test("a stale offer cannot be accepted", async ({ page }) => {
  const { refs } = await fixedWallet(page);
  const o = offer();
  await mockApi(page, { offer: live(o, false), utxoRefs: refs });
  await page.goto(`/app/borrow/${encodeURIComponent(o.ref)}`);
  await connect(page);
  await page.getByTestId("risk-ack").check();
  await expect(page.getByTestId("borrow-blockers")).toContainText(
    "no longer live on Preprod",
  );
  await expect(page.getByRole("button", { name: build() })).toBeDisabled();
  await page.screenshot({ path: `${shots}borrow-stale.png`, fullPage: true });
});

test("an acceptance that loses a race fails before any signing request", async ({
  page,
}) => {
  const { wallet, refs } = await fixedWallet(page);
  const o = offer();
  const c = commitment(o.ref, 0);
  const requests = await mockApi(page, {
    offer: live(o),
    protections: [c],
    utxoRefs: refs,
    build: () =>
      fail(
        409,
        "UTXO_SPENT",
        "That offer or input is no longer unspent. Refresh and try again.",
        true,
      ),
  });
  await page.goto(`/app/borrow/${encodeURIComponent(o.ref)}`);
  await connect(page);
  await page
    .locator(`[data-provider="${c.ref}"]`)
    .getByRole("checkbox")
    .check();
  await page.getByTestId("risk-ack").check();
  await page.getByRole("button", { name: build() }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "no longer unspent" }),
  ).toHaveAttribute("data-error-code", "UTXO_SPENT");
  const sent = requests.find((r) => r.path === "/api/v1/build/accept")
    ?.body as {
    acceptance: {
      offerRef: string;
      termsHash: string;
      protections: { ref: string }[];
    };
  };
  expect(sent.acceptance.offerRef).toBe(o.ref);
  expect(sent.acceptance.termsHash).toBe(o.termsHash);
  expect(sent.acceptance.protections.map((p) => p.ref)).toEqual([c.ref]);
  expect(wallet.calls).not.toContain("signTx");
  await page.screenshot({ path: `${shots}borrow-race.png`, fullPage: true });
});

test("the X-Ray refuses an acceptance body that differs from the chosen offer", async ({
  page,
}) => {
  const { wallet, refs } = await fixedWallet(page);
  const utxos = ((await wallet.call("getUtxos", [])) as string[]).map(
    decodeWalletUtxo,
  );
  const change = (await wallet.call("getChangeAddress", [])) as string;
  const hostile = buildSelfPayment({
    utxos,
    changeAddressHex: change,
    amount: 2_000_000n,
    tipSlot: TIP_SLOT,
    params: {
      minFeeA: 44n,
      minFeeB: 155_381n,
      coinsPerUtxoByte: 4_310n,
      maxTxSize: 16_384,
    },
  });
  const o = offer();
  await mockApi(page, {
    offer: live(o),
    utxoRefs: refs,
    build: () => ({
      body: ok({
        cbor: hostile.cbor,
        bodyHash: "f".repeat(64),
        validity: { lowerSlot: TIP_SLOT, upperSlot: TIP_SLOT + 120 },
        vaultAddress: VAULT,
        principalUnit: UNIT,
      }),
    }),
  });
  await page.goto(`/app/borrow/${encodeURIComponent(o.ref)}`);
  await connect(page);
  await page.getByTestId("risk-ack").check();
  await page.getByRole("button", { name: build() }).click();
  await expect(page.getByTestId("xray")).toContainText("It cannot be signed");
  await expect(page.getByTestId("mismatches")).toContainText("inputs.protocol");
  await expect(page.getByTestId("plain-summary")).toHaveAttribute(
    "data-verified",
    "false",
  );
  await expect(page.getByTestId("plain-summary")).toContainText("Take a loan");
  await expect(
    page.getByRole("button", { name: "Approve and sign in wallet" }),
  ).toBeDisabled();
  expect(wallet.calls).not.toContain("signTx");
  await accessible(page);
  await page.screenshot({
    path: `${shots}borrow-xray-refused.png`,
    fullPage: true,
  });
});

test("the portfolio separates roles and the agreement page gates actions", async ({
  page,
}) => {
  const { key, refs } = await fixedWallet(page);
  const borrowed = loanView({
    id: "b1".repeat(32),
    borrower: key,
    protectors: [{ key: "33".repeat(28), reserve: 300n, premium: 20n }],
  });
  const lent = loanView({
    id: "c1".repeat(32),
    borrower: "22".repeat(28),
    lender: key,
    maturityMs: BigInt(NOW_MS - 60_000),
    refinanceFrom: "d1".repeat(32),
  });
  const detail = (
    loan: ReturnType<typeof loanView>,
    successor: string | null = null,
  ) => ({
    loan,
    transitions: [
      {
        eventId: "e",
        action: "agreement-created",
        kind: "Agreement",
        txHash: "8".repeat(64),
        blockHeight: 5_509_000,
        slot: "111996400",
        priorVersion: null,
        newVersion: "0",
      },
    ],
    successor,
    freshness: freshness(),
  });
  await mockApi(page, {
    utxoRefs: refs,
    positions: {
      address: "",
      paymentKeyHash: key,
      borrowing: [borrowed],
      lending: [lent],
      protecting: [],
      openOffers: [],
      openProtection: [],
      freshness: freshness(),
    },
    loans: { [borrowed.loanId]: detail(borrowed), [lent.loanId]: detail(lent) },
  });
  await page.goto("/app/portfolio");
  await connect(page);
  await expect(page.getByRole("tab", { name: "Borrowing (1)" })).toBeVisible();
  await expect(page.locator(`[data-loan="${borrowed.loanId}"]`)).toContainText(
    "1,050 tUSDM",
  );
  await accessible(page);
  await page.screenshot({ path: `${shots}portfolio.png`, fullPage: true });
  await page.getByRole("tab", { name: "Lending (1)" }).click();
  await expect(page.locator(`[data-loan="${lent.loanId}"]`)).toContainText(
    "Matured",
  );

  await page.goto(`/app/loans/${borrowed.loanId}`);
  await connect(page);
  await expect(page.getByTestId("remaining-debt")).toHaveText("1,050 tUSDM");
  await expect(page.getByTestId("remaining-reserve")).toHaveText("300 tUSDM");
  await expect(page.getByText("You are the borrower.")).toBeVisible();
  await expect(page.locator('[data-action="repay"]')).toHaveAttribute(
    "data-allowed",
    "true",
  );
  await expect(page.locator('[data-action="claim"]')).toHaveAttribute(
    "data-allowed",
    "false",
  );
  await expect(page.locator('[data-action="claim"]')).toContainText(
    "Only the lender can claim.",
  );
  await accessible(page);
  await page.screenshot({ path: `${shots}loan-borrower.png`, fullPage: true });

  // A refresh reads the same state from the index.
  await page.reload();
  await expect(page.getByTestId("remaining-debt")).toHaveText("1,050 tUSDM");

  await page.goto(`/app/loans/${lent.loanId}`);
  await connect(page);
  await expect(page.getByText("You are the lender.")).toBeVisible();
  await expect(page.locator('[data-action="claim"]')).toHaveAttribute(
    "data-allowed",
    "true",
  );
  await expect(page.locator('[data-action="repay"]')).toContainText(
    "Only the borrower can do this.",
  );
  await expect(page.getByTestId("lineage-from")).toBeVisible();
  await page.screenshot({
    path: `${shots}loan-lender-matured.png`,
    fullPage: true,
  });
});

test("an offer term can be set in minutes for short agreements", async ({
  page,
}) => {
  const { refs } = await fixedWallet(page);
  await mockApi(page, { utxoRefs: refs });
  await page.goto("/app/market/new");
  await connect(page);
  const form = page.getByRole("form", { name: "Offer terms" });
  await form.getByLabel(/^Term/).fill("10");
  await form.getByRole("combobox", { name: "Unit" }).selectOption("minutes");
  await expect(page.getByTestId("offer-summary")).toContainText("for 10 min");
  await form.getByLabel(/^Term/).fill("4");
  await form.getByRole("button", { name: "Build and review" }).click();
  await expect(page.locator("#term-hint")).toHaveText(
    "The term must be between 5 minutes and 365 days.",
  );
});
