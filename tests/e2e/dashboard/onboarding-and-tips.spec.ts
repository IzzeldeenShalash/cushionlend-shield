/**
 * The dashboard's "Get started" checklist for a new wallet, and the
 * "Explain this" tips beside protocol terms. The API and wallet are mocked
 * with the shared fixtures: a funded Preprod test wallet with no agreement
 * for the checklist, and the dashboard scene (a wallet with agreements) for
 * the tips and for the returning user who never sees the checklist.
 */
import { expect, type Page, test } from "@playwright/test";
import { accessible, connect, fixedWallet, mockApi, ok } from "../borrow/mock";
import { coverage, id, role, setup } from "./scene";

/** A first-time wallet: 40 test ADA and 5,000 tUSDM, no agreement yet. */
async function newWallet(page: Page) {
  const { refs } = await fixedWallet(page);
  await mockApi(page, {
    utxoRefs: refs,
    extra: (_m, path) =>
      path.startsWith("/api/v1/credit/")
        ? {
            body: ok({
              address: "",
              paymentKeyHash: "0".repeat(56),
              coverage,
              truncated: false,
              borrower: role([]),
              lender: role([]),
              protector: role([]),
              limitations: [],
            }),
          }
        : path === "/api/v1/analytics"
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
}

const card = (page: Page) => page.getByRole("region", { name: "Get started" });
const step = (page: Page, name: string) =>
  card(page).locator(`[data-step="${name}"]`);

test("a new wallet gets a checklist that ticks itself and remembers its choices", async ({
  page,
}) => {
  await newWallet(page);
  await page.goto("/app");
  // Before connecting: the browser has a CIP-30 wallet, nothing else is known.
  await expect(card(page)).toBeVisible();
  await expect(page.getByTestId("get-started-progress")).toHaveText(
    "1 of 6 done",
  );
  await expect(step(page, "wallet")).toHaveAttribute("data-done", "true");
  await expect(step(page, "connect")).toHaveAttribute("data-done", "false");
  // The faucets are the ones the compatibility notes name.
  await expect(
    card(page).getByRole("link", { name: /^Cardano testnet faucet/ }),
  ).toHaveAttribute(
    "href",
    "https://docs.cardano.org/cardano-testnets/tools/faucet/",
  );
  await expect(
    card(page).getByRole("link", { name: /^tUSDM faucet/ }),
  ).toHaveAttribute("href", "https://tusdm.moneta.global/");
  await expect(
    card(page).getByRole("link", { name: "Create an offer" }),
  ).toHaveAttribute("href", "/app/market/new");

  // Connected: test ADA (40) and tUSDM (5,000) are read from the wallet.
  await connect(page);
  await expect(page.getByTestId("get-started-progress")).toHaveText(
    "4 of 6 done",
  );
  for (const done of ["wallet", "ada", "tusdm", "connect"])
    await expect(step(page, done)).toHaveAttribute("data-done", "true");
  for (const open of ["demo", "first"])
    await expect(step(page, open)).toHaveAttribute("data-done", "false");
  await expect(step(page, "ada")).toContainText("(done)");
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);

  // Collapsing is kept for this wallet only.
  const toggle = card(page).getByRole("button", { name: "Hide steps" });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(
    card(page).getByRole("button", { name: "Show steps" }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(card(page).locator("ol")).toBeHidden();
  await page.reload();
  // Without a wallet the guest's own (default) choice shows.
  await expect(card(page).locator("ol")).toBeVisible();
  await connect(page);
  await expect(page.getByTestId("get-started-progress")).toHaveText(
    "4 of 6 done",
  );
  await expect(card(page).locator("ol")).toBeHidden();
  await card(page).getByRole("button", { name: "Show steps" }).click();
  await expect(card(page).locator("ol")).toBeVisible();

  // Dismissed, it stays gone for this wallet.
  await card(page)
    .getByRole("button", { name: "Dismiss the getting started steps" })
    .click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator("#main")).toBeFocused();
  await page.reload();
  await connect(page);
  await expect(
    page.getByRole("region", { name: "Active Positions" }),
  ).toContainText("No active positions");
  await expect(card(page)).toHaveCount(0);
});

test("having opened the demo ticks its step", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("shield.onboarding.demo", "1"),
  );
  await newWallet(page);
  await page.goto("/app");
  await expect(step(page, "demo")).toHaveAttribute("data-done", "true");
  await expect(page.getByTestId("get-started-progress")).toHaveText(
    "2 of 6 done",
  );
  await expect(
    card(page).getByRole("button", { name: "Open the demo" }),
  ).toHaveCount(0);
});

