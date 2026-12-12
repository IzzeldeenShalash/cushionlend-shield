/**
 * Phone notifications and the weekly digest on the Notifications page, and
 * the digest page the weekly notification opens. The API and wallet are
 * mocked with the dashboard's shared scene; the push and digest API is
 * mocked here and checks the test wallet's real CIP-8 signature over each
 * exact message. The browser's Notification and PushManager are stubbed,
 * so no permission prompt or push service is involved; the stubs count
 * permission requests, which must come only from the user's click.
 */
import { utf8, verifyDataSignature } from "@cushionlend/shared/xray";
import { expect, type Page, type Route, test } from "@playwright/test";
import { accessible, connect, ok } from "../borrow/mock";
import { DAY, HOUR, id, setup } from "./scene";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/e2e-device";
// A 65-byte uncompressed point's shape; the stub never checks the curve.
const PUBLIC_KEY = Buffer.from(
  Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : i)),
).toString("base64url");

type Stub = {
  permission: string;
  asked: number;
  subscribed: number;
  unsubscribed: number;
  hasSub: boolean;
};

/** Stand-ins for the browser's Notification and PushManager. */
async function stubPush(page: Page) {
  await page.addInitScript((endpoint: string) => {
    const state = {
      permission: "default",
      asked: 0,
      subscribed: 0,
      unsubscribed: 0,
      hasSub: false,
    };
    let sub: unknown = null;
    (window as unknown as { __push: typeof state }).__push = state;
    // A function with the two statics the app reads, like the real one.
    function FakeNotification() {}
    Object.defineProperty(FakeNotification, "permission", {
      get: () => state.permission,
    });
    Object.defineProperty(FakeNotification, "requestPermission", {
      value: async () => {
        state.asked++;
        state.permission = "granted";
        return "granted";
      },
    });
    Object.defineProperty(window, "Notification", {
      value: FakeNotification,
      configurable: true,
      writable: true,
    });
    const make = (key: ArrayBuffer) => ({
      endpoint,
      options: { applicationServerKey: key, userVisibleOnly: true },
      toJSON: () => ({
        endpoint,
        expirationTime: null,
        keys: { p256dh: `B${"A".repeat(86)}`, auth: "A".repeat(22) },
      }),
      unsubscribe: async () => {
        state.unsubscribed++;
        state.hasSub = false;
        sub = null;
        return true;
      },
    });
    const proto = PushManager.prototype as unknown as Record<string, unknown>;
    proto.getSubscription = async () => sub;
    proto.subscribe = async (o: { applicationServerKey: Uint8Array }) => {
      state.subscribed++;
      state.hasSub = true;
      sub = make(new Uint8Array(o.applicationServerKey).buffer);
      return sub;
    };
  }, ENDPOINT);
}

const stub = (page: Page) =>
  page.evaluate(() => (window as unknown as { __push: Stub }).__push);

const TEXT: Record<string, (n: string) => string> = {
  subscribe: (n) =>
    `Send CushionLend alerts for this wallet to this device: ${n}`,
  unsubscribe: (n) =>
    `Stop CushionLend alerts for this wallet on this device: ${n}`,
  "digest-on": (n) => `Send me the weekly CushionLend digest: ${n}`,
  "digest-off": (n) => `Stop the weekly CushionLend digest: ${n}`,
  "telegram-link": (n) =>
    `Link a Telegram chat to my weekly CushionLend digest: ${n}`,
};
const ACTION_OF: Record<string, string> = {
  "/api/v1/push/subscribe": "subscribe",
  "/api/v1/push/unsubscribe": "unsubscribe",
  "/api/v1/digest/opt-in": "digest-on",
  "/api/v1/digest/opt-out": "digest-off",
  "/api/v1/digest/telegram": "telegram-link",
};

