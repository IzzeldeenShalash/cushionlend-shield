/**
 * Proof of reserves (/reserves), an agreement's timeline and receipt, the
 * "Data as of block N" badge and the public status page (/status), against
 * the dashboard's mocked chain (scene.ts) with the reserves, the network's
 * indexed block and one agreement's full history mocked here.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  accessible,
  freshness,
  loanView,
  ok,
  POLICY,
  UNIT,
  VAULT,
} from "../borrow/mock";
import { DAY, HOUR, id, SLOT_ZERO_MS, setup, slot } from "./scene";

const shots = "../../../design/playwright-output/";
const json = (body: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(ok(body)),
});
const tx = (c: string) => c.repeat(64);

/** The network route with the indexed block `ageMs` old and `behind` blocks back. */
async function network(
  page: Page,
  o: { ageMs: number; behind: number; stale?: boolean },
) {
  const at = Date.now() - o.ageMs;
  await page.route("**/api/v1/network", (route) =>
    route.fulfill(
      json({
        network: "preprod",
        deploymentId: "d".repeat(64),
        provider: "gateway",
        lanes: [
          {
            lane: "native",
            vaultAddress: VAULT,
            loanAuthPolicy: POLICY,
            principalUnit: UNIT,
          },
        ],
        freshness: {
          ...freshness(o.stale),
          tipHeight: 5_510_000 + o.behind,
        },
        index: {
          height: 5_510_000,
          slot: slot(at),
          blockHash: "e".repeat(64),
          updatedAt: new Date(at).toISOString(),
          lastTransition: {
            txHash: tx("7"),
            action: "agreement-created",
            kind: "Agreement",
            loanId: id("7710"),
            blockHeight: 5_509_990,
            slot: slot(at - 5 * 60_000),
          },
        },
      }),
    ),
  );
}

const isReserves = (url: URL) => url.pathname === "/api/v1/reserves";

/** The badge the current layout shows (header row on a phone, bar on desktop). */
const badge = (page: Page) =>
  page.getByTestId("index-badge").filter({ visible: true }).first();

/* ------------------------------------------------------------ reserves */

const AGREEMENT = id("3482");
const reservesPage = (cursor: string | null, kind: string | null) => {
  const now = Date.now();
  const all = [
    {
      ref: `${tx("a")}#0`,
      kind: "agreement",
      lane: "native",
      address: VAULT,
      loanId: AGREEMENT,
      offerRef: null,
      slot: slot(now - 2 * HOUR),
      blockHeight: 5_509_700,
      value: {
        lovelace: "53000000",
        [UNIT]: "450",
        [`${POLICY}${AGREEMENT}`]: "1",
      },
      collateralLovelace: "50000000",
      reserve: "450",
      reserveUnit: UNIT,
      principal: null,
      principalUnit: null,
    },
    {
      ref: `${tx("b")}#1`,
      kind: "protection",
      lane: "native",
      address: VAULT,
      loanId: null,
      offerRef: `${tx("c")}#0`,
      slot: slot(now - 5 * HOUR),
      blockHeight: 5_509_500,
      value: { lovelace: "2000000", [UNIT]: "250" },
      collateralLovelace: null,
      reserve: "250",
      reserveUnit: UNIT,
      principal: null,
      principalUnit: null,
    },
    {
      ref: `${tx("c")}#0`,
      kind: "offer",
      lane: "native",
      address: VAULT,
      loanId: null,
      offerRef: null,
      slot: slot(now - DAY),
      blockHeight: 5_506_400,
      value: { lovelace: "3000000", [UNIT]: "1000" },
      collateralLovelace: null,
      reserve: null,
      reserveUnit: null,
      principal: "1000",
      principalUnit: UNIT,
    },
  ];
  const listed = all.filter((i) => !kind || i.kind === kind);
  const start = cursor === "next" ? 2 : 0;
  return {
    asOf: {
      ...freshness(),
      slot: slot(now - 40_000),
      blockHash: "e".repeat(64),
    },
    scripts: [
      {
        lane: "native",
        vaultAddress: VAULT,
        paymentScriptHash: "5".repeat(56),
        stakeCredential: null,
        loanAuthPolicy: POLICY,
        principalUnit: UNIT,
      },
    ],
    truncated: false,
    totals: {
      outputs: 3,
      unvalued: 0,
      byAsset: [
        { unit: "lovelace", class: "ada", quantity: "58000000", outputs: 3 },
        { unit: POLICY, class: "auth", quantity: "1", outputs: 1 },
        { unit: UNIT, class: "principal", quantity: "1700", outputs: 3 },
      ],
      byKind: [
        {
          kind: "agreement",
          outputs: 1,
          assets: [
            {
              unit: "lovelace",
              class: "ada",
              quantity: "53000000",
              outputs: 1,
            },
            { unit: POLICY, class: "auth", quantity: "1", outputs: 1 },
            { unit: UNIT, class: "principal", quantity: "450", outputs: 1 },
          ],
        },
        {
          kind: "protection",
          outputs: 1,
          assets: [
            { unit: "lovelace", class: "ada", quantity: "2000000", outputs: 1 },
            { unit: UNIT, class: "principal", quantity: "250", outputs: 1 },
          ],
        },
        {
          kind: "offer",
          outputs: 1,
          assets: [
            { unit: "lovelace", class: "ada", quantity: "3000000", outputs: 1 },
            { unit: UNIT, class: "principal", quantity: "1000", outputs: 1 },
          ],
        },
      ],
      collateralLovelace: "50000000",
      reserves: [{ unit: UNIT, quantity: "700" }],
      offeredPrincipal: [{ unit: UNIT, quantity: "1000" }],
    },
    // Two per page, so the list pages.
    items: listed.slice(start, start + 2),
    nextCursor: listed.length > start + 2 ? "next" : null,
  };
};

