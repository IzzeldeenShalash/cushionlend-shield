/**
 * The secondary market read like a bond screen, and the protection market's
 * basket of suggested commitments. The API and wallet are mocked with the
 * dashboard's shared scene; every figure below follows from its fixtures.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  accessible,
  connect,
  freshness,
  offer,
  ok,
  UNIT,
} from "../borrow/mock";
import { DAY, HOUR, id, setup } from "./scene";

test("secondary market: payoff, return, annualized and default outcome per listing", async ({
  page,
}) => {
  const listing = (now: number, o: Record<string, unknown>) => ({
    listingId: "1".repeat(64),
    loanId: id("7710"),
    stateVersion: "1",
    currentRef: `${"d".repeat(64)}#0`,
    role: "lender",
    index: null,
    seller: "5".repeat(56),
    sellerAddress: "addr_test1other",
    asset: UNIT,
    price: "1980",
    expiresAtMs: String(now + 30 * HOUR),
    createdAt: new Date(now - HOUR).toISOString(),
    status: "listed",
    validity: "valid",
    verified: true,
    holdsFunds: false,
    ...o,
  });
  await setup(page, {
    listings: (_key, now) => [
      // Remaining debt 2,100 in 24 days, for 1,980.
      listing(now, {}),
      // Protector slot 1 of 9051 holds a 200 reserve, 20 days, for 190.
      listing(now, {
        listingId: "2".repeat(64),
        loanId: id("9051"),
        role: "protector",
        index: 1,
        seller: "4".repeat(56),
        price: "190",
      }),
      // Remaining debt 2,763 in 20 days, asked above it at 2,900.
      listing(now, {
        listingId: "3".repeat(64),
        loanId: id("3482"),
        seller: "6".repeat(56),
        price: "2900",
      }),
    ],
  });
  await page.goto("/app/positions");
  await connect(page);
  const rows = page.locator("[data-listing]");
  await expect(rows).toHaveCount(3);
  const row = (n: number) => rows.nth(n);
  const figure = (n: number, name: string) =>
    row(n).locator(`[data-figure="${name}"]`);

  // Highest return first: +6.06%, +5.26%, then the loss.
  await page.getByRole("combobox", { name: "Sort" }).selectOption("return");
  await expect(row(0)).toContainText("#L-7710");
  await expect(row(1)).toContainText("#P-9051");
  await expect(row(2)).toContainText("#L-3482");
  await expect(figure(0, "payoff")).toContainText("2,100");
  await expect(figure(0, "return")).toContainText("+120");
  await expect(figure(0, "return")).toContainText("(+6.06%)");
  // 120 ÷ 1,980 × 365 ÷ 24, rounded down.
  await expect(figure(0, "annualized")).toContainText("+92.17%");
  await expect(figure(0, "days")).toContainText("24 days");
  await expect(figure(1, "payoff")).toContainText("200");
  await expect(figure(1, "return")).toContainText("+10");
  await expect(figure(1, "annualized")).toContainText("+96.05%");
  // A price above the payoff is a loss even if repaid.
  await expect(figure(2, "return")).toContainText("−137");
  await expect(figure(2, "return")).toContainText("(−4.73%)");
  await expect(figure(2, "annualized")).toContainText("−86.22%");
  await expect(page.getByTestId("listings")).toContainText(
    "simple 365-day figure if repaid, not guaranteed",
  );

  // Annualized puts the shorter, higher-rate slot first.
  await page.getByRole("combobox", { name: "Sort" }).selectOption("yield");
  await expect(row(0)).toContainText("#P-9051");

  const scenarios = page.getByRole("region", { name: "Payoff Scenarios" });
  // A lender position: the debt if repaid; collateral and reserves on default.
  await page.getByRole("button", { name: /^#L-3482/ }).click();
  await expect(scenarios.getByTestId("if-repaid")).toContainText(
    "Remaining debt paid2,763 tUSDM",
  );
  await expect(scenarios.getByTestId("if-repaid")).toContainText(
    "−137 tUSDM (−4.73%)",
  );
  await expect(scenarios).toContainText("If repaid, not guaranteed.");
  await expect(scenarios).toContainText("loses money even if the loan");
  await expect(scenarios.getByTestId("if-default")).toContainText(
    "Collateral received20 ADA",
  );
  await expect(scenarios.getByTestId("if-default")).toContainText(
    "Reserves received0 tUSDM",
  );
  await expect(scenarios.getByTestId("if-default")).toContainText(
    "−2,900 tUSDM",
  );

  // A protector slot: its reserve back if repaid, all of it lost on default.
  await page.getByRole("button", { name: /^#P-9051/ }).click();
  await expect(scenarios.getByTestId("if-repaid")).toContainText(
    "Reserve returned200 tUSDM",
  );
  await expect(scenarios.getByTestId("if-repaid")).toContainText(
    "Days to maturity20 days",
  );
  await expect(scenarios.getByTestId("if-default")).toContainText(
    "Reserve lost to the lender200 tUSDM",
  );
  await expect(scenarios.getByTestId("if-default")).toContainText("−190 tUSDM");
  await expect(scenarios).toContainText(
    "premium was paid to the original protector",
  );
  await expect(scenarios.getByTestId("matured-note")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await accessible(page);
});

/** Serve each offer's detail and its open commitments by ref. */
async function serveOffers(
  page: Page,
  offers: ReturnType<typeof offer>[],
  commitments: (offerRef: string) => unknown[],
) {
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/offers/"),
    (route) => {
      const ref = decodeURIComponent(
        new URL(route.request().url()).pathname.split("/").pop() ?? "",
      );
      const found = offers.find((o) => o.ref === ref);
      return route.fulfill({
        status: found ? 200 : 404,
        contentType: "application/json",
        body: JSON.stringify(
          found
            ? ok({ offer: found, live: true, freshness: freshness() })
            : { ok: false, error: { code: "NOT_FOUND", message: "None." } },
        ),
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/v1/protection-offers",
    (route) => {
      const ref =
        new URL(route.request().url()).searchParams.get("offerRef") ?? "";
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          ok({
            items: commitments(ref),
            nextCursor: null,
            freshness: freshness(),
          }),
        ),
      });
    },
  );
}

