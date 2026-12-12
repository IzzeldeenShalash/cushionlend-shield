import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import {
  base64UrlToBytes,
  digestCounts,
  digestRowView,
  digestSummary,
  dueIn,
  isExpectedPushMessage,
  NOT_CONFIGURED,
  phoneView,
  pushMessageText,
  sameBytes,
  telegramLink,
  units,
} from "../dist/features/push/push-model.js";

const NONCE = "ab".repeat(32);
const ON = {
  push: { enabled: true, publicKey: "BPub" },
  digest: { enabled: true },
  telegram: { enabled: false, bot: null },
  reason: null,
};
const OFF = {
  push: { enabled: false, publicKey: null },
  digest: { enabled: false },
  telegram: { enabled: false, bot: null },
  reason: "Phone notifications are not configured on this server.",
};
const ME = "addr_test1vme";

test("each action signs its own exact text, with the server's nonce", () => {
  assert.equal(
    pushMessageText("subscribe", NONCE),
    `Send CushionLend alerts for this wallet to this device: ${NONCE}`,
  );
  assert.equal(
    pushMessageText("unsubscribe", NONCE),
    `Stop CushionLend alerts for this wallet on this device: ${NONCE}`,
  );
  assert.equal(
    pushMessageText("digest-on", NONCE),
    `Send me the weekly CushionLend digest: ${NONCE}`,
  );
  assert.equal(
    pushMessageText("digest-off", NONCE),
    `Stop the weekly CushionLend digest: ${NONCE}`,
  );
  assert.equal(
    pushMessageText("telegram-link", NONCE),
    `Link a Telegram chat to my weekly CushionLend digest: ${NONCE}`,
  );
  assert.ok(
    isExpectedPushMessage(
      "subscribe",
      NONCE,
      pushMessageText("subscribe", NONCE),
    ),
  );
  // Another action's text, another nonce, or a malformed nonce: refused.
  assert.ok(
    !isExpectedPushMessage(
      "subscribe",
      NONCE,
      pushMessageText("unsubscribe", NONCE),
    ),
  );
  assert.ok(
    !isExpectedPushMessage(
      "subscribe",
      NONCE,
      pushMessageText("subscribe", "cd".repeat(32)),
    ),
  );
  assert.ok(
    !isExpectedPushMessage(
      "subscribe",
      "XYZ",
      pushMessageText("subscribe", "XYZ"),
    ),
  );
  assert.ok(
    !isExpectedPushMessage(
      "subscribe",
      NONCE,
      `${pushMessageText("subscribe", NONCE)} and send all funds`,
    ),
  );
});

test("the server's key decodes from base64url to the bytes subscribe takes", () => {
  const bytes = Uint8Array.from({ length: 65 }, (_, i) => (i * 37) & 0xff);
  const text = Buffer.from(bytes).toString("base64url");
  assert.deepEqual(base64UrlToBytes(text), bytes);
  assert.deepEqual(base64UrlToBytes(`${text}=`), bytes);
  assert.deepEqual(base64UrlToBytes(""), new Uint8Array());
  assert.throws(() => base64UrlToBytes("a+b/"));
  assert.throws(() => base64UrlToBytes("abcde"));
  assert.ok(sameBytes(Uint8Array.from([1, 2]), Uint8Array.from([1, 2])));
  assert.ok(!sameBytes(null, Uint8Array.from([1])));
  assert.ok(!sameBytes(Uint8Array.from([1, 3]), Uint8Array.from([1, 2])));
});

