/**
 * Explorer, credit passport and analytics with a mocked API: every figure
 * on screen is the API's figure; incomplete coverage and rollbacks are
 * labelled; without the index no figure is shown; every external link
 * points at the Preprod explorer; the passport disclaims identity and
 * rating. Real index data is checked in real-chain.spec.ts.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodeAddress } from "@cushionlend/shared/xray";
import { expect, type Page, test } from "@playwright/test";
import { accessible, fail, loanView, mockApi, ok, UNIT } from "../borrow/mock";

const shots = fileURLToPath(
  new URL("../../../evidence/stages/32/screenshots/", import.meta.url),
);
mkdirSync(shots, { recursive: true });

const KEY = "2".repeat(56);
const ADDRESS = encodeAddress(
  Uint8Array.from([0x60, ...Buffer.from(KEY, "hex")]),
);
const TX = "7".repeat(64);
const PREPROD = "https://preprod.cardanoscan.io/";

const coverage = (o: Record<string, unknown> = {}) => ({
  indexedHeight: 5_510_100,
  tipHeight: 5_510_100,
  stale: false,
  staleReason: null,
  coverageStartHeight: 5_506_400,
  complete: true,
  rollbacks: 0,
  lastRollback: null,
  label: "Complete for this deployment over blocks 5506400–5510100.",
  ...o,
});

/** A fixed 90-day series of protocol transactions, oldest first. */
const DAILY = Array.from({ length: 90 }, (_, i) => ({
  total: 2 + Math.floor(i / 6) + (i % 4),
  flagged: i % 9 === 0 ? 1 : 0,
  highRisk: 0,
}));
/** The last day by hour: one transaction an hour from 07:00, 17 in all. */
const HOURLY = Array.from({ length: 24 }, (_, i) => ({
  total: i >= 7 ? 1 : 0,
  flagged: 0,
  highRisk: 0,
}));
const sum = (from: number, to: number) =>
  DAILY.slice(from, to).reduce((s, d) => s + d.total, 0);
const tally = (from: number, to: number) => ({
  total: sum(from, to),
  flagged: DAILY.slice(from, to).reduce((s, d) => s + d.flagged, 0),
  highRisk: 0,
  verified: sum(from, to),
});
const analytics = (o: Record<string, unknown> = {}) => ({
  coverage: coverage(),
  truncated: false,
  agreements: {
    originated: 10,
    active: 3,
    closed: 7,
    repaid: 4,
    defaulted: 2,
    refinanced: 1,
    unclassified: 0,
    partialRepayments: 4,
    assignments: 2,
  },
  assets: [
    {
      unit: UNIT,
      originated: 10,
      active: 3,
      originatedPrincipal: "850000",
      outstandingDebt: "240000",
      activeReserves: "60000",
      reserveCoverageBps: "2500",
    },
  ],
  activeCollateralLovelace: "21333334",
  transactions: {
    days: 30,
    current: tally(60, 90),
    previous: tally(30, 60),
    endSlot: "141160000",
    daily: DAILY,
    hourly: HOURLY,
  },
  openOffers: 2,
  openProtection: 1,
  recent: [
    {
      txHash: TX,
      action: "agreement-closed",
      detail: "DefaultTag",
      loanId: "ab".repeat(32),
      newVersion: null,
      blockHeight: 5_510_090,
      slot: "141160000",
    },
  ],
  ...o,
});

const history = (o: Record<string, unknown> = {}) => ({
  agreements: 0,
  active: 0,
  repaid: 0,
  defaulted: 0,
  refinanced: 0,
  unclassified: 0,
  firstSlot: null,
  lastSlot: null,
  loans: [],
  ...o,
});

/** The record's aggregates, as the server computes them. */
const SUMMARY = {
  borrowed: 2,
  repaid: 1,
  defaulted: 1,
  refinanced: 0,
  open: 0,
  unclassified: 0,
  partialRepayments: 1,
  loansWithPartials: 1,
  principal: [{ asset: "tUSDM", loans: 2, average: "100", largest: "100" }],
  lent: 0,
  protected: 0,
  firstBlock: 5_510_000,
  lastBlock: 5_510_090,
};
const RULE_TEXT =
  "Took 2 loans as a borrower: 1 repaid, 1 defaulted, 0 refinanced and 0 still open. Made 1 partial repayment on 1 loan. Principal across 2 tUSDM loans averaged 100 tUSDM; the largest was 100 tUSDM. Indexed activity runs from block 5510000 to block 5510090.";
const MODEL_TEXT =
  "This key borrowed 2 times: 1 loan was repaid and 1 defaulted. It made 1 partial repayment. Each loan was 100 tUSDM. Activity spans block 5510000 to block 5510090.";

