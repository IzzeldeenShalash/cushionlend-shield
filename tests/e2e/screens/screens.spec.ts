/**
 * README screens: the app's main pages over the dashboard suite's mocked
 * chain and test wallet, captured at a fixed size into docs/images/screens/.
 * Run with `node scripts/readme-screens.mjs` after a client build.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { commitment, connect, freshness, ok, UNIT } from "../borrow/mock";
import { id, marketOffers, setup, slot, xrayScene } from "../dashboard/scene";

const out = fileURLToPath(
  new URL("../../../docs/images/screens/", import.meta.url),
);
mkdirSync(out, { recursive: true });

/** One list of offers per run, so the list and each detail share refs. */
function stableOffers() {
  let cached: ReturnType<typeof marketOffers> | undefined;
  return (key: string, now: number) => {
    cached ??= marketOffers(key, now);
    return cached;
  };
}

/** Indexed protocol transactions per day over 90 days. */
const daily = (flagged: number[] = []) =>
  Array.from({ length: 90 }, (_, i) => ({
    total: Math.round(6 + 2.5 * Math.sin(i / 5) + 1.5 * Math.sin(i / 11)),
    flagged: flagged.includes(i) ? 1 : 0,
    highRisk: 0,
  }));

const ASSETS = [
  {
    unit: UNIT,
    originated: 41,
    active: 12,
    originatedPrincipal: "58400",
    outstandingDebt: "31250",
    activeReserves: "9800",
    reserveCoverageBps: "3136",
  },
];

/** The Shield Assistant with the local model, as the assistant suite mocks it. */
const ASSISTANT_STATUS = {
  enabled: true,
  available: true,
  reason: null,
  model: "qwen3:8b",
  pinnedDigest:
    "500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41",
  installed: {
    name: "qwen3:8b",
    digest: "500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41",
    parameterSize: "8.2B",
    quantization: "Q4_K_M",
    family: "qwen3",
  },
  license: "Apache License",
  timeoutMs: 90000,
  ruleLabel: "Risk guide (rule-based)",
};
const ASSISTANT_ANSWER = {
  source: "model",
  label: "Local AI (qwen3:8b)",
  answer: "Here are the open offers with a term of 30 days or less.",
  cited: [],
  route: null,
  actions: [{ type: "query", target: "offers", filter: { maxDays: "30" } }],
  followUps: ["Only offers that allow protection", "Sort by rate"],
  supported: true,
  refusal: null,
  fallbackReason: null,
  model: {
    name: "qwen3:8b",
    digest: ASSISTANT_STATUS.pinnedDigest,
  },
  elapsedMs: 900,
  disclaimer: "Not financial advice.",
};

const isMobile = () => test.info().project.name === "mobile";

test.beforeEach(async ({ page }) => {
  // No start-up animation: it plays once per tab and would cover the page.
  // No start-up animation (it covers the page) and no one-time drag hint.
  await page.addInitScript(() => {
    sessionStorage.setItem("shield.splash.shown", "1");
    sessionStorage.setItem("shield.assistant.hinted", "1");
  });
});

/** Opens a page and connects the test wallet. */
async function open(page: Page, path: string) {
  await page.goto(path);
  await connect(page);
}

/** Settles the page, then saves the viewport as `name`. */
async function capture(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({
    content: `*, *::before, *::after {
      transition: none !important;
      animation-play-state: paused !important;
      caret-color: transparent !important;
    }`,
  });
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.mouse.move(0, 0);
  await page.waitForTimeout(600);
  const file = `${out}${isMobile() ? "mobile-" : ""}${name}.png`;
  await page.screenshot({ path: file, animations: "disabled" });
}

/** Scrolls the content area (the window itself never scrolls) to the top. */
const top = (page: Page) =>
  page.evaluate(() => {
    document.querySelector("#main")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  });

/** Scrolls the content area so `selector` starts `gap` px below its top. */
const scrollTo = (page: Page, selector: string, gap = 16) =>
  page.evaluate(
    ([sel, g]) => {
      const el = document.querySelector(sel as string);
      const main = document.querySelector("#main");
      if (!el || !main) throw new Error(`Nothing to scroll to: ${sel}`);
      main.scrollTo(
        0,
        main.scrollTop +
          el.getBoundingClientRect().top -
          main.getBoundingClientRect().top -
          (g as number),
      );
    },
    [selector, gap],
  );

const desktopOnly = () =>
  test.skip(isMobile(), "Captured on the desktop viewport only.");

