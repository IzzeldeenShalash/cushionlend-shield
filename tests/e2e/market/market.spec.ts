/**
 * Marketplace states with a mocked API: empty, paged and filtered lists,
 * stale index, outage and recovery, offers taken by a concurrent transaction,
 * a build that loses a race, and a built body the X-Ray refuses. The real
 * chain flow lives in real-chain.spec.ts.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { buildSelfPayment, decodeWalletUtxo } from "@cushionlend/shared/xray";
import { expect, type Page, type Route, test } from "@playwright/test";
import manifest from "../../../deployments/preprod.json" with { type: "json" };
import { settled } from "../fixtures/settled";
import { PREPROD_WALLET, type Row, TestWallet } from "../wallet/harness";

const shots = fileURLToPath(
  new URL("../../../evidence/stages/27/screenshots/", import.meta.url),
);
mkdirSync(shots, { recursive: true });

const DEPLOYMENT = "d".repeat(64);
const UNIT = manifest.native.principalUnit;
const freshness = (stale = false) => ({
  indexedHeight: 5_510_000,
  tipHeight: 5_510_002,
  stale,
  staleReason: stale ? "provider unavailable" : null,
  coverageStartHeight: 5_506_381,
});
const meta = {
  network: "preprod",
  asOf: "2026-12-09T00:00:00Z",
  stale: false,
  requestId: "r",
};
const ok = (data: unknown) => ({ ok: true, data, meta });
const fail = (
  status: number,
  code: string,
  message: string,
  retryable = false,
) => ({
  status,
  body: { ok: false, error: { code, message, retryable, requestId: "r" } },
});

let n = 0;
function offer(extra: Record<string, string | null> = {}) {
  n++;
  return {
    ref: `${n.toString(16).padStart(64, "a")}#0`,
    lane: "native",
    lender: "1".repeat(56),
    termsHash: "2".repeat(64),
    asset: UNIT,
    principal: String(1000 * n),
    interest: String(40 + n),
    collateralLovelace: "100000000",
    depositLovelace: "3000000",
    durationMs: "604800000",
    expiryMs: "1893456000000",
    minProtection: "0",
    maxProtection: "500",
    maxPremium: "20",
    allowedBorrower: null,
    createdSlot: "100000000",
    status: "open",
    ...extra,
  };
}

type Mock = {
  offers?: (url: URL) => { status?: number; body: unknown };
  offer?: unknown;
  positions?: unknown;
  build?: (path: string, body: unknown) => { status?: number; body: unknown };
  utxoRefs?: string[];
  pricing?: (url: URL) => unknown;
};

async function mockApi(page: Page, m: Mock) {
  const requests: string[] = [];
  await page.route("**/api/v1/**", async (route: Route) => {
    const url = new URL(route.request().url());
    requests.push(url.pathname + url.search);
    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    const p = url.pathname;
    if (p === "/api/v1/network")
      return json(
        200,
        ok({
          network: "preprod",
          deploymentId: DEPLOYMENT,
          provider: "gateway",
          lanes: [
            {
              lane: "native",
              vaultAddress: manifest.native.vaultAddress,
              loanAuthPolicy: manifest.native.loanAuthPolicy,
              principalUnit: UNIT,
            },
          ],
          freshness: freshness(),
        }),
      );
    if (p === "/api/v1/offers") {
      const r = m.offers?.(url) ?? {
        body: ok({ items: [], nextCursor: null, freshness: freshness() }),
      };
      return json(r.status ?? 200, r.body);
    }
    if (p.startsWith("/api/v1/offers/")) return json(200, ok(m.offer));
    if (p === "/api/v1/protection-offers")
      return json(
        200,
        ok({ items: [], nextCursor: null, freshness: freshness() }),
      );
    if (p.endsWith("/positions"))
      return json(
        200,
        ok(
          m.positions ?? {
            address: "",
            paymentKeyHash: "0".repeat(56),
            borrowing: [],
            lending: [],
            protecting: [],
            openOffers: [],
            openProtection: [],
            freshness: freshness(),
          },
        ),
      );
    if (p.startsWith("/api/v1/utxos/"))
      return json(
        200,
        ok({
          address: decodeURIComponent(p.split("/").pop() ?? ""),
          utxos: (m.utxoRefs ?? []).map((r) => ({
            txHash: r.split("#")[0],
            outputIndex: Number(r.split("#")[1]),
            lovelace: "1",
          })),
          truncated: false,
        }),
      );
    if (p === "/api/v1/protocol-parameters")
      return json(
        200,
        ok({
          minFeeA: "44",
          minFeeB: "155381",
          maxTxSize: 16384,
          coinsPerUtxoByte: "4310",
          tip: { height: 5_510_002, slot: "112000000", hash: "e".repeat(64) },
        }),
      );
    if (p === "/api/v1/analytics/pricing" && m.pricing)
      return json(200, ok(m.pricing(url)));
    if (p.startsWith("/api/v1/build/") && m.build) {
      const r = m.build(p, route.request().postDataJSON());
      return json(r.status ?? 200, r.body);
    }
    return json(404, fail(404, "NOT_FOUND", "No mock.").body);
  });
  await page.route("**/health", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({ status: "ok", network: "preprod", provider: "gateway" }),
      ),
    }),
  );
  return requests;
}