const credit = () => ({
  address: ADDRESS,
  paymentKeyHash: KEY,
  coverage: coverage(),
  truncated: false,
  borrower: history({
    agreements: 2,
    repaid: 1,
    defaulted: 1,
    firstSlot: "141100000",
    lastSlot: "141160000",
    loans: [
      {
        loanId: "ab".repeat(32),
        outcome: "defaulted",
        asset: UNIT,
        principal: "100",
        interest: "5",
        partialRepayments: 1,
        createdTx: "8".repeat(64),
        createdSlot: "141100000",
        closedTx: TX,
        closedSlot: "141160000",
      },
      {
        loanId: "cd".repeat(32),
        outcome: "repaid",
        asset: UNIT,
        principal: "100",
        interest: "5",
        partialRepayments: 0,
        createdTx: "9".repeat(64),
        createdSlot: "141100500",
        closedTx: "6".repeat(64),
        closedSlot: "141150000",
      },
    ],
  }),
  lender: history(),
  protector: history(),
  summary: SUMMARY,
  limitations: [
    "An address or payment key is not an identity: one person can use many keys, and a key can be shared.",
    "This is a record of past chain events, not a credit score, rating or prediction.",
  ],
});

async function routes(
  page: Page,
  o: {
    analytics?: () => { status?: number; body: unknown };
    loans?: Record<string, unknown>;
    wording?: (body: unknown) => { status?: number; body: unknown };
  } = {},
) {
  return mockApi(page, {
    loans: o.loans,
    extra: (_method, path, body) => {
      if (path === "/api/v1/assistant/explain/credit-summary" && o.wording)
        return o.wording(body);
      if (path === "/api/v1/analytics")
        return o.analytics?.() ?? { body: ok(analytics()) };
      if (path.startsWith("/api/v1/credit/")) return { body: ok(credit()) };
      if (path.startsWith("/api/v1/explorer/tx/"))
        return {
          body: ok({
            txHash: TX,
            coverage: coverage(),
            events: [
              {
                eventId: `${TX}:agreement-closed:x`,
                kind: "Agreement",
                action: "agreement-closed",
                lane: "native",
                blockHeight: 5_510_090,
                slot: "141160000",
                inputRef: `${"9".repeat(64)}#0`,
                outputRef: null,
                loanId: "ab".repeat(32),
                priorVersion: "2",
                newVersion: null,
                flows: { closeAction: "DefaultTag" },
              },
            ],
          }),
        };
      if (path.startsWith("/api/v1/tx/"))
        return {
          body: ok({
            txHash: TX,
            status: "confirmed",
            confirmations: 12,
            tipHeight: 5_510_102,
          }),
        };
      return null;
    },
  });
}

async function externalLinks(page: Page) {
  const hrefs = await page
    .locator('a[target="_blank"]')
    .evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  expect(hrefs.length).toBeGreaterThan(0);
  for (const href of hrefs) expect(href.startsWith(PREPROD)).toBe(true);
  return hrefs;
}

