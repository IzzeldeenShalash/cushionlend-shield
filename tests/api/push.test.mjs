// Phone push (Web Push) and the weekly digest. Crypto is checked against the
// RFC 8291 test vector and by decrypting what the sender posts; subscribing
// needs a CIP-8 proof over a single-use nonce like the leaderboard; the
// sender pushes each indexed event once and drops subscriptions the push
// service reports gone. Every push service and the Telegram bot here are
// mocks on 127.0.0.1: nothing leaves the machine.
import assert from "node:assert/strict";
import {
  createDecipheriv,
  createECDH,
  createHmac,
  randomBytes,
  verify,
} from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";
import { signDataWith, utf8 } from "@cushionlend/shared/xray";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { bech32 } from "@scure/base";
import { MongoClient } from "mongodb";
import {
  DigestView,
  PushConfigView,
} from "../../server/dist/api/push-schemas.js";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { ensureSchema } from "../../server/dist/models/schema.js";
import {
  readPushConfig,
  readTelegramConfig,
} from "../../server/dist/push/config.js";
import {
  buildDigest,
  digestSummary,
  digestText,
  isoWeek,
  weekStart,
} from "../../server/dist/push/digest.js";
import {
  eventMessages,
  reminderMessages,
  reserveReleases,
  SLOT_ZERO_MS,
} from "../../server/dist/push/messages.js";
import { Notifier } from "../../server/dist/push/notifier.js";
import { TelegramClient } from "../../server/dist/push/telegram.js";
import {
  b64url,
  encryptPayload,
  fromB64url,
  vapidJwt,
  vapidKey,
  vapidPublicKey,
} from "../../server/dist/push/webpush.js";
import {
  knownPushService,
  MAX_DEVICES,
  PushService,
  pushMessage,
} from "../../server/dist/services/push.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const deployment = loadDeployment(root, "deployments/preprod.json");
const scope = { network: "preprod", deploymentId: deployment.deploymentId };
const base = {
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  CLIENT_ORIGIN: "http://localhost:5173",
};
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ── Keys ────────────────────────────────────────────────────────────────────
function vapidPair() {
  const e = createECDH("prime256v1");
  e.generateKeys();
  return {
    publicKey: b64url(e.getPublicKey()),
    privateKey: b64url(e.getPrivateKey()),
    subject: "mailto:ops@example.org",
  };
}
const VAPID = vapidPair();

const hmac = (key, data) => createHmac("sha256", key).update(data).digest();
/** The receiving browser's side of RFC 8291, written from the RFC. */
function decrypt(body, ua, auth) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const sealed = body.subarray(21 + idlen);
  const secret = ua.computeSecret(asPublic);
  const prkKey = hmac(auth, secret);
  const info = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    ua.getPublicKey(),
    asPublic,
  ]);
  const ikm = hmac(prkKey, Buffer.concat([info, Buffer.of(1)]));
  const prk = hmac(salt, ikm);
  const cek = hmac(
    prk,
    Buffer.from("Content-Encoding: aes128gcm\0\x01"),
  ).subarray(0, 16);
  const nonce = hmac(
    prk,
    Buffer.from("Content-Encoding: nonce\0\x01"),
  ).subarray(0, 12);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([
    decipher.update(sealed.subarray(0, -16)),
    decipher.final(),
  ]);
  // Strip the padding and the last-record delimiter 0x02.
  let end = plain.length - 1;
  while (end > 0 && plain[end] === 0) end--;
  assert.equal(plain[end], 2, "last-record delimiter");
  return plain.subarray(0, end);
}

/** A browser's subscription keys, with the private half kept to decrypt. */
function browser(endpoint) {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = randomBytes(16);
  return {
    ua,
    auth,
    subscription: {
      endpoint,
      expirationTime: null,
      keys: { p256dh: b64url(ua.getPublicKey()), auth: b64url(auth) },
    },
  };
}