/** A connected test wallet whose outputs are fixed rows the mocked API also knows. */
async function fixedWallet(page: Page) {
  const wallet = new TestWallet("7".repeat(64), "http://127.0.0.1:9/");
  wallet.mode = { ...PREPROD_WALLET, utxos: "fixed" };
  const rows: Row[] = [
    {
      tx_hash: "c".repeat(64),
      tx_index: 0,
      value: "40000000",
      asset_list: [
        {
          policy_id: UNIT.slice(0, 56),
          asset_name: UNIT.slice(56),
          quantity: "5000",
        },
      ],
    },
    { tx_hash: "c".repeat(64), tx_index: 1, value: "8000000" },
  ];
  wallet.fixedRows = rows;
  await wallet.install(page);
  return { wallet, refs: rows.map((r) => `${r.tx_hash}#${r.tx_index}`) };
}

async function connect(page: Page) {
  await page.getByTestId("wallet-button").click();
  await page
    .getByRole("button", { name: "Connect Shield Test Wallet" })
    .click();
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "Preprod wallet verified",
    { timeout: 30_000 },
  );
  await page.keyboard.press("Escape");
}

async function accessible(page: Page) {
  await settled(page);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual(
    [],
  );
}

test("an empty market says so and guides a new user", async ({ page }) => {
  await mockApi(page, {});
  await page.goto("/app/market");
  await expect(
    page.getByRole("heading", { name: "No open offers match" }),
  ).toBeVisible();
  await expect(page.getByTestId("onboarding")).toContainText(
    "Connect a CIP-30 wallet",
  );
  await accessible(page);
  await page.screenshot({ path: `${shots}market-empty.png`, fullPage: true });
});

test("offers page with an opaque cursor and filters reach the API exactly", async ({
  page,
}) => {
  const first = [offer(), offer()];
  const second = [offer()];
  const requests = await mockApi(page, {
    offers: (url) =>
      url.searchParams.get("cursor") === "next1"
        ? {
            body: ok({
              items: second,
              nextCursor: null,
              freshness: freshness(),
            }),
          }
        : {
            body: ok({
              items: first,
              nextCursor: "next1",
              freshness: freshness(),
            }),
          },
  });
  await page.goto("/app/market");
  await expect(page.getByTestId("offer-list").locator("li")).toHaveCount(2);
  await expect(page.getByTestId("freshness")).toContainText("2 behind the tip");
  await page.getByRole("button", { name: "Load more offers" }).click();
  await expect(page.getByTestId("offer-list").locator("li")).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: "Load more offers" }),
  ).toHaveCount(0);
  await page.getByLabel("Min principal").fill("1500");
  await page.getByLabel("Max term (days)").fill("10");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect
    .poll(() =>
      requests.some(
        (r) =>
          r.includes("minPrincipal=1500") &&
          r.includes("maxDurationMs=864000000"),
      ),
    )
    .toBe(true);
  await accessible(page);
  await page.screenshot({ path: `${shots}market-list.png`, fullPage: true });
});

test("a stale index is disclosed beside the offers", async ({ page }) => {
  await mockApi(page, {
    offers: () => ({
      body: ok({
        items: [offer()],
        nextCursor: null,
        freshness: freshness(true),
      }),
    }),
  });
  await page.goto("/app/market");
  await expect(page.getByTestId("stale")).toContainText("provider unavailable");
  await page.screenshot({ path: `${shots}market-stale.png`, fullPage: true });
});

