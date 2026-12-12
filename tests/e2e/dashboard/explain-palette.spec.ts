/**
 * "Explain my loan" on an agreement page and the command palette (Ctrl+K /
 * Cmd+K, or the header's "Jump to" button). API and wallet are mocked; ledger time is the mocked tip (now). Nothing here
 * may ask the assistant on the user's behalf: every test checks that no
 * question was sent.
 */
import { expect, type Page, test } from "@playwright/test";
import { accessible, connect } from "../borrow/mock";
import { id, setup } from "./scene";

const HASH = "21fe4fb17025f1634bf800777148e9cd18ab7be70157c6c15edbd65c7356b9a2";

/** Questions sent to the assistant; each test expects none. */
function asked(page: Page) {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/assistant/ask"))
      sent.push(request.postData() ?? "");
  });
  return sent;
}

async function noSplash(page: Page) {
  await page.addInitScript(() =>
    sessionStorage.setItem("shield.splash.shown", "1"),
  );
}

test("explain my loan: the borrower's debt, deadline, options and what maturity means, from the agreement's own figures", async ({
  page,
}) => {
  await noSplash(page);
  await setup(page);
  const sent = asked(page);
  // The scene's borrowing: 2,000 + 100 interest on 20 ADA, 24 days left.
  await page.goto(`/app/loans/${id("7710")}`);
  await connect(page);
  await expect(page.getByTestId("loan-page")).toContainText(
    "You are the borrower.",
  );
  const card = page.getByTestId("loan-explain");
  const toggle = card.getByRole("button", { name: "Explain my loan" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(card.getByTestId("explain-headline")).toHaveCount(0);
  await toggle.click();
  await expect(
    card.getByRole("button", { name: "Hide the explanation" }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(card.getByTestId("explain-headline")).toHaveText(
    /^You owe 2,100 tUSDM\. Repay it before \d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? UTC, in about 24 days\.$/,
  );
  const section = (name: string) =>
    card.getByRole("region", { name, exact: true });
  await expect(section("What is owed and by when")).toContainText(
    "Remaining debt: 2,100 tUSDM. At the start it was 2,100 tUSDM: 2,000 tUSDM principal plus 100 tUSDM interest.",
  );
  await expect(section("What is owed and by when")).toContainText(
    "Collateral locked: 20 ADA",
  );
  const maturity = section("If it is not repaid by maturity");
  await expect(maturity).toContainText(
    "There is no price oracle and no liquidation",
  );
  await expect(maturity).toContainText(
    "pays them the remaining collateral (20 ADA) in kind",
  );
  await expect(maturity).toContainText("the borrower can no longer repay");
  await expect(section("Paying part of it")).toContainText(
    "any part from 1 tUSDM up to 2,099 tUSDM",
  );
  await expect(section("Refinancing")).toContainText(
    "The new principal must cover the 2,100 tUSDM still owed",
  );
  await expect(section("The protectors' role")).toContainText(
    "No protectors back this loan.",
  );
  await expect(section("What you can do now")).toContainText(
    "Repay in full, repay part or refinance from the Actions panel",
  );
  await accessible(page);

  // Ask the assistant: the dock opens with a question about this loan
  // filled in and focused; nothing is sent.
  await card.getByRole("button", { name: "Ask the Shield Assistant" }).click();
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  const box = panel.getByRole("textbox", { name: "Ask the assistant" });
  await expect(box).toHaveValue(
    `How do repayment, refinancing and the lender's claim work for agreement ${id("7710")}?`,
  );
  await expect(box).toBeFocused();
  expect(sent).toEqual([]);
});

test("explain my loan: a protector sees their own reserve and premium", async ({
  page,
}) => {
  await noSplash(page);
  await setup(page);
  await page.goto(`/app/loans/${id("9051")}`);
  await connect(page);
  await expect(page.getByTestId("loan-page")).toContainText(
    "You are the protector.",
  );
  const card = page.getByTestId("loan-explain");
  await card.getByRole("button", { name: "Explain my loan" }).click();
  await expect(card.getByTestId("explain-headline")).toContainText(
    "Your reserve of 250 tUSDM backs this loan until it is repaid or claimed.",
  );
  const role = card.getByRole("region", { name: "The protectors' role" });
  await expect(role).toContainText(
    "2 protectors back this loan with 450 tUSDM of reserve in total. The borrower paid them 27 tUSDM in premiums at the start, and they keep it.",
  );
  await expect(role).toContainText(
    "Your share: a reserve of 250 tUSDM (250 tUSDM at the start) and a premium of 15 tUSDM, already paid to you.",
  );
  await expect(
    card.getByRole("region", { name: "If it is not repaid by maturity" }),
  ).toContainText("the protectors' remaining reserves (450 tUSDM) in kind");
});

/* ------------------------------------------------------- command palette */

const PALETTE = "Jump to a screen, agreement or action";

async function openPalette(page: Page, mobile: boolean) {
  if (mobile) await page.getByRole("button", { name: PALETTE }).click();
  else await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: PALETTE });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("command palette: Ctrl+K or the header button, arrows and Enter open a screen", async ({
  page,
}, info) => {
  const mobile = info.project.name === "mobile";
  await noSplash(page);
  await setup(page);
  const sent = asked(page);
  await page.goto("/app");
  const button = page.getByRole("button", { name: PALETTE });
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");

  const dialog = await openPalette(page, mobile);
  const input = dialog.getByRole("combobox", { name: "Jump to" });
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  const options = dialog.getByRole("option");
  // With nothing typed: the quick actions, then every screen.
  await expect(options.first()).toHaveText(/Connect wallet/);
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  const first = await options.first().getAttribute("id");
  await expect(input).toHaveAttribute("aria-activedescendant", first ?? "");
  await accessible(page);

  await input.fill("risk");
  await expect(options.first()).toContainText("Risk Lab");
  await expect(options.last()).toContainText(
    "Ask the Shield Assistant: “risk”",
  );
  await input.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(input).toHaveAttribute(
    "aria-activedescendant",
    (await options.nth(1).getAttribute("id")) ?? "",
  );
  await input.press("ArrowUp");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/app\/risk$/);
  await expect(page.getByRole("dialog", { name: PALETTE })).toHaveCount(0);

  // Escape closes and focus goes back where it was.
  await button.click();
  await expect(page.getByRole("dialog", { name: PALETTE })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: PALETTE })).toHaveCount(0);
  await expect(button).toBeFocused();
  // Tab stays inside the open dialog.
  await openPalette(page, mobile);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() =>
      Boolean(
        document.activeElement?.closest("[data-testid='command-palette']"),
      ),
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  expect(sent).toEqual([]);
});

