/**
 * The market's rate curve (open offers by term against rate, with the best
 * rate of each term range) and the presenter screen (live protocol totals in
 * large type). Both read the shared dashboard scene's mocked chain.
 */
import { expect, test } from "@playwright/test";
import { accessible, connect, ok } from "../borrow/mock";
import { coverage, marketOffers, setup, xrayScene } from "./scene";

test("rate curve: offers by term and rate, the best per range, a tooltip and a table", async ({
  page,
}) => {
  await setup(page, { offers: marketOffers });
  await page.goto("/app/market");
  await connect(page);
  const curve = page.getByTestId("rate-curve");
  await expect(curve).toBeVisible();
  // The wallet's own offer is left off; the other four are dots.
  const dots = curve.locator("[data-curve-dot]");
  await expect(dots).toHaveCount(4);
  // The offer list is unchanged beside it.
  await expect(page.locator("[data-offer]")).toHaveCount(5);

  // Rates are exact basis points: 250 / 2,000 = 12.50%, 71 / 750 = 9.46%.
  const rates = await dots.evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-rate-bps")).sort(),
  );
  expect(rates).toEqual(["1050", "1100", "1250", "946"]);
  // 8 to 30 days: the 750 offer is private to another borrower, so the best
  // rate anyone can take is 1,000 at 10.50%. 31 to 90 days: 1,500 at 11.00%.
  const lines = curve.locator("[data-best-line]");
  await expect(lines).toHaveCount(2);
  await expect(curve.locator('[data-best-line="month"]')).toHaveAttribute(
    "data-rate-bps",
    "1050",
  );
  await expect(curve.locator('[data-best-line="quarter"]')).toHaveAttribute(
    "data-rate-bps",
    "1100",
  );
  await expect(curve.locator("[data-best]")).toHaveCount(2);
  await expect(curve.getByText("Best 10.50%")).toBeVisible();
  await expect(curve.getByText("Best 11.00%")).toBeVisible();
  // Empty ranges say so.
  await expect(curve.getByText("No offers")).toHaveCount(2);

  // Hover: principal, rate, term and protection.
  const big = curve.locator('[data-curve-dot][data-rate-bps="1250"]');
  await big.hover();
  const tip = page.getByTestId("rate-curve-tip");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("2,000 tUSDM");
  await expect(tip).toContainText("12.50% over the term");
  await expect(tip).toContainText("30 days");
  await expect(tip).toContainText("Required: 500 tUSDM to 1,000 tUSDM");
  // Focus shows the same tooltip, described by it; Escape dismisses it.
  const best = curve.locator('[data-curve-dot][data-rate-bps="1050"]');
  await best.focus();
  await expect(tip).toContainText("1,000 tUSDM");
  await expect(tip).toContainText("best in range");
  await expect(tip).toContainText("Not allowed");
  await expect(best).toHaveAttribute(
    "aria-label",
    "1,000 tUSDM at 10.50% for 30 days, no protection, best rate in its term range",
  );
  const tipId = await tip.getAttribute("id");
  await expect(best).toHaveAttribute("aria-describedby", tipId ?? "");
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  // A private offer for someone else opens its terms, not the borrow flow.
  await expect(
    curve.locator('[data-curve-dot][data-rate-bps="946"]'),
  ).toHaveAttribute("href", /\/app\/market\?offer=/);
  await page.mouse.move(0, 0);
  await accessible(page);

  // The table view: the same offers, lowest rate first in each range.
  await curve.getByRole("button", { name: "Table" }).click();
  await expect(curve).toHaveAttribute("data-view", "table");
  const table = curve.getByTestId("rate-table");
  await expect(table.locator("[data-curve-row]")).toHaveCount(4);
  await expect(table.locator("tbody tr").first()).toContainText("8 to 30 days");
  await expect(table.locator("tbody tr").first()).toContainText("9.46%");
  await expect(table.locator("tbody tr").first()).toContainText(
    "private offer for another borrower",
  );
  await expect(table.locator("tr[data-best]")).toHaveCount(2);
  await expect(table.locator("tbody tr").last()).toContainText("31 to 90 days");
  await accessible(page);
  await curve.getByRole("button", { name: "Chart" }).click();
  await expect(curve).toHaveAttribute("data-view", "chart");

  // Selecting a dot opens that offer's borrow page.
  const ref = await best.getAttribute("data-curve-dot");
  await best.click();
  await expect(page).toHaveURL(
    new RegExp(`/app/borrow/${encodeURIComponent(ref ?? "")}$`),
  );
});