// ── RFC vectors and the VAPID token ────────────────────────────────────────
nodeTest("aes128gcm encryption matches the RFC 8291 test vector", () => {
  const out = encryptPayload(
    fromB64url("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24"),
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    "BTBZMqHH6r4Tts7J_aSIgg",
    {
      salt: fromB64url("DGv6ra1nlYgDCS1FRnbzlw"),
      asPrivate: fromB64url("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
    },
  );
  assert.equal(
    b64url(out),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
  // The RFC's user agent decrypts it with its private key.
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(fromB64url("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"));
  assert.equal(
    decrypt(out, ua, fromB64url("BTBZMqHH6r4Tts7J_aSIgg")).toString(),
    "When I grow up, I want to be a watermelon",
  );
});

nodeTest("a fresh encryption decrypts, and differs every time", () => {
  const b = browser("https://fcm.googleapis.com/fcm/send/x");
  const text = Buffer.from(JSON.stringify({ title: "Repaid in full" }));
  const one = encryptPayload(
    text,
    b.subscription.keys.p256dh,
    b.subscription.keys.auth,
  );
  const two = encryptPayload(
    text,
    b.subscription.keys.p256dh,
    b.subscription.keys.auth,
  );
  assert.notDeepEqual(one, two);
  assert.equal(one.readUInt32BE(16), 4096);
  assert.equal(one[20], 65);
  assert.deepEqual(decrypt(one, b.ua, b.auth), text);
  assert.throws(() => encryptPayload(text, "AAAA", b.subscription.keys.auth));
  assert.throws(() => encryptPayload(text, b.subscription.keys.p256dh, "AAAA"));
});

nodeTest(
  "the VAPID token is an ES256 JWT for the push service's origin",
  () => {
    const now = 1_800_000_000_000;
    const jwt = vapidJwt(VAPID, "https://fcm.googleapis.com", now);
    const [h, c, s] = jwt.split(".");
    assert.deepEqual(JSON.parse(fromB64url(h).toString()), {
      typ: "JWT",
      alg: "ES256",
    });
    assert.deepEqual(JSON.parse(fromB64url(c).toString()), {
      aud: "https://fcm.googleapis.com",
      exp: now / 1000 + 12 * 3600,
      sub: "mailto:ops@example.org",
    });
    const sig = fromB64url(s);
    assert.equal(sig.length, 64, "raw r‖s");
    assert.ok(
      verify(
        "sha256",
        Buffer.from(`${h}.${c}`),
        { key: vapidPublicKey(VAPID.publicKey), dsaEncoding: "ieee-p1363" },
        sig,
      ),
    );
    // Another key pair's public key does not verify it.
    assert.ok(
      !verify(
        "sha256",
        Buffer.from(`${h}.${c}`),
        {
          key: vapidPublicKey(vapidPair().publicKey),
          dsaEncoding: "ieee-p1363",
        },
        sig,
      ),
    );
  },
);

nodeTest("push configuration is all or nothing, and keys must pair", () => {
  assert.equal(readPushConfig({}), null);
  assert.equal(readTelegramConfig({}), null);
  const env = {
    PUSH_VAPID_PUBLIC_KEY: VAPID.publicKey,
    PUSH_VAPID_PRIVATE_KEY: VAPID.privateKey,
    PUSH_SUBJECT: VAPID.subject,
  };
  assert.deepEqual(readPushConfig(env), VAPID);
  assert.throws(
    () => readPushConfig({ ...env, PUSH_SUBJECT: "" }),
    /must be set together/,
  );
  assert.throws(
    () => readPushConfig({ ...env, PUSH_SUBJECT: "http://example.org" }),
    /PUSH_SUBJECT/,
  );
  assert.throws(
    () =>
      readPushConfig({
        ...env,
        PUSH_VAPID_PRIVATE_KEY: vapidPair().privateKey,
      }),
    /does not match/,
  );
  assert.throws(
    () => readPushConfig({ ...env, PUSH_VAPID_PUBLIC_KEY: "short" }),
    /PUSH_VAPID_PUBLIC_KEY/,
  );
  // The error never repeats the secret.
  try {
    readPushConfig({ ...env, PUSH_VAPID_PRIVATE_KEY: `${VAPID.privateKey}x` });
    assert.fail("accepted");
  } catch (error) {
    assert.ok(!String(error.message).includes(VAPID.privateKey));
  }
  const token = `123456789:${"A".repeat(35)}`;
  assert.deepEqual(readTelegramConfig({ TELEGRAM_BOT_TOKEN: token }), {
    token,
  });
  assert.throws(
    () => readTelegramConfig({ TELEGRAM_BOT_TOKEN: "not a token" }),
    (e) =>
      /TELEGRAM_BOT_TOKEN/.test(e.message) &&
      !e.message.includes("not a token"),
  );
  // The server reads them with the rest of its configuration.
  assert.deepEqual(readServerConfig({ ...base, ...env }).push, VAPID);
  assert.equal(readServerConfig(base).push, null);
  assert.ok(vapidKey(VAPID));
});

nodeTest("only HTTPS browser push services can be endpoints", () => {
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://web.push.apple.com/QGx",
  ])
    assert.ok(knownPushService(new URL(ok)), ok);
  for (const bad of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://fcm.googleapis.com.evil.example/x",
    "https://user:pw@fcm.googleapis.com/x",
    "https://127.0.0.1/x",
    "https://169.254.169.254/latest",
    "https://evil.example/push.apple.com",
  ])
    assert.ok(!knownPushService(new URL(bad)), bad);
});

// ── Pure messages and digest ────────────────────────────────────────────────
const K = (c) => c.repeat(56);
const L = (n) => n.toString(16).padStart(64, "0");
const T = (n) => (0xf000 + n).toString(16).padStart(64, "0");
const slotAt = (ms) => String(Math.floor((ms - SLOT_ZERO_MS) / 1000));

function facts(o = {}) {
  return {
    loanId: L(1),
    lane: "native",
    status: "active",
    borrower: K("b"),
    lender: K("1"),
    maturityMs: String(1_800_000_000_000 + 20 * DAY),
    originalPrincipal: "3000",
    originalInterest: "180",
    protectors: [
      { protector: K("c"), originalReserve: "250", remainingReserve: "125" },
      { protector: K("d"), originalReserve: "200", remainingReserve: "100" },
    ],
    transitions: [],
    ...o,
  };
}
const step = (n, action, flows, atMs, height = 100 + n) => ({
  eventId: `${T(n)}:${action}`,
  action,
  txHash: T(n),
  blockHeight: height,
  slot: slotAt(atMs),
  flows,
});

nodeTest(
  "repayments, claims and returned reserves are worded per party",
  () => {
    const now = 1_800_000_000_000;
    const partial = step(
      2,
      "agreement-updated",
      {
        updateAction: "PartialTag",
        debtDelta: "-1590",
        "tokens:Repayment": "1590",
        "tokens:Reserve": "225",
      },
      now - HOUR,
    );
    const loan = facts({
      transitions: [step(1, "agreement-created", {}, now - DAY), partial],
    });
    const m = eventMessages(loan, T(2), "agreement-updated");
    const by = (key) => m.filter((x) => x.key === key);
    assert.deepEqual(
      by(K("b")).map((x) => [x.title, x.body, x.url]),
      [
        [
          "Partial repayment confirmed",
          `A partial repayment was confirmed for loan ${L(1).slice(0, 8)}…${L(1).slice(-6)}.`,
          `/app/loans/${L(1)}`,
        ],
      ],
    );
    assert.equal(by(K("1"))[0].title, "Partial repayment confirmed");
    // 250 × 3180/3180 − 250 × 1590/3180 = 125 back; 100 to the other.
    assert.match(by(K("c"))[0].body, /^125 tUSDM of your reserve on loan/);
    assert.equal(by(K("c"))[0].url, "/app/protection");
    assert.equal(by(K("c"))[0].id, `reserve:${T(2)}:${L(1)}`);
    assert.match(by(K("d"))[0].body, /^100 tUSDM of your reserve/);

    const repaid = facts({
      status: "closed",
      transitions: [
        step(1, "agreement-created", {}, now - DAY),
        step(
          3,
          "agreement-closed",
          { closeAction: "RepayTag", "tokens:Reserve": "225" },
          now,
        ),
      ],
    });
    const r = eventMessages(repaid, T(3), "agreement-closed");
    assert.equal(
      r.find((x) => x.key === K("b")).body.startsWith("Your loan"),
      true,
    );
    assert.equal(r.find((x) => x.key === K("1")).title, "Repaid in full");
    assert.match(
      r.find((x) => x.key === K("c")).body,
      /^Your reserve of 125 tUSDM on loan .* was returned: the borrower repaid\.$/,
    );
    // A tag that disagrees with the reserves names no amount.
    const odd = facts({
      status: "closed",
      transitions: [
        step(
          3,
          "agreement-closed",
          { closeAction: "RepayTag", "tokens:Reserve": "1" },
          now,
        ),
      ],
    });
    assert.deepEqual(reserveReleases(K("c"), odd), [
      { txHash: T(3), partial: false, amount: null },
    ]);

    const claimed = facts({
      status: "closed",
      transitions: [
        step(4, "agreement-closed", { closeAction: "DefaultTag" }, now),
      ],
    });
    const c = eventMessages(claimed, T(4), "agreement-closed");
    assert.deepEqual(
      c.map((x) => [x.key, x.title]),
      [
        [K("b"), "Collateral claimed"],
        [K("1"), "Claim confirmed"],
        [K("c"), "Reserve claimed"],
        [K("d"), "Reserve claimed"],
      ],
    );
    // Other steps are not pushed.
    assert.deepEqual(eventMessages(loan, T(1), "agreement-created"), []);
    assert.deepEqual(eventMessages(loan, T(9), "agreement-closed"), []);
  },
);

