/**
 * The loan coach, mocked: asking the Shield Assistant to borrow an amount
 * shows the three cheapest open offers that lend at least that much side by
 * side, with every figure computed in the browser from the offers
 * themselves. The cheapest is highlighted; "Borrow this" opens that offer's
 * borrow screen, where the user reviews and signs (the assistant never
 * builds or signs). Fewer or no matching offers are said plainly. Every
 * state passes axe, on desktop and phone widths.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  accessible,
  freshness,
  mockApi,
  NOW_MS,
  offer,
  ok,
} from "../borrow/mock";

const DIGEST =
  "500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41";
const DAY = 86_400_000;
const envelope = (data: unknown) => ({
  status: 200,
  body: {
    ok: true,
    data,
    meta: {
      network: "preprod",
      asOf: new Date().toISOString(),
      stale: false,
      requestId: "r",
    },
  },
});
const STATUS = {
  enabled: true,
  available: true,
  reason: null,
  model: "qwen3:8b",
  pinnedDigest: DIGEST,
  installed: {
    name: "qwen3:8b",
    digest: DIGEST,
    parameterSize: "8.2B",
    quantization: "Q4_K_M",
    family: "qwen3",
  },
  license: "Apache License",
  timeoutMs: 90000,
  ruleLabel: "Risk guide (rule-based)",
};

function agentAnswer(answer: string, actions: Record<string, unknown>[]) {
  return envelope({
    source: "model",
    label: "Local AI (qwen3:8b)",
    answer,
    cited: [],
    route: null,
    actions,
    followUps: ["Rank by most protection", "Show my loans"],
    supported: true,
    refusal: null,
    fallbackReason: null,
    model: { name: "qwen3:8b", digest: DIGEST },
    elapsedMs: 900,
    disclaimer: "Not financial advice.",
  });
}

// Cheapest first by interest per tUSDM: A 2%, B 3%, C 5%, D 9%.
const A = offer({
  principal: "2000",
  interest: "40",
  collateralLovelace: "45000000",
  durationMs: String(14 * DAY),
  maxProtection: "900",
});
const B = offer({ principal: "1000", interest: "30" }); // 7 days, 20 ADA, up to 600
const C = offer({
  principal: "1500",
  interest: "75",
  durationMs: String(10 * DAY),
  maxProtection: "0",
});
const D = offer({ principal: "1000", interest: "90" });
// Cheaper still, but lends less than asked: left out.
const SMALL = offer({ principal: "500", interest: "5" });
// Private to another borrower: never offered.
const PRIVATE = offer({
  principal: "3000",
  interest: "3",
  allowedBorrower: "9".repeat(56),
});
const OFFERS = [D, SMALL, C, PRIVATE, B, A];

/** The amount each question asks to borrow (as the server would read it). */
const AMOUNTS: [RegExp, string][] = [
  [/1,000/, "1000"],
  [/1800/, "1800"],
  [/5000/, "5000"],
];

const maturity = (durationMs: number) =>
  new Date(NOW_MS + durationMs).toISOString().slice(0, 16).split("T");

async function setup(page: Page) {
  const requests = await mockApi(page, {
    offers: OFFERS,
    offer: () => ({
      body: ok({ offer: A, live: true, freshness: freshness() }),
    }),
    extra: (method, path, body) => {
      if (method === "GET" && path === "/api/v1/assistant/status")
        return envelope(STATUS);
      if (method !== "POST" || path !== "/api/v1/assistant/ask") return null;
      const q = (body as { question: string }).question;
      const amount = AMOUNTS.find(([re]) => re.test(q))?.[1];
      return agentAnswer("Here are the cheapest offers side by side.", [
        { type: "rank", target: "cheapest", values: { amount } },
      ]);
    },
  });
  await page.addInitScript(() =>
    sessionStorage.setItem("shield.splash.shown", "1"),
  );
  await page.goto("/app");
  await page.getByTestId("assistant-open").click();
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  const box = panel.getByRole("textbox", { name: "Ask the assistant" });
  const say = async (text: string) => {
    await box.fill(text);
    await page.keyboard.press("Enter");
  };
  return { panel, say, requests };
}

const cells = (coach: Locator, row: string) =>
  coach.locator(`tr[data-row="${row}"] td`);

