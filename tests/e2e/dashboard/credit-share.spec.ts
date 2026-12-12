/**
 * Credit passport sharing: a branded card of the wallet's own record and the
 * public link to it. The record is the shared dashboard scene's.
 */
import { expect, test } from "@playwright/test";
import { accessible, connect } from "../borrow/mock";
import { setup } from "./scene";

test("credit passport: share a card of the record and its public link", async ({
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
  const address = decodeURIComponent(
    new URL(page.url()).pathname.split("/").pop() ?? "",
  );

  await page.getByTestId("share-passport").click();
  const dialog = page.getByTestId("share-dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: "Share your credit passport" }),
  ).toBeVisible();
  // The card carries the page's own reading: eight loans repaid, grade A+.
  const image = dialog.getByTestId("share-image");
  await expect(image).toHaveAttribute("data-grade", "A+");
  await expect(image).toHaveAttribute(
    "alt",
    "Credit passport card: grade A+, 8 loans repaid, 0 defaults",
  );
  await expect(image).toHaveAttribute("src", /^data:image\/png;base64,/);
  const size = await image.evaluate((el: HTMLImageElement) => [
    el.naturalWidth,
    el.naturalHeight,
  ]);
  expect(size).toEqual([1200, 630]);

  // The link is the public passport page of this address.
  await expect(dialog.getByTestId("share-link")).toHaveText(
    `${new URL(page.url()).origin}/app/credit/${encodeURIComponent(address)}`,
  );

  // The image downloads under the address's name.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Download image" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    `credit-passport-${address.slice(-8)}.png`,
  );

  // Copy link confirms.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => undefined },
      configurable: true,
    });
  });
  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(
    dialog.getByRole("button", { name: "Link copied" }),
  ).toBeVisible();

  await accessible(page);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});