nodeTest("maturity reminders: 24 hours, then 1 hour, then nothing", () => {
  const now = 1_800_000_000_000;
  const at = (left) =>
    reminderMessages(facts({ maturityMs: String(now + left) }), now);
  assert.deepEqual(at(25 * HOUR), []);
  const day = at(20 * HOUR);
  assert.deepEqual(
    day.map((x) => [x.key, x.id]),
    [K("b"), K("1"), K("c"), K("d")].map((k) => [k, `maturity:${L(1)}:24h`]),
  );
  assert.match(day[0].body, /within 24 hours\. Repay before maturity/);
  assert.equal(day[0].url, `/app/loans/${L(1)}/repay`);
  assert.equal(day[1].url, `/app/loans/${L(1)}`);
  const hour = at(30 * 60_000);
  assert.equal(hour[0].id, `maturity:${L(1)}:1h`);
  assert.equal(hour[0].urgency, "high");
  assert.deepEqual(at(0), []);
  assert.deepEqual(at(-HOUR), []);
  assert.deepEqual(
    reminderMessages(
      facts({ status: "closed", maturityMs: String(now + HOUR / 2) }),
      now,
    ),
    [],
  );
});

nodeTest("ISO weeks, including years with 53", () => {
  assert.equal(isoWeek(Date.UTC(2026, 11, 12, 12)), "2026-W50");
  assert.equal(isoWeek(Date.UTC(2027, 0, 1)), "2026-W53");
  assert.equal(isoWeek(Date.UTC(2021, 0, 3)), "2020-W53");
  assert.equal(isoWeek(Date.UTC(2021, 0, 4)), "2021-W01");
  assert.equal(isoWeek(Date.UTC(2025, 11, 29)), "2026-W01");
  assert.equal(weekStart(Date.UTC(2026, 11, 12, 12)), Date.UTC(2026, 11, 7));
  assert.equal(weekStart(Date.UTC(2026, 11, 7)), Date.UTC(2026, 11, 7));
});

nodeTest("the digest lists due loans, recent repayments and claims", () => {
  const now = Date.UTC(2026, 11, 14, 9);
  const loans = [
    // Due in 3 days and in 1 day, a loan due in 9 days, and a closed one.
    {
      ...facts({ loanId: L(1), maturityMs: String(now + 3 * DAY) }),
      role: "borrower",
      remainingDebt: "1050",
    },
    {
      ...facts({ loanId: L(2), maturityMs: String(now + DAY) }),
      role: "lender",
      remainingDebt: "2100",
    },
    {
      ...facts({ loanId: L(3), maturityMs: String(now + 9 * DAY) }),
      role: "protector",
      remainingDebt: "10",
    },
    {
      ...facts({
        loanId: L(4),
        status: "closed",
        maturityMs: String(now + 2 * DAY),
        transitions: [
          step(
            5,
            "agreement-updated",
            { updateAction: "PartialTag", "tokens:Repayment": "500" },
            now - 2 * DAY,
          ),
          step(
            6,
            "agreement-closed",
            { closeAction: "RepayTag", "tokens:Repayment": "550" },
            now - DAY,
          ),
          // Before the 7-day window.
          step(
            7,
            "agreement-updated",
            { updateAction: "PartialTag" },
            now - 8 * DAY,
          ),
        ],
      }),
      role: "borrower",
      remainingDebt: "0",
    },
    {
      ...facts({
        loanId: L(5),
        status: "closed",
        transitions: [
          step(
            8,
            "agreement-closed",
            { closeAction: "DefaultTag" },
            now - 3 * DAY,
          ),
        ],
      }),
      role: "protector",
      remainingDebt: "900",
    },
  ];
  const input = {
    address: "addr_test1example",
    nowMs: now,
    loans,
    openProtectionOpportunities: 4,
  };
  const d = buildDigest(input);
  assert.deepEqual(buildDigest(input), d, "pure");
  assert.equal(d.week, "2026-W51");
  assert.deepEqual(
    d.dueSoon.map((x) => [x.loanId, x.role, x.remainingDebt]),
    [
      [L(2), "lender", "2100"],
      [L(1), "borrower", "1050"],
    ],
  );
  assert.deepEqual(
    d.repayments.map((x) => [x.loanId, x.kind, x.amount]),
    [
      [L(4), "full", "550"],
      [L(4), "partial", "500"],
    ],
  );
  assert.deepEqual(
    d.claims.map((x) => [x.loanId, x.role]),
    [[L(5), "protector"]],
  );
  assert.equal(d.openProtectionOpportunities, 4);
  assert.equal(
    digestSummary(d),
    "2 loans due in 7 days · 2 repayments · 1 claim · 4 protection opportunities open.",
  );
  const text = digestText(d, "https://app.example/app/digest?address=x");
  assert.match(text, /^CushionLend weekly digest, 2026-W51/);
  assert.match(text, /Due in the next 7 days: 2/);
  assert.match(
    text,
    /Full digest: https:\/\/app\.example\/app\/digest\?address=x/,
  );
  assert.equal(
    DigestView.safeParse({ ...d, address: `addr_test1${"q".repeat(50)}` })
      .success,
    true,
  );
  const empty = buildDigest({
    ...input,
    loans: [],
    openProtectionOpportunities: 0,
  });
  assert.equal(
    digestSummary(empty),
    "0 loans due in 7 days · 0 repayments · 0 claims · 0 protection opportunities open.",
  );
});

