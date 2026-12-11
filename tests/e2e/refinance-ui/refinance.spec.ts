/**
 * Refinance screens with a mocked API: compatible offer selection,
 * insufficient funding, side-by-side terms, a stale source refused before
 * any build, a race the server reports, a hostile body the X-Ray refuses and
 * lineage in both directions. The real atomic refinance and the cancelled
 * signature live in real-chain.spec.ts.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSelfPayment, decodeWalletUtxo } from "@cushionlend/shared/xray";
import { expect, type Page, test } from "@playwright/test";
import {
  accessible,
  commitment,
  connect,
  fail,
  fixedWallet,
  freshness,
  loanView,
  mockApi,
  offer,
  ok,
  TIP_SLOT,
  UNIT,
  VAULT,
} from "../borrow/mock";

const shots = fileURLToPath(
  new URL("../../../evidence/stages/30/screenshots/", import.meta.url),
);
mkdirSync(shots, { recursive: true });

const detail = (
  loan: ReturnType<typeof loanView>,
  successor: string | null = null,
) => ({
  loan,
  transitions: [],
  successor,
  freshness: freshness(),
});
const small = () => offer({ principal: "800", interest: "40" });
const big = () =>
  offer({ principal: "1200", interest: "60", collateralLovelace: "15000000" });

async function open(page: Page, id: string) {
  await page.goto(`/app/loans/${id}/refinance`);
  await connect(page);
}

test("offers are matched to the debt and insufficient funding is explained", async ({
  page,
}) => {
  const { key, refs } = await fixedWallet(page);
  const loan = loanView({ borrower: key });
  const low = small();
  const good = big();
  await mockApi(page, {
    utxoRefs: refs,
    offers: [low, good],
    protections: [commitment(good.ref, 0)],
    loans: { [loan.loanId]: detail(loan) },
  });
  await open(page, loan.loanId);
  await expect(page.locator(`[data-refi-offer="${low.ref}"]`)).toHaveAttribute(
    "data-compatible",
    "false",
  );
  await expect(page.locator(`[data-refi-offer="${low.ref}"]`)).toContainText(
    "Insufficient funding: its principal 800 tUSDM is below the remaining debt 1,050 tUSDM.",
  );
  await page
    .locator(`[data-refi-offer="${low.ref}"]`)
    .getByRole("radio")
    .check();
  await page.getByTestId("risk-ack").check();
  await expect(page.getByTestId("refi-blockers")).toContainText(
    "Insufficient funding",
  );
  await expect(
    page.getByRole("button", { name: "Build and review" }),
  ).toBeDisabled();
  await page.screenshot({
    path: `${shots}refi-insufficient.png`,
    fullPage: true,
  });

  await page
    .locator(`[data-refi-offer="${good.ref}"]`)
    .getByRole("radio")
    .check();
  await expect(page.getByTestId("old-debt")).toHaveText("1,050 tUSDM");
  await expect(page.getByTestId("new-debt")).toHaveText("1,260 tUSDM");
  await expect(page.getByTestId("refi-cash")).toHaveText(
    "You receive 150 tUSDM after the old lender is paid 1,050 tUSDM.",
  );
  await expect(page.getByTestId("refi-blockers")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Build and review" }),
  ).toBeEnabled();
  await accessible(page);
  await page.screenshot({ path: `${shots}refi-compare.png`, fullPage: true });
});

test("a refinance the wallet cannot fund is refused before building", async ({
  page,
}) => {
  const { key, refs } = await fixedWallet(page, 6_000_000n);
  const loan = loanView({ borrower: key, collateral: 2_000_000n });
  const pricey = offer({
    principal: "1200",
    interest: "60",
    collateralLovelace: "60000000",
  });
  const requests = await mockApi(page, {
    utxoRefs: refs,
    offers: [pricey],
    loans: { [loan.loanId]: detail(loan) },
  });
  await open(page, loan.loanId);
  await page
    .locator(`[data-refi-offer="${pricey.ref}"]`)
    .getByRole("radio")
    .check();
  await page.getByTestId("risk-ack").check();
  await expect(page.getByTestId("refi-blockers")).toContainText(
    "the new collateral, deposit and fees need",
  );
  expect(requests.filter((r) => r.path.startsWith("/api/v1/build/"))).toEqual(
    [],
  );
});

test("a stale source agreement is refused before any build or signature", async ({
  page,
}) => {
  const { key, refs, wallet } = await fixedWallet(page);
  const loan = loanView({ borrower: key });
  const good = big();
  const loans: Record<string, unknown> = { [loan.loanId]: detail(loan) };
  const requests = await mockApi(page, {
    utxoRefs: refs,
    offers: [good],
    loans,
  });
  await open(page, loan.loanId);
  await page
    .locator(`[data-refi-offer="${good.ref}"]`)
    .getByRole("radio")
    .check();
  await page.getByTestId("risk-ack").check();
  loans[loan.loanId] = detail({
    ...loan,
    version: "2",
    currentRef: `${"6".repeat(64)}#0`,
  });
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "changed on chain" }),
  ).toHaveAttribute("data-error-code", "UTXO_SPENT");
  expect(requests.filter((r) => r.path.startsWith("/api/v1/build/"))).toEqual(
    [],
  );
  expect(wallet.calls).not.toContain("signTx");
  await page.screenshot({
    path: `${shots}refi-stale-source.png`,
    fullPage: true,
  });
});

test("a source spent by a concurrent transaction fails at the builder before signing", async ({
  page,
}) => {
  const { key, refs, wallet } = await fixedWallet(page);
  const loan = loanView({ borrower: key });
  const good = big();
  const requests = await mockApi(page, {
    utxoRefs: refs,
    offers: [good],
    loans: { [loan.loanId]: detail(loan) },
    build: () =>
      fail(
        409,
        "UTXO_SPENT",
        "The agreement changed since you loaded it. Refresh and try again.",
        true,
      ),
  });
  await open(page, loan.loanId);
  await page
    .locator(`[data-refi-offer="${good.ref}"]`)
    .getByRole("radio")
    .check();
  await page.getByTestId("risk-ack").check();
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "changed since you loaded it" }),
  ).toBeVisible();
  const sent = requests.find((r) => r.path === "/api/v1/build/refinance")
    ?.body as {
    loan: { loanId: string; version: string };
    acceptance: { offerRef: string };
  };
  expect(sent.loan).toMatchObject({ loanId: loan.loanId, version: "1" });
  expect(sent.acceptance.offerRef).toBe(good.ref);
  expect(wallet.calls).not.toContain("signTx");
});

test("the X-Ray refuses a refinance body that is not the atomic replacement", async ({
  page,
}) => {
  const { key, refs, wallet } = await fixedWallet(page);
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
  const loan = loanView({ borrower: key });
  const good = big();
  await mockApi(page, {
    utxoRefs: refs,
    offers: [good],
    loans: { [loan.loanId]: detail(loan) },
    build: () => ({
      body: ok({
        cbor: hostile.cbor,
        bodyHash: "f".repeat(64),
        validity: { lowerSlot: TIP_SLOT, upperSlot: TIP_SLOT + 90 },
        vaultAddress: VAULT,
        principalUnit: UNIT,
      }),
    }),
  });
  await open(page, loan.loanId);
  await page
    .locator(`[data-refi-offer="${good.ref}"]`)
    .getByRole("radio")
    .check();
  await page.getByTestId("risk-ack").check();
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(page.getByTestId("xray")).toContainText("It cannot be signed");
  await expect(page.getByTestId("mismatches")).toContainText("inputs.protocol");
  await expect(
    page.getByRole("button", { name: "Approve and sign in wallet" }),
  ).toBeDisabled();
  expect(wallet.calls).not.toContain("signTx");
  await page.screenshot({
    path: `${shots}refi-xray-refused.png`,
    fullPage: true,
  });
});

test("only the borrower may refinance, and lineage links both agreements", async ({
  page,
}) => {
  const { key, refs } = await fixedWallet(page);
  const old = loanView({
    id: "a1".repeat(32),
    borrower: "22".repeat(28),
    lender: key,
    status: "closed",
  });
  const next = loanView({
    id: "a2".repeat(32),
    borrower: "22".repeat(28),
    lender: key,
    refinanceFrom: old.loanId,
  });
  await mockApi(page, {
    utxoRefs: refs,
    offers: [big()],
    loans: {
      [old.loanId]: detail(old, next.loanId),
      [next.loanId]: detail(next),
    },
  });
  await open(page, next.loanId);
  await expect(page.getByTestId("refi-blockers")).toContainText(
    "Only the borrower can refinance.",
  );
  await page.goto(`/app/loans/${next.loanId}`);
  await expect(page.getByTestId("lineage-from")).toHaveAttribute(
    "href",
    `/app/loans/${old.loanId}`,
  );
  await page.getByTestId("lineage-from").click();
  await expect(page.getByTestId("lineage-to")).toHaveAttribute(
    "href",
    `/app/loans/${next.loanId}`,
  );
  await expect(page.getByTestId("loan-status")).toHaveText("closed");
  await accessible(page);
  await page.screenshot({ path: `${shots}refi-lineage.png`, fullPage: true });
});
