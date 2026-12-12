// The embeddable credit passport badge: status, content type, cache and
// cross-origin headers, escaping, the empty record and a bad address. The
// record comes from a stand-in analytics service with the credit shape.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { bech32 } from "@scure/base";
import express from "express";
import { analyticsRouter } from "../dist/api/analytics.js";
import { badgeOf, badgeSvg, escapeXml, grade } from "../dist/api/badge.js";
import { createApp } from "../dist/app.js";
import { readServerConfig } from "../dist/config.js";
import {
  errorHandler,
  notFound,
  requestId,
} from "../dist/middleware/envelope.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const addressFor = (keyHash, header = 0x60) =>
  bech32.encode(
    "addr_test",
    bech32.toWords(Uint8Array.from([header, ...Buffer.from(keyHash, "hex")])),
    200,
  );
const KEY = "ab".repeat(28);

const role = (over = {}) => ({
  agreements: 0,
  active: 0,
  repaid: 0,
  defaulted: 0,
  refinanced: 0,
  unclassified: 0,
  firstSlot: null,
  lastSlot: null,
  loans: [],
  ...over,
});
const record = (borrower, stale = false) => ({
  paymentKeyHash: KEY,
  coverage: { stale },
  truncated: false,
  borrower: role(borrower),
  lender: role(),
  protector: role(),
  limitations: [],
});

async function serve(analytics, fn) {
  const asked = [];
  const app = express();
  app.use(requestId);
  app.use(
    analyticsRouter(
      "preprod",
      analytics && {
        credit: async (credential) => {
          asked.push(credential);
          return analytics(credential);
        },
      },
    ),
  );
  app.use(notFound);
  app.use(errorHandler(() => undefined));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`, asked);
  } finally {
    await new Promise((done) => server.close(done));
  }
}

test("the badge is an SVG of the borrower's grade and closed loans repaid", async () => {
  await serve(
    () => record({ agreements: 9, active: 1, repaid: 8 }),
    async (url, asked) => {
      const r = await fetch(
        `${url}/api/v1/credit/${addressFor(KEY)}/badge.svg`,
      );
      assert.equal(r.status, 200);
      assert.equal(
        r.headers.get("content-type"),
        "image/svg+xml; charset=utf-8",
      );
      assert.equal(r.headers.get("cache-control"), "public, max-age=300");
      assert.equal(
        r.headers.get("cross-origin-resource-policy"),
        "cross-origin",
      );
      const svg = await r.text();
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      assert.match(svg, />CushionLend</);
      assert.match(svg, />Grade A\+ · 8\/8 repaid</);
      assert.match(svg, /not a credit rating/);
      // The credential read is the address's payment key hash.
      assert.deepEqual(asked, [KEY]);
      // A cache-busting query string is ignored.
      const busted = await fetch(
        `${url}/api/v1/credit/${addressFor(KEY)}/badge.svg?v=2`,
      );
      assert.equal(busted.status, 200);
    },
  );
});

test("defaults are stated and a stale index shortens the cache", async () => {
  await serve(
    () => record({ repaid: 3, defaulted: 1 }, true),
    async (url) => {
      const r = await fetch(
        `${url}/api/v1/credit/${addressFor(KEY)}/badge.svg`,
      );
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("cache-control"), "public, max-age=60");
      assert.match(await r.text(), />Grade C · 3\/4 repaid</);
    },
  );
});

test("an empty record is a neutral No record badge", async () => {
  await serve(
    () => record({ agreements: 1, active: 1 }),
    async (url) => {
      const r = await fetch(
        `${url}/api/v1/credit/${addressFor(KEY)}/badge.svg`,
      );
      assert.equal(r.status, 200);
      const svg = await r.text();
      assert.match(svg, />No record</);
      assert.doesNotMatch(svg, /Grade/);
      assert.match(svg, /fill="#6b5a60"/);
    },
  );
});

test("an invalid or script address is refused with 400 before any read", async () => {
  await serve(
    () => record({ repaid: 1 }),
    async (url, asked) => {
      for (const bad of [
        "not-an-address",
        "%3Csvg%3E",
        addressFor(KEY, 0x70), // script payment part
        bech32.encode(
          "addr",
          bech32.toWords(Uint8Array.from([0x61, ...Buffer.from(KEY, "hex")])),
          200,
        ), // mainnet
      ]) {
        const r = await fetch(`${url}/api/v1/credit/${bad}/badge.svg`);
        assert.equal(r.status, 400, bad);
        const body = await r.json();
        assert.equal(body.ok, false);
        assert.equal(body.error.code, "INVALID_INPUT");
      }
      assert.deepEqual(asked, []);
    },
  );
});

test("without the index the badge is a neutral, uncached 503 image", async () => {
  const app = createApp(
    readServerConfig({
      APP_NETWORK: "preprod",
      PROVIDER: "koios",
      DEPLOYMENT_MANIFEST: "deployments/preprod.json",
    }),
    { root, provider: null },
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const r = await fetch(`${url}/api/v1/credit/${addressFor(KEY)}/badge.svg`);
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    assert.equal(r.headers.get("cache-control"), "no-store");
    // Helmet's same-origin default is lifted for this image only.
    assert.equal(r.headers.get("cross-origin-resource-policy"), "cross-origin");
    assert.match(
      r.headers.get("content-security-policy") ?? "",
      /default-src 'none'/,
    );
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.match(await r.text(), />Record unavailable</);
    const json = await fetch(`${url}/api/v1/credit/${addressFor(KEY)}`);
    assert.equal(
      json.headers.get("cross-origin-resource-policy"),
      "same-origin",
    );
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("every text in the SVG is escaped", () => {
  assert.equal(escapeXml(`<b a="1">&'`), "&lt;b a=&quot;1&quot;&gt;&amp;&#39;");
  const svg = badgeSvg({
    label: `</text><script>alert(1)</script>`,
    message: `"><foreignObject>`,
    color: `#fff" onload="alert(1)`,
    grade: null,
  });
  assert.doesNotMatch(svg, /<script|<foreignObject|onload/);
  assert.match(svg, /&lt;\/text&gt;&lt;script&gt;/);
  assert.match(svg, /&quot;&gt;&lt;foreignObject&gt;/);
});

test("the grade rule matches the client's (grade.ts) on the same table", () => {
  // Same expectations as the client's passport card tests.
  for (const [repaid, defaulted, expected] of [
    [0, 0, "New"],
    [8, 0, "A+"],
    [5, 0, "A+"],
    [4, 0, "A"],
    [19, 1, "A"],
    [17, 3, "B"],
    [3, 1, "C"],
    [1, 1, "D"],
    [0, 2, "F"],
  ])
    assert.equal(grade(repaid, defaulted), expected, `${repaid}/${defaulted}`);
  assert.equal(
    badgeOf({ repaid: 8, defaulted: 0 }).message,
    "Grade A+ · 8/8 repaid",
  );
  assert.equal(badgeOf({ repaid: 0, defaulted: 0 }).message, "No record");
});