test("asking to borrow shows the three cheapest offers side by side, figures from the offers", async ({
  page,
}) => {
  const { panel, say, requests } = await setup(page);
  await say("help me borrow 1,000");

  const task = panel.locator('[data-testid="agent-task"][data-type="rank"]');
  await expect(task).toHaveAttribute("data-state", "done");
  await expect(task).toContainText(
    "Borrow 1,000 tUSDM: compare the cheapest offers",
  );
  const coach = task.getByTestId("loan-coach");
  await expect(coach).toHaveAttribute("data-count", "3");
  await expect(coach.getByTestId("loan-coach-summary")).toHaveText(
    "The 3 cheapest of 4 open offers that lend at least 1,000 tUSDM, side by side.",
  );

  // A table with headers: three offer columns, cheapest first.
  const table = coach.getByRole("table");
  const heads = table.getByRole("columnheader");
  await expect(heads).toHaveCount(3);
  await expect(heads.nth(0)).toHaveAttribute("data-ref", A.ref);
  await expect(heads.nth(1)).toHaveAttribute("data-ref", B.ref);
  await expect(heads.nth(2)).toHaveAttribute("data-ref", C.ref);
  // The cheapest is highlighted, and only it.
  await expect(heads.nth(0)).toHaveText(/Offer 1\s*Cheapest/);
  await expect(heads.nth(0)).toHaveAttribute("data-cheapest", "true");
  await expect(heads.nth(1)).toHaveAttribute("data-cheapest", "false");
  await expect(heads.nth(2)).toHaveAttribute("data-cheapest", "false");
  await expect(table.getByText("Cheapest", { exact: true })).toHaveCount(1);
  for (const label of [
    "You receive",
    "Interest",
    "Total to repay",
    "Rate for the term",
    "Term",
    "Matures about",
    "Collateral",
    "Protection allowed",
  ])
    await expect(
      table.getByRole("rowheader", { name: new RegExp(`^${label}`) }),
    ).toHaveCount(1);

  // Every figure: exact, from the offers.
  await expect(cells(coach, "You receive")).toHaveText([
    "2,000",
    "1,000",
    "1,500",
  ]);
  await expect(cells(coach, "Interest")).toHaveText(["40", "30", "75"]);
  await expect(cells(coach, "Total to repay")).toHaveText([
    "2,040",
    "1,030",
    "1,575",
  ]);
  await expect(cells(coach, "Rate for the term")).toHaveText([
    "2.00%",
    "3.00%",
    "5.00%",
  ]);
  await expect(cells(coach, "Term")).toHaveText([
    "14 days",
    "7 days",
    "10 days",
  ]);
  const [d14, t14] = maturity(14 * DAY);
  const [d7, t7] = maturity(7 * DAY);
  const [d10, t10] = maturity(10 * DAY);
  await expect(cells(coach, "Matures about")).toHaveText([
    `${d14}${t14}`,
    `${d7}${t7}`,
    `${d10}${t10}`,
  ]);
  await expect(cells(coach, "Collateral")).toHaveText(["45", "20", "20"]);
  await expect(cells(coach, "Protection allowed")).toHaveText([
    "up to 900",
    "up to 600",
    "none",
  ]);
  await expect(coach).toContainText("a comparison, not advice");
  await expect(coach).toContainText("the assistant never signs");

  // "Borrow this" opens each offer's own borrow screen.
  const borrow = coach.getByRole("link", { name: /^Borrow this/ });
  await expect(borrow).toHaveCount(3);
  for (const [i, o] of [A, B, C].entries())
    await expect(
      coach.getByRole("link", { name: `Borrow this: offer ${i + 1}` }),
    ).toHaveAttribute("href", `/app/borrow/${encodeURIComponent(o.ref)}`);
  await accessible(page);

  // Nothing was built or signed by the assistant.
  expect(requests.some((r) => r.path.startsWith("/api/v1/build/"))).toBe(false);

  await borrow.first().click();
  await expect(page).toHaveURL(
    new RegExp(`/app/borrow/${encodeURIComponent(A.ref)}$`),
  );
  await expect(page.getByTestId("total-debt")).toHaveText("2,040 tUSDM");
  expect(requests.some((r) => r.path.startsWith("/api/v1/build/"))).toBe(false);
});

test("fewer than three matches are said plainly; none suggests the market", async ({
  page,
}) => {
  const { panel, say } = await setup(page);

  await say("lend me 1800");
  const one = panel.getByTestId("loan-coach").last();
  await expect(one).toHaveAttribute("data-count", "1");
  await expect(one.getByTestId("loan-coach-summary")).toHaveText(
    "Only 1 open offer lends at least 1,800 tUSDM right now; here it is.",
  );
  await expect(one.getByRole("columnheader")).toHaveCount(1);
  await expect(one.getByRole("columnheader")).toHaveAttribute(
    "data-ref",
    A.ref,
  );
  await expect(cells(one, "Total to repay")).toHaveText(["2,040"]);
  await expect(
    one.getByRole("link", { name: "Borrow this: offer 1" }),
  ).toHaveAttribute("href", `/app/borrow/${encodeURIComponent(A.ref)}`);

  await say("I need 5000 tUSDM");
  const none = panel.getByTestId("loan-coach").last();
  await expect(none).toHaveAttribute("data-count", "0");
  await expect(none).toContainText(
    "No open offer lends at least 5,000 tUSDM right now.",
  );
  await expect(none.getByRole("table")).toHaveCount(0);
  await expect(
    none.getByRole("link", { name: "Browse the market" }),
  ).toHaveAttribute("href", "/app/market");
  await accessible(page);
});

test("the comparison fits and stays usable at phone width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { panel, say } = await setup(page);
  await say("help me borrow 1,000");
  const coach = panel.getByTestId("loan-coach");
  await expect(coach).toHaveAttribute("data-count", "3");
  const links = coach.getByRole("link", { name: /^Borrow this/ });
  await expect(links).toHaveCount(3);
  // The page never scrolls sideways; every "Borrow this" can be brought on
  // screen (the table scrolls inside its card if it must).
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  for (let i = 0; i < 3; i++) {
    const link = links.nth(i);
    await link.scrollIntoViewIfNeeded();
    const b = await link.boundingBox();
    expect(b).not.toBeNull();
    expect((b?.x ?? -1) >= 0).toBe(true);
    expect((b?.x ?? 0) + (b?.width ?? 0) <= 390).toBe(true);
  }
  await accessible(page);
});
