/**
 * The Portfolio's month-by-month income and flows, and the Risk Lab's
 * shareable scenario link, against the dashboard's mocked chain (scene.ts).
 *
 * The chart loads on request and reads the same accounting rows as the CSV
 * export: in the scene
 * those are eight repaid borrowings (−1,050 tUSDM each), a protection
 * premium received (+15) and two partial repayments without a stated
 * amount. The link carries the Lab's inputs and custom price shocks, and
 * opening it shows the same results; invalid values fall back with a note.
 */
import { expect, type Page, test } from "@playwright/test";
import { accessible, connect } from "../borrow/mock";
import { DAY, HOUR, setup } from "./scene";

const monthKey = (ms: number) => new Date(ms).toISOString().slice(0, 7);
function monthsFrom(first: string, last: string) {
  const out: string[] = [];
  let [y, m] = first.split("-").map(Number) as [number, number];
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    out.push(key);
    if (key === last || out.length > 24) return out;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
}

async function settle(page: Page) {
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
}

test("portfolio: income and principal flows by month, as a chart and a table", async ({
  page,
}) => {
  const now = Date.now();
  await setup(page);
  // Detail reads of the scene's closed (repaid) agreements: only the chart's
  // loader asks for them.
  const reads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/loans/2930")) reads.push(r.url());
  });
  await page.goto("/app/portfolio");
  await connect(page);

  const panel = page.getByRole("region", {
    name: "Income and Flows by Month",
  });
  await expect(panel).toBeVisible();
  // Nothing is read until the chart is asked for.
  await expect(panel).toHaveAttribute("data-loaded", "false");
  const show = panel.getByRole("button", { name: "Show monthly chart" });
  await expect(show).toBeVisible();
  await page.waitForTimeout(500);
  expect(reads).toEqual([]);
  await settle(page);
  await accessible(page);
  await show.click();
  await expect(panel).toHaveAttribute("data-loaded", "true");
  await expect(show).toHaveCount(0);
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  await expect(panel).toHaveAttribute("data-view", "income");
  await expect(panel).toHaveAttribute("data-asset", "tUSDM");

  // Every UTC month from the first charted event (a repayment 78 days ago)
  // to the last (2 hours ago), empty months included.
  const months = monthsFrom(monthKey(now - 78 * DAY), monthKey(now - 2 * HOUR));
  const columns = panel.locator("[data-flow-month]");
  await expect(columns).toHaveCount(months.length);
  await expect(columns.last()).toHaveAttribute(
    "data-flow-month",
    months.at(-1) as string,
  );

  // Income: only the premium the wallet received as a protector.
  await expect(panel.locator("[data-legend]")).toHaveCount(1);
  await expect(panel.locator('[data-legend="premiumIn"]')).toContainText(
    "Premiums received",
  );
  await expect(panel.locator('[data-bar="premiumIn"]')).toHaveCount(1);
  const premiumMonth = panel.locator(
    `[data-flow-month="${monthKey(now - 5 * HOUR)}"]`,
  );
  await expect(premiumMonth).toHaveAttribute(
    "aria-label",
    /Premiums received \+15 tUSDM; net income \+15 tUSDM\.$/,
  );

  // Hover and keyboard focus both show the month's tooltip.
  const tooltip = panel.locator("[data-flows-tooltip]");
  await premiumMonth.hover();
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Premiums received+15 tUSDM");
  await expect(tooltip).toContainText("Net income+15 tUSDM");
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);
  await columns.first().focus();
  await expect(tooltip).toContainText("Premiums received0 tUSDM");
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);

  // The table view: exact figures per month and a total per kind.
  await panel.getByRole("button", { name: "Table", exact: true }).click();
  const income = panel.locator('[data-flows-table="income"]');
  await expect(income.locator("tbody tr")).toHaveCount(months.length);
  const incomeTotal = income.locator('tfoot [data-month="total"]');
  await expect(incomeTotal.locator('[data-flow="premiumIn"]')).toHaveAttribute(
    "data-value",
    "15",
  );
  await expect(incomeTotal.locator('[data-flow="net"]')).toHaveAttribute(
    "data-value",
    "15",
  );
  await settle(page);
  await accessible(page);

  // Principal flows: the repayments, apart from income and never added to it.
  await panel.getByRole("button", { name: "Principal flows" }).click();
  await expect(panel).toHaveAttribute("data-view", "principal");
  const principal = panel.locator('[data-flows-table="principal"]');
  await expect(principal.locator('[data-flow="net"]')).toHaveCount(0);
  await expect(principal.locator("thead")).not.toContainText("Net");
  await expect(principal.locator("thead")).not.toContainText("Interest");
  const total = principal.locator('tfoot [data-month="total"]');
  await expect(total.locator('[data-flow="repaidOut"]')).toHaveAttribute(
    "data-value",
    "-8400",
  );
  await expect(total.locator('[data-flow="repaidOut"]')).toContainText(
    "−8,400 tUSDM (+1 not stated)",
  );
  // The lender's partial repayment after its purchase states no amount.
  await expect(total.locator('[data-flow="repaidIn"]')).toHaveAttribute(
    "data-value",
    "0",
  );
  await expect(total.locator('[data-flow="repaidIn"]')).toHaveAttribute(
    "data-unstated",
    "1",
  );
  const monthly = await principal
    .locator('tbody [data-flow="repaidOut"]')
    .evaluateAll((cells) =>
      cells.map((c) => BigInt(c.getAttribute("data-value") ?? "0")),
    );
  expect(monthly.reduce((a, b) => a + b, 0n)).toBe(-8400n);
  await expect(panel.locator("[data-flows-unstated]")).toContainText(
    "Repayments received 1, Repayments made 1",
  );

  // Back to the chart: repayments go below the zero line.
  await panel.getByRole("button", { name: "Chart", exact: true }).click();
  await expect(panel.locator('[data-flows-chart="principal"]')).toBeVisible();
  await expect(panel.locator('[data-bar="repaidOut"]')).not.toHaveCount(0);
  await expect(panel.locator('[data-bar="premiumIn"]')).toHaveCount(0);
  await settle(page);
  await accessible(page);
});