test("a wallet that already holds agreements never sees the checklist", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/app");
  await connect(page);
  await expect(
    page
      .getByRole("region", { name: "Active Positions" })
      .getByRole("link", { name: /Lend|Borrow|Protect/ }),
  ).toHaveCount(3);
  await expect(page.getByTestId("get-started")).toHaveCount(0);
});

test("an explain tip opens with the keyboard, closes on Escape and links to the spec", async ({
  page,
}, info) => {
  await setup(page);
  await page.goto("/app/market/new");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lend");
  const tip = page.getByRole("button", { name: "What is principal?" });
  await expect(tip).toHaveAttribute("aria-expanded", "false");
  await expect(tip).not.toHaveAttribute("aria-controls", /.+/);

  // Enter opens it; focus stays on the button (a disclosure).
  await tip.focus();
  await page.keyboard.press("Enter");
  await expect(tip).toHaveAttribute("aria-expanded", "true");
  const panelId = await tip.getAttribute("aria-controls");
  expect(panelId).toBeTruthy();
  const panel = page.locator(`[id="${panelId}"]`);
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(
    "The amount of the test stablecoin the lender's offer pays the borrower",
  );
  await expect(tip).toBeFocused();
  // Inside the viewport, whatever the width.
  const box = await panel.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);
  await accessible(page);

  // Tab reaches the link inside; Escape closes and returns focus.
  await page.keyboard.press("Tab");
  const link = panel.getByRole("link", {
    name: "Read more: Economics: units and bounds",
  });
  await expect(link).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(tip).toBeFocused();
  await expect(tip).toHaveAttribute("aria-expanded", "false");

  // Space toggles it too.
  await page.keyboard.press("Space");
  await expect(tip).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Space");
  await expect(tip).toHaveAttribute("aria-expanded", "false");

  // Tap or click opens it; a tap or click elsewhere closes it.
  if (info.project.name === "mobile") await tip.tap();
  else await tip.click();
  await expect(tip).toHaveAttribute("aria-expanded", "true");
  const heading = page.getByRole("heading", { level: 1 });
  if (info.project.name === "mobile") await heading.tap();
  else await heading.click();
  await expect(tip).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("[data-term-panel]")).toHaveCount(0);

  // The link opens the specification at its section.
  await tip.click();
  await page
    .locator("[data-term-panel]")
    .getByRole("link", { name: /^Read more/ })
    .click();
  await expect(page).toHaveURL(
    /\/docs\?doc=spec%2Feconomics#units-and-bounds$/,
  );
  await expect(page.locator("#doc-units-and-bounds")).toHaveText(
    "Units and bounds",
  );
});

test("explain tips sit beside the protocol's terms on the main pages", async ({
  page,
}) => {
  await setup(page);
  const tips = async (path: string, terms: string[]) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const term of terms)
      await expect(
        page.getByRole("button", { name: `What is ${term}?` }),
        `${term} on ${path}`,
      ).toHaveCount(1);
  };
  await tips("/app/market/new", ["principal", "interest", "protector"]);
  await tips("/app/market", ["collateral"]);
  await tips("/app/protection", ["reserve", "premium"]);
  await tips("/app/positions", ["position sale"]);
  await tips(`/app/loans/${id("7710")}`, [
    "principal",
    "collateral",
    "reserve",
    "protector",
    "maturity",
    "partial repayment",
    "refinance",
    "default",
  ]);
  await tips(`/app/loans/${id("7710")}/repay`, ["Transaction X-Ray"]);
  // The wallet's own credit passport, opened from the dashboard.
  await page.goto("/app");
  await connect(page);
  await page
    .getByRole("link", { name: "View your on-chain credit record" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Credit Passport",
  );
  await expect(
    page.getByRole("button", { name: "What is credit passport?" }),
  ).toHaveCount(1);
  // A tip adds no text to the page while closed.
  await expect(page.locator("[data-term-panel]")).toHaveCount(0);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
});
