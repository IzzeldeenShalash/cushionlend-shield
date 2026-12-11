/**
 * Activity and notifications with a mocked API over the real production build and its real
 * service worker: notifications are deduplicated across the index and the
 * live stream, flagged on a rollback and settled at their new block; read
 * and dismiss persist as IDs only; offline and stale states are stated; the
 * cache holds static files only (no API response, no wallet data); the
 * shell passes Chromium's installability audit; mobile without a wallet
 * bridge is read-only and responsive. Delivery is never promised.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, type Route, test } from "@playwright/test";
import {
  accessible,
  connect,
  fixedWallet,
  freshness,
  loanView,
  mockApi,
  NOW_MS,
} from "../borrow/mock";

const evidence = fileURLToPath(
  new URL("../../../evidence/stages/36/", import.meta.url),
);
const shots = `${evidence}screenshots/`;
mkdirSync(shots, { recursive: true });
const report: Record<string, unknown> = {};
test.afterAll(() =>
  writeFileSync(
    `${evidence}pwa-audit.json`,
    `${JSON.stringify(report, null, 2)}\n`,
  ),
);

const LOAN = "ab".repeat(32);
const WATCHED = "cd".repeat(32);
const SLOT0 = 1_655_683_200_000;
const slotAt = (ms: number) => String(Math.floor((ms - SLOT0) / 1000));
const tx = (c: string) => c.repeat(64);

type T = {
  eventId: string;
  action: string;
  kind: string;
  lane: string;
  loanId: string;
  txHash: string;
  blockHeight: number;
  blockHash: string;
  slot: string;
  inputRef: null;
  outputRef: null;
  priorVersion: string | null;
  newVersion: string | null;
  flows: Record<string, string>;
};
function transition(
  c: string,
  height: number,
  action: string,
  detail: string | null,
  loanId = LOAN,
): T {
  return {
    eventId: `${height}-${"e".repeat(8)}-${c}`,
    action,
    kind: "Agreement",
    lane: "native",
    loanId,
    txHash: tx(c),
    blockHeight: height,
    blockHash: "e".repeat(64),
    slot: slotAt(NOW_MS - (5_510_100 - height) * 20_000),
    inputRef: null,
    outputRef: null,
    priorVersion: null,
    newVersion: action === "agreement-closed" ? null : "1",
    flows: detail
      ? action === "agreement-closed"
        ? { closeAction: detail }
        : { updateAction: detail }
      : {},
  };
}

const CREATED = transition("1", 5_510_010, "agreement-created", null);
const PARTIAL = transition("2", 5_510_020, "agreement-updated", "PartialTag");
const REPAID = transition("3", 5_510_030, "agreement-closed", "RepayTag");
const REPAID_AGAIN = {
  ...transition("3", 5_510_031, "agreement-closed", "RepayTag"),
  eventId: `5510031-${"f".repeat(8)}-3`,
};

/** Serves the agreement from a mutable index; optional delay per read. */
async function serveLoans(
  page: Page,
  state: { transitions: T[]; status: "active" | "closed"; delayMs: number },
  borrower: string,
) {
  await page.route("**/api/v1/loans/**", async (route: Route) => {
    const id = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/").pop() ?? "",
    );
    if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs));
    const loan = {
      ...loanView({
        borrower,
        id,
        status: id === LOAN ? state.status : "active",
        maturityMs: BigInt(NOW_MS + 30 * 60_000),
      }),
    };
    const transitions =
      id === LOAN
        ? state.transitions
        : [transition("9", 5_510_005, "agreement-created", null, WATCHED)];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        data: { loan, transitions, successor: null, freshness: freshness() },
        meta: {},
      }),
    });
  });
}

/** A scripted event stream; each reconnect gets the current frames. */
async function serveEvents(page: Page, frames: { current: string }) {
  await page.route("**/api/v1/events", (route) =>
    route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
      },
      body: `retry: 400\n\n${frames.current}`,
    }),
  );
}
const frame = (event: string, data: unknown) =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

const notification = (page: Page, txHash: string, action: string) =>
  page.locator(`[data-notification="tx:${txHash}:${action}"]`);

