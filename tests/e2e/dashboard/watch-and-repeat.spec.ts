/**
 * Offer watch and "Repeat this offer", against the dashboard's mocked chain.
 * A borrower's saved criteria raise one in-app notification per new
 * matching offer, linking to its borrow page; a lender's expired or closed
 * offer opens the create-offer form with the same terms and a fresh
 * lifetime, still to be reviewed and signed.
 */
import { expect, type Page, test } from "@playwright/test";
import { accessible, connect, freshness, offer, ok } from "../borrow/mock";
import { DAY, HOUR, marketOffers, SLOT_ZERO_MS, setup, slot } from "./scene";

const json = (body: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(body),
});

/** Refetch every query now, as when the tab becomes visible again. */
async function refresh(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

test("offer watch: saved criteria notify once per new matching offer", async ({
  page,
}) => {
  let key = "";
  let now = 0;
  await setup(page, {
    offers: (k, n) => {
      key = k;
      now = n;
      return marketOffers(k, n);
    },
  });
  // The open offers the watch reads; a new one is listed later.
  let listed: unknown[] = [];
  const reads: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/v1/offers",
    (route) => {
      reads.push(route.request().url());
      return route.fulfill(
        json(ok({ items: listed, nextCursor: null, freshness: freshness() })),
      );
    },
  );
  // The same offers (and references) on every read.
  const base = marketOffers(key, now);
  listed = base;
  await page.goto("/app/market");
  await connect(page);
  const panel = page.getByRole("region", { name: "Offer Watch" });
  await expect(panel).toContainText("No watches yet.");

  // A watch: at least 1,000 tUSDM, at most 11% for the term, up to 30 days.
  await panel.getByRole("button", { name: "Watch for an offer" }).click();
  const form = panel.getByRole("form", { name: "New offer watch" });
  await form.getByLabel("Minimum principal").fill("1000");
  await form.getByLabel("Maximum rate for the term").fill("abc");
  await form.getByRole("button", { name: "Save watch" }).click();
  await expect(form.getByLabel("Maximum rate for the term")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await form.getByLabel("Maximum rate for the term").fill("11");
  await form.getByLabel("Maximum term").fill("30");
  await accessible(page);
  await form.getByRole("button", { name: "Save watch" }).click();
  const watches = panel.locator("[data-watch]");
  await expect(watches).toHaveCount(1);
  await expect(watches.first()).toContainText(
    "At least 1,000 tUSDM · up to 11% for the term · up to 30 days",
  );
  // Of the five open offers only 1,000 at 10.50% for 30 days matches:
  // 12.50% is too dear, 60 days too long, one is the wallet's own and one
  // is private to another borrower.
  await expect(watches.first().getByTestId("watch-matching")).toHaveText(
    "1 open offer matches now",
  );
  const alerts = panel.locator("[data-watch-alert]");
  await expect(alerts).toHaveCount(1);
  await expect(alerts.first()).toContainText("1,000 tUSDM at 10.50%");
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((k) =>
        k.startsWith("shield.offer-watch.v1:preprod:addr_test1"),
      ),
    ),
  ).toHaveLength(1);

  // A new offer that matches is listed: one more alert on the next refresh.
  const fresh = offer({
    ref: `${"b7".repeat(32)}#0`,
    lender: "3".repeat(56),
    principal: "2500",
    interest: "250",
    durationMs: String(14 * DAY),
    expiryMs: String(now + 20 * HOUR),
  });
  listed = [fresh, ...base];
  const before = reads.length;
  await refresh(page);
  await expect.poll(() => reads.length).toBeGreaterThan(before);
  await expect(alerts).toHaveCount(2);
  await expect(alerts.first()).toContainText("2,500 tUSDM at 10.00%");
  await expect(page.getByTestId("offer-watch-status")).toHaveText(
    "1 new matching offer. See Notifications.",
  );
  // Seen offers never notify twice, however often the list refreshes.
  const again = reads.length;
  await refresh(page);
  await expect.poll(() => reads.length).toBeGreaterThan(again);
  await expect(alerts).toHaveCount(2);

  // Editing the watch to 12.5% lets the 2,000 tUSDM offer in at once.
  await panel.getByRole("button", { name: "Edit watch 1" }).click();
  const edit = panel.getByRole("form", { name: "Edit offer watch" });
  await expect(edit.getByLabel("Maximum rate for the term")).toHaveValue("11");
  await edit.getByLabel("Maximum rate for the term").fill("12.5");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(watches.first().getByTestId("watch-matching")).toHaveText(
    "3 open offers match now",
  );
  await expect(alerts).toHaveCount(3);

  // The notifications inbox holds the three matches under Offers.
  await page.goto("/app/notifications");
  await connect(page);
  const rows = page.locator('[data-notification^="offer:"]');
  await expect(rows).toHaveCount(3);
  await page.getByRole("tab", { name: "Offers" }).click();
  await expect(page.locator("[data-notification]")).toHaveCount(3);
  const row = page.locator(`[data-notification="offer:${fresh.ref}"]`);
  await expect(row).toHaveAttribute("data-kind", "offer");
  await expect(row).toContainText(
    "A new offer of 2,500 tUSDM at 10.00% for 14 days matches your offer watch.",
  );
  await accessible(page);
  // Each one leads to the offer's borrow page.
  await row.getByRole("link", { name: /^Matching Offer/ }).click();
  await expect(page).toHaveURL(
    new RegExp(`/app/borrow/${encodeURIComponent(fresh.ref)}$`),
  );
  await page.goBack();
  await expect(rows).toHaveCount(3);
  await expect(
    page.locator(`[data-notification="offer:${fresh.ref}"]`),
  ).toHaveAttribute("data-read", "true");

  // Removing the watch keeps past alerts but stops new ones.
  await page.goto("/app/market");
  await connect(page);
  await panel.getByRole("button", { name: "Remove watch 1" }).click();
  await expect(watches).toHaveCount(0);
  await expect(panel).toContainText("No watches yet.");
});