test("home: the connected wallet's overview", async ({ page }) => {
  await setup(page);
  await open(page, "/app");
  await expect(page.getByTestId("protocol-state")).toHaveText("Operational");
  await expect(
    page.getByRole("region", { name: "Active Positions" }).getByRole("link", {
      name: /Lend|Borrow|Protect/,
    }),
  ).toHaveCount(3);
  await expect(
    page.getByRole("img", { name: /Principal in your agreements over 7D/ }),
  ).toBeVisible();
  await capture(page, "home");
});

test("lend: the offer form beside the market's offers", async ({ page }) => {
  desktopOnly();
  await setup(page, { offers: stableOffers() });
  await open(page, "/app/market/new");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lend");
  const offers = page.locator("[data-offer]");
  await expect(offers).toHaveCount(5);
  await offers
    .nth(1)
    .getByRole("button", { name: /^Use terms/ })
    .click();
  await expect(page.getByTestId("offer-summary")).toContainText(
    "You lend 1,500 tUSDM for 60 days",
  );
  await top(page);
  await capture(page, "lend");
});

test("market: offers to borrow against and the wallet's loans", async ({
  page,
}) => {
  desktopOnly();
  await setup(page, { offers: stableOffers() });
  await open(page, "/app/market");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Borrow");
  await expect(page.locator("[data-offer]")).toHaveCount(5);
  await expect(
    page.getByRole("img", { name: /of the term of #B-/ }),
  ).toBeVisible();
  await scrollTo(page, "[data-offer]", 380);
  await capture(page, "market");
});

test("borrow: an offer's fixed terms and the protection to add", async ({
  page,
}) => {
  const offers = stableOffers();
  await setup(page, { offers });
  // Two open commitments on the first offer (registered last, so it wins).
  const first = offers("", 0)[0]?.ref ?? "";
  const expiryMs = String(Date.now() + 30 * 3_600_000);
  await page.route("**/api/v1/protection-offers*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({
          items: [
            commitment(first, 0, { reserve: "300", premium: "18", expiryMs }),
            commitment(first, 1, { reserve: "250", premium: "14", expiryMs }),
          ],
          nextCursor: null,
          freshness: freshness(),
        }),
      ),
    }),
  );
  await open(page, `/app/borrow/${encodeURIComponent(first)}`);
  await expect(page.getByTestId("borrow-terms")).toBeVisible();
  await expect(page.getByTestId("total-debt")).toBeVisible();
  await top(page);
  await capture(page, "borrow");
});

test("portfolio: positions by role, allocation and metrics", async ({
  page,
}) => {
  desktopOnly();
  await setup(page);
  await open(page, "/app/portfolio");
  await expect(page.locator("[data-loan]")).toHaveCount(4);
  await expect(
    page.getByRole("img", { name: /^Allocation of 11,953 tUSDM/ }),
  ).toBeVisible();
  await capture(page, "portfolio");
});

test("x-ray: a real Preprod transaction read from its own bytes", async ({
  page,
}) => {
  desktopOnly();
  const { borrow, repay, lend, protect, options } = xrayScene();
  const tip =
    Math.max(borrow.height, repay.height, lend.height, protect.height) + 120;
  const routes = options?.routes;
  await setup(page, {
    ...options,
    routes: (path) => {
      const r = routes?.(path) as Record<string, unknown> | null | undefined;
      return r && typeof r.blockHeight === "number" && "tipHeight" in r
        ? { ...r, tipHeight: tip, confirmations: tip - r.blockHeight + 1 }
        : r;
    },
  });
  await open(page, `/app/xray?tx=${borrow.txHash}`);
  const result = page.getByTestId("xray-result");
  await expect(result).toContainText("Transaction Analyzed");
  await expect(result.locator("[data-field=Type]")).toContainText("Borrow");
  await expect(page.getByTestId("xray-risk")).toContainText("Low Risk");
  await expect(page.getByTestId("xray-learned")).toHaveAttribute(
    "data-status",
    "scored",
  );
  await expect(page.locator("[data-related]")).toHaveCount(3);
  await capture(page, "xray");
  // The rule-based signals and the learned check below them.
  await scrollTo(page, '[data-testid="xray-details"]', 110);
  await capture(page, "xray-checks");
});

test("risk lab: exposure, stress tests and drivers", async ({ page }) => {
  desktopOnly();
  await setup(page);
  await open(page, "/app/risk");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Risk Lab");
  await expect(page.locator("[data-exposure]")).toHaveCount(5);
  await expect(page.locator("[data-scenario]")).toHaveCount(4);
  await expect(page.locator("[data-driver]")).toHaveCount(5);
  await top(page);
  await capture(page, "risk-lab");
});