test("notifications are deduplicated, flagged on rollback, settled at the new block, and read state persists as IDs", async ({
  page,
}) => {
  const { key, refs } = await fixedWallet(page);
  const state = {
    transitions: [CREATED, PARTIAL],
    status: "active" as "active" | "closed",
    delayMs: 0,
  };
  const borrowing = loanView({
    borrower: key,
    maturityMs: BigInt(NOW_MS + 30 * 60_000),
  });
  await mockApi(page, {
    utxoRefs: refs,
    positions: {
      address: "",
      paymentKeyHash: key,
      borrowing: [borrowing],
      lending: [],
      protecting: [],
      openOffers: [],
      openProtection: [],
      freshness: freshness(),
    },
  });
  await serveLoans(page, state, key);
  // The live stream repeats the partial repayment the index already has and
  // announces the full repayment before the index shows it.
  const frames = {
    current:
      frame("transition", PARTIAL) +
      frame("transition", REPAID) +
      frame("status", { height: 5_510_030, hash: "e".repeat(64) }),
  };
  await serveEvents(page, frames);

  await page.goto("/app/activity");
  await connect(page);
  await expect(page.getByTestId("delivery-note")).toContainText(
    "delivery is not guaranteed",
  );
  await expect(notification(page, REPAID.txHash, REPAID.action)).toBeVisible();
  const items = page.locator("[data-notification]");
  // created, partial, repaid (each once, though repeated on every reconnect)
  // and the 1-hour maturity reminder.
  await expect(items).toHaveCount(4);
  await page.waitForTimeout(1500); // several reconnects replay the same frames
  await expect(items).toHaveCount(4);
  const ids = await items.evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-notification")),
  );
  expect(new Set(ids).size).toBe(ids.length);
  await expect(
    page.locator(`[data-notification="maturity:${LOAN}:1h"]`),
  ).toContainText("Repay before maturity");
  await expect(page.getByTestId("nav-unread").first()).toContainText("4");
  await page.screenshot({ path: `${shots}activity.png`, fullPage: true });

  // Rollback to below the repayment: flagged until the index has been re-read.
  state.delayMs = 4000;
  frames.current = frame("rollback", {
    from: 5_510_030,
    toHeight: 5_510_025,
    toHash: "e".repeat(64),
  });
  const repaid = notification(page, REPAID.txHash, REPAID.action);
  await expect(repaid).toHaveAttribute("data-rolled-back", "true");
  await expect(repaid.getByTestId("rolled-back")).toBeVisible();
  await expect(
    notification(page, PARTIAL.txHash, PARTIAL.action),
  ).toHaveAttribute("data-rolled-back", "false");
  await page.screenshot({
    path: `${shots}activity-rollback.png`,
    fullPage: true,
  });

  // The index then shows the repayment re-confirmed one block later.
  state.transitions = [CREATED, PARTIAL, REPAID_AGAIN];
  state.status = "closed";
  frames.current = frame("status", { height: 5_510_031, hash: "e".repeat(64) });
  await expect(repaid).toHaveAttribute("data-rolled-back", "false", {
    timeout: 30_000,
  });
  await expect(repaid).toContainText("5,510,031");
  await expect(
    page.locator(`[data-notification^="tx:${REPAID.txHash}"]`),
  ).toHaveCount(1);
  state.delayMs = 0;
  report.dedupeAndRollback = {
    beforeRollback: ids,
    rolledBackFlagged: true,
    settledAtHeight: 5_510_031,
    repeatsAfterReconnects: 1,
  };

  // Read and dismiss persist across a reload, stored as IDs only.
  await notification(page, PARTIAL.txHash, PARTIAL.action)
    .getByRole("button", { name: "Mark as read" })
    .click();
  await notification(page, CREATED.txHash, CREATED.action)
    .getByRole("button", { name: "Dismiss" })
    .click();
  await page.reload();
  await connect(page);
  await expect(
    notification(page, PARTIAL.txHash, PARTIAL.action),
  ).toHaveAttribute("data-read", "true");
  await expect(notification(page, CREATED.txHash, CREATED.action)).toHaveCount(
    0,
  );
  const stored = await page.evaluate(() =>
    Object.fromEntries(
      Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]),
    ),
  );
  const marks = JSON.parse(stored["shield.activity.state.v1"] ?? "{}");
  for (const id of [...marks.read, ...marks.dismissed])
    expect(id).toMatch(/^(tx:[0-9a-f]{64}:[a-z-]+|maturity:[0-9a-f]{64}:\w+)$/);
  expect(JSON.stringify(stored)).not.toContain("addr_test");
  report.localStorage = { keys: Object.keys(stored), marks };

  // Watching a public agreement ID without being party to it.
  await page.getByTestId("watch-input").fill(WATCHED);
  await page.getByRole("button", { name: "Watch", exact: true }).click();
  await expect(page.getByTestId("watch-list")).toContainText(
    WATCHED.slice(0, 8),
  );
  await expect(
    page.locator(`[data-notification="tx:${tx("9")}:agreement-created"]`),
  ).toContainText("Watching");
  await accessible(page);

  // Reminders off removes the maturity reminder.
  await page.getByTestId("reminders-toggle").click();
  await expect(page.locator('[data-kind="maturity"]')).toHaveCount(0);
});