/** Every model output on screen, exact. */
const outputs = (page: Page) =>
  page
    .locator("[data-out]")
    .evaluateAll((els) =>
      Object.fromEntries(
        els.map((e) => [
          e.getAttribute("data-out"),
          e.getAttribute("data-value"),
        ]),
      ),
    );

test("risk lab: a shared scenario link reopens the same results", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/app/risk");
  await connect(page);
  const input = (id: string) => page.locator(`[data-input="${id}"]`);
  await input("adaPrice").fill("0.45");
  await input("haircut").fill("7.5");
  await input("probability").fill("12.5");
  await page.locator('input[name="protector-count"][value="2"]').check();
  await input("reserve-1").fill("20");
  await input("premium-1").fill("1");
  await page.getByLabel("ADA price change (%)").fill("-80");
  await page.getByRole("button", { name: "Run New Test" }).click();
  await expect(page.locator('[data-scenario="-80"]')).toBeVisible();
  await expect(page.locator("[data-out]").first()).toBeVisible();
  const before = await outputs(page);

  // Share: the address and the link field carry the scenario.
  await page.getByRole("button", { name: "Share this scenario" }).click();
  const field = page.getByTestId("scenario-link");
  await expect(field).toBeVisible();
  const link = await field.inputValue();
  for (const part of [
    "adaPrice=0.45",
    "haircut=7.5",
    "probability=12.5",
    "protectors=2",
    "reserve2=20",
    "premium2=1",
    "shock=-80",
  ])
    expect(link).toContain(part);
  await expect(page).toHaveURL(/[?&]adaPrice=0\.45(&|$)/);

  // Copy link writes the same link to the clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          document.body.dataset.copied = text;
        },
      },
    });
  });
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-copied", link);
  await settle(page);
  await accessible(page);

  // Opening the link: the same inputs, shocks and every output exactly.
  await page.goto(link);
  await expect(page.getByTestId("scenario-link-note")).toHaveText(
    "Scenario opened from a shared link.",
  );
  await expect(input("adaPrice")).toHaveValue("0.45");
  await expect(input("reserve-1")).toHaveValue("20");
  await expect(
    page.locator('input[name="protector-count"][value="2"]'),
  ).toBeChecked();
  await expect(page.locator('[data-scenario="-80"]')).toBeVisible();
  await expect(page.locator("[data-out]").first()).toBeVisible();
  expect(await outputs(page)).toEqual(before);
});

test("risk lab: invalid link values fall back to the example with a note", async ({
  page,
}) => {
  await setup(page);
  await page.goto(
    "/app/risk?principal=250&haircut=150&adaPrice=abc&protectors=9&shock=-100&shock=-30",
  );
  const note = page.getByTestId("scenario-link-note");
  await expect(note).toHaveAttribute("data-link-valid", "false");
  await expect(note).toContainText('Sale haircut ("150")');
  await expect(note).toContainText('ADA price ("abc")');
  await expect(note).toContainText('Price shock ("-100")');
  await expect(note).toContainText("9 protectors cut to the Lab's 3");
  const input = (id: string) => page.locator(`[data-input="${id}"]`);
  await expect(input("principal")).toHaveValue("250");
  await expect(input("haircut")).toHaveValue("5");
  await expect(input("adaPrice")).toHaveValue("1");
  await expect(
    page.locator('input[name="protector-count"][value="3"]'),
  ).toBeChecked();
  await expect(page.locator('[data-scenario="-30"]')).toBeVisible();
  await expect(page.locator('[data-scenario="-100"]')).toHaveCount(0);
  await expect(page.getByTestId("input-errors")).toHaveCount(0);
  await expect(page.locator("[data-out]").first()).toBeVisible();
  await settle(page);
  await accessible(page);
});