test("explorer: the wallet's agreements in 3D", async ({ page }) => {
  desktopOnly();
  await setup(page, { assets: ASSETS });
  await open(page, "/app/explorer");
  const stage = page.getByTestId("explorer-3d");
  await expect(stage).toHaveAttribute("data-view", "portfolio");
  await expect(stage).not.toHaveAttribute("data-blocks", "0");
  await expect(page.locator("[data-distribution]").first()).toBeVisible();
  await page.waitForTimeout(1500);
  await capture(page, "explorer");
});

test("visualizer: one agreement's state, flows and history", async ({
  page,
}) => {
  desktopOnly();
  await setup(page);
  await open(page, `/app/explorer/${id("9051")}`);
  const scene = page.getByTestId("scene");
  await expect(scene).toHaveAttribute("data-webgl", "true", {
    timeout: 60_000,
  });
  // Rendering is on demand: wait until no new frame is drawn.
  const frames = async () =>
    Number((await scene.getAttribute("data-frames")) ?? "0");
  await expect
    .poll(
      async () => {
        const before = await frames();
        await page.waitForTimeout(500);
        return (await frames()) - before;
      },
      { timeout: 60_000 },
    )
    .toBe(0);
  await scrollTo(page, "#visual-title", 24);
  await page.waitForTimeout(800);
  await capture(page, "visualizer");
});

test("security: the inspector's verified report", async ({ page }) => {
  desktopOnly();
  await setup(page, {
    transactions: {
      days: 30,
      current: { total: 214, flagged: 2, highRisk: 0, verified: 212 },
      previous: { total: 190, flagged: 0, highRisk: 0, verified: 190 },
      endSlot: slot(Date.now()),
      daily: daily([70, 80]),
    },
  });
  await open(page, "/app/security");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Security Inspector",
  );
  await expect(page.getByTestId("security-score")).toHaveAttribute(
    "data-score",
    "100",
  );
  await expect(page.getByTestId("threat-chart")).toHaveAttribute(
    "data-days",
    "30",
  );
  await capture(page, "security");
});

test("contracts: the deployed scripts, verified", async ({ page }) => {
  desktopOnly();
  const deployed = Date.parse("2026-12-08T14:26:08Z");
  await setup(page, {
    transactions: {
      days: 30,
      current: { total: 214, flagged: 0, highRisk: 0, verified: 214 },
      previous: { total: 190, flagged: 0, highRisk: 0, verified: 190 },
      endSlot: slot(Date.now()),
      daily: daily(),
    },
    routes: (path) =>
      path.startsWith("/api/v1/tx/")
        ? {
            txHash: path.slice("/api/v1/tx/".length),
            status: "confirmed",
            blockHeight: 4_100_000,
            slot: slot(deployed),
            confirmations: 10,
            tipHeight: 4_100_009,
          }
        : undefined,
  });
  await open(page, "/app/contracts");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Smart Contracts",
  );
  await expect(
    page.getByTestId("contracts-list").locator("[data-contract]"),
  ).toHaveCount(16);
  await expect(page.getByTestId("contract-details")).toHaveAttribute(
    "data-contract",
    "shield",
  );
  await capture(page, "contracts");
});

test("credit: the wallet's credit passport", async ({ page }) => {
  desktopOnly();
  await setup(page);
  await open(page, "/app");
  await page
    .getByRole("link", { name: "Credit Passport", exact: true })
    .locator("visible=true")
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Credit Passport",
  );
  await expect(page.getByTestId("credit-grade")).toHaveAttribute(
    "data-grade",
    "A+",
  );
  await expect(page.getByTestId("credit-chart")).toHaveAttribute(
    "data-rate",
    "100.0",
  );
  await capture(page, "credit");
});

test("assistant: a data question answered with the index's rows", async ({
  page,
}) => {
  desktopOnly();
  await setup(page, {
    offers: stableOffers(),
    routes: (path) =>
      path === "/api/v1/assistant/status"
        ? ASSISTANT_STATUS
        : path === "/api/v1/assistant/ask"
          ? ASSISTANT_ANSWER
          : null,
  });
  await open(page, "/app");
  await page.getByTestId("assistant-open").click();
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  await expect(panel).toBeVisible();
  await panel
    .getByRole("textbox", { name: "Ask the assistant" })
    .fill("Open offers for 30 days or less");
  await page.keyboard.press("Enter");
  const card = panel
    .locator('[data-testid="agent-task"][data-type="query"]')
    .last();
  await expect(card).toHaveAttribute("data-state", "done");
  await expect(card.getByTestId("agent-query").locator("li")).not.toHaveCount(
    0,
  );
  await capture(page, "assistant");
});
