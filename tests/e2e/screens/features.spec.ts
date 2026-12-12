/**
 * FEATURES.md images: each feature in the demo account (made-up data, no
 * wallet or API needed), cropped to its card where it has one, into
 * docs/images/features/. Run with `node scripts/readme-screens.mjs -g features`
 * after a client build.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Page, test } from "@playwright/test";

const out = fileURLToPath(
  new URL("../../../docs/images/features/", import.meta.url),
);
mkdirSync(out, { recursive: true });

const LOAN: string =
  "/app/loans/4230eee618cebaed52336c23624dc3a81125625d05e2317b27707e11e5f75605";

/** Hide the demo banner and the assistant button so they cover nothing. */
async function tidy(page: Page) {
  await page.addStyleTag({
    content:
      '[data-testid="demo-banner"],[data-testid="assistant-open"]{display:none!important}',
  });
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await tidy(page);
  await page.waitForTimeout(2200);
}

async function view(page: Page, slug: string) {
  await page.screenshot({ path: `${out}${slug}.png` });
}

/** The card holding the heading that starts with `name`, or the viewport. */
async function card(page: Page, slug: string, name: string) {
  const found = await page.evaluate((name) => {
    const heading = [
      ...document.querySelectorAll<HTMLElement>("h1,h2,h3"),
    ].find((h) => h.innerText.trim().startsWith(name));
    if (!heading) return false;
    let el: HTMLElement | null = heading.parentElement;
    while (el && el !== document.body) {
      const style = getComputedStyle(el);
      const radius = Number.parseFloat(style.borderTopLeftRadius) || 0;
      const box = el.getBoundingClientRect();
      if (
        (el.tagName === "SECTION" ||
          el.tagName === "ARTICLE" ||
          radius >= 14) &&
        box.height > heading.getBoundingClientRect().height * 2.5
      ) {
        el.setAttribute("data-shot", "1");
        return true;
      }
      el = el.parentElement;
    }
    return false;
  }, name);
  if (!found) {
    console.log(`MISSING ${slug}: ${name}`);
    return view(page, slug);
  }
  const target = page.locator('[data-shot="1"]').first();
  await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await target.screenshot({ path: `${out}${slug}.png` });
  await page.evaluate(() =>
    document.querySelectorAll("[data-shot]").forEach((e) => {
      e.removeAttribute("data-shot");
    }),
  );
}

/** An element by its test id, scrolled into view. */
async function byId(page: Page, slug: string, id: string) {
  const target = page.getByTestId(id).first();
  if (!(await target.count())) {
    console.log(`MISSING ${slug}: ${id}`);
    return;
  }
  await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await target.screenshot({ path: `${out}${slug}.png` });
}

test("features", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop images only");
  test.setTimeout(900_000);

  // Before demo mode: the Get started checklist of a new visitor.
  await open(page, "/app");
  await card(page, "get-started", "Get started");

  await open(page, "/app?demo=1");
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(700);
  await view(page, "command-palette");
  await page.keyboard.press("Escape");

  await open(page, "/app/market");
  await card(page, "rate-curve", "Rate Curve");
  await byId(page, "offer-watch", "offer-watch");
  await open(page, "/app/market/new");
  await card(page, "offer-ladder", "Plan a ladder");
  await open(page, "/app/positions");
  await card(page, "bond-screen", "Active Listings");
  await open(page, "/app/protection");
  await card(page, "protection-basket", "Protect a basket");
  await card(page, "exposure", "Your Exposure");
  await open(page, "/app/requests");
  await view(page, "request-board");
  await open(page, "/app/portfolio");
  const monthly = page.getByRole("button", { name: "Show monthly chart" });
  if (await monthly.count()) {
    await monthly.click();
    await page.waitForTimeout(1500);
  }
  await card(page, "monthly-flows", "Income and Flows by Month");
  await card(page, "year-summary", "Year Summary");
  await open(page, "/app/report");
  await view(page, "treasury-desk");
  await open(page, "/app/digest");
  await view(page, "digest");
  await open(page, LOAN);
  await card(page, "explain-loan", "In plain words");
  await card(page, "timeline", "Timeline");
  // A loan the demo wallet is still repaying, for the planner and extend card.
  await open(page, "/app/portfolio");
  const loans = await page
    .locator('a[href*="/app/loans/"]')
    .evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")))]);
  for (const href of loans) {
    await open(page, href ?? LOAN);
    if (await page.getByTestId("repayment-plan").count()) {
      await byId(page, "repayment-plan", "repayment-plan");
      await byId(page, "extend-loan", "extend-loan");
      break;
    }
  }
  await open(page, "/app/present");
  await view(page, "presenter");

  const address = await page
    .goto("/app")
    .then(() => page.waitForTimeout(2000))
    .then(() =>
      page.locator('a[href*="/app/credit/"]').first().getAttribute("href"),
    );
  await open(page, address ?? "/app/credit");
  await page.getByTestId("share-passport").click();
  await page.waitForTimeout(1500);
  await page.getByTestId("share-dialog").screenshot({
    path: `${out}share-passport.png`,
  });
  await page.keyboard.press("Escape");

  await open(page, "/app/market");
  const tip = page
    .getByRole("button", { name: /ADA collateral|collateral/i })
    .first();
  if (await tip.count()) {
    await tip.click();
    await page.waitForTimeout(700);
  }
  await view(page, "glossary");

  await open(page, "/");
  await card(page, "calculator", "Earn with protection");
  await open(page, "/check");
  await view(page, "tx-checker");
  await open(page, "/leaderboard");
  await view(page, "leaderboard");
  await open(page, "/reserves");
  await view(page, "reserves");
  await open(page, "/status");
  await view(page, "status");
  await open(page, "/business");
  await card(page, "business-simulator", "Revenue simulator");
  await open(page, "/stories");
  await view(page, "stories");

  await page.goto("/app");
  await page.waitForTimeout(2000);
  await page.getByTestId("tour-start").click();
  await page.waitForTimeout(1500);
  await tidy(page);
  await view(page, "demo-tour");
  await page.getByRole("button", { name: "Exit", exact: true }).first().click();
  await page.waitForTimeout(800);

  await open(page, "/app/portfolio");
  await page
    .getByTestId("language-picker")
    .locator("select")
    .first()
    .selectOption("ar");
  await page.waitForTimeout(1500);
  await view(page, "languages");
  await page
    .getByTestId("language-picker")
    .locator("select")
    .first()
    .selectOption("en");
});