nodeTest("the server's returned reserves match the in-app alert", async (t) => {
  const built = new URL(
    "../../client/dist/features/activity/reserve-returned.js",
    import.meta.url,
  );
  if (!existsSync(built)) {
    t.skip("client pure modules not built");
    return;
  }
  const { reserveReturned } = await import(built.href);
  const now = 1_800_000_000_000;
  const cases = [
    facts({
      transitions: [
        step(
          2,
          "agreement-updated",
          {
            updateAction: "PartialTag",
            debtDelta: "-1590",
            "tokens:Reserve": "225",
          },
          now - HOUR,
        ),
        step(
          3,
          "agreement-updated",
          {
            updateAction: "PartialTag",
            debtDelta: "-1000",
            "tokens:Reserve": "999",
          },
          now,
        ),
      ],
    }),
    facts({
      status: "closed",
      transitions: [
        step(4, "agreement-closed", { closeAction: "RepayTag" }, now),
      ],
    }),
    facts({
      protectors: [
        { protector: K("c"), originalReserve: "x", remainingReserve: "7" },
      ],
      transitions: [
        step(
          5,
          "agreement-updated",
          { updateAction: "PartialTag", "tokens:Reserve": "7" },
          now,
        ),
      ],
    }),
  ];
  for (const loan of cases)
    for (const key of [K("c"), K("d")]) {
      const client = reserveReturned(key, [loan]).map((n) => [
        n.txHash,
        n.amount,
        n.title === "Reserve partly returned",
      ]);
      const server = reserveReleases(key, loan).map((r) => [
        r.txHash,
        r.amount === null ? null : r.amount.toString(),
        r.partial,
      ]);
      assert.deepEqual(
        server.sort(),
        client.sort(),
        `${loan.transitions.map((x) => x.txHash).join()} ${key.slice(0, 1)}`,
      );
    }
});

// ── Routes, sender and digest against MongoDB ──────────────────────────────
const uri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";
let client = new MongoClient(uri, { serverSelectionTimeoutMS: 3_000 });
try {
  await client.connect();
  await client.db("admin").command({ replSetGetStatus: 1 });
} catch (error) {
  if (process.env.REQUIRE_MONGODB === "1") throw error;
  await client.close().catch(() => undefined);
  client = null;
}
const test = (name, fn) =>
  nodeTest(name, { skip: !client && "MongoDB replica set unavailable" }, fn);

const secret = (n) => new Uint8Array(32).fill(n);
const keyHashOf = (sk) =>
  Buffer.from(blake2b(ed25519.getPublicKey(sk), { dkLen: 28 })).toString("hex");
const addressOf = (sk) =>
  bech32.encode(
    "addr_test",
    bech32.toWords(
      Uint8Array.from([0x60, ...Buffer.from(keyHashOf(sk), "hex")]),
    ),
    200,
  );
const ALICE = secret(21); // borrower
const BOB = secret(22); // protector
const LENDER = secret(23);
const EVE = secret(24);

// Monday 2026-12-14 09:00 UTC: after the digest hour of week 51.
let clock = Date.UTC(2026, 11, 14, 9);
let db;
let push;
let server;
let url;

/** A mock push service: records what it receives; a path ending in /gone answers 410. */
const received = [];
let pushServer;
let pushUrl;
/** A mock Telegram Bot API. */
const telegram = {
  updates: [],
  sent: [],
  token: `987654321:${"T".repeat(35)}`,
  paths: [],
};
let botServer;
let botUrl;
const logs = [];

const listen = async (s) => {
  s.listen(0, "127.0.0.1");
  await new Promise((done) => s.once("listening", done));
  return `http://127.0.0.1:${s.address().port}`;
};
const body = (request) =>
  new Promise((done) => {
    const chunks = [];
    request.on("data", (c) => chunks.push(c));
    request.on("end", () => done(Buffer.concat(chunks)));
  });

before(async () => {
  if (!client) return;
  db = client.db(`shield_push_${process.pid}`);
  await db.dropDatabase();
  await ensureSchema(db);
  pushServer = createServer(async (request, response) => {
    received.push({
      path: request.url,
      headers: request.headers,
      body: await body(request),
    });
    response.statusCode = request.url.endsWith("/gone") ? 410 : 201;
    response.end();
  });
  pushUrl = await listen(pushServer);
  botServer = createServer(async (request, response) => {
    const raw = await body(request);
    telegram.paths.push(request.url);
    const method = request.url.split("/").pop();
    const json = (result) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ ok: true, result }));
    };
    if (method === "getMe")
      return json({ id: 1, is_bot: true, username: "ShieldDigestBot" });
    if (method === "getUpdates") {
      const { offset } = JSON.parse(raw.toString() || "{}");
      return json(
        telegram.updates.filter(
          (u) => offset === undefined || u.update_id >= offset,
        ),
      );
    }
    if (method === "sendMessage") {
      telegram.sent.push(JSON.parse(raw.toString()));
      return json({ message_id: telegram.sent.length });
    }
    response.statusCode = 404;
    response.end();
  });
  botUrl = await listen(botServer);
  push = new PushService(db, scope, {
    vapid: VAPID,
    telegram: new TelegramClient(telegram.token, botUrl),
    origin: "http://localhost:5173",
    clock: () => clock,
    endpointAllowed: (u) =>
      u.protocol === "http:" && u.hostname === "127.0.0.1",
  });
  server = createServer(
    createApp(
      { ...readServerConfig(base), push: VAPID },
      {
        root,
        provider: null,
        read: null,
        builder: null,
        listings: null,
        leaderboard: null,
        limits: { evaluate: 1000 },
        push,
      },
    ),
  );
  url = await listen(server);
});
after(async () => {
  if (!client) return;
  for (const s of [server, pushServer, botServer]) {
    s.closeAllConnections?.();
    await new Promise((done) => s.close(done));
  }
  await db.dropDatabase();
  await client.close();
});

const call = async (method, path, payload, at = url) => {
  const response = await fetch(at + path, {
    method,
    headers: payload ? { "content-type": "application/json" } : {},
    body: payload ? JSON.stringify(payload) : undefined,
  });
  return { status: response.status, body: await response.json() };
};
const error = (r) => [r.status, r.body.error?.code, r.body.error?.field];