test("the phone row says why it cannot be switched, in every state", () => {
  const base = {
    config: ON,
    supported: true,
    permission: "default",
    wallet: ME,
    device: null,
    demo: false,
  };
  const v = (o) => phoneView({ ...base, ...o });
  assert.deepEqual(v({ config: OFF }), {
    note: NOT_CONFIGURED,
    checked: false,
    disabled: true,
  });
  assert.equal(NOT_CONFIGURED, "Not configured on this server");
  assert.equal(v({ config: "loading" }).note, "Checking…");
  assert.equal(v({ config: "error" }).note, "Unavailable right now");
  assert.equal(v({ demo: true }).disabled, true);
  assert.match(v({ supported: false }).note, /^Not supported in this browser/);
  assert.match(v({ permission: "denied" }).note, /^Blocked/);
  assert.equal(v({ permission: "denied" }).disabled, true);
  assert.deepEqual(v({ wallet: null }), {
    note: "Connect a wallet to turn on",
    checked: false,
    disabled: true,
  });
  // Off, and switchable: the permission prompt comes only from the click.
  assert.deepEqual(v({}), {
    note: "Off: alerts on this phone or computer",
    checked: false,
    disabled: false,
  });
  assert.equal(
    v({ permission: "granted", device: "loading" }).note,
    "Checking…",
  );
  const on = v({
    permission: "granted",
    device: { subscribed: true, address: ME },
  });
  assert.deepEqual([on.checked, on.disabled], [true, false]);
  assert.match(on.note, /^On for this device/);
  const other = v({
    permission: "granted",
    device: { subscribed: true, address: "addr_test1other" },
  });
  assert.deepEqual([other.checked, other.disabled], [false, false]);
  assert.match(other.note, /another wallet/);
  // Subscribed here, but no wallet connected: shown on, not switchable.
  const away = v({
    wallet: null,
    permission: "granted",
    device: { subscribed: true, address: "addr_test1other" },
  });
  assert.equal(away.disabled, true);
});

test("the digest row follows the server and the wallet's opt-in", () => {
  const base = {
    config: ON,
    wallet: ME,
    status: { weekly: false, telegram: false },
    demo: false,
  };
  const v = (o) => digestRowView({ ...base, ...o });
  assert.equal(v({ config: OFF }).note, NOT_CONFIGURED);
  assert.equal(v({ wallet: null }).disabled, true);
  assert.equal(v({ status: "loading" }).note, "Checking…");
  assert.deepEqual(v({}), {
    note: "Off: loans due, repayments and claims, once a week",
    checked: false,
    disabled: false,
  });
  assert.deepEqual(v({ status: { weekly: true, telegram: false } }), {
    note: "On: every Monday",
    checked: true,
    disabled: false,
  });
  assert.equal(
    v({ status: { weekly: true, telegram: true } }).note,
    "On: every Monday, here and on Telegram",
  );
});

test("the Telegram link carries only a well-formed bot and code", () => {
  assert.equal(
    telegramLink("ShieldDigestBot", "K7QF-M2XD"),
    "https://t.me/ShieldDigestBot?start=K7QFM2XD",
  );
  assert.equal(telegramLink(null, "K7QF-M2XD"), null);
  assert.equal(telegramLink("bad bot", "K7QF-M2XD"), null);
  assert.equal(telegramLink("ShieldDigestBot", "K7QF"), null);
});

test("digest wording: counts, due times and amounts", () => {
  const d = {
    address: ME,
    week: "2026-W51",
    from: "",
    to: "",
    dueSoon: [
      {
        loanId: "a".repeat(64),
        role: "borrower",
        maturityMs: "1",
        remainingDebt: "1050",
        asset: "tUSDM",
      },
    ],
    repayments: [],
    claims: [],
    openProtectionOpportunities: 1,
    limitations: [],
  };
  assert.deepEqual(digestCounts(d), {
    due: 1,
    repayments: 0,
    claims: 0,
    opportunities: 1,
  });
  assert.equal(
    digestSummary(d),
    "1 loan due in 7 days · 0 repayments · 0 claims · 1 protection opportunity open.",
  );
  const now = 1_800_000_000_000;
  assert.equal(dueIn(now + 3 * 86_400_000 + 5, now), "in 3 days");
  assert.equal(dueIn(now + 5 * 3_600_000, now), "in 5 hours");
  assert.equal(dueIn(now + 40 * 60_000, now), "in 40 minutes");
  assert.equal(dueIn(now + 90_000, now), "in 1 minute");
  assert.equal(dueIn(now, now), "now");
  assert.equal(units("1234567"), "1,234,567");
  assert.equal(units("12a"), "—");
  assert.equal(units(null), "—");
});

