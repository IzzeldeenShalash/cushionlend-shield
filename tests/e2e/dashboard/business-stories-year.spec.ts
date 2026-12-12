/**
 * The public business model simulator (/business), the use-case stories
 * (/stories) and the Portfolio's year summary, against the dashboard's
 * mocked chain (scene.ts).
 *
 * The simulator's defaults reproduce the README's base case (USD 282,960 in
 * twelve months) and are labelled as a hypothetical illustration with no fee
 * today. Every story step links a real Preprod transaction recorded in
 * deployments/preprod.lifecycle.native.json and opens it in /check. The year
 * summary reads the same accounting rows as the CSV: in the scene, eight
 * repaid borrowings (−1,050 tUSDM each), a premium received (+15), and
 * repayments without a stated amount.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { accessible, connect } from "../borrow/mock";
import { DAY, HOUR, setup, xrayScene } from "./scene";

const LIFECYCLE = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL(
        "../../../deployments/preprod.lifecycle.native.json",
        import.meta.url,
      ),
    ),
    "utf8",
  ),
) as { evidence: { transactions: Record<string, { txHash: string }> } };
const RECORDED = new Set(
  Object.values(LIFECYCLE.evidence.transactions).map((t) => t.txHash),
);

async function settle(page: Page) {
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
}

test("business: the simulator projects revenue by stream from the visitor's assumptions", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  // The landing page's footer links the business model and the stories.
  const footer = page.getByRole("navigation", { name: "More" });
  await expect(
    footer.getByRole("link", { name: "Use-case stories" }),
  ).toHaveAttribute("href", "/stories");
  await footer.getByRole("link", { name: "Business model" }).click();
  await expect(page).toHaveURL("/business");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Business model",
  );

  // Plainly labelled: hypothetical, and no fee today.
  await expect(page.getByTestId("business-disclaimer")).toHaveText(
    "Hypothetical illustration — not a forecast; the protocol charges no fee today.",
  );
  await expect(page.getByTestId("business-today")).toContainText("Nothing.");
  await expect(page.getByTestId("business-today")).toContainText(
    "15–30 bps on principal and 15–25 bps on matched reserves",
  );

  // The base case: 25 bps on USD 5.4M a month, 20 bps on USD 540K of
  // reserves and six desks at USD 1,500 → USD 23,580 a month.
  const sim = page.getByTestId("business-simulator");
  const out = (name: string) => sim.locator(`[data-out="${name}"]`);
  await expect(out("month-total")).toHaveAttribute("data-value", "2358000");
  await expect(out("year-total")).toHaveAttribute("data-value", "28296000");
  await expect(out("year-total")).toHaveText("USD 282,960");
  await expect(out("year-premiums")).toHaveAttribute("data-value", "48600000");
  const stream = (s: string) =>
    sim.getByTestId("business-streams").locator(`[data-stream="${s}"]`);
  await expect(stream("origination")).toHaveAttribute("data-value", "16200000");
  await expect(stream("interestShare")).toHaveAttribute("data-value", "0");

  // Twelve monthly columns, each named for screen readers.
  const months = sim.locator("[data-month]");
  await expect(months).toHaveCount(12);
  await expect(months.first()).toHaveAttribute(
    "aria-label",
    "Month 1: Origination fee USD 13,500; Reserve matching fee USD 1,080; Treasury Desk USD 9,000; total USD 23,580.",
  );
  await months.nth(5).focus();
  await expect(sim.locator("[data-business-tooltip]")).toContainText("Month 6");
  await page.keyboard.press("Escape");
  await expect(sim.locator("[data-business-tooltip]")).toHaveCount(0);
  await settle(page);
  await accessible(page);

  // A higher fee and a share of interest change the streams.
  await sim.locator('[data-input="originationBps"]').fill("30");
  await expect(out("month-total")).toHaveAttribute("data-value", "2628000");
  await sim.locator('[data-input="interestShare"]').fill("10");
  await expect(stream("interestShare")).not.toHaveAttribute("data-value", "0");
  await expect(sim.locator('[data-bar="interestShare"]')).toHaveCount(12);
  // Growth compounds: month 12 is above month 1.
  await sim.locator('[data-input="growth"]').fill("5");
  const last = await sim
    .locator('[data-month="12"]')
    .getAttribute("aria-label");
  expect(last).toMatch(/total USD [\d,]+\.$/);

  // An entry out of range is explained and clamped.
  await sim.locator('[data-input="termDays"]').fill("900");
  await expect(sim.locator('[data-input="termDays"]')).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(sim.locator("#biz-termDays-hint")).toContainText("365 is used");

  // The table holds the same figures, month by month, with a total.
  await sim.getByRole("button", { name: "Table", exact: true }).click();
  const table = sim.locator("[data-business-table]");
  await expect(table.locator("tbody tr")).toHaveCount(12);
  const cells = await table
    .locator('tbody [data-stream="total"]')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-value"))));
  const year = Number(
    await table
      .locator('tfoot [data-stream="total"]')
      .getAttribute("data-value"),
  );
  expect(cells.reduce((a, b) => a + b, 0)).toBe(year);
  await expect(out("year-total")).toHaveAttribute("data-value", String(year));
  expect(cells[11]).toBeGreaterThan(cells[0] as number);
  await settle(page);
  await accessible(page);

  // Reset returns to the base case.
  await sim.getByRole("button", { name: "Reset to the base case" }).click();
  await expect(out("year-total")).toHaveAttribute("data-value", "28296000");

  // With no fee and no desks, it earns nothing, as today.
  await sim.locator('[data-input="originationBps"]').fill("0");
  await sim.locator('[data-input="reserveBps"]').fill("0");
  await sim.locator('[data-input="desks"]').fill("0");
  await expect(out("year-total")).toHaveAttribute("data-value", "0");
  await expect(sim.locator("[data-business-empty]")).toBeVisible();
  await expect(out("year-interest")).not.toHaveAttribute("data-value", "0");
});

test("stories: three illustrative people, every step a real Preprod transaction", async ({
  page,
}) => {
  const { borrow, options } = xrayScene();
  await setup(page, options);
  await page.goto("/business");
  await page.getByRole("link", { name: "Read the use-case stories" }).click();
  await expect(page).toHaveURL("/stories");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Use-case stories",
  );
  await expect(page.getByTestId("stories-note")).toContainText(
    "The people, their amounts and their reasons are illustrative.",
  );

  const stories = page.locator("[data-story]");
  await expect(stories).toHaveCount(3);
  for (const [story, steps] of [
    ["freelancer", ["offer", "borrow", "partial", "repay"]],
    ["shop", ["offer", "protect", "borrow", "repay"]],
    ["dao", ["offer", "protect", "borrow", "default"]],
  ] as const) {
    const card = page.locator(`[data-story="${story}"]`);
    await expect(card.locator("[data-illustrative]")).toHaveText(
      "Illustrative person",
    );
    const kinds = await card
      .locator("[data-step]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-step")));
    expect(kinds).toEqual(steps);
  }

  // Every link is a recorded Preprod transaction, opened in /check.
  const links = page.locator("[data-tx]");
  await expect(links).toHaveCount(12);
  const hashes = await links.evaluateAll((els) =>
    els.map((e) => [e.getAttribute("data-tx"), e.getAttribute("href")]),
  );
  expect(new Set(hashes.map(([h]) => h)).size).toBe(12);
  for (const [hash, href] of hashes) {
    expect(RECORDED.has(hash as string)).toBe(true);
    expect(href).toBe(`/check?tx=${hash}`);
  }
  await settle(page);
  await accessible(page);

  // The shop's borrowing opens in the checker as the protocol's own action.
  const shop = page.locator('[data-story="shop"]');
  await shop.locator('[data-step="borrow"] a').click();
  await expect(page).toHaveURL(`/check?tx=${borrow.txHash}`);
  await expect(page.getByTestId("check-headline")).toHaveText(
    "This is a CushionLend Shield loan opening transaction, recorded by the protocol's index.",
  );
});

test("portfolio: a year summary with income apart from principal, printable and as CSV", async ({
  page,
}) => {
  const now = Date.now();
  await setup(page);
  const reads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/loans/2930")) reads.push(r.url());
  });
  await page.goto("/app/portfolio");
  await connect(page);

  const panel = page.getByRole("region", { name: "Year Summary" });
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute("data-loaded", "false");
  await page.waitForTimeout(500);
  expect(reads).toEqual([]);
  await panel.getByRole("button", { name: "Show year summary" }).click();
  await expect(panel).toHaveAttribute("data-loaded", "true");

  // The newest year with events is chosen: the year of the last repayment.
  const year = new Date(now - 2 * HOUR).getUTCFullYear();
  await expect(panel).toHaveAttribute("data-year", String(year));
  const inYear = (ms: number) => new Date(ms).getUTCFullYear() === year;
  const repaid = Array.from({ length: 8 }, (_, i) => ({
    opened: now - (85 - i * 10) * DAY,
    closed: i === 7 ? now - 2 * HOUR : now - (78 - i * 10) * DAY,
  }));
  const closed = repaid.filter((l) => inYear(l.closed)).length;

  // Income: the premium only. The repayments are principal, never income.
  const flow = (k: string) => panel.locator(`[data-year-flow="tUSDM:${k}"]`);
  if (inYear(now - 5 * HOUR)) {
    await expect(flow("premiumIn")).toHaveAttribute("data-value", "15");
    await expect(flow("net")).toHaveAttribute("data-value", "15");
    await expect(flow("net")).toHaveText("+15 tUSDM");
  }
  await expect(flow("interest")).toHaveCount(0);
  await expect(flow("repaidOut")).toHaveAttribute(
    "data-value",
    String(-1050 * closed),
  );
  if (inYear(now - 2 * DAY))
    await expect(flow("repaidOut")).toHaveAttribute("data-unstated", "1");
  await expect(panel).toContainText("(not income)");

  // Loans by role.
  const count = (role: string, k: string) =>
    panel.locator(`[data-role="${role}"] [data-count="${k}"]`);
  const startedBorrowing =
    repaid.filter((l) => inYear(l.opened)).length +
    (inYear(now - 9 * DAY) ? 1 : 0);
  await expect(count("borrower", "started")).toHaveText(
    String(startedBorrowing),
  );
  await expect(count("borrower", "closed")).toHaveText(String(closed));
  await expect(count("lender", "started")).toHaveText(
    String([now - 3 * DAY, now - 26 * HOUR].filter(inYear).length),
  );
  await expect(count("lender", "closed")).toHaveText("0");
  await expect(count("protector", "started")).toHaveText(
    inYear(now - 5 * HOUR) ? "1" : "0",
  );
  await settle(page);
  await accessible(page);

  // The year's CSV: only that year's rows, in the export's format.
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: `CSV of ${year}` }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(
    new RegExp(`^cushionlend-preprod-${year}-summary-[a-z0-9]{8}\\.csv$`),
  );
  const lines = readFileSync(await file.path(), "utf8").split("\r\n");
  expect(lines[0]).toBe("date_utc,loan_id,role,event,asset,amount,tx_hash");
  const rows = lines.slice(1, -1);
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) expect(r.startsWith(`${year}-`)).toBe(true);
  expect(
    rows.filter((r) => r.includes(",borrower,full repayment,tUSDM,-1050,")),
  ).toHaveLength(closed);
  await expect(panel.getByRole("status")).toHaveText(
    `Exported ${rows.length} ${rows.length === 1 ? "event" : "events"} of ${year}.`,
  );

  // Print or save as PDF: only the summary prints.
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = "yes";
    };
  });
  await panel.getByRole("button", { name: "Print or save as PDF" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
  await expect(panel).toHaveAttribute("data-printing", "true");
  await page.emulateMedia({ media: "print" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(`Year summary ${year} (UTC)`);
  await expect(
    panel.getByRole("button", { name: "Print or save as PDF" }),
  ).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Income and Flows by Month" }),
  ).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