test("repeat my offer: expired and closed offers prefill the offer form", async ({
  page,
}) => {
  let key = "";
  let now = 0;
  await setup(page, {
    offers: (k, n) => {
      key = k;
      now = n;
      return marketOffers(k, n);
    },
  });
  // Creation and expiry on whole slots, so the lifetimes are exact hours.
  const at = (ms: number) => SLOT_ZERO_MS + Number(slot(ms)) * 1000;
  const expiredAt = at(now - 50 * HOUR);
  const liveAt = at(now - 3 * HOUR);
  // The wallet's own offers: one expired (still open), one live.
  const expired = offer({
    ref: `${"e1".repeat(32)}#0`,
    lender: key,
    principal: "3000",
    interest: "294",
    collateralLovelace: "15000000000",
    durationMs: String(90 * DAY),
    minProtection: "1000",
    maxProtection: "2000",
    maxPremium: "50",
    allowedBorrower: "9".repeat(56),
    createdSlot: slot(expiredAt),
    expiryMs: String(expiredAt + 48 * HOUR),
  });
  const live = offer({
    ref: `${"f2".repeat(32)}#1`,
    lender: key,
    principal: "1200",
    interest: "60",
    collateralLovelace: "4500500000",
    durationMs: String(36 * HOUR),
    minProtection: "0",
    maxProtection: "300",
    maxPremium: "12",
    createdSlot: slot(liveAt),
    expiryMs: String(liveAt + 12 * HOUR),
  });
  let open = [expired, live];
  const positions = () => ({
    address: "",
    paymentKeyHash: key,
    borrowing: [],
    lending: [],
    protecting: [],
    openOffers: open,
    openProtection: [],
    freshness: freshness(),
  });
  let reads = 0;
  await page.route(
    (url) => url.pathname.endsWith("/positions"),
    (route) => {
      reads++;
      return route.fulfill(json(ok(positions())));
    },
  );
  const builds: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/build/")) builds.push(r.url());
  });
  await page.goto("/app/market");
  await connect(page);
  const mine = page.locator("#mine-title").locator("..");
  await expect(mine.locator("[data-own-offer]")).toHaveCount(2);
  // Only the expired one offers a repeat; the live one is still on offer.
  await expect(mine.locator("[data-repeat-offer]")).toHaveCount(1);
  await expect(
    mine.locator(`[data-own-offer="${expired.ref}"] [data-repeat-offer]`),
  ).toBeVisible();

  // The live offer is accepted or cancelled: it leaves the open list and
  // shows under Closed offers, still repeatable.
  open = [expired];
  const before = reads;
  await refresh(page);
  await expect.poll(() => reads).toBeGreaterThan(before);
  await expect(mine.locator("[data-own-offer]")).toHaveCount(1);
  const closed = page.getByTestId("closed-offers");
  await expect(
    closed.locator(`[data-closed-offer="${live.ref}"]`),
  ).toContainText("1,200 tUSDM · 5.00% · 36 h · no longer open");
  await accessible(page);

  // Repeating the closed offer: same terms, a fresh lifetime.
  await closed
    .getByRole("link", { name: /^Repeat this offer of 1,200 tUSDM/ })
    .click();
  await expect(page).toHaveURL(/\/app\/market\/new\?repeat=/);
  const form = page.getByRole("form", { name: "Offer terms" });
  const field = (name: string) => form.locator(`[name="${name}"]`);
  await expect(page.getByTestId("repeat-note")).toContainText(
    "Prefilled from offer f2f2f2f2…f2f2#1 — review before signing.",
  );
  await expect(field("principal")).toHaveValue("1200");
  await expect(field("interest")).toHaveValue("60");
  // 4,500.5 ADA rounds up: never less collateral than before.
  await expect(field("collateralAda")).toHaveValue("4501");
  await expect(field("term")).toHaveValue("36");
  await expect(field("termUnit")).toHaveValue("hours");
  await expect(field("expiryHours")).toHaveValue("12");
  await expect(field("minProtection")).toHaveValue("0");
  await expect(field("maxProtection")).toHaveValue("300");
  await expect(field("maxPremium")).toHaveValue("12");
  await expect(field("depositAda")).toHaveValue("3");
  await expect(page.getByTestId("assistant-draft")).toHaveCount(0);

  // Repeating the expired one from the lender's own positions keeps its
  // borrower restriction; its lifetime is its original 48 hours, from now.
  await page.getByRole("tab", { name: "My Lending Positions" }).click();
  await page
    .getByRole("link", { name: /^Repeat this offer of 3,000 tUSDM/ })
    .click();
  await expect(page.getByTestId("repeat-note")).toContainText(
    "Prefilled from offer e1e1e1e1…e1e1#0 — review before signing.",
  );
  await expect(page.getByTestId("repeat-note")).toContainText(
    `Private offer: only the borrower 99999999…999999 can accept it.`,
  );
  await expect(field("principal")).toHaveValue("3000");
  await expect(field("interest")).toHaveValue("294");
  await expect(field("collateralAda")).toHaveValue("15000");
  await expect(field("term")).toHaveValue("90");
  await expect(field("termUnit")).toHaveValue("days");
  await expect(field("expiryHours")).toHaveValue("48");
  await expect(field("minProtection")).toHaveValue("1000");
  await expect(field("maxProtection")).toHaveValue("2000");
  await expect(field("maxPremium")).toHaveValue("50");
  await expect(page.getByTestId("offer-summary")).toContainText(
    "You lend 3,000 tUSDM for 90 days at 9.80%",
  );
  // Nothing is built until the lender asks for a review.
  expect(builds).toEqual([]);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
});
