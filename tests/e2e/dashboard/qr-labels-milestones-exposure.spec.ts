/**
 * QR codes on share links, address labels, milestone cards and the
 * protector's exposure. The record is the shared dashboard scene's; the
 * exposure test serves its own protected loans; labels live in this
 * browser's storage only.
 */
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { accessible, connect, freshness, loanView, ok } from "../borrow/mock";
import { TestWallet } from "../wallet/harness";
import { coverage, DAY, HOUR, id, role, setup, txOf, xrayScene } from "./scene";

const walletKey = () =>
  Buffer.from(
    new TestWallet("7".repeat(64), "http://127.0.0.1:9/").keyHash,
  ).toString("hex");

const BORROWER = "2".repeat(56);
const SHORT_BORROWER = "22222222…222222";
/** Another member's passport, whose payment key is the scene's borrower. */
const OTHER =
  "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae";

async function openOwnPassport(page: Page, mobile: boolean) {
  await page.goto("/app");
  await connect(page);
  if (mobile)
    await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("link", { name: "Credit Passport", exact: true })
    .locator("visible=true")
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/credit\/addr_test1/);
  return decodeURIComponent(
    new URL(page.url()).pathname.split("/").pop() ?? "",
  );
}

async function mockClipboard(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => undefined },
      configurable: true,
    });
  });
}

test("share links carry QR codes: passport, invite and a checked transaction", async ({
  page,
}, info) => {
  const { borrow, options } = xrayScene();
  await setup(page, options);
  const address = await openOwnPassport(page, info.project.name === "mobile");
  const origin = new URL(page.url()).origin;
  const passport = `${origin}/app/credit/${encodeURIComponent(address)}`;

  await page.getByTestId("share-passport").click();
  const dialog = page.getByTestId("share-dialog");
  await expect(dialog).toBeVisible();

  // The passport link as a QR code: SVG with a quiet zone, named by its URL.
  const qr = dialog.getByTestId("passport-qr");
  await expect(qr).toHaveAttribute("data-value", passport);
  await expect(
    qr.getByRole("img", { name: `QR code of the passport link: ${passport}` }),
  ).toBeVisible();
  const version = Number(await qr.getAttribute("data-version"));
  expect(version).toBeGreaterThanOrEqual(1);
  expect(version).toBeLessThanOrEqual(10);
  await expect(qr).toHaveAttribute("data-modules", String(17 + 4 * version));
  // The top-left finder starts four modules in: the quiet zone.
  expect(
    await qr.getByTestId("passport-qr-svg").locator("path").getAttribute("d"),
  ).toMatch(/^M4 4h7v1h-7z/);
  await expect(qr).toContainText("Scan to open the passport link");

  const [png] = await Promise.all([
    page.waitForEvent("download"),
    qr
      .getByRole("button", { name: "Download QR (PNG) of the passport link" })
      .click(),
  ]);
  expect(png.suggestedFilename()).toBe(
    `credit-passport-qr-${address.slice(-8)}.png`,
  );
  const pngBytes = await readFile(await png.path());
  expect(
    [...pngBytes.subarray(1, 4)].map((b) => String.fromCharCode(b)).join(""),
  ).toBe("PNG");

  // The invite link has its own code, and follows the checkbox.
  const invite = dialog.getByTestId("invite-friend");
  const inviteLink =
    (await invite.getByTestId("invite-link").textContent()) ?? "";
  const inviteQr = invite.getByTestId("invite-qr");
  await expect(inviteQr).toHaveAttribute("data-value", inviteLink);
  const [svg] = await Promise.all([
    page.waitForEvent("download"),
    inviteQr
      .getByRole("button", { name: "Download QR (SVG) of the invite link" })
      .click(),
  ]);
  expect(svg.suggestedFilename()).toMatch(
    /^cushionlend-invite-[0-9a-z]{8}\.svg$/,
  );
  const svgText = await readFile(await svg.path(), "utf8");
  expect(svgText).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  // The URL is the file's title, escaped: "&from=" becomes "&amp;from=".
  expect(svgText).toContain(
    `<title>${inviteLink.replaceAll("&", "&amp;")}</title>`,
  );
  await invite.getByTestId("invite-with-record").uncheck();
  await expect(inviteQr).toHaveAttribute(
    "data-value",
    (await invite.getByTestId("invite-link").textContent()) ?? "",
  );
  await expect(inviteQr).not.toHaveAttribute("data-value", /from=/);
  // The existing buttons keep their names.
  await expect(
    dialog.getByRole("button", { name: "Download image" }),
  ).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Copy link" })).toHaveCount(
    1,
  );
  await accessible(page);
  await dialog.getByRole("button", { name: "Close" }).click();

  // The check page's share box.
  await page.goto(`/check?tx=${borrow.txHash}`);
  const link = `${origin}/check?tx=${borrow.txHash}`;
  await expect(page.getByTestId("share-link")).toHaveValue(link);
  const checkQr = page.getByTestId("check-qr");
  await expect(checkQr).toHaveAttribute("data-value", link);
  await expect(
    checkQr.getByRole("img", { name: `QR code of the share link: ${link}` }),
  ).toBeVisible();
  const [checkSvg] = await Promise.all([
    page.waitForEvent("download"),
    checkQr
      .getByRole("button", { name: "Download QR (SVG) of the share link" })
      .click(),
  ]);
  expect(checkSvg.suggestedFilename()).toBe(
    `cushionlend-check-${borrow.txHash.slice(0, 10)}.svg`,
  );
  await expect(
    page.getByRole("button", { name: "Copy share link" }),
  ).toHaveCount(1);
  await accessible(page);
});

