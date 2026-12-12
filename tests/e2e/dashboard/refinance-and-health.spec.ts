/**
 * "Extend your loan" and collateral health on an agreement page. The card
 * shows the open offer the refinance flow accepts with the lowest extra
 * cost per extra day: more time, cash out, the collateral change and the
 * extra cost. The health panel values the collateral at a price the user
 * assumes and raises an in-app alert. API and wallet are mocked; ledger
 * time is the mocked tip (now).
 */
import { expect, type Page, test } from "@playwright/test";
import {
  accessible,
  connect,
  freshness,
  loanView,
  offer,
  ok,
} from "../borrow/mock";
import { TestWallet } from "../wallet/harness";
import { DAY, HOUR, id, setup } from "./scene";

/** The fixed test wallet's payment key (the same seed `setup` installs). */
const walletKey = () =>
  Buffer.from(
    new TestWallet("7".repeat(64), "http://127.0.0.1:9/").keyHash,
  ).toString("hex");

async function serveLoan(page: Page, loan: ReturnType<typeof loanView>) {
  await page.route(`**/api/v1/loans/${loan.loanId}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({ loan, transitions: [], successor: null, freshness: freshness() }),
      ),
    }),
  );
}

/* ------------------------------------------------------ extend your loan */

test("extend your loan: the offer with the lowest extra cost per extra day, its time, cash, collateral and cost, opens the flow with it chosen", async ({
  page,
}) => {
  let served: ReturnType<typeof offer>[] = [];
  await setup(page, {
    // The scene's borrowing owes 2,100 on 20 ADA and matures in 24 days.
    offers: (key, now) => {
      const at = (o: Record<string, string | null>) =>
        offer({ expiryMs: String(now + 20 * HOUR), ...o });
      const list = [
        // 30 days: 6 more days for 120, 20 a day.
        at({
          lender: "5".repeat(56),
          principal: "2100",
          interest: "120",
          durationMs: String(30 * DAY),
        }),
        // 45 days: 21 more days for 90, about 4.29 a day. The pick.
        at({
          lender: "6".repeat(56),
          principal: "2500",
          interest: "90",
          collateralLovelace: "15000000",
          durationMs: String(45 * DAY),
        }),
        // The lowest extra cost, but 30 for one more day.
        at({
          lender: "2".repeat(56),
          principal: "2100",
          interest: "30",
          durationMs: String(25 * DAY),
        }),
        // Requires protection: 60 interest + up to 40 of premiums, 6 days.
        at({
          lender: "4".repeat(56),
          principal: "2200",
          interest: "60",
          minProtection: "500",
          maxProtection: "1000",
          maxPremium: "40",
          durationMs: String(30 * DAY),
        }),
        // Compatible, but it would mature earlier than now: no more time.
        at({
          lender: "c".repeat(56),
          principal: "2100",
          interest: "5",
          durationMs: String(20 * DAY),
        }),
        // Refused by the flow, however cheap.
        at({ lender: "7".repeat(56), principal: "2000", interest: "10" }),
        at({ lender: key, principal: "3000", interest: "5" }),
        at({
          lender: "8".repeat(56),
          principal: "2600",
          interest: "1",
          allowedBorrower: "9".repeat(56),
        }),
        at({
          lender: "3".repeat(56),
          principal: "2400",
          interest: "2",
          expiryMs: String(now + 60_000),
        }),
      ];
      if (!served.length) served = list;
      return list;
    },
  });
  const loanId = id("7710");
  await page.goto(`/app/loans/${loanId}`);
  await connect(page);
  await expect(page.getByTestId("loan-page")).toBeVisible();
  // The maturity reminder keeps its place in the header.
  await expect(
    page.getByRole("button", { name: "Add to calendar" }),
  ).toBeVisible();

  const best = served[1];
  if (!best) throw new Error("No offers were served.");
  const card = page.getByRole("region", { name: "Extend your loan" });
  await expect(card).toHaveAttribute("data-offer", best.ref);
  await expect(card).toContainText(
    "Of 4 compatible offers that move your maturity later, the lowest extra cost per extra day. Before network fees.",
  );
  // The benefits, and the cost stated plainly.
  await expect(card.getByTestId("extend-summary")).toHaveText(
    "21 days more time for 90 tUSDM (4.29 tUSDM per extra day): the new interest. Your current interest is fixed and is paid to your lender in full either way, so extending costs more in total than keeping this loan.",
  );
  await expect(card.getByTestId("extend-maturity")).toHaveText(
    /^\d{4}-\d{2}-\d{2} → about \d{4}-\d{2}-\d{2}$/,
  );
  await expect(card.getByTestId("extend-cash")).toHaveText("400 tUSDM");
  await expect(card.getByTestId("extend-collateral")).toHaveText(
    "5.000000 ADA released to you",
  );
  await expect(card.getByTestId("extend-keep-total")).toHaveText("2,100 tUSDM");
  await expect(card.getByTestId("extend-new-total")).toHaveText("2,190 tUSDM");
  await expect(card.getByTestId("extend-extra-cost")).toHaveText("90 tUSDM");
  await expect(card).toContainText(
    "Net total: the new debt of 2,590 tUSDM, less the 400 tUSDM paid to you now. Network fees are extra.",
  );
  await expect(page.getByText(/Refinance and save/)).toHaveCount(0);

  await accessible(page);

  // "Review refinance" opens the existing flow with that offer chosen.
  await card.getByRole("link", { name: "Review refinance" }).click();
  await page.waitForURL(
    (u) =>
      u.pathname === `/app/loans/${loanId}/refinance` &&
      u.searchParams.get("offer") === best.ref,
  );
  await expect(
    page.locator(`[data-refi-offer="${best.ref}"] input[type="radio"]`),
  ).toBeChecked();
  await expect(page.getByTestId("new-debt")).toHaveText("2,590 tUSDM");
  await expect(page.getByTestId("refi-cash")).toContainText(
    "You receive 400 tUSDM after the old lender is paid 2,100 tUSDM.",
  );
});

test("extend your loan: no card without an offer that gives more time, nor for other parties", async ({
  page,
}) => {
  await setup(page, {
    offers: (key, now) => {
      const at = (o: Record<string, string | null>) =>
        offer({ expiryMs: String(now + 20 * HOUR), ...o });
      return [
        at({ principal: "2099", durationMs: String(60 * DAY) }),
        at({ lender: key, principal: "3000", durationMs: String(60 * DAY) }),
        at({
          lane: "programmable",
          principal: "3000",
          durationMs: String(60 * DAY),
        }),
        // Compatible, but shorter than the time left.
        at({ principal: "2100", durationMs: String(7 * DAY) }),
      ];
    },
  });
  const offersRead = page.waitForResponse((r) =>
    r.url().includes("/api/v1/offers?"),
  );
  await page.goto(`/app/loans/${id("7710")}`);
  await connect(page);
  await offersRead;
  await expect(page.getByTestId("collateral-health")).toBeVisible();
  await expect(page.getByTestId("extend-loan")).toHaveCount(0);

  // The wallet lends on this one: no card, health still shown.
  await page.goto(`/app/loans/${id("3482")}`);
  await expect(page.getByTestId("collateral-health")).toBeVisible();
  await expect(page.getByTestId("extend-loan")).toHaveCount(0);
});

/* ------------------------------------------------------ collateral health */

test("collateral health: break-even, coverage at an assumed price, and an alert in notifications", async ({
  page,
}) => {
  await setup(page);
  const now = Date.now();
  // 1,050 tUSDM owed on 150 ADA, with 300 tUSDM of protector reserves.
  const loan = loanView({
    id: id("4ea1"),
    borrower: walletKey(),
    debt: 1050n,
    collateral: 150_000_000n,
    protectors: [{ key: "4".repeat(56), reserve: 300n, premium: 15n }],
    startedAtMs: BigInt(now - 2 * DAY),
    maturityMs: BigInt(now + 20 * DAY),
  });
  await serveLoan(page, loan);
  await page.goto(`/app/loans/${loan.loanId}`);
  await connect(page);

  const panel = page.getByRole("region", { name: "Collateral health" });
  await expect(panel).toContainText(
    "At an ADA price you assume. The protocol reads no price feed.",
  );
  // Starts at the Risk Lab's default assumption: 1 ÷ 0.1 = 10 tUSDM per ADA.
  const reference = panel.getByLabel("Reference ADA price (tUSDM per ADA)");
  await expect(reference).toHaveValue("10");
  await expect(reference).toHaveAccessibleDescription(
    /Your assumption, not a feed\. It starts at the Risk Lab's default/,
  );
  await expect(panel.getByTestId("break-even-borrower")).toHaveText("7 tUSDM");
  await expect(panel.getByTestId("break-even-lender")).toHaveText("5 tUSDM");
  await expect(panel.getByTestId("coverage-borrower")).toHaveText("142.8%");
  await expect(panel.getByTestId("coverage-lender")).toHaveText("171.4%");
  // States carry an icon and a label, not color alone.
  await expect(panel.getByTestId("health-state")).toHaveText("Healthy");
  await expect(panel.getByTestId("health-state")).toHaveAttribute(
    "data-state",
    "healthy",
  );
  await expect(panel.getByTestId("health-alert")).toHaveCount(0);

  // A lower assumption: thin, but no alert yet.
  await reference.fill("8");
  await expect(panel.getByTestId("coverage-borrower")).toHaveText("114.2%");
  await expect(panel.getByTestId("health-state")).toHaveText("Thin cushion");
  await expect(panel.getByTestId("state-lender")).toHaveText("Healthy");
  await expect(panel.getByTestId("health-alert")).toHaveCount(0);

  // An alert price at or above the assumption raises the alert.
  await panel.getByLabel("Alert me at or below (tUSDM per ADA)").fill("8.5");
  await panel.getByRole("button", { name: "Save alert" }).click();
  await expect(panel.getByRole("status")).toHaveText(
    "Alert saved: at or below 8.5 tUSDM per ADA.",
  );
  const alert = panel.getByRole("alert");
  await expect(alert).toHaveText(
    "At your assumed price of 8 tUSDM per ADA (an assumption, not a price feed), this agreement is at or below your alert price of 8.5 tUSDM per ADA. It is in your notifications.",
  );

  // Below break-even: both reasons, and the panel says so.
  await reference.fill("6.5");
  await expect(panel.getByTestId("health-state")).toHaveText(
    "Below break-even",
  );
  await expect(panel.getByTestId("coverage-borrower")).toHaveText("92.8%");
  await expect(alert).toContainText(
    "below the break-even of 7 tUSDM per ADA, where the collateral stops covering the remaining debt and at or below your alert price of 8.5 tUSDM per ADA.",
  );
  await expect(panel.getByTestId("state-lender")).toHaveText("Thin cushion");

  // What default means without an oracle.
  await panel.getByText("What happens if the price falls").click();
  await expect(panel).toContainText(
    "Nothing automatic: there is no price oracle and no liquidation",
  );
  await accessible(page);

  // One alert per agreement and role, kept in this browser.
  const alertId = `alert:${loan.loanId}:borrower:threshold+break-even:6.5:8.5`;
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(
          localStorage.getItem("shield.activity.alerts.v1") ?? "[]",
        ).map((n: { id: string }) => n.id),
      ),
    )
    .toEqual([alertId]);

  // It appears in the notifications inbox as an alert.
  await page.goto("/app/notifications");
  const row = page.locator('[data-kind="alert"]');
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute("data-notification", alertId);
  await expect(row).toContainText("Collateral Health Alert");
  await expect(row).toContainText("(an assumption, not a price feed)");

  // The alert price is remembered for this agreement; it can be removed.
  await page.goto(`/app/loans/${loan.loanId}`);
  const again = page.getByRole("region", { name: "Collateral health" });
  await expect(
    again.getByLabel("Alert me at or below (tUSDM per ADA)"),
  ).toHaveValue("8.5");
  await expect(again.getByRole("status")).toHaveText(
    "Saved in this browser: at or below 8.5 tUSDM per ADA.",
  );
  await expect(again.getByTestId("health-alert")).toHaveCount(0);
  await again.getByRole("button", { name: "Remove" }).click();
  await expect(again.getByRole("status")).toHaveText("Alert removed.");
  expect(
    await page.evaluate(() =>
      localStorage.getItem("shield.health.alert-prices.v1"),
    ),
  ).toBe("{}");

  // A malformed price is explained at the field.
  const field = again.getByLabel("Reference ADA price (tUSDM per ADA)");
  await field.fill("ten");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(
    "Enter a price such as 10 or 0.85.",
  );
  await expect(again.getByTestId("health-state")).toHaveCount(0);
});

test("collateral health: no collateral value covers the debt at the default price", async ({
  page,
}) => {
  await setup(page);
  // The scene's borrowing: 2,100 tUSDM owed on 20 ADA.
  await page.goto(`/app/loans/${id("7710")}`);
  await connect(page);
  const panel = page.getByRole("region", { name: "Collateral health" });
  await expect(panel.getByTestId("break-even-borrower")).toHaveText(
    "105 tUSDM",
  );
  await expect(panel.getByTestId("coverage-borrower")).toHaveText("9.5%");
  await expect(panel.getByTestId("health-state")).toHaveText(
    "Below break-even",
  );
  // The default assumption alone informs; it does not notify.
  const note = panel.getByTestId("health-alert");
  await expect(note).toHaveAttribute("role", "status");
  await expect(note).toHaveAttribute("data-notified", "false");
  await expect(note).toContainText(
    "Enter your own price or save an alert price to get it in your notifications.",
  );
  expect(
    await page.evaluate(() =>
      localStorage.getItem("shield.activity.alerts.v1"),
    ),
  ).toBeNull();
});