test("proof of reserves: exact totals, every output with its links, the scripts and paging", async ({
  page,
}, info) => {
  await setup(page);
  await network(page, { ageMs: 40_000, behind: 2 });
  const asked: string[] = [];
  await page.route(isReserves, (route) => {
    const url = new URL(route.request().url());
    asked.push(url.search);
    return route.fulfill(
      json(
        reservesPage(
          url.searchParams.get("cursor"),
          url.searchParams.get("kind"),
        ),
      ),
    );
  });
  await page.goto("/reserves");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Proof of reserves",
  );
  await expect(page.getByTestId("reserves-as-of")).toHaveText(
    /^As of block 5,510,000 \(slot [\d,]+, (40|4\d) s ago\)\.$/,
  );
  await expect(page.getByTestId("reserves-warning")).toHaveCount(0);

  // Totals: exact, per asset, with collateral and reserves from the datums.
  const totals = page.getByTestId("reserves-totals");
  await expect(page.getByTestId("reserves-ada")).toHaveText("58.000000 ADA");
  await expect(totals.locator(`[data-reserve-asset="${UNIT}"]`)).toContainText(
    "1,700 tUSDM",
  );
  await expect(
    totals.locator(`[data-reserve-asset="${POLICY}"]`),
  ).toContainText("1 Agreement tokens");
  await expect(page.getByTestId("reserves-collateral")).toHaveText(
    "50.000000 ADA",
  );
  await expect(page.getByTestId("reserves-protector")).toHaveText("700 tUSDM");
  await expect(page.locator("[data-reserve-kind]")).toHaveCount(3);
  await expect(page.locator('[data-reserve-kind="agreement"]')).toContainText(
    "53.000000 ADA",
  );

  // The list: two per page, newest first, each linked out and in.
  const rows = page.locator("[data-reserve-ref]");
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId("reserves-shown")).toHaveText("Showing 2 of 3");
  const first = rows.first();
  await expect(first).toHaveAttribute("data-kind", "agreement");
  await expect(first.getByTestId("reserve-explorer")).toHaveAttribute(
    "href",
    `https://preprod.cardanoscan.io/transaction/${tx("a")}?tab=utxo`,
  );
  await expect(
    first.getByRole("link", { name: "Agreement", exact: true }),
  ).toHaveAttribute("href", `/app/loans/${AGREEMENT}`);
  await expect(
    first.getByRole("link", { name: "X-Ray", exact: true }),
  ).toHaveAttribute("href", `/app/xray?tx=${tx("a")}`);
  await expect(first).toContainText("53.000000 ADA");
  await expect(first).toContainText("450 tUSDM");
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toHaveAttribute("data-kind", "offer");
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  expect(asked.some((q) => q.includes("cursor=next"))).toBe(true);

  // The kind filter narrows the list; the totals stay whole.
  await page.getByRole("button", { name: "Protection commitments" }).click();
  await expect(
    page.getByRole("button", { name: "Protection commitments" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute("data-kind", "protection");
  expect(asked.some((q) => q.includes("kind=protection"))).toBe(true);
  await expect(page.getByTestId("reserves-ada")).toHaveText("58.000000 ADA");

  // The scripts, from the manifest, linked to Cardanoscan.
  const script = page.locator('[data-reserve-script="native"]');
  await expect(script).toContainText(VAULT);
  await expect(script).toContainText(POLICY);
  await expect(
    script.getByRole("link", { name: new RegExp(VAULT) }),
  ).toHaveAttribute("href", `https://preprod.cardanoscan.io/address/${VAULT}`);

  // The public frame's footer carries the data badge.
  await expect(
    page.locator("footer").getByTestId("index-badge"),
  ).toHaveAttribute("data-state", "current");
  await accessible(page);
  await page.screenshot({
    path: `${shots}reserves-${info.project.name}.png`,
    fullPage: true,
  });
});

test("proof of reserves: without the index, no figure is shown", async ({
  page,
}) => {
  await setup(page);
  await page.route(isReserves, (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        ok: false,
        error: {
          code: "STALE_INDEX",
          message: "Reserves need the chain index, which is not available.",
          retryable: true,
          requestId: "r",
        },
      }),
    }),
  );
  await page.goto("/reserves");
  await expect(page.getByRole("alert").first()).toContainText(
    "Nothing is estimated in its place.",
  );
  await expect(page.getByTestId("reserves-totals")).toHaveCount(0);
  await expect(page.locator("[data-reserve-ref]")).toHaveCount(0);
  await accessible(page);
});

