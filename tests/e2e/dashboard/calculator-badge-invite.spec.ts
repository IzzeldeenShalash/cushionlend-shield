/**
 * The home page's "Earn with protection" calculator, the passport's
 * embeddable badge and the invite link. The calculator needs no wallet or
 * server; the badge route is mocked with an SVG; the record is the shared
 * dashboard scene's (eight loans repaid, grade A+).
 */
import { expect, test } from "@playwright/test";
import { accessible, connect } from "../borrow/mock";
import { setup } from "./scene";

const CODE = /^[0-9a-hjkmnp-tv-z]{8}$/;

test("earn with protection: interest if repaid, recovery and loss at default", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  const calc = page.getByTestId("earn-calculator");
  await calc.scrollIntoViewIfNeeded();
  await expect(
    calc.getByRole("heading", { name: "Earn with protection" }),
  ).toBeVisible();

  // The example: 5,000 tUSDM at 5% for 45 days, 1,000 reserve, 12,500 ADA at 0.35.
  await expect(calc.getByLabel("Amount to lend")).toHaveValue("5000");
  await expect(calc.getByLabel("ADA price at default")).toHaveValue("0.35");
  await expect(calc.getByTestId("earn-interest")).toHaveText("250 tUSDM");
  await expect(calc.getByTestId("earn-results")).toContainText(
    "5.00% of principal for 45 days · about 40.55% a year (simple, 365 days)",
  );
  await expect(calc.getByTestId("earn-debt")).toHaveText("5,250 tUSDM");
  await expect(calc.getByTestId("earn-recovered")).toHaveText("5,375.00 tUSDM");
  await expect(calc.getByTestId("earn-results")).toContainText(
    "12,500 ADA worth 4,375.00 tUSDM at your price, plus 1,000 tUSDM of reserve.",
  );
  await expect(calc.getByTestId("earn-loss")).toHaveText("0.00 tUSDM");
  await expect(calc.getByTestId("earn-absorbed")).toHaveText(
    "Without protection you would lose 875.00 tUSDM at this price; the reserve absorbs 875.00 tUSDM of it.",
  );

  // A lower price: the reserve absorbs 1,000 of a 2,750 shortfall.
  await calc.getByLabel("ADA price at default").fill("0.2");
  await expect(calc.getByTestId("earn-loss")).toHaveText("1,750.00 tUSDM");
  await expect(calc.getByTestId("earn-absorbed")).toContainText(
    "lose 2,750.00 tUSDM at this price; the reserve absorbs 1,000.00 tUSDM",
  );

  // A reserve above the debt is counted only up to the debt.
  await calc.getByLabel("Protection reserve").fill("9000");
  await expect(calc.getByTestId("earn-capped")).toContainText(
    "Protection is counted up to the debt, 5,250 tUSDM",
  );
  await expect(calc.getByTestId("earn-loss")).toHaveText("0.00 tUSDM");

  // Invalid entries are named on their field.
  const amount = calc.getByLabel("Amount to lend");
  await amount.fill("12.5");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(amount).toHaveAccessibleDescription(
    "Enter a whole amount of tUSDM above zero.",
  );
  await expect(calc.getByTestId("earn-results")).toHaveText(
    "Fix the highlighted entries to see the illustration.",
  );
  await calc.getByRole("button", { name: "Reset to the example" }).click();
  await expect(amount).toHaveValue("5000");
  await expect(calc.getByTestId("earn-interest")).toHaveText("250 tUSDM");

  // It says what it is, and leads to the market.
  const note = calc.getByTestId("earn-disclaimer");
  await expect(note).toContainText("illustration on the Preprod testnet");
  await expect(note).toContainText("no price oracle");
  await expect(note).toContainText("Not financial advice.");
  await expect(
    calc.getByRole("link", { name: "See live offers" }),
  ).toHaveAttribute("href", "/app/market");
  await accessible(page);
});