test("the stream status, offline state and a stale index are stated", async ({
  page,
  context,
}) => {
  await mockApi(page, {});
  await page.route("**/api/v1/network", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        data: {
          network: "preprod",
          deploymentId: "d".repeat(64),
          provider: "gateway",
          lanes: [],
          freshness: { ...freshness(true), indexedHeight: 5_509_900 },
        },
        meta: {},
      }),
    }),
  );
  let streamUp = true;
  await page.route("**/api/v1/events", (route) =>
    streamUp
      ? route.fulfill({
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
          body: `retry: 400\n\n${frame("status", { height: 1, hash: "e".repeat(64) })}`,
        })
      : route.abort("connectionrefused"),
  );
  await page.goto("/app/activity");
  const status = page.getByTestId("update-status");
  await expect(status).toContainText("behind the chain tip");
  streamUp = false;
  await expect(status).toHaveAttribute("data-stream", "reconnecting");
  await expect(status).toContainText("Reconnecting to live updates");
  await page.screenshot({ path: `${shots}reconnecting.png` });

  // Wait for the worker so the shell can load without the network.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  await expect(page.getByTestId("offline-banner")).toContainText(
    "nothing can be built, signed or submitted",
  );
  await expect(status).toHaveAttribute("data-stream", "offline");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Activity", level: 1 }),
  ).toBeVisible();
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  await page.screenshot({ path: `${shots}offline.png`, fullPage: true });
  await context.setOffline(false);
  await expect(page.getByTestId("offline-banner")).toHaveCount(0);
  report.offline = {
    shellLoadedOffline: true,
    bannerShown: true,
    staleIndexStated: true,
    reconnectingStated: true,
  };
});

test("the cache holds static files only: no API responses, health, wallet or transaction data", async ({
  page,
}) => {
  const { key, refs } = await fixedWallet(page);
  const requests = await mockApi(page, {
    utxoRefs: refs,
    positions: {
      address: "",
      paymentKeyHash: key,
      borrowing: [loanView({ borrower: key })],
      lending: [],
      protecting: [],
      openOffers: [],
      openProtection: [],
      freshness: freshness(),
    },
    loans: {
      [LOAN]: {
        loan: loanView({ borrower: key }),
        transitions: [CREATED],
        successor: null,
        freshness: freshness(),
      },
    },
  });
  await page.goto("/app");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload(); // now controlled by the worker
  await connect(page);
  for (const path of [
    "/app/market",
    "/app/portfolio",
    "/app/activity",
    "/app/settings",
    `/app/explorer/${LOAN}`,
  ])
    await page.goto(path).then(() => page.waitForLoadState("networkidle"));
  await page.waitForTimeout(1500);
  expect(requests.length).toBeGreaterThan(5);

  const inspection = await page.evaluate(async () => {
    const out: Record<
      string,
      { url: string; type: string | null; bytes: number; body: string }[]
    > = {};
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      out[name] = [];
      for (const req of await cache.keys()) {
        const res = await cache.match(req);
        const text = res ? await res.clone().text() : "";
        out[name].push({
          url: req.url,
          type: res?.headers.get("content-type") ?? null,
          bytes: text.length,
          body: text,
        });
      }
    }
    return {
      out,
      controlled: navigator.serviceWorker.controller !== null,
      scope: (await navigator.serviceWorker.getRegistration())?.scope ?? null,
    };
  });
  expect(inspection.controlled).toBe(true);
  const entries = Object.values(inspection.out).flat();
  expect(entries.length).toBeGreaterThan(10);
  const origin = "http://127.0.0.1:4185";
  for (const e of entries) {
    const u = new URL(e.url);
    expect(u.origin, e.url).toBe(origin);
    expect(u.pathname, e.url).not.toMatch(/^\/(api|health)/);
    expect(u.pathname, e.url).toMatch(
      /^\/(index\.html|manifest\.webmanifest|icons\/[\w.-]+\.(png|svg)|assets\/[\w.-]+\.(js|css|woff2)|registerSW\.js|sw\.js|workbox-[\w]+\.js)$/,
    );
    // Build files are code; every other cached body must hold no chain
    // data, key or wallet payload seen during the session.
    if (!u.pathname.startsWith("/assets/"))
      for (const marker of [
        key,
        "addr_test",
        LOAN,
        "datumCbor",
        "paymentKeyHash",
      ])
        expect(e.body.includes(marker), `${marker} in ${e.url}`).toBe(false);
  }
  report.cacheInspection = {
    scope: inspection.scope,
    caches: Object.fromEntries(
      Object.entries(inspection.out).map(([name, list]) => [
        name,
        list.map((e) => ({
          path: new URL(e.url).pathname.replace(/\?.*$/, ""),
          type: e.type,
          bytes: e.bytes,
        })),
      ]),
    ),
    apiRequestsMade: requests.length,
    apiEntriesCached: 0,
  };
  writeFileSync(
    `${evidence}cache-inspection.json`,
    `${JSON.stringify(report.cacheInspection, null, 2)}\n`,
  );
});