async function challenge(sk, action) {
  const r = await call("POST", "/api/v1/push/challenges", {
    address: addressOf(sk),
    action,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.data;
}
function proof(sk, nonce, text, signer = sk) {
  return {
    address: addressOf(sk),
    nonce,
    ...signDataWith(signer, addressOf(sk), utf8(text)),
  };
}
async function subscribe(sk, sub) {
  const { nonce } = await challenge(sk, "subscribe");
  return call("POST", "/api/v1/push/subscribe", {
    ...proof(sk, nonce, pushMessage("subscribe", nonce)),
    subscription: sub,
  });
}

test("with nothing configured the feature reports itself off", async () => {
  // No index: the route still answers, and says so.
  const bare = createServer(
    createApp(readServerConfig(base), {
      root,
      provider: null,
      read: null,
      builder: null,
      listings: null,
      leaderboard: null,
    }),
  );
  const at = await listen(bare);
  try {
    const c = await call("GET", "/api/v1/push/config", null, at);
    assert.equal(c.status, 200);
    assert.ok(PushConfigView.safeParse(c.body.data).success);
    assert.deepEqual(c.body.data.push, { enabled: false, publicKey: null });
    assert.equal(
      c.body.data.reason,
      "Phone notifications are not configured on this server.",
    );
    const r = await call(
      "POST",
      "/api/v1/push/challenges",
      { address: addressOf(ALICE), action: "subscribe" },
      at,
    );
    assert.equal(r.status, 503);
  } finally {
    bare.closeAllConnections?.();
    await new Promise((done) => bare.close(done));
  }
  // An index but no keys: push and digest delivery are refused.
  const off = new PushService(db, scope, {
    vapid: null,
    origin: "http://localhost:5173",
  });
  const app = createServer(
    createApp(readServerConfig(base), {
      root,
      provider: null,
      read: null,
      builder: null,
      listings: null,
      leaderboard: null,
      push: off,
    }),
  );
  const at2 = await listen(app);
  try {
    const c = await call("GET", "/api/v1/push/config", null, at2);
    assert.deepEqual(
      [
        c.body.data.push.enabled,
        c.body.data.digest.enabled,
        c.body.data.telegram.enabled,
      ],
      [false, false, false],
    );
    for (const action of ["subscribe", "digest-on", "telegram-link"])
      assert.deepEqual(
        error(
          await call(
            "POST",
            "/api/v1/push/challenges",
            { address: addressOf(ALICE), action },
            at2,
          ),
        ).slice(0, 2),
        [503, "FEATURE_NOT_VERIFIED"],
      );
    // The digest page still reads the index.
    assert.equal(
      (
        await call(
          "GET",
          `/api/v1/digest?address=${addressOf(ALICE)}`,
          null,
          at2,
        )
      ).status,
      200,
    );
    // The served document never carries the private key.
    const doc = await fetch(`${at2}/api/v1/openapi.json`).then((r) => r.text());
    assert.ok(!doc.includes(VAPID.privateKey));
  } finally {
    app.closeAllConnections?.();
    await new Promise((done) => app.close(done));
  }
  // The configured server serves only the public key.
  const on = await call("GET", "/api/v1/push/config");
  assert.deepEqual(on.body.data.push, {
    enabled: true,
    publicKey: VAPID.publicKey,
  });
  assert.equal(on.body.data.reason, null);
  assert.ok(!JSON.stringify(on.body).includes(VAPID.privateKey));
});

test("a subscription needs the wallet's proof over a single-use nonce", async () => {
  const b = browser(`${pushUrl}/alice/phone`);
  const c = await challenge(ALICE, "subscribe");
  assert.equal(
    c.message,
    `Send CushionLend alerts for this wallet to this device: ${c.nonce}`,
  );
  const good = {
    ...proof(ALICE, c.nonce, c.message),
    subscription: b.subscription,
  };
  // Signed over other text, or by another key: refused, nonce kept.
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/push/subscribe", {
        ...proof(ALICE, c.nonce, pushMessage("unsubscribe", c.nonce)),
        subscription: b.subscription,
      }),
    ),
    [403, "INVALID_WITNESS", "PAYLOAD_MISMATCH"],
  );
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/push/subscribe", {
        ...proof(ALICE, c.nonce, c.message, EVE),
        subscription: b.subscription,
      }),
    ),
    [403, "INVALID_WITNESS", "WRONG_KEY"],
  );
  const r = await call("POST", "/api/v1/push/subscribe", good);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.data, {
    address: addressOf(ALICE),
    subscribed: true,
    devices: 1,
  });
  // Replayed: refused.
  assert.deepEqual(
    error(await call("POST", "/api/v1/push/subscribe", good)).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  // An unsubscribe nonce cannot subscribe; an expired one neither.
  const u = await challenge(ALICE, "unsubscribe");
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/push/subscribe", {
        ...proof(ALICE, u.nonce, pushMessage("subscribe", u.nonce)),
        subscription: b.subscription,
      }),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  const late = await challenge(ALICE, "subscribe");
  clock += 5 * 60_000 + 1;
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/push/subscribe", {
        ...proof(ALICE, late.nonce, late.message),
        subscription: b.subscription,
      }),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  // The device can ask whether it is registered; nothing else is told.
  const d = await call("POST", "/api/v1/push/device", {
    endpoint: b.subscription.endpoint,
  });
  assert.deepEqual(d.body.data, {
    subscribed: true,
    address: addressOf(ALICE),
  });
  const other = await call("POST", "/api/v1/push/device", {
    endpoint: `${pushUrl}/nobody`,
  });
  assert.deepEqual(other.body.data, { subscribed: false, address: null });
  // No proof material or nonce is stored.
  for (const name of ["pushSubscriptions", "challenges"])
    for (const doc of await db.collection(name).find().toArray())
      assert.doesNotMatch(JSON.stringify(doc), /signature|"key"|cose/i);
});