test("analytics show exactly the indexed figures with their coverage", async ({
  page,
}) => {
  await routes(page);
  await page.goto("/app/analytics");
  for (const [id, value] of <[string, string][]>[
    ["originated", "10"],
    ["active", "3"],
    ["repaid", "4"],
    ["defaulted", "2"],
    ["refinanced", "1"],
    ["partial", "4"],
    ["assignments", "2"],
    ["unclassified", "0"],
  ])
    await expect(page.locator(`[data-figure="${id}"]`)).toHaveText(value);
  const row = page.locator(`[data-asset="${UNIT}"]`);
  await expect(row).toContainText("850,000 tUSDM");
  await expect(row).toContainText("240,000 tUSDM");
  await expect(row.getByTestId("reserve-coverage")).toHaveText(
    "25.00% of debt",
  );
  await expect(page.locator('[data-figure="collateral"]')).toHaveText(
    "21.333334 ADA",
  );
  await expect(page.getByTestId("coverage")).toHaveAttribute(
    "data-complete",
    "true",
  );
  await expect(page.getByTestId("recent")).toContainText(
    "Agreement closed (defaulted and claimed)",
  );
  expect(await externalLinks(page)).toContain(`${PREPROD}transaction/${TX}`);
  // The charts and the range figures come from the daily series only.
  const change = ((sum(60, 90) - sum(30, 60)) / sum(30, 60)) * 100;
  await expect(page.getByTestId("analytics-overview")).toHaveAttribute(
    "data-total",
    String(sum(60, 90)),
  );
  await expect(page.getByTestId("analytics-transactions")).toContainText(
    `${sum(60, 90)}+${change.toFixed(1)}%`,
  );
  await accessible(page);
  await page.screenshot({ path: `${shots}analytics.png`, fullPage: true });
  await page.getByRole("button", { name: "7D", exact: true }).click();
  await expect(page.getByTestId("analytics-overview")).toHaveAttribute(
    "data-total",
    String(sum(83, 90)),
  );
  // 1D is the last day by hour; it adds up to that day's daily count.
  await page.getByRole("button", { name: "1D", exact: true }).click();
  await expect(page.getByTestId("analytics-overview")).toHaveAttribute(
    "data-total",
    String(DAILY.at(-1)?.total),
  );
  await expect(page.getByTestId("analytics-overview")).toContainText(
    /\d\d:\d\d/,
  );
  // 1Y shows every day the index serves.
  await page.getByRole("button", { name: "1Y", exact: true }).click();
  await expect(page.getByTestId("analytics-overview")).toHaveAttribute(
    "data-total",
    String(sum(0, 90)),
  );
  await page.getByRole("button", { name: "Cumulative" }).click();
  await expect(page.getByTestId("analytics-daily")).toHaveAttribute(
    "data-mode",
    "Cumulative",
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export Report" }).click();
  expect((await download).suggestedFilename()).toBe(
    "cushionlend-analytics-block-5510100.json",
  );
});

test("incomplete coverage and rollbacks are labelled; no index means no figures", async ({
  page,
}) => {
  let mode: "stale" | "down" = "stale";
  await routes(page, {
    analytics: () =>
      mode === "stale"
        ? {
            body: ok(
              analytics({
                coverage: coverage({
                  stale: true,
                  staleReason: "The chain source is unreachable.",
                  complete: false,
                  rollbacks: 2,
                  lastRollback: { height: 5_510_060, rejoinHeight: 5_510_058 },
                  label:
                    "Incomplete: The chain source is unreachable. Figures cover blocks 5506400–5510050 only.",
                }),
              }),
            ),
          }
        : fail(
            503,
            "STALE_INDEX",
            "Analytics need the chain index, which is not available.",
          ),
  });
  await page.goto("/app/analytics");
  const note = page.getByTestId("coverage");
  await expect(note).toHaveAttribute("data-complete", "false");
  await expect(note).toHaveAttribute("role", "alert");
  await expect(page.getByTestId("coverage-label")).toHaveText(
    /^Incomplete: The chain source is unreachable\./,
  );
  await expect(page.getByTestId("rollback-note")).toContainText(
    "2 block(s) were rolled back",
  );
  await page.screenshot({
    path: `${shots}analytics-incomplete.png`,
    fullPage: true,
  });
  mode = "down";
  await page.reload();
  await expect(
    page.getByRole("alert").filter({ hasText: "Analytics are unavailable" }),
  ).toBeVisible();
  await expect(page.locator("[data-figure]")).toHaveCount(0);
  await page.screenshot({
    path: `${shots}analytics-unavailable.png`,
    fullPage: true,
  });
});

test("the credit passport counts by role, links Preprod and disclaims rating", async ({
  page,
}) => {
  await routes(page);
  await page.goto(`/app/credit/${ADDRESS}`);
  await expect(page.getByTestId("credit-disclaimer")).toContainText(
    "It is not an identity, a credit score, a rating or a prediction.",
  );
  await expect(page.getByTestId("borrower-summary")).toContainText(
    "2 agreement(s): 0 active, 1 repaid, 1 defaulted, 0 refinanced.",
  );
  await expect(
    page.locator(`[data-credit-loan="${"ab".repeat(32)}"]`),
  ).toContainText("Defaulted (claimed) · 1 partial");
  await expect(page.getByTestId("lender-summary")).toContainText(
    "No recorded activity.",
  );
  await expect(page.getByTestId("limitations")).toContainText(
    "not an identity",
  );
  const hrefs = await externalLinks(page);
  expect(hrefs).toContain(`${PREPROD}transaction/${TX}`);
  await accessible(page);
  await page.screenshot({ path: `${shots}credit.png`, fullPage: true });
});

test("the record summary states the figures and uses the local AI only when asked", async ({
  page,
}) => {
  const sent: unknown[] = [];
  let reply: "model" | "fallback" = "model";
  await routes(page, {
    wording: (body) => {
      sent.push(body);
      return {
        body: ok({
          source: reply === "model" ? "model" : "rules",
          label:
            reply === "model"
              ? "Local AI (qwen3.5:4b-q4_K_M)"
              : "Record summary (rule-based)",
          text: reply === "model" ? MODEL_TEXT : RULE_TEXT,
          sentences: [RULE_TEXT],
          fallbackReason: reply === "model" ? null : "unverified-number",
          model:
            reply === "model"
              ? { name: "qwen3.5:4b-q4_K_M", digest: "f".repeat(64) }
              : null,
          elapsedMs: 1200,
          disclaimer:
            "Worded from this record's counts and amounts only. Not a credit score, a rating, advice or a prediction.",
        }),
      };
    },
  });
  await page.goto(`/app/credit/${ADDRESS}`);
  const card = page.getByTestId("record-summary");
  // Deterministic by default: figures and sentences come from the record.
  await expect(card.getByTestId("summary-text")).toHaveText(RULE_TEXT);
  await expect(card.getByTestId("summary-source")).toHaveAttribute(
    "data-source",
    "rules",
  );
  await expect(
    card.locator('[data-figure="Largest principal (tUSDM)"] dd'),
  ).toHaveText("100");
  await expect(
    card.locator('[data-figure="Latest activity block"] dd'),
  ).toHaveText("5510090");
  const toggle = card.getByRole("switch", {
    name: "Word this with the local AI",
  });
  await expect(toggle).not.toBeChecked();
  expect(sent).toHaveLength(0);

  // An explicit choice sends the aggregates only, never the address or hashes.
  await toggle.check();
  await expect(card.getByTestId("summary-text")).toHaveText(MODEL_TEXT);
  await expect(card.getByTestId("summary-source")).toHaveAttribute(
    "data-source",
    "model",
  );
  await expect(card).toContainText("AI wording can be wrong");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toEqual({ summary: SUMMARY, useModel: true });
  const body = JSON.stringify(sent[0]);
  for (const secret of [ADDRESS, KEY, TX, "ab".repeat(32), "8".repeat(64)])
    expect(body).not.toContain(secret);
  await accessible(page);
  await page.screenshot({
    path: `${shots}credit-summary-ai.png`,
    fullPage: true,
  });

  // Turning it off goes back to the record's own wording.
  await toggle.uncheck();
  await expect(card.getByTestId("summary-text")).toHaveText(RULE_TEXT);

  // A rejected wording shows the rule-based summary with its label and reason.
  reply = "fallback";
  await toggle.check();
  await expect(card.getByTestId("summary-source")).toHaveText(
    "Record summary (rule-based)",
  );
  await expect(card.getByTestId("summary-text")).toHaveText(RULE_TEXT);
  await expect(card.getByTestId("summary-fallback")).toContainText(
    "a number that is not a fact",
  );

  // The choice is not remembered: a new visit starts with it off.
  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Word this with the local AI" }),
  ).not.toBeChecked();
  await expect(page.getByTestId("summary-text")).toHaveText(RULE_TEXT);
  expect(sent).toHaveLength(2);
});