test("passport: embed badge and invite a friend, then the invited home page", async ({
  page,
}, info) => {
  await setup(page);
  const badgeRequests: string[] = [];
  await page.route("**/api/v1/credit/*/badge.svg", (route) => {
    badgeRequests.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      status: 200,
      contentType: "image/svg+xml; charset=utf-8",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="190" height="20"><rect width="190" height="20" fill="#1f7a3d"/></svg>',
    });
  });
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
  const address = decodeURIComponent(
    new URL(page.url()).pathname.split("/").pop() ?? "",
  );
  const origin = new URL(page.url()).origin;
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => undefined },
      configurable: true,
    });
  });

  await page.getByTestId("share-passport").click();
  const dialog = page.getByTestId("share-dialog");
  await expect(dialog).toBeVisible();

  // Embed badge: the server's image of this record, and snippets to paste.
  const embed = dialog.getByTestId("embed-badge");
  await expect(
    embed.getByRole("heading", { name: "Embed badge" }),
  ).toBeVisible();
  const badge = `${origin}/api/v1/credit/${encodeURIComponent(address)}/badge.svg`;
  const passport = `${origin}/app/credit/${encodeURIComponent(address)}`;
  const preview = embed.getByTestId("badge-preview");
  await preview.scrollIntoViewIfNeeded();
  await expect(preview).toHaveAttribute("src", badge);
  await expect(preview).toHaveAttribute(
    "alt",
    "CushionLend: Grade A+ · 8/8 repaid",
  );
  await expect
    .poll(() => preview.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(190);
  expect(badgeRequests).toContain(
    `/api/v1/credit/${encodeURIComponent(address)}/badge.svg`,
  );
  await expect(embed.getByTestId("badge-html")).toHaveValue(
    `<a href="${passport}"><img src="${badge}" alt="CushionLend Shield credit passport" height="20"></a>`,
  );
  await expect(embed.getByTestId("badge-markdown")).toHaveValue(
    `[![CushionLend Shield credit passport](${badge})](${passport})`,
  );
  await embed.getByRole("button", { name: "Copy HTML" }).click();
  await expect(
    embed.getByRole("button", { name: "HTML copied" }),
  ).toBeVisible();

  // Invite a friend: the home page with this address's code.
  const invite = dialog.getByTestId("invite-friend");
  const code = (await invite.getAttribute("data-code")) ?? "";
  expect(code).toMatch(CODE);
  const withRecord = `${origin}/?invite=${code}&from=${encodeURIComponent(address)}`;
  await expect(invite.getByTestId("invite-link")).toHaveText(withRecord);
  await expect(invite.getByTestId("invite-message")).toContainText(
    "I use CushionLend Shield for protected peer-to-peer lending on Cardano's Preprod testnet.",
  );
  await expect(invite).not.toContainText(/reward|bonus|payout/i);
  await invite.getByTestId("invite-with-record").uncheck();
  await expect(invite.getByTestId("invite-link")).toHaveText(
    `${origin}/?invite=${code}`,
  );
  await invite.getByRole("button", { name: "Copy invite" }).click();
  await expect(
    invite.getByRole("button", { name: "Invite copied" }),
  ).toBeVisible();
  await accessible(page);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  // The friend's home page with the record: the grade is read and named.
  await page.goto(withRecord.slice(origin.length));
  const banner = page.getByTestId("invite-banner");
  await expect(banner).toHaveAttribute("data-verified", "A+");
  await expect(banner).toContainText(
    "Invited by a CushionLend member with a grade A+ record",
  );
  await expect(
    banner.getByRole("link", { name: "See their passport" }),
  ).toHaveAttribute("href", `/app/credit/${encodeURIComponent(address)}`);
  const stored = await page.evaluate(() =>
    window.localStorage.getItem("shield.invite"),
  );
  expect(JSON.parse(stored ?? "{}").code).toBe(code);
  expect(stored).not.toContain("addr_test");
  await accessible(page);

  // Without the address it is a neutral welcome, and it can be dismissed.
  await page.goto(`/?invite=${code}`);
  await expect(banner).toHaveAttribute("data-verified", "none");
  await expect(banner).toContainText("You were invited to CushionLend Shield");
  await expect(banner).not.toContainText("grade");
  await banner.getByRole("button", { name: "Dismiss the invitation" }).click();
  await expect(banner).toBeHidden();

  // A malformed code shows nothing.
  await page.goto("/?invite=<b>");
  await expect(page.getByTestId("connect-card")).toBeVisible();
  await expect(banner).toHaveCount(0);
});