test("endpoints and keys are checked before anything is stored", async () => {
  const strict = new PushService(db, scope, {
    vapid: VAPID,
    origin: "http://localhost:5173",
    clock: () => clock,
  });
  const { nonce } = await strict.challenge(addressOf(ALICE), "subscribe");
  const sub = browser(`${pushUrl}/x`).subscription;
  // The default policy refuses anything but a browser push service.
  await assert.rejects(
    strict.subscribe(proof(ALICE, nonce, pushMessage("subscribe", nonce)), sub),
    (e) => e.status === 400 && e.field === "subscription.endpoint",
  );
  // A key that is not a P-256 point.
  const bad = { ...sub, keys: { ...sub.keys, p256dh: `B${"A".repeat(86)}` } };
  const n2 = await challenge(ALICE, "subscribe");
  const r = await call("POST", "/api/v1/push/subscribe", {
    ...proof(ALICE, n2.nonce, n2.message),
    subscription: bad,
  });
  assert.deepEqual(error(r), [400, "INVALID_INPUT", "subscription.keys"]);
  // Malformed shapes never reach the service.
  for (const subscription of [
    { endpoint: "ftp://x", keys: sub.keys },
    { endpoint: sub.endpoint, keys: { p256dh: "short", auth: sub.keys.auth } },
    { endpoint: sub.endpoint, keys: sub.keys, extra: 1 },
  ])
    assert.equal(
      (
        await call("POST", "/api/v1/push/subscribe", {
          ...proof(ALICE, n2.nonce, n2.message),
          subscription,
        })
      ).status,
      400,
    );
});

test("a wallet keeps at most five devices, the oldest replaced", async () => {
  const subs = [];
  for (let i = 0; i < MAX_DEVICES + 2; i++) {
    clock += 1000;
    const b = browser(`${pushUrl}/lender/${i}`);
    subs.push(b);
    assert.equal((await subscribe(LENDER, b.subscription)).status, 200);
  }
  const kept = await db
    .collection("pushSubscriptions")
    .find({ paymentKeyHash: keyHashOf(LENDER) })
    .toArray();
  assert.equal(kept.length, MAX_DEVICES);
  assert.ok(!kept.some((d) => d.endpoint.endsWith("/lender/0")));
  assert.ok(
    kept.some((d) => d.endpoint.endsWith(`/lender/${MAX_DEVICES + 1}`)),
  );
  // Unsubscribing one takes its own proof.
  const last = subs.at(-1).subscription.endpoint;
  const u = await challenge(LENDER, "unsubscribe");
  assert.equal(
    u.message,
    `Stop CushionLend alerts for this wallet on this device: ${u.nonce}`,
  );
  const r = await call("POST", "/api/v1/push/unsubscribe", {
    ...proof(LENDER, u.nonce, u.message),
    endpoint: last,
  });
  assert.deepEqual(r.body.data, {
    address: addressOf(LENDER),
    subscribed: false,
    devices: MAX_DEVICES - 1,
  });
  // Keep one lender device for the sender tests.
  await db.collection("pushSubscriptions").deleteMany({
    paymentKeyHash: keyHashOf(LENDER),
    endpoint: { $ne: subs.at(-2).subscription.endpoint },
  });
  lenderPhone = subs.at(-2);
});
let lenderPhone;

// Indexed fixtures for the sender.
const common = () => ({
  ...scope,
  schemaVersion: 1,
  createdAt: new Date(clock),
  updatedAt: new Date(clock),
});
let height = 1000;
async function checkpoint() {
  await db.collection("indexerCheckpoints").updateOne(
    scope,
    {
      $set: {
        ...common(),
        source: "koios-v1",
        cursor: height,
        blockHash: "ab".repeat(32),
        coverageStart: 1,
        reorgWindow: 10,
        confirmDepth: 2,
        recent: [],
        stale: false,
        lastSuccess: new Date(clock),
      },
    },
    { upsert: true },
  );
}
const datum = ({ maturity, protectors }) => ({
  principal_asset: { policy_id: "aa".repeat(28), asset_name: "74555344" },
  original_principal: "3000",
  original_interest: "180",
  remaining_debt: "3180",
  remaining_collateral_ada: "50000000",
  started_at_ms: String(clock - DAY),
  maturity_ms: String(maturity),
  refinance_from: { kind: "None" },
  protectors: protectors.map(([sk, reserve]) => ({
    owner: { payment_key_hash: keyHashOf(sk) },
    original_reserve: String(reserve),
    remaining_reserve: String(reserve),
    premium_paid: "10",
  })),
});
async function agreement(
  n,
  { maturity, protectors = [[BOB, 250]], status = "active" },
) {
  await db.collection("agreements").insertOne({
    ...common(),
    loanId: L(n),
    lane: "native",
    authAsset: `${"00".repeat(28)}${L(n)}`,
    currentRef: `${L(n)}#0`,
    version: "0",
    datumSnapshot: datum({ maturity, protectors }),
    status,
    borrower: keyHashOf(ALICE),
    lender: keyHashOf(LENDER),
    protectors: protectors.map(([sk]) => keyHashOf(sk)),
    maturityMs: String(maturity),
  });
}
async function transition(n, loan, action, flows) {
  height++;
  await db.collection("transitions").insertOne({
    ...common(),
    eventId: `${T(n)}:${action}`,
    lane: "native",
    kind: "Agreement",
    action,
    txHash: T(n),
    txIndex: 0,
    seq: 0,
    blockHash: "cd".repeat(32),
    blockHeight: height,
    slot: slotAt(clock),
    loanId: L(loan),
    flows,
  });
  await checkpoint();
}
const posted = (from) =>
  received.slice(from).map((r) => {
    const sub = [alicePhone, bobPhone, lenderPhone, gonePhone].find(
      (b) => b && new URL(b.subscription.endpoint).pathname === r.path,
    );
    return {
      path: r.path,
      headers: r.headers,
      payload: sub
        ? JSON.parse(decrypt(r.body, sub.ua, sub.auth).toString())
        : null,
    };
  });
let alicePhone;
let bobPhone;
let gonePhone;

