/**
 * The guided demo tour: started from the home page with no wallet, it
 * switches the tab to the demo account (made-up data answered in the page,
 * no server) and walks the story screen by screen. Each step lands on its
 * screen, highlights its element and shows a card; Back, the arrow keys,
 * Finish, Exit and Esc all work, and nothing is signed.
 */
import { expect, type Page, test } from "@playwright/test";
import { accessible } from "../borrow/mock";

const HASH = "[0-9a-f]{64}";
const OFFER = `${HASH}(%23|#)0`;

const STEPS = [
  { id: "market", title: "The lending market", url: /\/app\/market$/ },
  {
    id: "offer",
    title: "One offer, its full cost",
    url: new RegExp(`/app/market\\?offer=${OFFER}$`),
  },
  {
    id: "borrow",
    title: "Borrow with protection",
    url: new RegExp(`/app/borrow/${OFFER}$`),
  },
  {
    id: "xray",
    title: "Review before you sign",
    url: new RegExp(`/app/borrow/${OFFER}$`),
  },
  {
    id: "protection",
    title: "Protectors and their premiums",
    url: /\/app\/protection$/,
  },
  {
    id: "repay",
    title: "Repaying a loan",
    url: new RegExp(`/app/loans/${HASH}/repay$`),
  },
  { id: "positions", title: "All your positions", url: /\/app\/portfolio$/ },
  {
    id: "credit",
    title: "Your credit passport",
    url: /\/app\/credit\/addr_test1[0-9a-z]+$/,
  },
] as const;

/** The highlighted element of each step, as the page renders it. */
const TARGET: Record<(typeof STEPS)[number]["id"], string> = {
  market: '[data-testid="offer-list"]',
  offer: '[data-testid="offer-detail"]',
  borrow: '[data-testid="borrow-providers"]',
  xray: '[aria-labelledby="steps-title"]',
  protection: "#protection-view",
  repay: '[data-testid="releases"]',
  positions: '[aria-labelledby="table-title"]',
  credit: '[data-testid="share-passport"]',
};

const card = (page: Page) => page.getByTestId("tour-card");

async function onStep(page: Page, index: number) {
  const step = STEPS[index];
  if (!step) throw new Error(`No step ${index}`);
  await expect(page).toHaveURL(step.url);
  const dialog = page.getByRole("dialog", { name: step.title });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-step", step.id);
  await expect(page.getByTestId("tour-counter")).toHaveText(
    `Step ${index + 1} of ${STEPS.length}`,
  );
  // The card takes focus, and its element is found and highlighted.
  await expect(dialog).toBeFocused();
  await expect(dialog).toHaveAttribute("data-target", "found");
  await expect(page.getByTestId("tour-spotlight")).toBeVisible();
  await expect(page.locator(TARGET[step.id]).first()).toBeVisible();
  // Screen readers hear the change.
  await expect(
    page.getByRole("status").filter({ hasText: "Tour step" }),
  ).toHaveText(`Tour step ${index + 1} of ${STEPS.length}: ${step.title}.`);
}

test("demo tour: walks the story from the market to the credit passport", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByTestId("tour-start-home").click();

  // The tab is now the demo account, said on every screen.
  await onStep(page, 0);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await expect(card(page)).toContainText(
    "Made-up demo data on the Preprod testnet. Nothing is signed or sent.",
  );
  await expect(page.getByTestId("tour-back")).toBeDisabled();
  if (info.project.name === "mobile") {
    // Docked to the bottom of a phone screen, full width.
    const box = await card(page).boundingBox();
    const view = page.viewportSize();
    expect(box && view).toBeTruthy();
    if (box && view) {
      expect(box.y + box.height).toBeGreaterThan(view.height - 20);
      expect(box.width).toBeGreaterThan(view.width - 40);
    }
  }
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);

  // Next through the borrowing steps, then Back once and forward again.
  await page.getByTestId("tour-next").click();
  await onStep(page, 1);
  await page.getByTestId("tour-next").click();
  await onStep(page, 2);
  await page.getByTestId("tour-back").click();
  await onStep(page, 1);
  // The arrow keys move too while the card has focus.
  await page.keyboard.press("ArrowRight");
  await onStep(page, 2);

  for (let i = 3; i < STEPS.length; i += 1) {
    await page.getByTestId("tour-next").click();
    await onStep(page, i);
  }

  // The last step finishes the tour on the passport.
  await expect(page.getByTestId("tour-next")).toHaveText("Finish");
  await page.getByTestId("tour-next").click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId("tour-spotlight")).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/credit\/addr_test1/);
  expect(
    await page.evaluate(() => sessionStorage.getItem("shield.tour")),
  ).toBeNull();
});

test("demo tour: restarts from the demo banner, survives a reload and Esc exits", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("tour-start-home").click();
  await onStep(page, 0);
  await page.getByTestId("tour-next").click();
  await onStep(page, 1);

  // A reload keeps the step.
  await page.reload();
  await onStep(page, 1);

  // Esc leaves the tour, and demo mode stays on.
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId("demo-banner")).toBeVisible();

  // The banner starts it again from the first step, without a reload.
  await page.getByTestId("tour-start").click();
  await onStep(page, 0);
  await expect(page.getByTestId("tour-start")).toHaveCount(0);

  // Exit closes it too.
  await page.getByTestId("tour-exit").click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId("tour-start")).toBeVisible();
});