test("an index outage is an error with retry, never an empty market", async ({
  page,
}) => {
  let down = true;
  await mockApi(page, {
    offers: () =>
      down
        ? fail(503, "STALE_INDEX", "The chain index is not available.", true)
        : {
            body: ok({
              items: [offer()],
              nextCursor: null,
              freshness: freshness(),
            }),
          },
  });
  await page.goto("/app/market");
  await expect(page.getByRole("alert")).toContainText(
    "Offers are unavailable",
    { timeout: 20_000 },
  );
  await expect(
    page.getByRole("heading", { name: "No open offers match" }),
  ).toHaveCount(0);
  await page.screenshot({ path: `${shots}market-outage.png`, fullPage: true });
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("offer-list").locator("li")).toHaveCount(1);
});

test("an offer taken by another transaction cannot be protected", async ({
  page,
}) => {
  const o = offer();
  await mockApi(page, {
    offers: () => ({
      body: ok({ items: [o], nextCursor: null, freshness: freshness() }),
    }),
    offer: { offer: o, live: false, freshness: freshness() },
  });
  await page.goto(`/app/market?offer=${encodeURIComponent(o.ref)}`);
  await expect(page.getByTestId("offer-gone")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Protect this offer" }),
  ).toHaveCount(0);
  await page.goto(`/app/protection?offer=${encodeURIComponent(o.ref)}`);
  await expect(page.getByTestId("offer-gone")).toBeVisible();
  await expect(page.getByTestId("commit-form")).toHaveCount(0);
  await page.screenshot({ path: `${shots}offer-taken.png`, fullPage: true });
});

test("a cancel that loses a race fails before any signing request", async ({
  page,
}) => {
  const { wallet, refs } = await fixedWallet(page);
  const mine = offer({ lender: Buffer.from(wallet.keyHash).toString("hex") });
  await mockApi(page, {
    utxoRefs: refs,
    positions: {
      address: "",
      paymentKeyHash: mine.lender,
      borrowing: [],
      lending: [],
      protecting: [],
      openOffers: [mine],
      openProtection: [],
      freshness: freshness(),
    },
    build: () =>
      fail(
        409,
        "UTXO_SPENT",
        "That offer or input is no longer unspent. Refresh and try again.",
        true,
      ),
  });
  await page.goto("/app/market");
  await connect(page);
  await page
    .locator(`[data-own-offer="${mine.ref}"]`)
    .getByRole("button", { name: "Cancel offer" })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "no longer unspent" }),
  ).toHaveAttribute("data-error-code", "UTXO_SPENT");
  expect(wallet.calls).not.toContain("signTx");
  expect(wallet.calls).not.toContain("submitTx");
  await page.screenshot({ path: `${shots}cancel-race.png`, fullPage: true });
});

test("expired own offers and commitments stay listed and cancellable", async ({
  page,
}) => {
  const { wallet, refs } = await fixedWallet(page);
  const own = Buffer.from(wallet.keyHash).toString("hex");
  // Lapsed an hour ago: nobody can accept, but the owner can still recover.
  const lapsedMs = String(Date.now() - 3_600_000);
  const mine = offer({ lender: own, expiryMs: lapsedMs });
  const live = offer({ lender: own });
  const commitment = {
    ref: `${"c".repeat(64)}#0`,
    lane: "native",
    offerRef: live.ref,
    termsHash: "2".repeat(64),
    protector: own,
    reserve: "40",
    premium: "2",
    expiryMs: lapsedMs,
    depositLovelace: "3000000",
    createdSlot: "100000000",
    status: "open",
  };
  const targets: unknown[] = [];
  await mockApi(page, {
    utxoRefs: refs,
    positions: {
      address: "",
      paymentKeyHash: own,
      borrowing: [],
      lending: [],
      protecting: [],
      openOffers: [mine, live],
      openProtection: [commitment],
      freshness: freshness(),
    },
    build: (path, body) => {
      targets.push([path, (body as { target?: string }).target]);
      return fail(409, "UTXO_SPENT", "That offer is no longer unspent.", true);
    },
  });
  await page.goto("/app/market");
  await connect(page);
  const row = page.locator(`[data-own-offer="${mine.ref}"]`);
  await expect(row).toHaveAttribute("data-expired", "true");
  await expect(row).toContainText("nobody can accept it, cancel");
  await expect(
    page.locator(`[data-own-offer="${live.ref}"]`),
  ).not.toHaveAttribute("data-expired", "true");
  await row.getByRole("button", { name: "Cancel offer" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "no longer" }),
  ).toBeVisible();
  expect(targets).toContainEqual(["/api/v1/build/offer-cancel", mine.ref]);

  await page.goto("/app/protection");
  await connect(page);
  const c = page.locator(`[data-own-commitment="${commitment.ref}"]`);
  await expect(c).toHaveAttribute("data-expired", "true");
  await expect(c).toContainText("cancel to recover your reserve");
  await c.getByRole("button", { name: "Cancel commitment" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "no longer" }),
  ).toBeVisible();
  expect(targets).toContainEqual([
    "/api/v1/build/protection-cancel",
    commitment.ref,
  ]);
  expect(wallet.calls).not.toContain("signTx");
});