test("the sender pushes each indexed event once, encrypted and VAPID-signed", async () => {
  alicePhone = browser(`${pushUrl}/alice/1`);
  bobPhone = browser(`${pushUrl}/bob/1`);
  await db
    .collection("pushSubscriptions")
    .deleteMany({ paymentKeyHash: keyHashOf(ALICE) });
  assert.equal((await subscribe(ALICE, alicePhone.subscription)).status, 200);
  assert.equal((await subscribe(BOB, bobPhone.subscription)).status, 200);
  await agreement(10, { maturity: clock + 20 * DAY });
  await checkpoint();
  const notifier = new Notifier(push, {
    log: (m, d) => logs.push(JSON.stringify([m, d])),
  });
  // The first pass starts at the tip: nothing old is pushed.
  assert.equal((await notifier.tick()).events, 0);
  const from = received.length;
  await transition(1, 10, "agreement-closed", {
    closeAction: "RepayTag",
    "tokens:Repayment": "3180",
    "tokens:Reserve": "250",
  });
  await db
    .collection("agreements")
    .updateOne({ loanId: L(10) }, { $set: { status: "closed" } });
  const done = await notifier.tick();
  assert.equal(done.events, 3);
  const got = posted(from);
  const by = (who) => got.find((g) => g.path.startsWith(`/${who}/`));
  assert.deepEqual(by("alice").payload.title, "Repaid in full");
  assert.match(
    by("alice").payload.body,
    /^Your loan .* has been fully repaid\.$/,
  );
  assert.equal(by("alice").payload.url, `/app/loans/${L(10)}`);
  assert.equal(by("lender").payload.body.startsWith("Loan "), true);
  assert.equal(by("bob").payload.title, "Reserve returned");
  assert.match(by("bob").payload.body, /^Your reserve of 250 tUSDM on loan/);
  assert.equal(by("bob").payload.url, "/app/protection");
  // Each request is aes128gcm with a VAPID token for the service's origin.
  const h = by("alice").headers;
  assert.equal(h["content-encoding"], "aes128gcm");
  assert.equal(h.ttl, "86400");
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h.authorization);
  assert.equal(k, VAPID.publicKey);
  const claims = JSON.parse(fromB64url(t.split(".")[1]).toString());
  assert.equal(claims.aud, pushUrl);
  assert.equal(claims.sub, VAPID.subject);
  // Another pass, and another sender over the same records: nothing again.
  assert.equal((await notifier.tick()).events, 0);
  assert.equal(await new Notifier(push).events(), 0);
  assert.equal(received.length, from + 3);
  // Steps that concern nobody subscribed, or that are not pushed, send nothing.
  await transition(2, 10, "agreement-created", {});
  assert.equal((await notifier.tick()).events, 0);
});

test("a subscription the push service reports gone (410) is deleted", async () => {
  gonePhone = browser(`${pushUrl}/alice/gone`);
  assert.equal((await subscribe(ALICE, gonePhone.subscription)).status, 200);
  assert.equal(
    await db
      .collection("pushSubscriptions")
      .countDocuments({ paymentKeyHash: keyHashOf(ALICE) }),
    2,
  );
  await agreement(11, { maturity: clock + 20 * DAY });
  const from = received.length;
  await transition(3, 11, "agreement-updated", {
    updateAction: "PartialTag",
    debtDelta: "-1590",
    "tokens:Reserve": "125",
  });
  const r = await push.deliver({
    id: "manual:1",
    key: keyHashOf(ALICE),
    title: "t",
    body: "b",
    url: "/app",
    urgency: "normal",
  });
  assert.deepEqual(r, { sent: 1, gone: 1, failed: 0 });
  const left = await db
    .collection("pushSubscriptions")
    .find({ paymentKeyHash: keyHashOf(ALICE) })
    .toArray();
  assert.deepEqual(
    left.map((d) => new URL(d.endpoint).pathname),
    ["/alice/1"],
  );
  assert.ok(received.slice(from).some((x) => x.path === "/alice/gone"));
  // The same message is not sent twice.
  assert.deepEqual(
    await push.deliver({
      id: "manual:1",
      key: keyHashOf(ALICE),
      title: "t",
      body: "b",
      url: "/app",
      urgency: "normal",
    }),
    { sent: 0, gone: 0, failed: 0 },
  );
  // The partial repayment's own messages go out with the next pass.
  assert.equal(await new Notifier(push).events(), 3);
});

test("maturity reminders go out at 24 hours and at 1 hour, once each", async () => {
  await db
    .collection("agreements")
    .updateMany({}, { $set: { status: "closed" } });
  await agreement(12, { maturity: clock + 20 * HOUR, protectors: [] });
  const notifier = new Notifier(push);
  let from = received.length;
  assert.equal((await notifier.tick()).reminders, 2);
  const day = posted(from);
  assert.deepEqual(day.map((x) => x.payload.title).sort(), [
    "Maturity reminder",
    "Maturity reminder",
  ]);
  assert.match(
    day.find((x) => x.path.startsWith("/alice/")).payload.url,
    /\/repay$/,
  );
  assert.equal((await notifier.tick()).reminders, 0);
  clock += 19.5 * HOUR;
  from = received.length;
  assert.equal((await notifier.tick()).reminders, 2);
  assert.match(posted(from)[0].payload.body, /within 1 hour/);
  assert.equal((await notifier.tick()).reminders, 0);
  clock += HOUR;
  assert.equal((await notifier.tick()).reminders, 0);
});

test("the weekly digest: opt in with a proof, sent once per wallet and week", async () => {
  const c = await challenge(ALICE, "digest-on");
  assert.equal(c.message, `Send me the weekly CushionLend digest: ${c.nonce}`);
  const on = await call(
    "POST",
    "/api/v1/digest/opt-in",
    proof(ALICE, c.nonce, c.message),
  );
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.deepEqual(on.body.data, {
    address: addressOf(ALICE),
    weekly: true,
    telegram: false,
    lastSentAt: null,
  });
  // The digest page's data: due soon, a recent repayment, open opportunities.
  await agreement(13, { maturity: clock + 3 * DAY, protectors: [] });
  await db.collection("offers").insertOne({
    ...common(),
    ref: `${"ef".repeat(32)}#0`,
    lane: "native",
    lenderCredential: keyHashOf(LENDER),
    termsHash: "12".repeat(32),
    terms: { principal: "1000", max_protection: "300" },
    asset: "",
    status: "open",
    expiryMs: String(clock + DAY),
    createdSlot: "1",
  });
  const d = await call("GET", `/api/v1/digest?address=${addressOf(ALICE)}`);
  assert.equal(d.status, 200);
  assert.ok(
    DigestView.safeParse(d.body.data).success,
    JSON.stringify(DigestView.safeParse(d.body.data).error?.issues?.[0]),
  );
  assert.deepEqual(
    d.body.data.dueSoon.map((x) => [x.loanId, x.role]),
    [[L(13), "borrower"]],
  );
  assert.ok(
    d.body.data.repayments.some((x) => x.loanId === L(10) && x.kind === "full"),
  );
  assert.equal(d.body.data.openProtectionOpportunities, 1);

  const notifier = new Notifier(push);
  let from = received.length;
  assert.equal((await notifier.tick()).digests >= 1, true);
  const sent = posted(from).filter((x) =>
    x.payload?.url.startsWith("/app/digest"),
  );
  assert.equal(sent.length, 1);
  assert.equal(
    sent[0].payload.url,
    `/app/digest?address=${encodeURIComponent(addressOf(ALICE))}`,
  );
  assert.match(sent[0].payload.title, /^Your weekly digest, \d{4}-W\d{2}$/);
  assert.match(sent[0].payload.body, /1 loan due in 7 days/);
  // Same week: never again, whatever the number of passes or senders.
  from = received.length;
  await notifier.tick();
  await new Notifier(push).digests();
  assert.equal(
    posted(from).filter((x) => x.payload?.url.startsWith("/app/digest")).length,
    0,
  );
  const status = await call(
    "GET",
    `/api/v1/digest/status?address=${addressOf(ALICE)}`,
  );
  assert.equal(status.body.data.weekly, true);
  assert.ok(status.body.data.lastSentAt);
  // Next week: once more.
  clock += 7 * DAY;
  from = received.length;
  await notifier.tick();
  assert.equal(
    posted(from).filter((x) => x.payload?.url.startsWith("/app/digest")).length,
    1,
  );
});