/** A push and digest server that verifies every CIP-8 proof it is sent. */
async function servePush(
  page: Page,
  o: { enabled?: boolean; telegram?: boolean } = {},
) {
  const enabled = o.enabled ?? true;
  const state = {
    nonces: new Map<string, string>(),
    signed: [] as string[],
    device: null as string | null,
    weekly: false,
    telegram: false,
    subscriptions: [] as unknown[],
  };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  const now = Date.now();
  const digest = (address: string) => ({
    address,
    week: "2026-W51",
    from: new Date(now - 7 * DAY).toISOString(),
    to: new Date(now).toISOString(),
    dueSoon: [
      {
        loanId: id("7710"),
        role: "borrower",
        maturityMs: String(now + 3 * DAY),
        remainingDebt: "2100",
        asset: "tUSDM",
      },
      {
        loanId: id("51a9"),
        role: "lender",
        maturityMs: String(now + 20 * HOUR),
        remainingDebt: "1840",
        asset: "tUSDM",
      },
    ],
    repayments: [
      {
        loanId: id("3482"),
        role: "lender",
        txHash: "f".repeat(64),
        atMs: now - 3 * HOUR,
        kind: "partial",
        amount: "500",
        asset: "tUSDM",
      },
    ],
    claims: [],
    openProtectionOpportunities: 4,
    limitations: [
      "From this deployment's index since its coverage start; not financial advice.",
    ],
  });
  await page.route(/\/api\/v1\/(push|digest)(\/|\?|$)/, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    if (path === "/api/v1/push/config")
      return json(
        route,
        200,
        ok({
          push: { enabled, publicKey: enabled ? PUBLIC_KEY : null },
          digest: { enabled },
          telegram: {
            enabled: enabled && Boolean(o.telegram),
            bot: o.telegram ? "ShieldDigestBot" : null,
          },
          reason: enabled
            ? null
            : "Phone notifications are not configured on this server.",
        }),
      );
    if (!enabled)
      return json(route, 503, {
        ok: false,
        error: {
          code: "FEATURE_NOT_VERIFIED",
          message: "Not configured.",
          retryable: false,
        },
      });
    if (method === "GET" && path === "/api/v1/digest/status")
      return json(
        route,
        200,
        ok({
          address: url.searchParams.get("address"),
          weekly: state.weekly,
          telegram: state.telegram,
          lastSentAt: null,
        }),
      );
    if (method === "GET" && path === "/api/v1/digest")
      return json(
        route,
        200,
        ok(digest(url.searchParams.get("address") ?? "")),
      );
    const body = route.request().postDataJSON();
    if (path === "/api/v1/push/device")
      return json(
        route,
        200,
        ok(
          body.endpoint === ENDPOINT && state.device
            ? { subscribed: true, address: state.device }
            : { subscribed: false, address: null },
        ),
      );
    if (path === "/api/v1/push/challenges") {
      const nonce = (state.nonces.size + 1).toString(16).padStart(64, "c");
      state.nonces.set(nonce, `${body.address}:${body.action}`);
      return json(
        route,
        200,
        ok({
          nonce,
          action: body.action,
          message: TEXT[body.action]?.(nonce),
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        }),
      );
    }
    const action = ACTION_OF[path];
    if (!action || state.nonces.get(body.nonce) !== `${body.address}:${action}`)
      return json(route, 409, {
        ok: false,
        error: { code: "SESSION_EXPIRED", message: "Used.", retryable: false },
      });
    try {
      verifyDataSignature(
        { signature: body.signature, key: body.key },
        utf8((TEXT[action] as (n: string) => string)(body.nonce)),
        body.address,
      );
    } catch {
      return json(route, 403, {
        ok: false,
        error: {
          code: "INVALID_WITNESS",
          message: "Bad proof.",
          retryable: false,
        },
      });
    }
    state.nonces.delete(body.nonce);
    state.signed.push((TEXT[action] as (n: string) => string)(body.nonce));
    const address = body.address as string;
    if (action === "subscribe") {
      state.device = address;
      state.subscriptions.push(body.subscription);
      return json(route, 200, ok({ address, subscribed: true, devices: 1 }));
    }
    if (action === "unsubscribe") {
      state.device = null;
      return json(route, 200, ok({ address, subscribed: false, devices: 0 }));
    }
    if (action === "telegram-link")
      return json(
        route,
        200,
        ok({
          code: "K7QF-M2XD",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          bot: "ShieldDigestBot",
        }),
      );
    state.weekly = action === "digest-on";
    if (!state.weekly) state.telegram = false;
    return json(
      route,
      200,
      ok({
        address,
        weekly: state.weekly,
        telegram: state.telegram,
        lastSentAt: null,
      }),
    );
  });
  return state;
}

const blur = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test("phone notifications: permission only on click, a signed subscription, then off", async ({
  page,
}) => {
  await stubPush(page);
  await setup(page);
  const server = await servePush(page);
  await page.goto("/app/notifications");
  await connect(page);
  const toggle = page.getByRole("switch", { name: "Phone notifications" });
  const note = page.getByTestId("phone-note");
  await expect(note).toHaveText("Off: alerts on this phone or computer");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(toggle).toBeEnabled();
  // Nothing was asked of the browser while the page loaded.
  expect((await stub(page)).asked).toBe(0);
  await expect(
    page.getByRole("switch", { name: "Email notifications" }),
  ).toBeDisabled();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(note).toHaveText(
    "On for this device: maturity, repayments, claims, reserves",
  );
  await expect(page.getByTestId("push-notice")).toHaveText(
    "Phone notifications are on for this device. Nothing moved on chain.",
  );
  const after = await stub(page);
  expect([after.asked, after.subscribed, after.permission]).toEqual([
    1,
    1,
    "granted",
  ]);
  // The wallet signed exactly the subscribe message, and the proof verified.
  expect(server.signed).toHaveLength(1);
  expect(server.signed[0]).toMatch(
    /^Send CushionLend alerts for this wallet to this device: [0-9a-f]{64}$/,
  );
  expect(server.subscriptions[0]).toEqual({
    endpoint: ENDPOINT,
    keys: { p256dh: `B${"A".repeat(86)}`, auth: "A".repeat(22) },
  });
  await blur(page);
  await accessible(page);

  // Off again: its own signature, and the browser subscription is removed.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("push-notice")).toHaveText(
    "Phone notifications are off for this device.",
  );
  expect(server.signed[1]).toMatch(
    /^Stop CushionLend alerts for this wallet on this device: [0-9a-f]{64}$/,
  );
  expect((await stub(page)).unsubscribed).toBe(1);
  expect((await stub(page)).asked).toBe(1);
});