test("protect a basket: a spread within budget and limits, each opened for review", async ({
  page,
}) => {
  let me = "";
  let offers: ReturnType<typeof offer>[] = [];
  const make = (key: string, now: number) => {
    me = key;
    const at = (o: Record<string, string | null>) =>
      offer({ expiryMs: String(now + 20 * HOUR), ...o });
    offers = [
      // Already committed to by this wallet: left out.
      at({
        lender: "5".repeat(56),
        principal: "2000",
        durationMs: String(30 * DAY),
        maxProtection: "1000",
        maxPremium: "40",
      }),
      // 6% premium, 500 of its 800 already committed by someone else.
      at({
        lender: "6".repeat(56),
        principal: "1500",
        durationMs: String(60 * DAY),
        maxProtection: "800",
        maxPremium: "48",
      }),
      // A named borrower, 7 days, at least 300.
      at({
        lender: "7".repeat(56),
        principal: "750",
        durationMs: String(7 * DAY),
        minProtection: "300",
        maxProtection: "600",
        maxPremium: "18",
        allowedBorrower: "9".repeat(56),
      }),
      // The wallet's own offer: never suggested.
      at({
        lender: key,
        principal: "3000",
        durationMs: String(90 * DAY),
        maxProtection: "2000",
        maxPremium: "50",
      }),
      // 5% premium, 120 days.
      at({
        lender: "8".repeat(56),
        principal: "4000",
        durationMs: String(120 * DAY),
        maxProtection: "2000",
        maxPremium: "100",
      }),
    ];
    return offers;
  };
  await setup(page, { offers: make });
  const [mine, crowded, named, , long] = offers as [
    ReturnType<typeof offer>,
    ReturnType<typeof offer>,
    ReturnType<typeof offer>,
    ReturnType<typeof offer>,
    ReturnType<typeof offer>,
  ];
  const commit = (offerRef: string, protector: string, reserve: string) => ({
    ref: `${"c".repeat(63)}${protector[0]}#0`,
    lane: "native",
    offerRef,
    termsHash: "2".repeat(64),
    protector,
    reserve,
    premium: "10",
    expiryMs: String(Date.now() + 20 * HOUR),
    depositLovelace: "3000000",
    createdSlot: "100000000",
    status: "open",
  });
  await serveOffers(page, offers, (ref) =>
    ref === mine.ref
      ? [commit(ref, me, "400")]
      : ref === crowded.ref
        ? [commit(ref, "3".repeat(56), "500")]
        : [],
  );
  await page.goto("/app/protection");
  await connect(page);
  const basket = page.getByRole("region", { name: "Protect a basket" });
  await expect(basket).toBeVisible();
  await basket.getByLabel("Budget (tUSDM units)").fill("1500");
  await basket.getByLabel("Max per loan (optional)").fill("600");

  // Best premium first, spread to new borrowers and terms: 300 (all the room
  // left), 600 and 600 (the per-loan cap). 1,500 in total, never more.
  const items = basket.locator("[data-basket-item]");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toHaveAttribute("data-basket-item", crowded.ref);
  await expect(items.nth(1)).toHaveAttribute("data-basket-item", long.ref);
  await expect(items.nth(2)).toHaveAttribute("data-basket-item", named.ref);
  const reserve = (n: number) =>
    items.nth(n).locator('[data-figure="reserve"]');
  const premium = (n: number) =>
    items.nth(n).locator('[data-figure="premium"]');
  await expect(reserve(0)).toHaveText("300 tUSDM");
  await expect(premium(0)).toHaveText("18 tUSDM");
  await expect(reserve(1)).toHaveText("600 tUSDM");
  await expect(premium(1)).toHaveText("30 tUSDM");
  await expect(reserve(2)).toHaveText("600 tUSDM");
  await expect(premium(2)).toHaveText("18 tUSDM");
  await expect(items.nth(2)).toContainText("borrower 99999999");

  await expect(basket.getByTestId("basket-reserve")).toContainText(
    "1,500 tUSDM",
  );
  await expect(basket.getByTestId("basket-premium")).toContainText("66 tUSDM");
  await expect(basket.getByTestId("basket-premium")).toContainText(
    "Paid upfront at origination",
  );
  await expect(basket.getByTestId("basket-rate")).toContainText("4.40%");
  await expect(basket.getByTestId("basket-borrowers")).toContainText(
    "1 named · 2 open to any borrower",
  );
  await expect(basket.getByTestId("basket-worst")).toContainText(
    "−1,500 tUSDM",
  );
  await expect(basket.getByTestId("basket-worst")).toContainText(
    "Net −1,434 after premiums kept",
  );
  // The offer already committed to is left out, with the reason.
  await expect(
    basket.locator(`[data-basket-skipped="${mine.ref}"]`),
  ).toHaveText(/already have a commitment/);
  await accessible(page);

  // A smaller cap changes the spread; the total stays within the budget.
  await basket.getByLabel("Max per loan (optional)").fill("100");
  await expect(reserve(0)).toHaveText("100 tUSDM");
  await expect(basket.getByTestId("basket-reserve")).toContainText("200 tUSDM");
  await basket.getByLabel("Max per loan (optional)").fill("600");
  await expect(reserve(2)).toHaveText("600 tUSDM");

  // Each suggestion opens the ordinary commitment form, filled in, for its
  // own review and signature. Nothing is built or signed from the basket.
  await items
    .nth(2)
    .getByRole("link", { name: /^Review and sign: 600 tUSDM reserve/ })
    .click();
  await expect(page).toHaveURL(
    new RegExp(
      `offer=${encodeURIComponent(named.ref)}.*reserve=600.*premium=18`,
    ),
  );
  const form = page.getByTestId("commit-form");
  await expect(form).toBeVisible();
  await expect(page.getByTestId("protected-offer")).toContainText(
    "Offer of 750 tUSDM",
  );
  await expect(form.getByLabel(/^Reserve/)).toHaveValue("600");
  await expect(form.getByLabel(/^Premium/)).toHaveValue("18");
  await expect(page.getByTestId("basket-prefill")).toContainText(
    "a reserve of 600 tUSDM and a premium of 18 tUSDM",
  );
  await accessible(page);
});