test("the shell passes Chromium's installability audit and the install prompt works", async ({
  page,
}) => {
  await mockApi(page, {});
  await page.goto("/app");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  const cdp = await page.context().newCDPSession(page);
  const manifest = await cdp.send("Page.getAppManifest");
  const { installabilityErrors } = await cdp.send(
    "Page.getInstallabilityErrors",
  );
  expect(manifest.errors).toEqual([]);
  expect(installabilityErrors).toEqual([]);
  const parsed = JSON.parse(manifest.data ?? "{}");
  expect(parsed.display).toBe("standalone");
  expect(parsed.start_url).toBe("/app");
  expect(parsed.name).toContain("Preprod");
  const sizes = parsed.icons.map(
    (i: { sizes: string; purpose?: string }) =>
      `${i.sizes}${i.purpose ? `:${i.purpose}` : ""}`,
  );
  expect(sizes).toEqual(
    expect.arrayContaining(["192x192", "512x512", "512x512:maskable"]),
  );
  for (const icon of parsed.icons) {
    const r = await page.request.get(icon.src);
    expect(r.status(), icon.src).toBe(200);
    expect(r.headers()["content-type"]).toContain("image/png");
  }
  report.installability = {
    manifestUrl: manifest.url,
    manifestErrors: manifest.errors,
    installabilityErrors,
    manifest: parsed,
  };

  // The install button appears when the browser offers installation.
  await page.goto("/app/settings");
  await expect(page.getByTestId("install-hint")).toBeVisible();
  await page.evaluate(() => {
    const e = new Event("beforeinstallprompt", {
      cancelable: true,
    }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: string }>;
    };
    (window as unknown as { __prompted: number }).__prompted = 0;
    e.prompt = async () => {
      (window as unknown as { __prompted: number }).__prompted += 1;
    };
    e.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(e);
  });
  await page.getByTestId("install").click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __prompted: number }).__prompted,
      ),
    )
    .toBe(1);
  await expect(page.getByTestId("install-hint")).toBeVisible();
});

test("settings: network status, provider setup, preferences, clear local data and disconnect", async ({
  page,
}) => {
  const { refs } = await fixedWallet(page);
  await mockApi(page, { utxoRefs: refs });
  await page.goto("/app/settings");
  await connect(page);
  const net = page.getByTestId("network-status");
  await expect(net).toContainText("Preprod testnet");
  await expect(net).toContainText("Online (gateway)");
  await expect(
    page.getByRole("heading", { name: "Provider setup" }),
  ).toBeVisible();
  await expect(page.getByText("PROVIDER=gateway")).toBeVisible();

  await page.getByTestId("motion-reduce").check();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduce");
  await page.getByTestId("pref-ai").uncheck();
  await page.getByTestId("pref-reminders").uncheck();
  await page.screenshot({ path: `${shots}settings.png`, fullPage: true });
  const stored = await page.evaluate(() => ({ ...localStorage }));
  expect(stored["shield.pref.motion"]).toBe("reduce");
  expect(stored["shield.assistant.useModel"]).toBe("false");
  expect(stored["shield.pref.reminders"]).toBe("false");
  // The Risk Lab honours the same AI opt-out.
  await page.goto("/app/risk");
  await expect(page.getByTestId("assistant-use-model")).not.toBeChecked();

  await page.goto("/app/settings");
  await connect(page);
  await page.getByRole("button", { name: "Disconnect wallet" }).click();
  await expect(page.getByText("No wallet connected.")).toBeVisible();
  // Clearing reloads the page after a short notice: wait for that reload.
  const reloaded = page.waitForEvent("framenavigated");
  await page.getByTestId("clear-local").click();
  await reloaded;
  await page.waitForLoadState("load");
  await expect(
    page.getByRole("heading", { name: "Settings", level: 1 }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).filter((k) => k.startsWith("shield.")),
      ),
    )
    .toEqual([]);
  await expect(page.locator("html")).not.toHaveAttribute("data-motion", /.+/);
  await accessible(page);
});