/* ------------------------------------------------- timeline and receipt */

const LOAN = id("7710");
async function serveHistory(page: Page) {
  const now = Date.now();
  const loan = {
    ...loanView({
      id: LOAN,
      borrower: "2".repeat(56),
      status: "closed",
      version: 2n,
      debt: 525n,
      collateral: 10_000_000n,
      protectors: [{ key: "4".repeat(56), reserve: 250n, premium: 15n }],
    }),
  };
  const t = (
    c: string,
    action: string,
    height: number,
    at: number,
    flows: Record<string, string>,
    versions: [string | null, string | null],
  ) => ({
    eventId: `${c}-${action}`,
    action,
    kind: "Agreement",
    lane: "native",
    loanId: LOAN,
    txHash: tx(c),
    blockHeight: height,
    blockHash: "e".repeat(64),
    slot: slot(at),
    inputRef: null,
    outputRef: null,
    priorVersion: versions[0],
    newVersion: versions[1],
    flows,
  });
  const transitions = [
    t("a", "agreement-created", 5_500_000, now - 9 * DAY, {}, [null, "0"]),
    t(
      "b",
      "agreement-updated",
      5_505_000,
      now - 4 * DAY,
      {
        updateAction: "PartialTag",
        "tokens:Repayment": "525",
        "lovelace:Collateral": "10000000",
        debtDelta: "-525",
        collateralDelta: "-10000000",
      },
      ["0", "1"],
    ),
    t(
      "c",
      "agreement-updated",
      5_507_000,
      now - 2 * DAY,
      {
        updateAction: "AssignLenderTag",
        "tokens:Purchase": "540",
        debtDelta: "0",
        collateralDelta: "0",
      },
      ["1", "2"],
    ),
    t(
      "d",
      "agreement-closed",
      5_509_000,
      now - 3 * HOUR,
      {
        closeAction: "RepayTag",
        "tokens:Repayment": "525",
        "lovelace:Collateral": "10000000",
        "tokens:Reserve": "250",
        "lovelace:StateDeposit": "3000000",
      },
      ["2", null],
    ),
  ];
  await page.route(`**/api/v1/loans/${LOAN}`, (route) =>
    route.fulfill(
      json({ loan, transitions, successor: null, freshness: freshness() }),
    ),
  );
  return { now, transitions };
}