test("on a server without push keys the rows say so and cannot be switched", async ({
  page,
}) => {
  await stubPush(page);
  await setup(page);
  await servePush(page, { enabled: false });
  await page.goto("/app/notifications");
  await connect(page);
  await expect(page.getByTestId("phone-note")).toHaveText(
    "Not configured on this server",
  );
  await expect(page.getByTestId("digest-note")).toHaveText(
    "Not configured on this server",
  );
  await expect(
    page.getByRole("switch", { name: "Phone notifications" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("switch", { name: "Weekly digest" }),
  ).toBeDisabled();
  await expect(page.getByText("Not offered", { exact: true })).toHaveCount(1);
  expect((await stub(page)).asked).toBe(0);
  await blur(page);
  await accessible(page);
});

test("weekly digest: a signed opt-in, a Telegram code, and the digest page", async ({
  page,
}) => {
  await stubPush(page);
  await setup(page);
  const server = await servePush(page, { telegram: true });
  await page.goto("/app/notifications");
  await connect(page);
  const digest = page.getByRole("switch", { name: "Weekly digest" });
  await expect(page.getByTestId("digest-note")).toHaveText(
    "Off: loans due, repayments and claims, once a week",
  );
  await digest.click();
  await expect(digest).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("digest-note")).toHaveText("On: every Monday");
  expect(server.signed[0]).toMatch(
    /^Send me the weekly CushionLend digest: [0-9a-f]{64}$/,
  );
  // Telegram: one more signature for a one-time code and the bot's link.
  await page.getByTestId("telegram-link").click();
  const code = page.getByTestId("telegram-code");
  await expect(code).toContainText("@ShieldDigestBot");
  await expect(code).toContainText("K7QF-M2XD");
  await expect(
    code.getByRole("link", { name: "Open Telegram" }),
  ).toHaveAttribute("href", "https://t.me/ShieldDigestBot?start=K7QFM2XD");
  expect(server.signed[1]).toMatch(
    /^Link a Telegram chat to my weekly CushionLend digest: [0-9a-f]{64}$/,
  );
  // Digest and Telegram need no notification permission.
  expect((await stub(page)).asked).toBe(0);
  await blur(page);
  await accessible(page);

  await page.getByTestId("digest-link").click();
  await expect(page).toHaveURL(/\/app\/digest$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Weekly digest",
  );
  await expect(page.getByTestId("digest-week")).toHaveText("2026-W51");
  await expect(page.getByTestId("digest-count-due")).toHaveText("2");
  await expect(page.getByTestId("digest-count-repayments")).toHaveText("1");
  await expect(page.getByTestId("digest-count-claims")).toHaveText("0");
  await expect(page.getByTestId("digest-count-opportunities")).toHaveText("4");
  const due = page.getByTestId("digest-due").locator("li");
  await expect(due).toHaveCount(2);
  await expect(due.first()).toContainText("You borrow");
  await expect(due.first()).toContainText("2,100 tUSDM owed");
  await expect(due.first().getByRole("link")).toHaveAttribute(
    "href",
    `/app/loans/${id("7710")}`,
  );
  await expect(page.getByTestId("digest-repayments")).toContainText(
    "Partly repaid, 500 tUSDM",
  );
  await expect(page.getByTestId("digest-claims")).toContainText(
    "No collateral was claimed on your loans in the last 7 days.",
  );
  await blur(page);
  await accessible(page);
});

test("the notification's digest link opens without a connected wallet", async ({
  page,
}) => {
  await setup(page);
  await servePush(page);
  const address =
    "addr_test1vq36pg84u8qw9a53lxsmc228nu6sxc5nvg69dl0czt5hvychhjc9p";
  await page.goto(`/app/digest?address=${encodeURIComponent(address)}`);
  await expect(page.getByTestId("digest-count-due")).toHaveText("2");
  await expect(page.getByText(`For ${address}`)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open the protection market" }),
  ).toHaveAttribute("href", "/app/protection");
  await blur(page);
  await accessible(page);
});