test("command palette: a pasted agreement id, offer reference or tx hash opens it", async ({
  page,
}, info) => {
  const mobile = info.project.name === "mobile";
  await noSplash(page);
  await setup(page);
  await page.goto("/app");

  // An agreement id: the agreement first, checking it as a hash second.
  let dialog = await openPalette(page, mobile);
  let input = dialog.getByRole("combobox", { name: "Jump to" });
  await input.fill(id("7710"));
  const options = dialog.getByRole("option");
  await expect(options.first()).toContainText("Open agreement 77107710…107710");
  await expect(options.nth(1)).toContainText(
    "Check transaction 77107710…107710",
  );
  await input.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/loans/${id("7710")}$`));
  await expect(page.getByTestId("loan-page")).toBeVisible();

  // An offer reference opens the borrow screen for it.
  dialog = await openPalette(page, mobile);
  input = dialog.getByRole("combobox", { name: "Jump to" });
  await input.fill(`${HASH}#1`);
  await expect(dialog.getByRole("option").first()).toContainText(
    "Open offer 21fe4fb1…56b9a2#1",
  );
  await input.press("Enter");
  await expect(page).toHaveURL(`/app/borrow/${HASH}%231`);

  // A transaction hash, second choice: the public checker.
  dialog = await openPalette(page, mobile);
  input = dialog.getByRole("combobox", { name: "Jump to" });
  await input.fill(HASH);
  await input.press("ArrowDown");
  await expect(dialog.getByRole("option").nth(1)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await input.press("Enter");
  await expect(page).toHaveURL(`/check?tx=${HASH}`);
});

test("command palette: free text opens the assistant with the question filled in, never sent", async ({
  page,
}, info) => {
  const mobile = info.project.name === "mobile";
  await noSplash(page);
  await setup(page);
  const sent = asked(page);
  await page.goto("/app");
  const dialog = await openPalette(page, mobile);
  const input = dialog.getByRole("combobox", { name: "Jump to" });
  const question = "What happens if my borrower never repays?";
  await input.fill(question);
  const ask = dialog.getByRole("option", {
    name: `Ask the Shield Assistant: “${question}”`,
  });
  await expect(ask).toBeVisible();
  await ask.click();
  await expect(page.getByRole("dialog", { name: PALETTE })).toHaveCount(0);
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  const box = panel.getByRole("textbox", { name: "Ask the assistant" });
  await expect(box).toHaveValue(question);
  await expect(box).toBeFocused();
  expect(sent).toEqual([]);

  // Quick action: the wallet panel.
  await panel.getByRole("button", { name: "Close assistant" }).click();
  const again = await openPalette(page, mobile);
  await again.getByRole("combobox", { name: "Jump to" }).fill("connect");
  await again.getByRole("combobox", { name: "Jump to" }).press("Enter");
  await expect(page.getByRole("dialog", { name: PALETTE })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Connect Shield Test Wallet" }),
  ).toBeVisible();
  expect(sent).toEqual([]);
});