test("loan timeline: every step with its time, amounts and transaction, and a printable receipt", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    window.print = () => {
      document.body.dataset.printed = String(
        Number(document.body.dataset.printed ?? 0) + 1,
      );
    };
  });
  await setup(page);
  const { transitions } = await serveHistory(page);
  await page.goto(`/app/loans/${LOAN}`);
  const timeline = page.getByTestId("loan-timeline");
  await expect(timeline).toBeVisible();
  const steps = timeline.locator("[data-step]");
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(0)).toHaveAttribute("data-step", "origination");
  await expect(steps.nth(0)).toContainText("Agreement opened");
  await expect(steps.nth(0)).toContainText("Principal 1,000 tUSDM");
  await expect(steps.nth(0)).toContainText("Interest 50 tUSDM");
  // 10 ADA left after the partial released 10: 20 ADA at opening.
  await expect(steps.nth(0)).toContainText("Collateral locked 20.000000 ADA");
  await expect(steps.nth(1)).toContainText("Protector 1 committed");
  await expect(steps.nth(1)).toContainText("Reserve 250 tUSDM");
  await expect(steps.nth(1)).toContainText("Premium paid 15 tUSDM");
  await expect(steps.nth(2)).toContainText("Partial repayment");
  await expect(steps.nth(2)).toContainText("Repaid 525 tUSDM");
  await expect(steps.nth(2)).toContainText("Collateral released 10.000000 ADA");
  await expect(steps.nth(3)).toContainText("Lender position sold");
  await expect(steps.nth(3)).toContainText("Sale price 540 tUSDM");
  await expect(steps.nth(4)).toContainText("Repaid in full");
  await expect(steps.nth(4)).toContainText(
    "State deposit returned 3.000000 ADA",
  );
  // Each step's UTC time is its slot's ledger time.
  const created = transitions[0] as { slot: string };
  const iso = new Date(SLOT_ZERO_MS + Number(created.slot) * 1000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  await expect(steps.nth(0).locator("time")).toHaveText(`${iso} UTC`);
  await expect(
    steps.nth(2).getByRole("link", { name: /^tx bbbbbbbb…bbbbbb/ }),
  ).toHaveAttribute("href", `/app/xray?tx=${tx("b")}`);
  await expect(
    steps.nth(2).getByRole("link", { name: /^Cardanoscan/ }),
  ).toHaveAttribute(
    "href",
    `https://preprod.cardanoscan.io/transaction/${tx("b")}`,
  );

  // "Download receipt" opens the receipt and the print dialog.
  await timeline.getByRole("button", { name: "Download receipt" }).click();
  const receipt = page.getByTestId("loan-receipt");
  await expect(receipt).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "1");
  await expect(receipt).toContainText(LOAN);
  await expect(receipt).toContainText("Repaid in total1,050 tUSDM");
  await expect(receipt).toContainText("Collateral at opening20.000000 ADA");
  await expect(receipt).toContainText("As of block 5,510,000");
  await expect(receipt.locator("[data-receipt-step]")).toHaveCount(5);
  await expect(receipt).toContainText(tx("d"));
  await accessible(page);

  // On paper only the receipt shows.
  await page.emulateMedia({ media: "print" });
  await expect(receipt).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Print or save as PDF" }),
  ).toBeHidden();
  const stray = await page.evaluate(
    () =>
      Array.from(document.body.querySelectorAll("*")).filter(
        (e) =>
          !e.closest(".loan-receipt") &&
          !e.querySelector(".loan-receipt") &&
          e.getClientRects().length > 0,
      ).length,
  );
  expect(stray).toBe(0);
  await page.emulateMedia({ media: "screen" });
  await page.screenshot({
    path: `${shots}loan-receipt-${info.project.name}.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "Print or save as PDF" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "2");
  await page.getByRole("button", { name: "Close receipt" }).click();
  await expect(receipt).toHaveCount(0);
});

/* ------------------------------------------------------ badge and status */

test("data badge: the indexed block and its age, and a warning when the index lags", async ({
  page,
}) => {
  await setup(page);
  await network(page, { ageMs: 30_000, behind: 2 });
  await page.goto("/app");
  await expect(badge(page)).toHaveAttribute("data-state", "current");
  await expect(badge(page)).toContainText(
    /^Data as of block 5,510,000 · (30|3\d) s ago/,
  );
  await expect(badge(page).getByTestId("index-badge-warning")).toHaveCount(0);
  await expect(badge(page)).toHaveAttribute("href", "/status");

  // 40 blocks behind: amber, with a warning icon and words.
  await page.unroute("**/api/v1/network");
  await network(page, { ageMs: 30_000, behind: 40 });
  await page.reload();
  await expect(badge(page)).toHaveAttribute("data-state", "lagging");
  await expect(badge(page).getByTestId("index-badge-warning")).toHaveText(
    "Index 40 blocks behind",
  );
  await expect(badge(page)).toHaveAttribute(
    "title",
    "The index is 40 blocks behind the chain tip (more than 10).",
  );

  // The server's stale verdict.
  await page.unroute("**/api/v1/network");
  await network(page, { ageMs: 30_000, behind: 2, stale: true });
  await page.reload();
  await expect(badge(page)).toHaveAttribute("data-state", "stale");
  await expect(badge(page).getByTestId("index-badge-warning")).toHaveText(
    "Index stale",
  );
  await accessible(page);
});

test("status page: API, index lag, network, verified scripts, last transaction and build", async ({
  page,
}, info) => {
  await setup(page);
  await network(page, { ageMs: 20 * 60_000, behind: 3 });
  await page.goto("/status");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Service status",
  );
  await expect(page.getByTestId("service-api")).toContainText("Answering");
  await expect(page.getByTestId("service-api")).toContainText(
    "ok · serving preprod",
  );
  // A 20-minute-old indexed block lags even 3 blocks from the tip.
  const index = page.getByTestId("service-index");
  await expect(index).toContainText("Index behind");
  await expect(page.getByTestId("service-as-of")).toHaveText(
    "block 5,510,000 · 20 min ago",
  );
  await expect(page.getByTestId("service-lag")).toHaveText("3 blocks");
  await expect(page.getByTestId("service-index-reason")).toContainText(
    "The newest indexed block was made 20 min ago",
  );
  await expect(page.getByTestId("service-network")).toContainText(
    "Cardano Preprod",
  );
  await expect(page.getByTestId("service-scripts")).toContainText(
    /\d+ \/ \d+ verified/,
  );
  await expect(page.getByTestId("service-scripts-count")).toHaveText(
    /^\d+ of \d+ scripts match the blueprint and manifest$/,
  );
  const last = page.getByTestId("service-last-tx");
  await expect(last).toContainText("Agreement opened");
  await expect(last).toContainText("5,509,990");
  await expect(
    last.getByRole("link", { name: /open in the X-Ray/ }),
  ).toHaveAttribute("href", `/app/xray?tx=${tx("7")}`);
  await expect(last.getByRole("link", { name: /Cardanoscan/ })).toHaveAttribute(
    "href",
    `https://preprod.cardanoscan.io/transaction/${tx("7")}`,
  );
  await expect(page.getByTestId("service-commit")).toHaveText(
    /^[0-9a-f]{7,40}$|^—$/,
  );
  await expect(page.locator("[data-service-check]")).toHaveCount(6);
  // The footer badge warns too, and links back here.
  const foot = page.locator("footer").getByTestId("index-badge");
  await expect(foot).toHaveAttribute("data-state", "lagging");
  await expect(foot).toContainText("Index behind");
  await expect(
    page.locator("footer").getByRole("link", { name: "Proof of reserves" }),
  ).toHaveAttribute("href", "/reserves");
  await accessible(page);
  await page.screenshot({
    path: `${shots}status-${info.project.name}.png`,
    fullPage: true,
  });
});
