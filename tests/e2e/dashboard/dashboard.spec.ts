/**
 * Dashboard (/app): the connected wallet's agreements, history and protocol
 * status in the reference design's layout. The API and wallet are mocked
 * with the shared borrowing fixtures; figures are the mocked chain's.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { accessible, connect, mockApi, offer, ok, UNIT } from "../borrow/mock";
import {
  coverage,
  DAY,
  HOUR,
  id,
  marketOffers,
  setup,
  slot,
  txOf,
  xrayScene,
} from "./scene";

const shots = fileURLToPath(
  new URL("../../../design/screenshots/", import.meta.url),
);

test("the dashboard shows the connected wallet's agreements and history", async ({
  page,
}, info) => {
  await setup(page);
  await page.goto("/app");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /^Good (morning|afternoon|evening)$/,
  );
  // Totals over the wallet's native-lane agreements (tUSDM).
  await expect(
    page
      .getByRole("heading", { name: "Total Portfolio Value" })
      .locator("..")
      .locator(".."),
  ).toContainText("9,200");
  const main = page.locator("main");
  await expect(main.getByRole("link", { name: /^Lending/ })).toContainText(
    "4,603",
  );
  await expect(main.getByRole("link", { name: /^Borrowing/ })).toContainText(
    "2,100",
  );
  await expect(main.getByRole("link", { name: /^Protection/ })).toContainText(
    "250",
  );
  await expect(
    page
      .getByRole("heading", { name: "Net Earnings" })
      .locator("..")
      .locator(".."),
  ).toContainText("418");
  // Three active positions, each linking to its agreement.
  const positions = page.getByRole("region", { name: "Active Positions" });
  await expect(
    positions.getByRole("link", { name: /Lend|Borrow|Protect/ }),
  ).toHaveCount(3);
  // History-derived passport and activity.
  const passport = page.getByRole("region", { name: "Credit Passport" });
  await expect(passport).toContainText("A+");
  await expect(passport).toContainText("Successful Repayments8");
  const recent = page.getByRole("region", { name: "Recent Activity" });
  await expect(recent.getByRole("listitem")).toHaveCount(3);
  await expect(recent).toContainText("Protection Provided");
  await expect(page.getByTestId("protocol-state")).toHaveText("Operational");
  await expect(
    page.getByRole("img", { name: /Principal in your agreements over 7D/ }),
  ).toBeVisible();
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}dashboard-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}dashboard-desktop-viewport.png` });
});

test("without a wallet the dashboard is read-only and shows no personal figures", async ({
  page,
}, info) => {
  await mockApi(page, {
    extra: (_m, path) =>
      path === "/api/v1/analytics"
        ? {
            body: ok({
              coverage,
              truncated: false,
              agreements: {
                originated: 0,
                active: 0,
                closed: 0,
                repaid: 0,
                defaulted: 0,
                refinanced: 0,
                unclassified: 0,
                partialRepayments: 0,
                assignments: 0,
              },
              assets: [],
              activeCollateralLovelace: "0",
              openOffers: 0,
              openProtection: 0,
              recent: [],
            }),
          }
        : null,
  });
  await page.goto("/app");
  await expect(page.getByText("Read-only view.")).toBeVisible();
  await expect(
    page.getByText("Connect a wallet to see your active positions."),
  ).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/\d tUSDM|\d+\.\d+%/);
  await accessible(page);
  await page.screenshot({
    path: `${shots}dashboard-read-only-${info.project.name}.png`,
    fullPage: true,
  });
});

test("the portfolio shows the wallet's positions, allocation and metrics", async ({
  page,
}, info) => {
  await setup(page);
  await page.goto("/app/portfolio");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Portfolio");
  const main = page.locator("main");
  await expect(
    main.getByRole("heading", { name: "Lending" }).locator("..").locator(".."),
  ).toContainText("4,603");
  // Every agreement once, in one table, with role tabs.
  await expect(page.getByRole("tab", { name: "All (4)" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator("[data-loan]")).toHaveCount(4);
  await page.getByRole("tab", { name: "Lending (2)" }).click();
  await expect(page.locator("[data-loan]")).toHaveCount(2);
  await page.getByRole("tab", { name: "All (4)" }).click();
  // Allocation over lending, borrowing, protection and the wallet's tUSDM.
  await expect(
    page.getByRole("img", { name: /^Allocation of 11,953 tUSDM/ }),
  ).toBeVisible();
  const metrics = page.getByRole("region", { name: "Portfolio Metrics" });
  await expect(metrics).toContainText("Total Positions4");
  await expect(metrics).toContainText("Repayment Rate100.0%");
  const recent = page.getByRole("region", { name: "Recent Activity" });
  await expect(recent.getByRole("listitem")).toHaveCount(4);
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}portfolio-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}portfolio-desktop-viewport.png` });
});

test("activity lists the wallet's confirmed transactions with details", async ({
  page,
}, info) => {
  await setup(page);
  await page.goto("/app/activity");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Activity");
  const rows = page.locator("[data-notification]");
  // Seven confirmed steps and the 24-hour maturity reminder of #L-51A9.
  await expect(rows).toHaveCount(8);
  await expect(rows.first()).toContainText("Maturity Reminder");
  const partial = page.locator(
    `[data-notification="tx:${txOf("f", id("3482"))}:agreement-updated"]`,
  );
  await expect(partial).toContainText("Partial Repayment");
  // Details of the selected step, with its amount where the index states it.
  await page
    .locator(
      `[data-notification="tx:${txOf("c", id("7710"))}:agreement-created"]`,
    )
    .getByRole("button", { name: "Loan Received" })
    .click();
  const details = page.getByRole("region", { name: "Transaction Details" });
  await expect(details).toContainText("+2,000 tUSDM");
  await expect(details).toContainText("Your Wallet");
  // Type filters.
  await page.getByRole("tab", { name: "Repayment" }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole("tab", { name: "Transfer" }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("tab", { name: "All Activity" }).click();
  await expect(rows).toHaveCount(8);
  await page
    .locator(
      `[data-notification="tx:${txOf("c", id("51a9"))}:agreement-created"]`,
    )
    .getByRole("button", { name: "Lending Position Opened" })
    .click();
  await expect(details).toContainText("−1,700 tUSDM");
  await page.getByRole("tab", { name: "All Activity" }).click();
  await page
    .locator("[data-notification]")
    .nth(1)
    .getByRole("button")
    .first()
    .click();
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}activity-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}activity-desktop-viewport.png` });
});

test("notifications: an inbox with read state, type filters and preferences", async ({
  page,
}, info) => {
  await setup(page);
  await page.goto("/app/notifications");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Notifications",
  );
  const rows = page.locator("[data-notification]");
  await expect(rows).toHaveCount(8);
  await expect(
    page.getByRole("region", { name: "All Notifications" }),
  ).toContainText("8");
  await expect(
    page.locator(
      `[data-notification="tx:${txOf("c", id("7710"))}:agreement-created"]`,
    ),
  ).toContainText(`You received loan #B-7710 for 2,000 tUSDM.`);
  // Type tabs, and filters kept in this browser.
  await page.getByRole("tab", { name: "Repayments" }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole("tab", { name: "All", exact: true }).click();
  await page.getByTestId("filter-reminders").click();
  await expect(rows).toHaveCount(7);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("shield.notifications.hidden.v1"),
    ),
  ).toBe('["reminders"]');
  await page.getByTestId("filter-reminders").click();
  await expect(rows).toHaveCount(8);
  // Email and push are not offered, so they cannot be switched on.
  await expect(
    page.getByRole("switch", { name: "Email notifications" }),
  ).toBeDisabled();
  // Read marks from each row's menu; three stay unread.
  for (const i of [7, 6, 5, 4, 3]) {
    const row = rows.nth(i);
    await row.getByRole("button", { name: /^More actions/ }).click();
    await row.getByRole("button", { name: "Mark as read" }).click();
    await expect(row).toHaveAttribute("data-read", "true");
  }
  await expect(page.getByRole("region", { name: "Unread" })).toContainText("3");
  await page
    .getByTestId("notification-list")
    .evaluate((el) => el.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}notifications-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({
      path: `${shots}notifications-desktop-viewport.png`,
    });
});

test("lend: open offers to price against, and the offer form", async ({
  page,
}, info) => {
  await setup(page, {
    offers: marketOffers,
  });
  await page.goto("/app/market/new");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lend");
  const offers = page.locator("[data-offer]");
  await expect(offers).toHaveCount(5);
  // Highest rate first: 2,000 at 12.50%.
  await expect(offers.first()).toContainText("12.50%");
  await expect(offers.nth(3)).toContainText("Yours");
  // Filters over the market's offers.
  await page.getByRole("combobox", { name: "Type" }).selectOption("private");
  await expect(offers).toHaveCount(1);
  await page.getByRole("combobox", { name: "Type" }).selectOption("all");
  // An offer's terms copied into the form.
  await offers
    .nth(1)
    .getByRole("button", { name: /^Use terms/ })
    .click();
  const form = page.getByRole("form", { name: "Offer terms" });
  await expect(form.getByLabel(/^Principal/)).toHaveValue("1500");
  await expect(form.getByLabel(/^Term/)).toHaveValue("60");
  await expect(page.getByTestId("offer-summary")).toContainText(
    "You lend 1,500 tUSDM for 60 days at 11.00%",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}lend-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}lend-desktop-viewport.png` });
});

test("borrow: the wallet's loans, offers to accept and the maturity deadline", async ({
  page,
}, info) => {
  await setup(page, {
    offers: marketOffers,
  });
  await page.goto("/app/market");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Borrow");
  const offers = page.locator("[data-offer]");
  await expect(offers).toHaveCount(5);
  await expect(page.getByText("Your offer")).toHaveCount(1);
  const active = page.getByRole("region", { name: "Active Borrowings" });
  await expect(active.getByRole("link")).not.toHaveCount(0);
  await expect(
    page.getByRole("img", { name: /of the term of #B-/ }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "My Borrows" }).click();
  await expect(page.locator("#borrow-view li")).not.toHaveCount(0);
  await page.getByRole("tab", { name: "New Borrow" }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}borrow-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}borrow-desktop-viewport.png` });
  // An offer's full terms, with the way to accept it.
  await offers
    .first()
    .getByRole("link", { name: /^View terms/ })
    .click();
  await expect(page.getByTestId("offer-detail")).toBeVisible();
  await expect(page.getByTestId("borrow-link")).toBeVisible();
  await accessible(page);
});

test("protection: the loans the wallet covers, options to protect and settlements", async ({
  page,
}, info) => {
  const offers = (key: string, now: number) => {
    const at = (o: Record<string, string | null>) =>
      offer({ expiryMs: String(now + 20 * HOUR), ...o });
    return [
      at({
        lender: "5".repeat(56),
        principal: "2000",
        interest: "250",
        durationMs: String(30 * DAY),
        minProtection: "500",
        maxProtection: "1000",
        maxPremium: "30",
      }),
      at({
        lender: "6".repeat(56),
        principal: "1500",
        interest: "165",
        durationMs: String(60 * DAY),
        minProtection: "300",
        maxProtection: "800",
        maxPremium: "12",
      }),
      at({
        lender: "7".repeat(56),
        principal: "1000",
        interest: "105",
        durationMs: String(30 * DAY),
        maxProtection: "0",
      }),
      at({
        lender: key,
        principal: "3000",
        interest: "294",
        durationMs: String(90 * DAY),
        minProtection: "1000",
        maxProtection: "2000",
        maxPremium: "50",
      }),
      at({
        lender: "8".repeat(56),
        principal: "750",
        interest: "71",
        durationMs: String(30 * DAY),
        maxProtection: "400",
        maxPremium: "16",
      }),
    ];
  };
  await setup(page, {
    offers,
    settled: (now) => [
      {
        loanId: id("8421"),
        outcome: "repaid",
        principal: 2000,
        interest: 120,
        opened: now - 40 * DAY,
        closed: now - 2 * DAY,
      },
      {
        loanId: id("8312"),
        outcome: "defaulted",
        principal: 1200,
        interest: 90,
        opened: now - 50 * DAY,
        closed: now - 8 * DAY,
      },
    ],
    commitments: (key, now) => [
      {
        ref: `${"c".repeat(64)}#0`,
        lane: "native",
        offerRef: `${"a".repeat(64)}#0`,
        termsHash: "2".repeat(64),
        protector: key,
        reserve: "400",
        premium: "16",
        expiryMs: String(now + 30 * HOUR),
        depositLovelace: "3000000",
        createdSlot: "100000000",
        status: "open",
      },
    ],
  });
  await page.goto("/app/protection");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Protection",
  );
  // Reserve committed: 250 in loan 9051 plus a 400 commitment.
  await expect(page.getByText("In 1 loan and 1 open commitment")).toBeVisible();
  await expect(page.locator("[data-protected-loan]")).toHaveCount(1);
  await expect(page.locator("[data-own-commitment]")).toHaveCount(1);
  // Coverage options: others' offers that accept protection, best premium first.
  const options = page.locator("[data-option]");
  await expect(options).toHaveCount(3);
  await expect(options.first()).toContainText("4.0%");
  // The default on record shows in the health checks and settlements.
  await expect(page.locator('[data-check="attention"]')).toHaveCount(1);
  await expect(
    page.getByRole("region", { name: "Recent Settlements" }).locator("li"),
  ).toHaveCount(2);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}protection-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}protection-desktop-viewport.png` });
  // The marketplace tab, then selecting an option opens the commit form.
  await page.getByRole("tab", { name: "Coverage Marketplace" }).click();
  await expect(page.getByTestId("protection-offers").locator("li")).toHaveCount(
    4,
  );
  await options.first().getByRole("link").click();
  await expect(page.getByTestId("commit-form")).toBeVisible();
  await expect(
    page.getByTestId("commit-form").getByLabel(/^Reserve/),
  ).toHaveValue("1000");
  await accessible(page);
});

test("secondary market: listings to buy, the selected position and your own", async ({
  page,
}, info) => {
  const listing = (
    _key: string,
    now: number,
    o: Record<string, unknown>,
  ): { seller: string } & Record<string, unknown> => ({
    listingId: "1".repeat(64),
    loanId: id("3482"),
    stateVersion: "1",
    currentRef: `${"d".repeat(64)}#0`,
    role: "lender",
    index: null,
    seller: "5".repeat(56),
    sellerAddress: "addr_test1other",
    asset: UNIT,
    price: "1520",
    expiresAtMs: String(now + 30 * HOUR),
    createdAt: new Date(now - HOUR).toISOString(),
    status: "listed",
    validity: "valid",
    verified: true,
    holdsFunds: false,
    ...o,
  });
  await setup(page, {
    listings: (key, now) => [
      listing(key, now, {
        loanId: id("2930"),
        price: "1200",
        createdAt: new Date(now - 9 * DAY).toISOString(),
      }),
      listing(key, now, {
        listingId: "2".repeat(64),
        loanId: id("9051"),
        role: "protector",
        index: 1,
        seller: "4".repeat(56),
        price: "190",
      }),
      listing(key, now, {
        listingId: "3".repeat(64),
        loanId: id("7710"),
        seller: "6".repeat(56),
        price: "1980",
        createdAt: new Date(now - 5 * HOUR).toISOString(),
        expiresAtMs: String(now + 5 * HOUR),
      }),
      listing(key, now, {
        listingId: "4".repeat(64),
        loanId: id("3482"),
        seller: key,
        price: "2700",
        createdAt: new Date(now - 6 * DAY).toISOString(),
      }),
      // Sold: its agreement moved on when the buyer took it.
      listing(key, now, {
        listingId: "5".repeat(64),
        loanId: id("51a9"),
        stateVersion: "0",
        seller: "7".repeat(56),
        price: "1650",
        validity: "stale",
        createdAt: new Date(now - 3 * DAY).toISOString(),
      }),
    ],
    recent: (now) => [
      {
        txHash: "9".repeat(64),
        action: "agreement-updated",
        detail: "AssignLenderTag",
        loanId: id("51a9"),
        newVersion: "1",
        blockHeight: 5_510_000,
        slot: String(slot(now - 2 * HOUR)),
      },
    ],
  });
  await page.goto("/app/positions");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Secondary Market",
  );
  const rows = page.locator("[data-listing]");
  await expect(rows).toHaveCount(4);
  await page.getByRole("combobox", { name: "Sort" }).selectOption("low");
  // Lowest price first; the first listing is selected.
  await expect(rows.first()).toContainText("#P-9051");
  await expect(
    page.getByRole("region", { name: "Position Overview" }),
  ).toContainText("Protector slot 1");
  await page.getByRole("tab", { name: /^Loan Positions/ }).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole("tab", { name: /^Debt/ }).click();
  await expect(rows).toHaveCount(0);
  await page.getByRole("tab", { name: /^All Markets/ }).click();
  // The sale on chain, priced by the listing it filled.
  const trades = page.locator("[data-trade]");
  await expect(trades).toHaveCount(1);
  await expect(trades).toContainText("1,650");
  await page.getByRole("combobox", { name: "Sort" }).selectOption("yield");
  await page.getByRole("button", { name: /^#L-7710/ }).click();
  await expect(
    page.getByRole("region", { name: "Trade Position" }).getByRole("link", {
      name: "Buy Position",
    }),
  ).toHaveAttribute("href", `/app/positions/${"3".repeat(64)}`);
  // The wallet's own listing, and the positions it can list.
  await expect(page.locator("[data-my-listing]")).toHaveCount(1);
  await expect(page.locator("[data-listable]")).toHaveCount(3);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}secondary-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}secondary-desktop-viewport.png` });
});

test("risk lab: the wallet's exposure, stress tests, drivers and correlation", async ({
  page,
}, info) => {
  await setup(page);
  await page.goto("/app/risk");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Risk Lab");
  await expect(page.getByTestId("scenario-badge")).toBeVisible();
  await expect(page.locator("[data-exposure]")).toHaveCount(5);
  const rows = page.locator("[data-scenario]");
  await expect(rows).toHaveCount(4);
  // A custom stress test adds its own row.
  await page.getByLabel("ADA price change (%)").fill("-80");
  await page.getByRole("button", { name: "Run New Test" }).click();
  await expect(rows).toHaveCount(5);
  await expect(page.locator("[data-driver]")).toHaveCount(5);
  await expect(page.locator('[data-corr="ADA-Collateral"]')).toHaveText("1.00");
  // The figures follow the lab's price assumptions.
  const health = page
    .getByRole("region", { name: "Stress Test" })
    .locator('[data-scenario="-10"] td')
    .nth(1);
  const before = await health.textContent();
  await page.locator('[data-input="adaPrice"]').fill("2");
  await expect(health).not.toHaveText(before ?? "");
  await page.locator('[data-input="adaPrice"]').fill("1");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}risk-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}risk-desktop-viewport.png` });
});

test("3d explorer: the wallet's agreements in 3D, views, selection and layers", async ({
  page,
}, info) => {
  await setup(page, {
    assets: [
      {
        unit: UNIT,
        originated: 41,
        active: 12,
        originatedPrincipal: "58400",
        outstandingDebt: "31250",
        activeReserves: "9800",
        reserveCoverageBps: "3136",
      },
    ],
  });
  await page.goto("/app/explorer");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "3D Explorer",
  );
  const stage = page.getByTestId("explorer-3d");
  await expect(stage).toHaveAttribute("data-view", "portfolio");
  await expect(stage).not.toHaveAttribute("data-blocks", "0");
  await expect(page.locator("[data-distribution]").first()).toBeVisible();
  // Each block is a button: it selects by keyboard too.
  const cubes = page.locator("[data-cube]");
  await expect(cubes.first()).toHaveAttribute("aria-pressed", "true");
  if ((await cubes.count()) > 1) {
    await cubes.nth(1).focus();
    await page.keyboard.press("Enter");
    await expect(cubes.nth(1)).toHaveAttribute("aria-pressed", "true");
    const name = await cubes.nth(1).locator("span").first().textContent();
    await expect(page.getByTestId("selected-block")).toHaveText(name ?? "");
  }
  const layer = page.getByRole("switch", { name: "Liquidity Depth" });
  await expect(layer).toHaveAttribute("aria-checked", "false");
  await layer.click();
  await expect(layer).toHaveAttribute("aria-checked", "true");
  await page.getByRole("tab", { name: "Risk Surface" }).click();
  await expect(stage).toHaveAttribute("data-view", "risk");
  await page.getByRole("tab", { name: "3D Portfolio View" }).click();
  await layer.click();
  // The search keeps working below the view.
  await expect(
    page.getByRole("form", { name: "Search the protocol" }),
  ).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await page.screenshot({
    path: `${shots}explorer-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}explorer-desktop-viewport.png` });
});

test("transaction x-ray: a real transaction's flow, details, checks and score", async ({
  page,
}, info) => {
  // An agreement opened on Preprod, its repayment, an offer and a commitment.
  const { borrow, repay, options } = xrayScene();
  await setup(page, options);
  await page.goto(`/app/xray?tx=${borrow.txHash}`);
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Transaction X-Ray",
  );
  // The protocol's last 30 days against the 30 before.
  const stat = (name: string) =>
    page.getByRole("heading", { name }).locator("..").locator("..");
  await expect(stat("Total Transactions (30D)")).toContainText("128");
  await expect(stat("Total Transactions (30D)")).toContainText("+23.0%");
  await expect(stat("Total Transactions (30D)")).toContainText(
    "vs. last 30 days",
  );
  await expect(stat("Flagged Transactions")).toContainText("−33.3%");
  await expect(stat("Verified")).toContainText("126");

  // The opened agreement, read from its own confirmed body.
  const result = page.getByTestId("xray-result");
  await expect(result).toContainText("Transaction Analyzed");
  await expect(result.locator("[data-field=Type]")).toContainText("Borrow");
  await expect(result.locator("[data-field=Amount]")).toContainText(
    "65,000.00 tUSDM",
  );
  await expect(result.locator("[data-field=Status]")).toContainText("Success");
  const details = page.getByTestId("xray-details");
  await expect(details).toContainText("5,517,109");
  await expect(details).toContainText("0.67 ADA");
  await expect(details).toContainText("2.32 KB");
  await expect(details.locator("dd").nth(4)).toHaveText("3");
  await expect(details.locator("dd").nth(5)).toHaveText("6");
  await expect(details.locator("dd").nth(6)).toHaveText("1");
  // The borrower signed; the agreement went to the deployment's vault.
  const flow = page.locator("#xray-flow");
  await expect(flow).toContainText("(Borrower)");
  await expect(flow).toContainText("(Protocol vault)");
  await expect(
    flow.getByRole("link", { name: /\(Borrower\)\s*: credit passport$/ }),
  ).toHaveAttribute("href", /^\/app\/credit\/addr_test1qpg2pn/);
  // Every check passes: the base score of opening an agreement.
  await expect(page.getByTestId("xray-risk")).toHaveAttribute(
    "data-score",
    "18",
  );
  await expect(page.getByTestId("xray-risk")).toContainText("18 /100");
  await expect(page.getByTestId("xray-risk")).toContainText("Low Risk");
  const signals = page.getByTestId("xray-signals");
  await expect(signals).toContainText("No wash trading detected");
  await expect(signals).toContainText("No flash-loan pattern detected");
  await expect(signals).toContainText("Amount within historical range (+7.4%)");
  await expect(signals.locator("[data-signal=bad]")).toHaveCount(0);

  // The learned check is a separate, labelled item; the score stays 18.
  const learned = page.getByTestId("xray-learned");
  await expect(learned).toHaveAttribute("data-status", "scored");
  await expect(learned.getByRole("heading", { level: 2 })).toHaveText(
    "Learned anomaly check (experimental)",
  );
  await expect(learned.locator("[data-verdict]")).toHaveText("Typical");
  await expect(learned).toContainText("41st percentile");
  await expect(learned).toContainText(
    "Scores higher than 41% of the 64 indexed transactions it was trained on (anomaly score 0.43).",
  );
  await expect(learned.locator("[data-feature=events]")).toHaveText(
    "3 protocol events in one transaction, against a median of 1.",
  );
  await expect(learned).toContainText("Preprod has limited history");
  await expect(learned).toContainText(
    "the rule-based Risk Score and its reasons remain the primary explanation",
  );
  await expect(page.getByTestId("xray-risk")).toHaveAttribute(
    "data-score",
    "18",
  );

  // Related: the same agreement's repayment first, then the latest others.
  const rows = page.locator("[data-related]");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toHaveAttribute("data-related", repay.txHash);
  await expect(rows.first()).toContainText("Repay");
  await expect(rows.first()).toContainText("65,000.00");
  await expect(rows.nth(1)).toContainText("Lend");
  await expect(rows.nth(1)).toContainText("65,000.00");
  await expect(rows.nth(1)).toContainText("8 / 100");
  await expect(rows.nth(2)).toContainText("Protect");

  // Analyzing another transaction from the form.
  const form = page.getByRole("form", { name: "Analyze a transaction" });
  await form
    .getByRole("button", { name: "Clear the transaction hash" })
    .click();
  await form.getByLabel("Transaction hash", { exact: true }).fill("not a hash");
  await form.getByRole("button", { name: "Analyze" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Enter a 64-character transaction hash.",
  );
  await form.getByLabel("Transaction hash", { exact: true }).fill(repay.txHash);
  await form.getByRole("button", { name: "Analyze" }).click();
  await expect(result).toHaveAttribute("data-tx", repay.txHash);
  await expect(result.locator("[data-field=Type]")).toContainText("Repay");
  await expect(flow).toContainText("(Lender)");
  // Too little indexed history: the learned check says so plainly.
  await expect(learned).toHaveAttribute("data-status", "insufficient-data");
  await expect(learned).toContainText(
    "Not enough data yet: the model needs at least 50 indexed protocol transactions and the index holds 12.",
  );
  await expect(learned.locator("[data-verdict]")).toHaveCount(0);
  await page.goBack();
  await expect(result.locator("[data-field=Type]")).toContainText("Borrow");
  await expect(rows).toHaveCount(3);

  await accessible(page);
  await page.screenshot({
    path: `${shots}xray-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}xray-desktop-viewport.png` });
});

test("security inspector: the exported report in the designed overview", async ({
  page,
}, info) => {
  const report = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          "../../../client/public/security-manifest.json",
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  );
  // 90 days of indexed protocol transactions, two of them flagged.
  const daily = Array.from({ length: 90 }, (_, i) => ({
    total: Math.round(6 + 2.5 * Math.sin(i / 5) + 1.5 * Math.sin(i / 11)),
    flagged: i === 70 || i === 80 ? 1 : 0,
    highRisk: 0,
  }));
  await setup(page, {
    transactions: {
      days: 30,
      current: { total: 214, flagged: 2, highRisk: 0, verified: 212 },
      previous: { total: 190, flagged: 0, highRisk: 0, verified: 190 },
      endSlot: slot(Date.now()),
      daily,
    },
  });
  await page.goto("/app/security");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Security Inspector",
  );
  const stat = (name: string) =>
    page
      .getByRole("heading", { name, exact: true })
      .locator("..")
      .locator("..");
  const s = report.summary;
  await expect(stat("Protocol Security Score")).toContainText("100 / 100");
  await expect(stat("Protocol Security Score")).toContainText(
    `${s.pass} / ${s.total}`,
  );
  await expect(stat("Open Vulnerabilities")).toContainText("No Issues");
  await expect(stat("Ledger Rejections")).toContainText(
    `${s.contractCriticalWithLedgerRejection} / ${s.contractCriticalRejectionTests}`,
  );
  await expect(page.getByTestId("security-score")).toHaveAttribute(
    "data-score",
    "100",
  );
  await expect(page.locator("[data-area]")).toHaveCount(5);
  await expect(page.getByTestId("severities")).toContainText("Critical");
  await expect(page.getByTestId("access")).toContainText("Immutable");
  // Threat monitoring follows the range; the 30 days hold one flagged day.
  const chart = page.getByTestId("threat-chart");
  await expect(chart).toHaveAttribute("data-days", "30");
  await expect(chart).toHaveAttribute("data-alerts", "2");
  await page.getByRole("button", { name: "90D" }).click();
  await expect(chart).toHaveAttribute("data-days", "90");
  await page.getByRole("button", { name: "7D" }).click();
  await expect(chart).toHaveAttribute("data-alerts", "0");
  await page.getByRole("button", { name: "30D" }).click();
  await expect(page.getByTestId("security-events")).toContainText(
    "2 flagged transactions (30 days)",
  );
  // The full report stays below the overview.
  await expect(page.locator("[data-tid]")).toHaveCount(s.total);
  await accessible(page);
  await page.screenshot({
    path: `${shots}security-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}security-desktop-viewport.png` });
});

test("credit passport: the wallet's own record in the designed overview", async ({
  page,
}, info) => {
  await setup(page);
  await page.goto("/app");
  await connect(page);
  if (info.project.name === "mobile")
    await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("link", { name: "Credit Passport", exact: true })
    .locator("visible=true")
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/credit\/addr_test1/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Credit Passport",
  );
  const stat = (name: string) =>
    page
      .getByRole("heading", { name, exact: true })
      .first()
      .locator("..")
      .locator("..");
  // Eight loans closed as borrower, all repaid; three of them in 30 days.
  await expect(stat("Repayment Record")).toContainText("8 / 8");
  await expect(stat("Repayment Record")).toContainText("+3repaid in 30 days");
  await expect(stat("Repayment Grade")).toContainText("A+");
  await expect(stat("Repayment Grade")).toContainText("All repaid");
  await expect(stat("On-Chain Activity")).toContainText("12");
  await expect(stat("Protocol Footprint")).toContainText("3 / 3");
  await expect(page.getByTestId("credit-grade")).toHaveAttribute(
    "data-grade",
    "A+",
  );
  await expect(page.locator('[data-factor="Repaid"]')).toContainText("8");
  await expect(page.locator('[data-factor="Active"]')).toContainText("1");
  // The history follows the range: 100% repaid, 1,000 borrowed per loan.
  const chart = page.getByTestId("credit-chart");
  await expect(chart).toHaveAttribute("data-range", "1Y");
  await expect(chart).toHaveAttribute("data-rate", "100.0");
  await expect(chart).toHaveAttribute("data-volume", "10000");
  await page.getByRole("button", { name: "30D" }).click();
  await expect(chart).toHaveAttribute("data-volume", "4000");
  await page.getByRole("button", { name: "1Y" }).click();
  await expect(page.getByTestId("credit-summary")).toContainText(
    "Cardano (Preprod)",
  );
  await expect(page.locator('[data-record="Lending Record"]')).toHaveAttribute(
    "data-verified",
    "true",
  );
  const roles = page.getByTestId("credit-roles");
  await expect(roles.locator('[data-role="Borrower"]')).toContainText(
    "9 agreements",
  );
  await expect(roles.locator('[data-role="Borrower"]')).toContainText("100.0%");
  await expect(roles.locator('[data-role="Lender"]')).toContainText("4,200");
  await expect(page.getByTestId("credit-record")).toContainText("Active");
  // The full record stays below the overview.
  await expect(page.getByTestId("borrower-summary")).toContainText(
    "9 agreement(s): 1 active, 8 repaid",
  );
  await expect(page.getByTestId("credit-disclaimer")).toContainText(
    "not an identity, a credit score, a rating or a prediction",
  );
  await page.waitForTimeout(300);
  await accessible(page);
  await page.screenshot({
    path: `${shots}credit-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}credit-desktop-viewport.png` });
});

test("documentation: the repository's documents, filtered and read in place", async ({
  page,
}, info) => {
  await setup(page);
  await page.goto("/docs");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Documentation",
  );
  const stat = (name: string) =>
    page
      .getByRole("heading", { name, exact: true })
      .locator("..")
      .locator("..");
  await expect(stat("Total Documents")).toContainText("26");
  await expect(stat("Guides")).toContainText("8");
  await expect(stat("API References")).toContainText("2");
  await expect(stat("Protocol Specs")).toContainText("10");
  const list = page.getByTestId("docs-list");
  await expect(list.locator("tbody tr")).toHaveCount(26);
  // The overview opens first, from README.md itself.
  const viewer = page.getByTestId("doc-viewer");
  await expect(viewer).toHaveAttribute("data-doc", "readme");
  await expect(page.getByTestId("doc-summary")).toContainText(
    "fixed-term, eUTxO-isolated lending",
  );
  // Category tabs and search filter the list.
  await page.getByRole("button", { name: "API Docs" }).click();
  await expect(list.locator("tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "All Documents" }).click();
  await page
    .getByRole("searchbox", { name: "Search documents" })
    .fill("threat");
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await list.getByRole("button", { name: "Threat Model" }).click();
  await expect(viewer).toHaveAttribute("data-doc", "spec/threat_model");
  await expect(page).toHaveURL(/\/docs\?doc=spec%2Fthreat_model/);
  await page.getByRole("searchbox", { name: "Search documents" }).fill("");
  // A link inside a document opens the linked document here.
  await list.getByRole("button", { name: "Documentation Index" }).click();
  await expect(viewer).toHaveAttribute("data-doc", "docs");
  await viewer.locator('[data-doc-link="docs/architecture"]').first().click();
  await expect(viewer).toHaveAttribute("data-doc", "docs/architecture");
  await expect(
    page.getByRole("heading", { name: "Architecture", exact: true }),
  ).toBeVisible();
  // The API reference describes every OpenAPI path.
  await page
    .getByTestId("docs-links")
    .getByRole("button", { name: "API Reference" })
    .click();
  await expect(viewer).toContainText("GET /api/v1/analytics");
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download Read API Reference" })
    .click();
  expect((await download).suggestedFilename()).toBe("docs-api-README.md");
  await expect(page.getByTestId("docs-status")).toContainText("Up to date");
  await expect(page.getByTestId("docs-status")).toContainText("100%");
  await expect(
    page.getByTestId("docs-versions").locator("li").first(),
  ).toContainText("(Current)");
  await list.getByRole("button", { name: "Protocol Overview" }).click();
  await expect(viewer).toHaveAttribute("data-doc", "readme");
  await page.waitForTimeout(300);
  await accessible(page);
  await page.screenshot({
    path: `${shots}docs-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}docs-desktop-viewport.png` });
});

test("smart contracts: the deployed scripts, verified, inspected and test-encoded", async ({
  page,
}, info) => {
  const report = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          "../../../client/public/security-manifest.json",
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  );
  const deployed = Date.parse("2026-12-08T14:26:08Z");
  const daily = Array.from({ length: 90 }, (_, i) => ({
    total: Math.round(6 + 2.5 * Math.sin(i / 5) + 1.5 * Math.sin(i / 11)),
    flagged: 0,
    highRisk: 0,
  }));
  await setup(page, {
    transactions: {
      days: 30,
      current: { total: 214, flagged: 0, highRisk: 0, verified: 214 },
      previous: { total: 190, flagged: 0, highRisk: 0, verified: 190 },
      endSlot: slot(Date.now()),
      daily,
    },
    routes: (path) =>
      path.startsWith("/api/v1/tx/")
        ? {
            txHash: path.slice("/api/v1/tx/".length),
            status: "confirmed",
            blockHeight: 4_100_000,
            slot: slot(deployed),
            confirmations: 10,
            tipHeight: 4_100_009,
          }
        : undefined,
  });
  await page.goto("/app/contracts");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Smart Contracts",
  );
  const stat = (name: string) =>
    page
      .getByRole("heading", { name, exact: true })
      .locator("..")
      .locator("..");
  await expect(stat("Total Contracts")).toContainText("16");
  await expect(stat("Verified")).toContainText("100%");
  await expect(stat("Published")).toContainText("8");
  await expect(stat("On-Chain Calls")).toContainText("214");
  await expect(stat("On-Chain Calls")).toContainText("+12.6%");
  const shares: number[] = report.budgets.transactions.map(
    (t: { share: number }) => t.share,
  );
  const avg = shares.reduce((a, b) => a + b, 0) / shares.length;
  await expect(stat("Avg. Budget Use")).toContainText(
    `${(avg * 100).toFixed(1)}%`,
  );

  // The list: sixteen scripts, the Shield validator selected first.
  const list = page.getByTestId("contracts-list");
  await expect(list.locator("[data-contract]")).toHaveCount(16);
  await expect(list.getByText("Verified")).toHaveCount(16);
  await expect(list.getByText("Dec 08, 2026").first()).toBeVisible();
  const details = page.getByTestId("contract-details");
  await expect(details).toHaveAttribute("data-contract", "shield");
  await expect(details).toContainText("6b58…2762");
  await expect(details).toContainText("Dec 08, 2026, 14:26:08 UTC");

  // Filter to the CIP-113 standard, search, and open the registry.
  await page.getByLabel("Filter contracts").selectOption("Standard");
  await expect(list.locator("[data-contract]")).toHaveCount(9);
  await page.getByLabel("Search contracts").fill("registry");
  await expect(list.locator("[data-contract]")).toHaveCount(1);
  await list.getByRole("button", { name: "Registry" }).click();
  await expect(details).toHaveAttribute("data-contract", "registry");
  await expect(page).toHaveURL(/\?contract=registry$/);
  await expect(details).toContainText("Policy ID");
  await expect(details).toContainText("CIP-113 6b75ba3");
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download Blueprint of Registry" })
    .click();
  expect((await download).suggestedFilename()).toBe("registry.blueprint.json");

  // Security, activity and the verification record.
  const security = page.getByTestId("contracts-security");
  await expect(security).toContainText("Passed");
  await expect(security).toContainText(
    `${report.preprodLedgerRun.rejectedInPhase2} / ${report.preprodLedgerRun.attacks}`,
  );
  await expect(security).toContainText("Release run");
  await expect(page.getByTestId("activity-chart")).toHaveAttribute(
    "data-range",
    "30D",
  );
  await page.getByRole("button", { name: "7D", exact: true }).click();
  await expect(page.getByTestId("activity-chart")).toHaveAttribute(
    "data-range",
    "7D",
  );
  await expect(page.getByTestId("contracts-verification")).toContainText(
    "just verify-deployment deployments/preprod.json",
  );
  await expect(page.getByTestId("contracts-coverage")).toContainText(
    `${report.summary.pass} / ${report.summary.total} requirements pass`,
  );

  // Test encoding: Repay is constructor 5 inside the spend redeemer.
  const test = page.getByTestId("contract-interaction");
  await test.getByLabel("Function").selectOption("spend:Repay");
  await test.getByRole("button", { name: /Run/ }).click();
  await expect(page.getByTestId("interaction-result")).toHaveText(
    "Valid · 8 bytes · d8799fd87e8080ff",
  );
  await test.getByLabel("Parameters (JSON)").fill('{"kind":"SpendRedeemer"');
  await test.getByRole("button", { name: /Run/ }).click();
  await expect(page.getByTestId("interaction-result")).toContainText(
    "Not valid JSON",
  );

  await page.getByLabel("Filter contracts").selectOption("all");
  await page.getByLabel("Search contracts").fill("");
  await list.getByRole("button", { name: "Shield Validator" }).click();
  await test.getByLabel("Function").selectOption("mint:Originate");
  await page.getByRole("button", { name: "30D", exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await accessible(page);
  await page.screenshot({
    path: `${shots}contracts-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}contracts-desktop-viewport.png` });
});

test("protocol status: live checks, chain sync, scripts, safety and incidents", async ({
  page,
}, info) => {
  // 90 days of protocol transactions; one flagged day, ten days ago.
  const daily = Array.from({ length: 90 }, (_, i) => ({
    total: Math.round(6 + 2.5 * Math.sin(i / 5) + 1.5 * Math.sin(i / 11)),
    flagged: i === 79 ? 2 : 0,
    highRisk: i === 79 ? 1 : 0,
  }));
  const end = Date.now();
  await setup(page, {
    transactions: {
      days: 30,
      current: { total: 214, flagged: 2, highRisk: 1, verified: 212 },
      previous: { total: 190, flagged: 0, highRisk: 0, verified: 190 },
      endSlot: slot(end),
      daily,
    },
  });
  await page.goto("/app/status");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Protocol Status",
  );
  const stat = (name: string) =>
    page
      .getByRole("heading", { name, exact: true })
      .locator("..")
      .locator("..");
  await expect(stat("Overall Status")).toContainText("Operational");
  await expect(stat("Overall Status")).toContainText("All Systems Healthy");
  await expect(stat("Index Lag")).toContainText("2");
  await expect(stat("Index Lag")).toContainText("In sync");
  await expect(stat("Collateral Locked")).toContainText("128.4K ADA");
  await expect(stat("Active Loans")).toContainText("9");
  await expect(stat("Active Loans")).toContainText("of 41 originated");
  await expect(stat("Transactions")).toContainText("214");
  await expect(stat("Transactions")).toContainText("+12.6%");

  const health = page.getByTestId("status-health");
  await expect(health.locator('[data-state="healthy"]')).toHaveCount(6);
  await expect(page.getByTestId("status-network")).toContainText("5,510,002");
  await expect(page.getByTestId("status-network")).toContainText("5,510,000");
  await expect(page.getByTestId("status-network")).toContainText("In Sync");
  await expect(page.getByTestId("status-chart")).toHaveAttribute(
    "data-range",
    "30D",
  );
  const month = daily.slice(-30).reduce((a, d) => a + d.total, 0);
  await expect(page.getByTestId("status-chart")).toHaveAttribute(
    "data-total",
    String(month),
  );
  await expect(
    page.getByTestId("status-contracts").locator("[data-contract]"),
  ).toHaveCount(16);
  await expect(page.getByTestId("status-risk")).toContainText("5 / 5");
  await expect(page.getByTestId("status-risk")).toContainText("Low Risk");
  const incidents = page.getByTestId("status-incidents");
  await expect(incidents.locator('[data-incident="Flagged"]')).toHaveCount(1);
  await expect(incidents).toContainText("2 flagged protocol transactions");
  await expect(incidents).toContainText("High");
  await expect(page.getByTestId("status-changelog")).toContainText("published");
  await page.getByRole("link", { name: /View Changes/ }).click();
  await expect(page).toHaveURL(/\/docs\?doc=spec%2Frelease$/);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Protocol Status",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await accessible(page);
  await page.screenshot({
    path: `${shots}status-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop")
    await page.screenshot({ path: `${shots}status-desktop-viewport.png` });
});

test("on a long page the sidebar stays in place while the content scrolls", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "The sidebar is a desktop rail.");
  await setup(page);
  await page.goto("/app/activity");
  await connect(page);
  const rail = page.locator("aside").filter({ hasText: "Protocol v1" });
  await expect(rail).toBeVisible();
  const before = await rail.boundingBox();
  const viewport = page.viewportSize()?.height ?? 0;
  // The window itself never scrolls; the content area below the bar does.
  const main = page.locator("#main");
  const height = await main.evaluate((el) => el.scrollHeight);
  expect(height, "the content is longer than its area").toBeGreaterThan(
    await main.evaluate((el) => el.clientHeight),
  );
  // Over the screen's title, not over a list that scrolls on its own.
  const title = await main.getByRole("heading", { level: 1 }).boundingBox();
  await page.mouse.move(
    (title?.x ?? 0) + 10,
    (title?.y ?? 0) + (title?.height ?? 0) / 2,
  );
  await page.mouse.wheel(0, height);
  await expect
    .poll(() => main.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight),
  ).toBeLessThanOrEqual(viewport);
  const after = await rail.boundingBox();
  // Same place on screen, still fully inside the window.
  expect(after?.y).toBeCloseTo(before?.y ?? -1, 0);
  expect((after?.y ?? 0) + (after?.height ?? 0)).toBeLessThanOrEqual(viewport);
  await expect(rail.getByText("Preprod Network")).toBeInViewport();
});