test("presenter: live protocol totals in large type, from the analytics page", async ({
  page,
}) => {
  const { options } = xrayScene();
  await setup(page, options);
  await page.goto("/app/analytics");
  await page.getByTestId("open-presenter").click();
  await expect(page).toHaveURL(/\/app\/present$/);
  const screen = page.getByTestId("presenter");
  await expect(screen).toBeVisible();
  // The dashboard frame is not around it.
  await expect(page.getByTestId("wallet-button")).toHaveCount(0);

  const figure = (id: string) => screen.locator(`[data-figure="${id}"]`);
  await expect(figure("loans")).toHaveText("41");
  await expect(figure("lent")).toHaveText("2,480,500");
  await expect(figure("protected")).toHaveText("9,800");
  await expect(figure("outcomes")).toHaveText("27 / 3");
  await expect(figure("active")).toHaveText("9");
  await expect(figure("collateral")).toHaveText("128,430");
  await expect(figure("protection")).toHaveText("3");
  await expect(figure("offers")).toHaveText("4");
  await expect(figure("transactions")).toHaveText("128");
  await expect(screen.locator('[data-tile="protected"]')).toContainText(
    "31.36% of outstanding debt",
  );
  await expect(screen.locator('[data-tile="outcomes"]')).toContainText(
    "90.00% of repaid or defaulted loans were repaid",
  );
  // The newest confirmations, from the same answer.
  await expect(screen.locator("[data-ticker]")).toHaveCount(4);
  await expect(page.getByTestId("presenter-source")).toHaveText(
    "Preprod testnet · live from confirmed chain events",
  );
  await expect(page.getByTestId("presenter-updated")).toContainText(
    "refreshes every 30 seconds",
  );
  await accessible(page);

  // Full screen on the presenter itself; Esc leaves it, then the screen.
  const enabled = await page.evaluate(() => document.fullscreenEnabled);
  if (enabled) {
    const button = page.getByTestId("presenter-fullscreen");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(button).toHaveText("Exit full screen");
    expect(
      await page.evaluate(
        () =>
          (document.fullscreenElement as HTMLElement | null)?.dataset.testid,
      ),
    ).toBe("presenter");
    await page.keyboard.press("Escape");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/\/app\/present$/);
    await page.waitForTimeout(700);
  }
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/app\/analytics$/);
});

test("presenter: a figure the server does not return has no tile", async ({
  page,
}) => {
  await setup(page);
  // An index without per-asset totals or transaction windows.
  await page.route("**/api/v1/analytics", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({
          coverage,
          truncated: false,
          agreements: {
            originated: 5,
            active: 2,
            closed: 3,
            repaid: 3,
            defaulted: 0,
            refinanced: 0,
            unclassified: 0,
            partialRepayments: 0,
            assignments: 0,
          },
          assets: [],
          activeCollateralLovelace: "2500000",
          transactions: null,
          openOffers: 1,
          openProtection: 0,
          recent: [],
        }),
      ),
    }),
  );
  await page.goto("/app/present");
  const screen = page.getByTestId("presenter");
  await expect(screen.locator('[data-figure="loans"]')).toHaveText("5");
  await expect(screen.locator("[data-tile]")).toHaveCount(6);
  for (const id of ["lent", "protected", "transactions"])
    await expect(screen.locator(`[data-tile="${id}"]`)).toHaveCount(0);
  await expect(screen.locator('[data-figure="collateral"]')).toHaveText("2.5");
  await expect(screen.locator('[data-tile="outcomes"]')).toContainText(
    "100.00% of repaid or defaulted loans were repaid",
  );
  await expect(screen.locator("[data-ticker]")).toHaveCount(0);
  await accessible(page);
});

test("presenter: works in demo mode and says the data is made up", async ({
  page,
}) => {
  await page.goto("/app/present?demo=1");
  const screen = page.getByTestId("presenter");
  await expect(screen.locator('[data-figure="loans"]')).toBeVisible();
  await expect(page.getByTestId("presenter-source")).toHaveText(
    "Demo mode · made-up showcase data, not chain events",
  );
  expect(await screen.locator("[data-tile]").count()).toBeGreaterThan(3);
});