test("the explorer finds agreements, transactions and addresses", async ({
  page,
}) => {
  const loan = loanView({ borrower: KEY });
  await routes(page, {
    loans: {
      [loan.loanId]: {
        loan,
        transitions: [
          {
            eventId: "e1",
            action: "agreement-created",
            kind: "Agreement",
            txHash: "8".repeat(64),
            blockHeight: 5_510_000,
            slot: "141100000",
            priorVersion: null,
            newVersion: "0",
          },
        ],
        successor: null,
        freshness: coverage(),
      },
    },
  });
  await page.goto("/app/explorer");
  await expect(page.getByTestId("deployment")).toContainText("native lane");
  // The page's own search; the frame's header has a search box too.
  const search = page
    .getByRole("form", { name: "Search the protocol" })
    .getByLabel(/^Transaction hash/);
  await search.fill(loan.loanId);
  await page.getByRole("button", { name: "Search" }).click();
  const result = page.getByTestId("loan-result");
  await expect(result).toContainText(`version ${loan.version}`);
  await expect(result.getByTestId("lifecycle")).toContainText(
    "Agreement opened → v0",
  );
  await result.getByTestId("datum").locator("summary").click();
  await expect(result.getByTestId("datum")).toContainText(
    '"remaining_debt": "1050"',
  );
  await page.screenshot({ path: `${shots}explorer-loan.png`, fullPage: true });

  await page.goto(`/app/explorer?q=${TX}`);
  const tx = page.getByTestId("tx-result");
  await expect(tx.getByTestId("tx-status")).toContainText(
    "Confirmed on chain · 12 block(s).",
  );
  await expect(tx.getByTestId("tx-events")).toContainText(
    "Agreement closed (defaulted and claimed)",
  );
  await externalLinks(page);

  await page.goto(`/app/explorer?q=${ADDRESS}`);
  await expect(page.getByTestId("address-result")).toContainText(
    "Credit passport for this address",
  );
  await page.goto("/app/explorer?q=not-a-hash");
  await expect(page.getByTestId("search-invalid")).toBeVisible();
  await accessible(page);
});