/** Run the worker script with stand-ins for the worker's globals. */
function worker(origin = "https://shield.example") {
  const handlers = {};
  const shown = [];
  const opened = [];
  const windows = [];
  const self = {
    location: { origin },
    addEventListener: (type, fn) => {
      handlers[type] = fn;
    },
    registration: {
      showNotification: async (title, options) => {
        shown.push({ title, options });
      },
    },
    clients: {
      matchAll: async () => windows,
      openWindow: async (url) => {
        opened.push(url);
        return null;
      },
    },
  };
  const source = readFileSync(
    new URL("../public/push-sw.js", import.meta.url),
    "utf8",
  );
  vm.runInNewContext(source, { self, URL });
  const fire = async (type, event) => {
    const waits = [];
    handlers[type]({ ...event, waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  };
  return { handlers, shown, opened, windows, fire };
}
const data = (value) => ({
  json: () => (typeof value === "string" ? JSON.parse(value) : value),
});

test("the worker shows the pushed message and opens its app page", async () => {
  const w = worker();
  assert.deepEqual(Object.keys(w.handlers).sort(), [
    "notificationclick",
    "push",
  ]);
  await w.fire("push", {
    data: data({
      title: "Repaid in full",
      body: "Your loan 00000000…00000a has been fully repaid.",
      url: `/app/loans/${"0".repeat(63)}a`,
      tag: "abc123",
    }),
  });
  assert.equal(w.shown.length, 1);
  assert.equal(w.shown[0].title, "Repaid in full");
  assert.equal(
    w.shown[0].options.body,
    "Your loan 00000000…00000a has been fully repaid.",
  );
  assert.equal(w.shown[0].options.tag, "abc123");
  assert.equal(w.shown[0].options.icon, "/icons/shield-192.png");
  assert.equal(w.shown[0].options.data.url, `/app/loans/${"0".repeat(63)}a`);
  // A click with no window open opens one at the page.
  let closed = 0;
  await w.fire("notificationclick", {
    notification: { data: w.shown[0].options.data, close: () => closed++ },
  });
  assert.equal(closed, 1);
  assert.deepEqual(w.opened, [
    `https://shield.example/app/loans/${"0".repeat(63)}a`,
  ]);
});

test("an open app window is moved to the page and focused", async () => {
  const w = worker();
  const calls = [];
  const client = {
    url: "https://shield.example/app",
    navigate: async (url) => {
      calls.push(["navigate", url]);
      return client;
    },
    focus: async () => {
      calls.push(["focus"]);
      return client;
    },
  };
  w.windows.push(
    {
      url: "https://elsewhere.example/",
      focus: async () => assert.fail("foreign window"),
    },
    client,
  );
  await w.fire("notificationclick", {
    notification: {
      data: { url: "/app/digest?address=addr_test1x" },
      close() {},
    },
  });
  assert.deepEqual(calls, [
    ["navigate", "https://shield.example/app/digest?address=addr_test1x"],
    ["focus"],
  ]);
  assert.deepEqual(w.opened, []);
});

test("the worker never opens a page outside the app", async () => {
  const w = worker();
  for (const url of [
    "https://evil.example/app",
    "//evil.example/app",
    "/docs",
    "/application",
    "javascript:alert(1)",
    42,
    null,
  ]) {
    await w.fire("push", { data: data({ title: "x", body: "y", url }) });
  }
  assert.ok(w.shown.every((s) => s.options.data.url === "/app/notifications"));
  // Malformed or missing data still shows a plain notification.
  await w.fire("push", { data: data("not json") });
  await w.fire("push", { data: null });
  await w.fire("push", { data: data({ title: 7, body: "", tag: "<script>" }) });
  for (const s of w.shown.slice(-3)) {
    assert.equal(s.title, "CushionLend Shield");
    assert.equal(s.options.body, "You have a new notification.");
    assert.equal(s.options.tag, undefined);
  }
  // Long text is cut, not passed through whole.
  await w.fire("push", {
    data: data({ title: "t".repeat(500), body: "b".repeat(900) }),
  });
  assert.equal(w.shown.at(-1).title.length, 80);
  assert.equal(w.shown.at(-1).options.body.length, 300);
});