test("the X-Ray refuses a built body that differs from the entered offer", async ({
  page,
}) => {
  const { wallet, refs } = await fixedWallet(page);
  await mockApi(page, {
    utxoRefs: refs,
    // A hostile or buggy builder: valid bytes that pay the wallet instead of the vault.
    build: () => {
      return { body: ok(null) };
    },
  });
  const utxos = ((await wallet.call("getUtxos", [])) as string[]).map(
    decodeWalletUtxo,
  );
  const change = (await wallet.call("getChangeAddress", [])) as string;
  const hostile = buildSelfPayment({
    utxos,
    changeAddressHex: change,
    amount: 2_000_000n,
    tipSlot: 112_000_000,
    params: {
      minFeeA: 44n,
      minFeeB: 155_381n,
      coinsPerUtxoByte: 4_310n,
      maxTxSize: 16_384,
    },
  });
  await page.unroute("**/api/v1/**");
  await mockApi(page, {
    utxoRefs: refs,
    build: () => ({
      body: ok({
        cbor: hostile.cbor,
        bodyHash: "f".repeat(64),
        validity: { lowerSlot: 112_000_000, upperSlot: 112_000_090 },
        vaultAddress: manifest.native.vaultAddress,
        principalUnit: UNIT,
        ref: `${"f".repeat(64)}#0`,
      }),
    }),
  });
  await page.goto("/app/market/new");
  await connect(page);
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(page.getByTestId("xray")).toContainText("It cannot be signed");
  await expect(page.getByTestId("mismatches")).toContainText("vaultOutputs");
  // The plain summary describes the request and says it does not match.
  const summary = page.getByTestId("plain-summary");
  await expect(summary).toHaveAttribute("data-verified", "false");
  await expect(summary).toContainText("Post a lending offer");
  await expect(summary).toContainText("You offer to lend");
  await expect(summary.getByRole("alert")).toContainText("Do not sign it");
  await expect(
    summary.getByRole("button", { name: "Say it more simply" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Approve and sign in wallet" }),
  ).toBeDisabled();
  expect(wallet.calls).not.toContain("signTx");
  await accessible(page);
  await page.screenshot({ path: `${shots}xray-refused.png`, fullPage: true });
});

test("invalid offer terms are refused in the form", async ({ page }) => {
  const { refs } = await fixedWallet(page);
  await mockApi(page, { utxoRefs: refs });
  await page.goto("/app/market/new");
  await connect(page);
  await page.getByLabel(/^Maximum protection/).fill("999999");
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(page.locator("#maxProtection-hint")).toHaveText(
    "Protection cannot exceed the principal.",
  );
  await page.getByLabel(/^Maximum protection/).fill("500");
  await page.getByLabel(/^Principal/).fill("9999999");
  await page.getByRole("button", { name: "Build and review" }).click();
  await expect(page.locator("#principal-hint")).toContainText(
    "Your wallet holds 5,000 tUSDM",
  );
});

/** Pricing history as the server computes it: history, never a suggestion. */
function pricing(url: URL) {
  const group = (
    outcome: string,
    n: number,
    range: [string, string, string] | null,
  ) => ({
    outcome,
    n,
    p25: range?.[0] ?? null,
    median: range?.[1] ?? null,
    p75: range?.[2] ?? null,
  });
  return {
    unit: url.searchParams.get("unit"),
    termDays: url.searchParams.get("termDays"),
    bucket: { id: "week", label: "Terms over 1 day, up to 7 days" },
    minSample: 3,
    agreements: 11,
    interest: {
      groups: [
        group("repaid", 5, ["4.00", "5.00", "6.50"]),
        group("defaulted", 2, null),
        group("refinanced", 0, null),
        group("open", 3, ["3.25", "4.10", "4.80"]),
      ],
      unclassified: 1,
    },
    premium: {
      groups: [
        group("repaid", 4, ["1.75", "2.50", "3.25"]),
        group("defaulted", 1, null),
        group("refinanced", 0, null),
        group("open", 1, null),
      ],
      unclassified: 0,
    },
    truncated: false,
    coverage: {
      ...freshness(),
      complete: true,
      rollbacks: 0,
      lastRollback: null,
      label: "Complete for this deployment over blocks 5506381–5510000.",
    },
    basis:
      "Interest rate is the fixed interest over the principal for the whole term.",
    note: "A record of past agreements, not a quote, a recommendation or a forecast.",
  };
}

async function panelAccessible(page: Page) {
  await settled(page);
  const result = await new AxeBuilder({ page })
    .include('[data-testid="pricing-history"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual(
    [],
  );
}

test("a lender sees past interest rates by outcome beside the form, never filled in", async ({
  page,
}) => {
  const requests = await mockApi(page, { pricing });
  await page.goto("/app/market/new");
  const panel = page.getByTestId("pricing-history");
  const interest = panel.locator('[data-pricing="interest"]');
  const repaid = interest.locator('[data-outcome="repaid"]');
  await expect(repaid).toContainText("5.00%");
  await expect(repaid).toContainText("4.00% – 6.50%");
  await expect(repaid).toHaveAttribute("data-n", "5");
  // Fewer than three agreements: no range.
  await expect(interest.locator('[data-outcome="defaulted"]')).toContainText(
    "Not enough history",
  );
  await expect(interest.locator('[data-outcome="refinanced"]')).toContainText(
    "Not enough history",
  );
  await expect(panel.locator('[data-pricing="premium"]')).toHaveCount(0);
  await expect(panel.getByTestId("pricing-bucket")).toContainText(
    "11 indexed agreements",
  );
  await expect(panel).not.toContainText(/you should|suggest/i);
  // Nothing is copied into the form.
  await expect(page.locator('input[name="interest"]')).toHaveValue("50");
  await expect(page.locator('input[name="principal"]')).toHaveValue("1000");
  expect(
    requests.some(
      (r) =>
        r.startsWith("/api/v1/analytics/pricing?") &&
        r.includes(`unit=${UNIT}`) &&
        r.includes("termDays=7"),
    ),
  ).toBe(true);
  // A new term asks for that term's history once typing settles.
  await page.locator('input[name="term"]').fill("45");
  await expect
    .poll(() => requests.some((r) => r.includes("termDays=45")))
    .toBe(true);
  await page.locator('select[name="termUnit"]').selectOption("minutes");
  await page.locator('input[name="term"]').fill("30");
  await expect
    .poll(() => requests.some((r) => r.includes("termDays=0.020833")))
    .toBe(true);
  await panelAccessible(page);
  await page.screenshot({ path: `${shots}pricing-lend.png`, fullPage: true });
});

test("a protector sees past premium and interest rates for the offer's term", async ({
  page,
}) => {
  const o = offer();
  const requests = await mockApi(page, {
    pricing,
    offers: () => ({
      body: ok({ items: [o], nextCursor: null, freshness: freshness() }),
    }),
    offer: { offer: o, live: true, freshness: freshness() },
  });
  await page.goto(`/app/protection?offer=${encodeURIComponent(o.ref)}`);
  const panel = page.getByTestId("pricing-history");
  const premium = panel.locator('[data-pricing="premium"]');
  await expect(premium.locator('[data-outcome="repaid"]')).toContainText(
    "1.75% – 3.25%",
  );
  await expect(premium.locator('[data-outcome="open"]')).toContainText(
    "Not enough history",
  );
  await expect(
    panel.locator('[data-pricing="interest"] [data-outcome="open"]'),
  ).toContainText("4.10%");
  await expect(page.getByTestId("commit-form")).toBeVisible();
  // The commitment form keeps the offer's own terms.
  await expect(page.locator('input[name="premium"]')).toHaveValue(
    o.maxPremium as string,
  );
  expect(
    requests.some(
      (r) =>
        r.startsWith("/api/v1/analytics/pricing?") && r.includes("termDays=7"),
    ),
  ).toBe(true);
  await panelAccessible(page);
  await page.screenshot({
    path: `${shots}pricing-protection.png`,
    fullPage: true,
  });
});