for (const device of [
  { name: "phone", width: 390, height: 844 },
  { name: "small-phone", width: 320, height: 640 },
  { name: "tablet", width: 820, height: 1180 },
]) {
  test(`${device.name} without a wallet bridge is read-only and responsive`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: device.width, height: device.height },
      isMobile: device.width < 800,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await mockApi(page, {});
    const results: Record<string, number> = {};
    for (const path of [
      "/app",
      "/app/market",
      "/app/activity",
      "/app/settings",
      "/app/risk",
    ]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      results[path] = overflow;
      expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(0);
    }
    await page.goto("/app/activity");
    await page.screenshot({
      path: `${shots}${device.name}-activity.png`,
      fullPage: true,
    });
    await page.goto("/app/settings");
    await page.screenshot({
      path: `${shots}${device.name}-settings.png`,
      fullPage: true,
    });
    if (device.width < 1024) {
      await page.getByRole("button", { name: "Open navigation" }).click();
      await expect(
        page.getByRole("dialog").getByRole("link", { name: /Activity/ }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Close navigation" }).click();
    }
    await page.getByTestId("wallet-button").click();
    await expect(page.getByTestId("read-only-note")).toContainText(
      "Read-only here",
    );
    await expect(
      page.getByText("use a desktop browser with a CIP-30 wallet"),
    ).toBeVisible();
    await page.screenshot({ path: `${shots}${device.name}-read-only.png` });
    await page.keyboard.press("Escape");
    await accessible(page);
    const responsive = (report.responsive ?? {}) as Record<string, unknown>;
    report.responsive = responsive;
    responsive[device.name] = {
      viewport: `${device.width}x${device.height}`,
      horizontalOverflowPx: results,
      readOnlyNoteShown: true,
    };
    await context.close();
  });
}

test("theme: the colour wheel recolours the whole site, persists and resets", async ({
  page,
}) => {
  const { refs } = await fixedWallet(page);
  await mockApi(page, { utxoRefs: refs });
  // The start-up animation plays once per tab and never blocks the page.
  await page.goto("/app/settings");
  await expect(page.getByTestId("splash")).toBeAttached();
  await page.screenshot({ path: `${shots}splash.png` });
  await expect(page.getByTestId("splash")).toHaveCount(0, { timeout: 4000 });
  const heading = page.getByRole("heading", { name: "Theme", level: 2 });
  const colour = () => heading.evaluate((e) => getComputedStyle(e).color);
  const rose = await colour();

  await page.getByRole("button", { name: "Ocean" }).click();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "custom");
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue("--th-h"),
      ),
    )
    .toBe("212.94");
  expect(await colour()).not.toBe(rose);
  const wheel = page.getByTestId("theme-wheel");
  await expect(wheel).toHaveAttribute("aria-valuenow", "235");
  await wheel.focus();
  await page.keyboard.press("ArrowRight");
  await expect(wheel).toHaveAttribute("aria-valuenow", "240");
  await page.getByTestId("theme-intensity").fill("80");
  await expect(page.getByTestId("theme-panel")).toContainText("80%");
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("shield.pref.theme") ?? "null"),
  );
  expect(stored).toEqual({ hue: 240, intensity: 0.8 });
  await accessible(page);
  await page.screenshot({ path: `${shots}theme-settings.png`, fullPage: true });

  // The whole site follows, and the choice survives a reload (no splash
  // again in the same tab).
  await page.goto("/app");
  await expect(html).toHaveAttribute("data-theme", "custom");
  await expect(page.getByTestId("splash")).toHaveCount(0);
  await page.screenshot({ path: `${shots}theme-dashboard.png` });

  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Reset to Rose" }).click();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  expect(await colour()).toBe(rose);
  expect(
    await page.evaluate(() => localStorage.getItem("shield.pref.theme")),
  ).toBeNull();

  await page.getByTestId("pref-splash").uncheck();
  expect(
    await page.evaluate(() => localStorage.getItem("shield.pref.splash")),
  ).toBe("off");
});
