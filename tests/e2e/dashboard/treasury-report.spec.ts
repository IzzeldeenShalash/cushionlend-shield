/**
 * Treasury Desk report (/app/report) and the accounting CSV export, against
 * the dashboard's mocked chain (scene.ts): the report shows the connected
 * wallet's figures, prints on its own, and the CSV holds one row per
 * accounting event the mocked index records.
 */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { accessible, connect } from "../borrow/mock";
import { id, setup, txOf } from "./scene";

const HEADER = "date_utc,loan_id,role,event,asset,amount,tx_hash";

test("treasury report: the wallet's figures, a print-only layout and the accounting CSV", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/app/portfolio");
  await connect(page);
  // Both entry points sit on the Portfolio page.
  await expect(
    page.getByRole("button", { name: "Download CSV" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Treasury report" }).click();
  await expect(page).toHaveURL(/\/app\/report$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Treasury Desk report",
  );

  // Header: the wallet, the network and ledger time.
  await expect(page.getByTestId("report-wallet")).toHaveText(
    /^addr_tes…[a-z0-9]{6}$/,
  );
  await expect(page.getByTestId("report-generated")).toHaveText(
    /^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/,
  );
  await expect(page.locator(".report-head")).toContainText("Networkpreprod");

  // Summary: the Portfolio page's totals over the mocked agreements.
  const summary = page.getByRole("region", { name: "Summary", exact: true });
  await expect(summary).toContainText("Lent (owed to you)4,603 tUSDM");
  await expect(summary).toContainText("Borrowed (you owe)2,100 tUSDM");
  await expect(summary).toContainText("Protected (your reserves)250 tUSDM");
  await expect(summary).toContainText("Active positions4");
  await expect(summary).toContainText("Maturing in 30 days4");

  // Positions: every active agreement once per role, soonest maturity first.
  const rows = page.locator("[data-report-loan]");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toHaveAttribute("data-report-loan", id("51a9"));
  await expect(
    page.locator(`[data-report-loan="${id("3482")}"]`),
  ).toContainText("2,500 tUSDM");
  await expect(
    page.locator(`[data-report-loan="${id("9051")}"]`),
  ).toContainText("250 of 450");

  // The Risk Lab's stress test at its default assumptions (1 ADA = 9.50).
  const stress = page.getByRole("region", { name: "Stress test", exact: true });
  await expect(stress).toContainText("1 ADA = 9.50 tUSDM");
  await expect(stress).toContainText("Portfolio risk4,473 tUSDM");
  await expect(stress).toContainText("Risk score64 / 100 · Moderate Risk");
  await expect(stress).toContainText("Health factor0.09");
  await expect(stress.locator("[data-report-scenario]")).toHaveCount(5);
  // Recovery at default, one line per agreement, from the lab's model.
  await expect(page.locator("[data-report-recovery]")).toHaveCount(4);
  await expect(
    page.locator(`[data-report-recovery="${id("3482")}"]`),
  ).toContainText("276.3");
  await expect(page.locator(".report-foot")).toHaveText(
    "Preprod testnet; figures read from confirmed chain events; not financial advice.",
  );

  // The print button opens the browser's print dialog.
  const print = page.getByRole("button", { name: "Print or save as PDF" });
  await expect(print).toBeEnabled();
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = "yes";
    };
  });
  await print.click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");

  // On paper only the report shows: no shell, navigation or assistant.
  await page.emulateMedia({ media: "print" });
  await expect(
    page.getByRole("heading", { name: "Treasury Desk report" }),
  ).toBeVisible();
  await expect(print).toBeHidden();
  const stray = await page.evaluate(
    () =>
      Array.from(document.body.querySelectorAll("*")).filter(
        (e) =>
          !e.closest(".treasury-report") &&
          !e.querySelector(".treasury-report") &&
          e.getClientRects().length > 0,
      ).length,
  );
  expect(stray).toBe(0);
  await page.emulateMedia({ media: "screen" });

  // The accounting CSV: one row per event the mocked index records.
  const csvButton = page.getByRole("button", { name: "Download CSV" });
  await expect(csvButton).toBeEnabled();
  const download = page.waitForEvent("download");
  await csvButton.click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(
    /^cushionlend-preprod-accounting-[a-z0-9]{8}\.csv$/,
  );
  const text = readFileSync(await file.path(), "utf8");
  const lines = text.split("\r\n");
  expect(lines[0]).toBe(HEADER);
  expect(lines.at(-1)).toBe("");
  const csv = lines.slice(1, -1).map((l) => l.split(","));
  // 8 repaid loans (opened, repaid), the active borrowing (opened, partial),
  // the bought lender position (sale, partial), the other lending (opened)
  // and the protection (reserve, premium).
  expect(csv).toHaveLength(23);
  for (const r of csv) {
    expect(r).toHaveLength(7);
    expect(r[0]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  }
  const dates = csv.map((r) => r[0]);
  expect([...dates].sort()).toEqual(dates);
  const pick = (loanId: string, role: string, event: string) =>
    csv
      .filter((r) => r[1] === loanId && r[2] === role && r[3] === event)
      .map((r) => r.slice(4));
  expect(pick(id("51a9"), "lender", "origination")).toEqual([
    ["tUSDM", "-1700", txOf("c", id("51a9"))],
  ]);
  expect(pick(id("7710"), "borrower", "origination")).toEqual([
    ["tUSDM", "2000", txOf("c", id("7710"))],
  ]);
  // The index states the partial repayment but not its amount: kept blank.
  expect(pick(id("7710"), "borrower", "partial repayment")).toEqual([
    ["tUSDM", "", txOf("f", id("7710"))],
  ]);
  // The lender position changed hands: the wallet bought it, never funded it.
  expect(pick(id("3482"), "lender", "origination")).toEqual([]);
  expect(pick(id("3482"), "lender", "position sale")).toEqual([
    ["tUSDM", "", txOf("a", id("3482"))],
  ]);
  expect(pick(id("9051"), "protector", "origination")).toEqual([
    ["tUSDM", "-250", txOf("c", id("9051"))],
  ]);
  expect(pick(id("9051"), "protector", "premium received")).toEqual([
    ["tUSDM", "15", txOf("c", id("9051"))],
  ]);
  expect(
    csv.filter(
      (r) =>
        r[2] === "borrower" && r[3] === "full repayment" && r[5] === "-1050",
    ),
  ).toHaveLength(8);
  await expect(page.getByText("Exported 23 events.")).toBeVisible();

  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
});

test("activity: the accounting CSV downloads from the Activity page too", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/app/activity");
  await connect(page);
  const button = page.getByRole("button", { name: "Download CSV" });
  await expect(button).toBeEnabled();
  const download = page.waitForEvent("download");
  await button.click();
  const text = readFileSync(await (await download).path(), "utf8");
  const lines = text.split("\r\n");
  expect(lines[0]).toBe(HEADER);
  expect(lines.slice(1, -1)).toHaveLength(23);
  await accessible(page);
});
