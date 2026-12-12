/**
 * Languages: the picker in the app header and the public header, curated
 * translations (Arabic right to left, Spanish), the choice kept between
 * visits, and on-device machine translation for any other language through
 * the browser's Translator API (stubbed here), with the English fallback
 * when the API is missing. Amounts stay exactly as the chain states them.
 */
import { expect, type Page, test } from "@playwright/test";
import ar from "../../../client/src/i18n/locales/ar";
import es from "../../../client/src/i18n/locales/es";
import { accessible, connect } from "../borrow/mock";
import { setup } from "./scene";

const picker = (page: Page) =>
  page.getByTestId("language-picker").locator("select").first();

const html = (page: Page) => page.locator("html");

/** A sidebar link, opening the mobile navigation sheet where needed. */
async function navLink(
  page: Page,
  mobile: boolean,
  openLabel: string,
  name: string,
) {
  if (mobile) await page.getByRole("button", { name: openLabel }).click();
  const link = page
    .getByRole("link", { name, exact: true })
    .locator("visible=true")
    .first();
  await expect(link).toBeVisible();
  if (mobile) await page.keyboard.press("Escape");
}

test("Arabic and Spanish translate the app, Arabic right to left, with exact amounts", async ({
  page,
}, info) => {
  const mobile = info.project.name === "mobile";
  await setup(page);
  await page.goto("/app");
  await connect(page);
  await expect(html(page)).toHaveAttribute("lang", "en");
  await expect(html(page)).toHaveAttribute("dir", "ltr");
  const main = page.locator("main");
  await expect(main).toContainText("9,200");
  await expect(main).toContainText("4,603");

  // Arabic: right to left, translated chrome, the same exact figures.
  await picker(page).selectOption("ar");
  await expect(html(page)).toHaveAttribute("lang", "ar");
  await expect(html(page)).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    new RegExp(
      `^(${[ar["dashboard.morning"], ar["dashboard.afternoon"], ar["dashboard.evening"]].join("|")})$`,
    ),
  );
  await expect(
    main.getByRole("heading", { name: ar["portfolio.total"] }),
  ).toBeVisible();
  await expect(main).toContainText("9,200");
  await expect(main).toContainText("4,603");
  await expect(main).toContainText("2,100");
  await navLink(page, mobile, ar["shell.openNav"], ar["nav.portfolio"]);
  await navLink(page, mobile, ar["shell.openNav"], ar["nav.xray"]);
  // Tickers and protocol names are never translated.
  expect(ar["nav.xray"]).toContain("X-Ray");
  await page.waitForTimeout(400);
  await accessible(page);

  // Spanish, kept across a reload.
  await picker(page).selectOption("es");
  await expect(html(page)).toHaveAttribute("lang", "es");
  await expect(html(page)).toHaveAttribute("dir", "ltr");
  await page.reload();
  await expect(html(page)).toHaveAttribute("lang", "es");
  // A reload forgets the test wallet; the language stays, so the wallet
  // panel is in Spanish too.
  await page.getByTestId("wallet-button").click();
  await page
    .getByRole("button", {
      name: es["wallet.connectNamed"].replace("{name}", "Shield Test Wallet"),
    })
    .click();
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    es["wallet.ready"],
    { timeout: 30_000 },
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    new RegExp(
      `^(${[es["dashboard.morning"], es["dashboard.afternoon"], es["dashboard.evening"]].join("|")})$`,
    ),
  );
  await navLink(page, mobile, es["shell.openNav"], es["nav.portfolio"]);
  await expect(page.locator("main")).toContainText("9,200");

  // Back to English: byte-for-byte the original text.
  await picker(page).selectOption("en");
  await expect(html(page)).toHaveAttribute("lang", "en");
  await expect(html(page)).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /^Good (morning|afternoon|evening)$/,
  );
  await navLink(page, mobile, "Open navigation", "Portfolio");
  await expect(
    page
      .getByRole("heading", { name: "Total Portfolio Value" })
      .locator("..")
      .locator(".."),
  ).toContainText("9,200");
});

test("another language is translated on the device, with a banner and a way back", async ({
  page,
}) => {
  // The browser's built-in Translator API, stubbed: it marks what it did.
  await page.addInitScript(() => {
    Object.defineProperty(window, "Translator", {
      configurable: true,
      value: {
        availability: async ({ targetLanguage }: { targetLanguage: string }) =>
          targetLanguage === "nl" ? "available" : "unavailable",
        create: async ({ targetLanguage }: { targetLanguage: string }) => ({
          translate: async (text: string) => `[${targetLanguage}] ${text}`,
          destroy() {},
        }),
      },
    });
  });
  await setup(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Connect Wallet to Get Started" }),
  ).toBeVisible();

  await picker(page).selectOption("nl");
  const banner = page.getByTestId("machine-banner");
  await expect(banner).toHaveText(
    "[nl] Machine-translated on your device — figures and addresses are not translated. Assistant answers stay in English.",
  );
  await expect(html(page)).toHaveAttribute("lang", "nl");
  await expect(html(page)).toHaveAttribute("dir", "ltr");
  await expect(
    page.getByRole("heading", {
      name: "[nl] Connect Wallet to Get Started",
    }),
  ).toBeVisible();
  // Names, tickers and the protocol's own name stay as they are.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "CushionLendShield",
  );
  await accessible(page);

  // The banner's link goes back to English.
  await page.getByRole("button", { name: "[nl] Switch to English" }).click();
  await expect(html(page)).toHaveAttribute("lang", "en");
  await expect(banner).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Connect Wallet to Get Started" }),
  ).toBeVisible();
});

test("without an on-device translator the app stays in English and says so", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "Translator", {
      configurable: true,
      value: undefined,
    });
  });
  await setup(page);
  await page.goto("/");
  await picker(page).selectOption("nl");
  await expect(page.getByTestId("machine-fallback")).toContainText(
    "is not available in this browser, so the app is shown in English",
  );
  await expect(html(page)).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("heading", { name: "Connect Wallet to Get Started" }),
  ).toBeVisible();
  await accessible(page);
});