test("Telegram: a one-time code links a private chat, which gets the digest", async () => {
  // Bob has not opted in: no code.
  const early = await challenge(BOB, "telegram-link");
  assert.deepEqual(
    error(
      await call(
        "POST",
        "/api/v1/digest/telegram",
        proof(BOB, early.nonce, early.message),
      ),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  const c = await challenge(ALICE, "telegram-link");
  assert.equal(
    c.message,
    `Link a Telegram chat to my weekly CushionLend digest: ${c.nonce}`,
  );
  const r = await call(
    "POST",
    "/api/v1/digest/telegram",
    proof(ALICE, c.nonce, c.message),
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { code } = r.body.data;
  assert.match(code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const notifier = new Notifier(push, {
    log: (m, d) => logs.push(JSON.stringify([m, d])),
  });
  // A group chat, a wrong code, then the right code in a private chat.
  telegram.updates.push(
    {
      update_id: 1,
      message: { chat: { id: -5, type: "group" }, text: `/start ${code}` },
    },
    {
      update_id: 2,
      message: { chat: { id: 77, type: "private" }, text: "/start AAAA-BBBB" },
    },
    {
      update_id: 3,
      message: {
        chat: { id: 77, type: "private" },
        text: `/start ${code.replace("-", "")}`,
      },
    },
  );
  await notifier.tick();
  assert.equal(push.telegramBot, "ShieldDigestBot");
  assert.deepEqual(
    telegram.sent.map((m) => [m.chat_id, m.text.split(".")[0]]),
    [
      [
        "77",
        "Send the one-time code shown in the CushionLend app (Notifications page) to link this chat",
      ],
      ["77", "Linked"],
    ],
  );
  let status = await call(
    "GET",
    `/api/v1/digest/status?address=${addressOf(ALICE)}`,
  );
  assert.equal(status.body.data.telegram, true);
  // The code is single-use.
  assert.equal(await push.linkTelegram(`/start ${code}`, "88"), false);
  // Next week's digest goes to the chat as text, with the digest link.
  clock += 7 * DAY;
  const before = telegram.sent.length;
  await notifier.tick();
  const digest = telegram.sent
    .slice(before)
    .find((m) => m.text.startsWith("CushionLend weekly digest"));
  assert.ok(digest, "digest sent to the chat");
  assert.equal(digest.chat_id, "77");
  assert.match(
    digest.text,
    /Full digest: http:\/\/localhost:5173\/app\/digest\?address=addr_test1/,
  );
  // /stop unlinks the chat.
  telegram.updates.push({
    update_id: 4,
    message: { chat: { id: 77, type: "private" }, text: "/stop" },
  });
  await notifier.tick();
  status = await call(
    "GET",
    `/api/v1/digest/status?address=${addressOf(ALICE)}`,
  );
  assert.equal(status.body.data.telegram, false);
  // Updates are read from the last offset: nothing is handled twice.
  assert.equal(
    telegram.sent.filter((m) => m.text.startsWith("Linked")).length,
    1,
  );
  // The token travels only in the request path, never into a log line.
  assert.ok(
    telegram.paths.every((p) => p.startsWith(`/bot${telegram.token}/`)),
  );
  for (const line of logs) assert.ok(!line.includes(telegram.token));
});

test("a failing Telegram API never leaks the token", async () => {
  const bot = new TelegramClient(telegram.token, `${pushUrl}/nothing-here`);
  await assert.rejects(
    bot.send("1", "x"),
    (e) =>
      !String(e.message).includes(telegram.token) &&
      !String(e.stack).includes(telegram.token),
  );
});

test("opting out of the digest needs its own proof and removes the chat", async () => {
  const c = await challenge(ALICE, "digest-off");
  assert.equal(c.message, `Stop the weekly CushionLend digest: ${c.nonce}`);
  // The opt-in text cannot opt out.
  assert.deepEqual(
    error(
      await call(
        "POST",
        "/api/v1/digest/opt-out",
        proof(ALICE, c.nonce, pushMessage("digest-on", c.nonce)),
      ),
    ),
    [403, "INVALID_WITNESS", "PAYLOAD_MISMATCH"],
  );
  const r = await call(
    "POST",
    "/api/v1/digest/opt-out",
    proof(ALICE, c.nonce, c.message),
  );
  assert.deepEqual(r.body.data, {
    address: addressOf(ALICE),
    weekly: false,
    telegram: false,
    lastSentAt: null,
  });
  assert.equal(
    await db
      .collection("digestSubscriptions")
      .countDocuments({ paymentKeyHash: keyHashOf(ALICE) }),
    0,
  );
});

test("push and digest writes are rate limited like the other write routes", async () => {
  const limited = createServer(
    createApp(readServerConfig(base), {
      root,
      provider: null,
      read: null,
      builder: null,
      listings: null,
      leaderboard: null,
      limits: { evaluate: 2 },
      push,
    }),
  );
  const at = await listen(limited);
  try {
    const statuses = [];
    for (let i = 0; i < 3; i++)
      statuses.push(
        (
          await call(
            "POST",
            "/api/v1/push/challenges",
            { address: addressOf(ALICE), action: "subscribe" },
            at,
          )
        ).status,
      );
    assert.deepEqual(statuses, [200, 200, 429]);
    assert.equal(
      (await call("GET", "/api/v1/push/config", null, at)).status,
      200,
    );
  } finally {
    limited.closeAllConnections?.();
    await new Promise((done) => limited.close(done));
  }
});
