/**
 * Check any transaction (/check) and maturity reminders on an agreement
 * page. The checker is public: it is used without connecting a wallet and
 * reads real Preprod transaction bodies (the X-Ray fixtures). The reminders
 * read ledger time from the mocked tip. API and wallet are mocked.
 */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { accessible, connect, freshness, loanView, ok } from "../borrow/mock";
import { TestWallet } from "../wallet/harness";
import { coverage, DAY, HOUR, id, setup, xrayScene } from "./scene";

/* -------------------------------------------------------------- checker */

test("check: a protocol transaction from the home page, read in plain words and shared", async ({
  page,
  context,
}) => {
  const { borrow, options } = xrayScene();
  await setup(page, options);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  // From the home page, without connecting a wallet.
  await page.goto("/");
  const home = page.getByTestId("home-check");
  await expect(
    home.getByRole("heading", { name: "Check any transaction" }),
  ).toBeVisible();
  await home.getByLabel("Transaction hash").fill(borrow.txHash);
  await home.getByRole("button", { name: "Check" }).click();
  await expect(page).toHaveURL(`/check?tx=${borrow.txHash}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Check any transaction",
  );
  await expect(
    page.getByLabel("Transaction hash", { exact: true }),
  ).toHaveValue(borrow.txHash);

  // The reading: the protocol's own action, then what the body does.
  const result = page.getByTestId("check-result");
  await expect(result).toHaveAttribute("data-tx", borrow.txHash);
  await expect(result).toHaveAttribute("data-protocol", "true");
  await expect(page.getByTestId("check-headline")).toHaveText(
    "This is a CushionLend Shield loan opening transaction, recorded by the protocol's index.",
  );
  const lines = page.getByTestId("check-lines").getByRole("listitem");
  await expect(lines).toContainText([
    "It spends 3 inputs and reads 1 reference input without spending it.",
    "It creates 6 outputs: 5 to wallet addresses and 1 to a script address.",
    "One output is at this protocol's vault, where only the protocol's validator can release it.",
    "It carries script data, so at least one Plutus smart-contract script had to approve it.",
    "It mints 1 CushionLend agreement token.",
    "It names 1 key that had to sign it.",
    "It paid a network fee of 0.672113 ADA.",
  ]);
  await expect(page.getByTestId("check-caveat")).toContainText(
    "It is not a verdict that the transaction, or any address in it, is safe.",
  );
  await expect(result).toContainText("5,517,109");

  // The flow: every output, the vault marked.
  const flow = page.getByTestId("check-flow");
  await expect(flow.locator("[data-output]")).toHaveCount(6);
  await expect(flow.locator('[data-kind="vault"]')).toHaveCount(1);
  await expect(flow.locator('[data-kind="vault"]')).toContainText(
    "1 CushionLend agreement token",
  );
  await expect(flow.getByRole("region", { name: "Inputs" })).toContainText(
    "3 inputs spent",
  );

  // Deeper reading in the X-Ray; the share link opens this same check.
  await expect(page.getByTestId("open-xray")).toHaveAttribute(
    "href",
    `/app/xray?tx=${borrow.txHash}`,
  );
  const origin = new URL(page.url()).origin;
  const link = `${origin}/check?tx=${borrow.txHash}`;
  await expect(page.getByTestId("share-link")).toHaveValue(link);
  await page.getByRole("button", { name: "Copy share link" }).click();
  await expect(page.getByTestId("share-status")).toHaveText(
    "Link copied. Anyone who opens it sees the same check.",
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await accessible(page);
});

test("check: an unknown transaction is described, not judged; bad and missing hashes are explained", async ({
  page,
}) => {
  const { lend, options } = xrayScene();
  const base = options.routes;
  // The index has no event for this transaction: to the checker it is any
  // Preprod transaction.
  await setup(page, {
    ...options,
    routes: (path) =>
      path === `/api/v1/explorer/tx/${lend.txHash}`
        ? { txHash: lend.txHash, events: [], coverage }
        : base?.(path),
  });

  await page.goto("/check");
  const form = page.getByRole("form", { name: "Check a transaction" });
  const box = form.getByLabel("Transaction hash", { exact: true });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Check any transaction",
  );

  // Not a hash: refused with a message tied to the field.
  await box.fill("not a hash");
  await box.press("Enter");
  await expect(form.getByRole("alert")).toHaveText(
    "That is not a transaction hash. Enter the 64-character hash, for example from your wallet's history.",
  );
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("check-result")).toHaveCount(0);

  // An explorer link in capitals is read as its hash.
  await box.fill(
    `https://preprod.cardanoscan.io/transaction/${lend.txHash.toUpperCase()}`,
  );
  await form.getByRole("button", { name: "Check transaction" }).click();
  await expect(page).toHaveURL(`/check?tx=${lend.txHash}`);
  await expect(box).not.toHaveAttribute("aria-invalid", "true");

  const result = page.getByTestId("check-result");
  await expect(result).toHaveAttribute("data-protocol", "false");
  await expect(page.getByTestId("check-headline")).toHaveText(
    "This protocol's index has no record of this transaction. This is what the transaction does.",
  );
  const lines = page.getByTestId("check-lines");
  await expect(lines.getByRole("listitem")).toContainText([
    "It spends 1 input.",
    "It creates 2 outputs: 1 to a wallet address and 1 to a script address.",
    "Together the outputs hold 102.62872 ADA and 685,000 tUSDM.",
    "It carries no script data, so no Plutus smart-contract script ran.",
    "It mints and burns no tokens.",
    "It paid a network fee of 0.184333 ADA.",
  ]);
  await expect(lines).not.toContainText(/safe|trusted|verified/i);
  await expect(result).toContainText("Not known to this protocol");
  await expect(result).not.toContainText(/Risk|\/100/);
  await expect(page.getByTestId("check-caveat")).toContainText(
    "This is what the transaction does",
  );
  await expect(
    page.getByTestId("check-flow").locator("[data-output]"),
  ).toHaveCount(2);
  await accessible(page);

  // A well-formed hash the chain does not know.
  const missing = "ab".repeat(32);
  await box.fill(missing);
  await box.press("Enter");
  await expect(result).toHaveAttribute("data-tx", missing);
  await expect(result).toContainText(
    "No confirmed transaction with this hash was found on Cardano Preprod",
  );
  await expect(page.getByTestId("check-flow")).toHaveCount(0);
  await expect(page.getByTestId("share-link")).toHaveCount(0);
});