test("address labels: name a counterparty once, see it everywhere, export and import", async ({
  page,
}) => {
  await setup(page);
  await page.route(`**/api/v1/credit/${OTHER}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({
          address: OTHER,
          paymentKeyHash: BORROWER,
          coverage,
          truncated: false,
          borrower: role([]),
          lender: role([]),
          protector: role([]),
          limitations: [],
        }),
      ),
    }),
  );

  // The loan page: the borrower is labelled; the lender is this wallet.
  await page.goto(`/app/loans/${id("3482")}`);
  await connect(page);
  const borrower = page.getByTestId("loan-borrower");
  await expect(borrower).toContainText(SHORT_BORROWER);
  await expect(page.getByTestId("loan-lender")).toContainText("You");
  await expect(
    page.getByTestId("loan-lender").getByRole("button", { name: "Label" }),
  ).toHaveCount(0);
  await borrower.getByRole("button", { name: "Label", exact: true }).click();
  const field = borrower.getByRole("textbox", {
    name: `Label for the borrower ${SHORT_BORROWER}`,
  });
  await expect(field).toBeFocused();
  // Markup is refused and said so on the field.
  await field.fill("<b>Ali</b>");
  await borrower.getByRole("button", { name: "Save label" }).click();
  await expect(borrower.getByRole("alert")).toHaveText(
    "Labels cannot contain < or >.",
  );
  await expect(field).toHaveAttribute("aria-invalid", "true");
  // Escape leaves without saving.
  await field.press("Escape");
  await expect(borrower.getByTestId("label-text")).toHaveCount(0);
  await borrower.getByRole("button", { name: "Label", exact: true }).click();
  await borrower
    .getByRole("textbox", { name: `Label for the borrower ${SHORT_BORROWER}` })
    .fill("  Ali –   borrower ");
  await page.keyboard.press("Enter");
  await expect(borrower.getByTestId("label-text")).toHaveText("Ali – borrower");
  // The address stays beside the label.
  await expect(borrower).toContainText(SHORT_BORROWER);
  await expect(
    borrower.getByRole("button", { name: "Edit label" }),
  ).toBeFocused();
  const stored = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("shield.labels.v1.preprod.addr_test1"))
      .map((k) => localStorage.getItem(k)),
  );
  expect(stored).toHaveLength(1);
  expect(JSON.parse(stored[0] ?? "{}")).toEqual({
    v: 1,
    labels: [{ subject: BORROWER, label: "Ali – borrower" }],
  });
  await accessible(page);

  // Notifications name the other side of each agreement.
  await page.goto("/app/notifications");
  await connect(page);
  const lent = page
    .locator(
      `[data-notification="tx:${txOf("f", id("3482"))}:agreement-updated"]`,
    )
    .getByTestId("notification-party");
  await expect(lent).toContainText("With the borrower");
  await expect(lent.getByTestId("label-text")).toHaveText("Ali – borrower");
  await expect(lent).toContainText(SHORT_BORROWER);
  const borrowed = page
    .locator(
      `[data-notification="tx:${txOf("c", id("7710"))}:agreement-created"]`,
    )
    .getByTestId("notification-party");
  await expect(borrowed).toContainText("With the lender");
  await expect(borrowed).toContainText("11111111…111111");

  // Another member's passport: the header names the key with its label.
  await page.goto(`/app/credit/${OTHER}`);
  await connect(page);
  const holder = page.getByTestId("passport-holder");
  await expect(holder.getByTestId("label-text")).toHaveText("Ali – borrower");
  await expect(holder).toContainText(SHORT_BORROWER);
  await expect(page.getByTestId("milestone-card")).toHaveCount(0);

  // Settings: export, import (merging, skipping invalid), wrong network.
  await page.goto("/app/settings");
  await connect(page);
  const panel = page.getByTestId("labels-panel");
  await expect(panel.locator("li")).toHaveCount(1);
  const [exported] = await Promise.all([
    page.waitForEvent("download"),
    panel.getByRole("button", { name: "Export labels" }).click(),
  ]);
  expect(exported.suggestedFilename()).toBe("cushionlend-labels-preprod.json");
  expect(JSON.parse(await readFile(await exported.path(), "utf8"))).toEqual({
    format: "cushionlend-shield-labels",
    version: 1,
    network: "preprod",
    labels: [{ subject: BORROWER, label: "Ali – borrower" }],
  });
  const file = (network: string, labels: unknown[]) => ({
    name: "labels.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "cushionlend-shield-labels",
        version: 1,
        network,
        labels,
      }),
    ),
  });
  await panel.getByTestId("labels-import").setInputFiles(
    file("preprod", [
      { subject: "4".repeat(56), label: "Dana – protector" },
      { subject: "5".repeat(56), label: "<script>alert(1)</script>" },
    ]),
  );
  await expect(panel.getByTestId("labels-status")).toHaveText(
    "Imported: 1 label added, 0 labels updated, 1 skipped (invalid or over the limit).",
  );
  await expect(panel.locator("li")).toHaveCount(2);
  await expect(panel).not.toContainText("<script>");
  await panel
    .getByTestId("labels-import")
    .setInputFiles(file("mainnet", [{ subject: BORROWER, label: "Mallory" }]));
  await expect(panel.getByTestId("labels-status")).toHaveText(
    "These labels are for mainnet; this app is on preprod.",
  );
  await expect(panel).not.toContainText("Mallory");
  await panel
    .getByRole("button", { name: "Delete label Dana – protector" })
    .click();
  await expect(panel.locator("li")).toHaveCount(1);
  await expect(panel.getByTestId("labels-status")).toHaveText(
    "Deleted “Dana – protector”.",
  );
  await accessible(page);
});

test("milestones: the latest from the wallet's own record, as a card to share", async ({
  page,
}, info) => {
  await setup(page);
  // Agreement details the page reads; the eight repaid loans are only in
  // the history, so only the reserve check reads them.
  const repaidIds = Array.from({ length: 8 }, (_, i) => id(`2930${i}`));
  const detailReads: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith("/api/v1/loans/"))
      detailReads.push(decodeURIComponent(path.split("/").pop() ?? ""));
  });
  const address = await openOwnPassport(page, info.project.name === "mobile");
  const origin = new URL(page.url()).origin;
  await mockClipboard(page);

  // From the history alone: eight loans repaid (steps 1, 3 and 5), 9051
  // protected 5 hours ago, and the earliest lender agreement, 3482.
  const card = page.getByTestId("milestone-card");
  await expect(card).toHaveAttribute("data-milestone", "first-protected");
  await expect(
    card.getByRole("heading", { name: "You reached a milestone" }),
  ).toBeVisible();
  await expect(card.getByTestId("milestone-headline")).toHaveText(
    /^First loan protected · [A-Z][a-z]{2} \d{1,2}, \d{4}$/,
  );
  await expect(card.getByTestId("milestone-list").locator("li")).toHaveCount(4);
  expect(
    await card
      .getByTestId("milestone-list")
      .locator("li")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-milestone"))),
  ).toEqual(["first-funded", "repaid-5", "repaid-3", "repaid-1"]);
  const funded = card.locator('[data-milestone="first-funded"]');
  await expect(funded).toHaveAttribute("data-loan", id("3482"));
  await expect(card).not.toContainText("1,000 tUSDM protected");

  // The branded image, at the size social sites preview.
  const image = card.getByTestId("milestone-image");
  await expect(image).toHaveAttribute("src", /^data:image\/png;base64,/);
  // Loading the passport read no agreement only the history names.
  expect(detailReads.filter((x) => repaidIds.includes(x))).toEqual([]);

  // Asked for, the reserve check reads each agreement once: 3482 was
  // bought, so the first offer funded is 51a9, 26 hours ago; 250 tUSDM
  // of reserve is short of the 1,000 milestone.
  await card.getByRole("button", { name: "Check reserve milestones" }).click();
  await expect(card.getByTestId("milestone-refine-status")).toHaveText(
    "Checked against each agreement's reserve amounts.",
  );
  await expect(funded).toHaveAttribute("data-loan", id("51a9"));
  await expect(card).toHaveAttribute("data-milestone", "first-protected");
  await expect(card).not.toContainText("1,000 tUSDM protected");
  await expect(
    card.getByRole("button", { name: "Check reserve milestones" }),
  ).toHaveCount(0);
  expect(
    [...new Set(detailReads.filter((x) => repaidIds.includes(x)))].sort(),
  ).toEqual([...repaidIds].sort());
  await expect(image).toHaveAttribute(
    "alt",
    /^Milestone card: First loan protected, [A-Z][a-z]{2} \d{1,2}, \d{4}$/,
  );
  expect(
    await image.evaluate((el: HTMLImageElement) => [
      el.naturalWidth,
      el.naturalHeight,
    ]),
  ).toEqual([1200, 630]);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    card.getByRole("button", { name: "Download milestone image" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    `cushionlend-milestone-first-protected-${address.slice(-8)}.png`,
  );

  // The link shared is the passport, where the record can be checked.
  await expect(card.getByTestId("milestone-link")).toHaveText(
    `${origin}/app/credit/${encodeURIComponent(address)}`,
  );
  await card.getByRole("button", { name: "Copy passport link" }).click();
  await expect(
    card.getByRole("button", { name: "Passport link copied" }),
  ).toBeVisible();
  await accessible(page);
});

test("protector exposure: per borrower and maturity, concentration and the worst case", async ({
  page,
}) => {
  await setup(page);
  const key = walletKey();
  const now = Date.now();
  const A = BORROWER;
  const B = "5".repeat(56);
  const C = "6".repeat(56);
  const protecting = [
    loanView({
      id: id("e1a1"),
      borrower: A,
      protectors: [{ key, reserve: 600n, premium: 30n }],
      startedAtMs: BigInt(now - 2 * DAY),
      maturityMs: BigInt(now + 5 * DAY),
    }),
    loanView({
      id: id("e2a2"),
      borrower: A,
      protectors: [
        { key, reserve: 200n, premium: 12n },
        { key: "4".repeat(56), reserve: 100n, premium: 6n },
      ],
      startedAtMs: BigInt(now - 2 * DAY),
      maturityMs: BigInt(now + 20 * DAY),
    }),
    loanView({
      id: id("e3b3"),
      borrower: B,
      protectors: [{ key, reserve: 150n, premium: 9n }],
      startedAtMs: BigInt(now - 2 * DAY),
      maturityMs: BigInt(now + 45 * DAY),
    }),
    loanView({
      id: id("e4c4"),
      borrower: C,
      protectors: [{ key, reserve: 50n, premium: 4n }],
      startedAtMs: BigInt(now - 20 * DAY),
      maturityMs: BigInt(now - HOUR),
    }),
  ];
  await page.route("**/api/v1/wallet/*/positions", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({
          address: "",
          paymentKeyHash: key,
          borrowing: [],
          lending: [],
          protecting,
          openOffers: [],
          openProtection: [],
          freshness: freshness(),
        }),
      ),
    }),
  );
  await page.goto("/app/protection");
  await connect(page);

  const panel = page.getByRole("region", { name: "Your Exposure" });
  // 600 + 200 + 150 + 50: the other protector's 100 is not this wallet's.
  await expect(panel.getByTestId("exposure-total")).toContainText(
    "1,000 tUSDM",
  );
  await expect(panel.getByTestId("exposure-total")).toContainText(
    "4 loans · 3 borrowers",
  );
  await expect(panel.getByTestId("exposure-premiums")).toContainText(
    "55 tUSDM",
  );
  await expect(panel.getByTestId("exposure-premiums")).toContainText(
    "5.50% of reserves at risk",
  );
  await expect(panel.getByTestId("exposure-largest")).toContainText("80.00%");
  await expect(panel.getByTestId("exposure-worst")).toContainText("−800 tUSDM");
  await expect(panel.getByTestId("exposure-worst")).toContainText(
    "42 tUSDM of premiums kept, net −758 tUSDM",
  );

  // Per borrower, largest first, the concentrated one flagged.
  const rows = panel.locator("[data-exposure-borrower]");
  await expect(rows).toHaveCount(3);
  expect(
    await rows.evaluateAll((els) =>
      els.map((e) => [
        e.getAttribute("data-exposure-borrower"),
        e.getAttribute("data-share"),
        e.getAttribute("data-concentrated"),
      ]),
    ),
  ).toEqual([
    [A, "80.00%", "true"],
    [B, "15.00%", "false"],
    [C, "5.00%", "false"],
  ]);
  await expect(rows.first()).toContainText(
    "2 loans · 800 tUSDM at risk · 42 tUSDM premiums",
  );

  // Per maturity window.
  const share = (w: string) =>
    panel.locator(`[data-window="${w}"]`).getAttribute("data-share");
  expect(await share("matured")).toBe("5.00%");
  expect(await share("week")).toBe("60.00%");
  expect(await share("month")).toBe("20.00%");
  expect(await share("quarter")).toBe("15.00%");
  expect(await share("later")).toBe("0.00%");
  await expect(panel.locator('[data-window="week"]')).toContainText(
    "600 tUSDM",
  );

  // Warnings, each with an icon and a label.
  const concentration = panel.locator('[data-warning="concentration"]');
  await expect(concentration).toContainText("Concentration:");
  await expect(concentration).toContainText(
    `one borrower, ${SHORT_BORROWER}, holds 80.00% of your reserves at risk (800 tUSDM), above the 40.00% guide.`,
  );
  await expect(panel.locator('[data-warning="matured"]')).toContainText(
    "1 loan with 50 tUSDM of your reserve is past maturity",
  );

  // A label set here names the borrower in the warning too.
  await rows
    .first()
    .getByRole("button", { name: "Label", exact: true })
    .click();
  await rows
    .first()
    .getByRole("textbox", { name: `Label for the borrower ${SHORT_BORROWER}` })
    .fill("Ali");
  await page.keyboard.press("Enter");
  await expect(concentration).toContainText(
    `one borrower, Ali (${SHORT_BORROWER}), holds 80.00%`,
  );
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
});