/* ------------------------------------------------------------ reminders */

/** The fixed test wallet's payment key (the same seed `setup` installs). */
const walletKey = () =>
  Buffer.from(
    new TestWallet("7".repeat(64), "http://127.0.0.1:9/").keyHash,
  ).toString("hex");

const unfold = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n");
const icsDate = (ms: number) =>
  `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;

test("reminders: a countdown in the last week and an .ics file with three alerts", async ({
  page,
}) => {
  await setup(page);
  // The wallet's own agreement, due in a little over 3 days 4 hours.
  const loanId = id("d00e");
  const maturity = Date.now() + 3 * DAY + 4 * HOUR + 30 * 60_000;
  const loan = loanView({
    id: loanId,
    borrower: walletKey(),
    debt: 2100n,
    startedAtMs: BigInt(Date.now() - 20 * DAY),
    maturityMs: BigInt(maturity),
  });
  await page.route(`**/api/v1/loans/${loanId}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({ loan, transitions: [], successor: null, freshness: freshness() }),
      ),
    }),
  );

  await page.goto(`/app/loans/${loanId}`);
  await connect(page);
  await expect(page.getByTestId("loan-page")).toBeVisible();
  const banner = page.getByRole("region", { name: "Repayment reminder" });
  await expect(banner).toHaveText(
    /Due in 3 days 4 hours — repay to keep your collateral\./,
  );
  await expect(banner.getByRole("link", { name: "Repay now" })).toHaveAttribute(
    "href",
    `/app/loans/${loanId}/repay`,
  );

  // The calendar file, made in the browser.
  const add = page.getByRole("button", { name: "Add to calendar" });
  await expect(add).toHaveAccessibleDescription(
    "An .ics file with alerts 7 days, 1 day and 1 hour before maturity.",
  );
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    add.click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    `cushionlend-loan-${loanId.slice(0, 8)}-maturity.ics`,
  );
  const ics = readFileSync(await download.path(), "utf8");
  expect(ics.endsWith("\r\n")).toBe(true);
  const lines = unfold(ics);
  expect(lines[0]).toBe("BEGIN:VCALENDAR");
  expect(lines).toContain("BEGIN:VEVENT");
  expect(lines).toContain(`DTSTART:${icsDate(maturity)}`);
  expect(lines).toContain(
    `SUMMARY:Repay CushionLend loan ${loanId.slice(0, 8)}`,
  );
  const origin = new URL(page.url()).origin;
  expect(lines).toContain(`URL:${origin}/app/loans/${loanId}/repay`);
  const description = lines.find((l) => l.startsWith("DESCRIPTION:Amount due"));
  expect(description).toContain("Amount due: 2\\,100 tUSDM.");
  expect(description).toContain(`Repay: ${origin}/app/loans/${loanId}/repay`);
  expect(lines.filter((l) => l === "BEGIN:VALARM")).toHaveLength(3);
  expect(lines.filter((l) => l.startsWith("TRIGGER:"))).toEqual([
    "TRIGGER:-P7D",
    "TRIGGER:-P1D",
    "TRIGGER:-PT1H",
  ]);

  await accessible(page);

  // Someone else's agreement in its last day: no repay prompt for the lender.
  await page.goto(`/app/loans/${id("51a9")}`);
  const other = page.getByRole("region", { name: "Repayment reminder" });
  await expect(other).toHaveText(
    /Due in (20 hours|19 hours 59 minutes) — the borrower may repay until maturity/,
  );
  await expect(other.getByRole("link")).toHaveCount(0);

  // More than a week before maturity: the calendar button, no banner.
  await page.goto(`/app/loans/${id("7710")}`);
  await expect(
    page.getByRole("button", { name: "Add to calendar" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Repayment reminder" }),
  ).toHaveCount(0);
});
