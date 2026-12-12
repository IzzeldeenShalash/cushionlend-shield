// Loan request board: nonbinding, off-chain requests. Posting or cancelling
// needs a CIP-8 proof by the address's payment key over a single-use,
// short-lived server nonce bound to the address, the action and the exact
// terms (or the request). Requests expire by themselves, at most three are
// open per wallet, and reading is public with filters and paging.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";
import { signDataWith, utf8 } from "@cushionlend/shared/xray";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { bech32 } from "@scure/base";
import { MongoClient } from "mongodb";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { ensureSchema } from "../../server/dist/models/schema.js";
import {
  RequestService,
  requestMessage,
} from "../../server/dist/services/requests.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const deployment = loadDeployment(root, "deployments/preprod.json");
const scope = { network: "preprod", deploymentId: deployment.deploymentId };
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  CLIENT_ORIGIN: "http://localhost:5173",
});
const uri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";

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
const ALICE = secret(21);
const BOB = secret(22);
const CAROL = secret(23);
const DAVE = secret(24);
const DAY = 86_400_000;

let clock = 1_800_000_000_000;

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
let db;
let server;
let url;

const app = (limits = { evaluate: 1000 }) =>
  createApp(config, {
    root,
    provider: null,
    read: null,
    builder: null,
    limits,
    listings: null,
    leaderboard: null,
    requests: new RequestService(db, scope, () => clock),
  });

before(async () => {
  if (!client) return;
  db = client.db(`shield_requests_${process.pid}`);
  await db.dropDatabase();
  await ensureSchema(db);
  server = createServer(app());
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (!client) return;
  server.closeAllConnections?.();
  await new Promise((done) => server.close(done));
  await db.dropDatabase();
  await client.close();
});

const call = async (method, path, body) => {
  const response = await fetch(url + path, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
};
const error = (r) => [r.status, r.body.error?.code, r.body.error?.field];

const TERMS = {
  principal: "1000",
  maxRateBps: 400,
  termDays: 30,
  maxCollateralAda: "1500",
  wantsProtection: true,
  expiryDays: 7,
};

async function challenge(sk, body) {
  const r = await call("POST", "/api/v1/requests/challenges", {
    address: addressOf(sk),
    ...body,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.data;
}

/** A proof as a CIP-30 wallet's signData makes it over `text`. */
function proof(sk, nonce, text, { signer = sk, address = addressOf(sk) } = {}) {
  return {
    address: addressOf(sk),
    nonce,
    ...signDataWith(signer, address, utf8(text)),
  };
}

/** Challenge, sign and post; returns the HTTP reply. */
async function post(sk, terms = TERMS) {
  const { nonce } = await challenge(sk, { action: "post", terms });
  return call("POST", "/api/v1/requests", {
    ...proof(sk, nonce, requestMessage("post", terms, nonce)),
    terms,
  });
}
async function cancel(sk, requestId) {
  const { nonce } = await challenge(sk, { action: "cancel", requestId });
  return call("DELETE", `/api/v1/requests/${requestId}`, {
    ...proof(sk, nonce, requestMessage("cancel", requestId, nonce)),
  });
}
const list = async (query = "") =>
  (await call("GET", `/api/v1/requests${query}`)).body.data;

test("a post challenge names every term in the text to sign", async () => {
  const c = await challenge(ALICE, { action: "post", terms: TERMS });
  assert.match(c.nonce, /^[0-9a-f]{64}$/);
  assert.equal(
    c.message,
    `Post my CushionLend loan request: 1000 tUSDM for 30 days, up to 4.00% interest for the term, up to 1500 ADA collateral, protection wanted, open for 7 days. One-time code: ${c.nonce}`,
  );
  assert.equal(new Date(c.expiresAt).getTime(), clock + 5 * 60_000);
  const one = await challenge(ALICE, {
    action: "post",
    terms: {
      ...TERMS,
      termDays: 1,
      expiryDays: 1,
      maxRateBps: 5,
      wantsProtection: false,
    },
  });
  assert.equal(
    one.message,
    `Post my CushionLend loan request: 1000 tUSDM for 1 day, up to 0.05% interest for the term, up to 1500 ADA collateral, protection not needed, open for 1 day. One-time code: ${one.nonce}`,
  );
  const id = "ab".repeat(16);
  assert.equal(
    requestMessage("cancel", id, "cd".repeat(32)),
    `Cancel my CushionLend loan request ${id}. One-time code: ${"cd".repeat(32)}`,
  );
});

test("inputs are strict and bounded", async () => {
  const bad = [
    { address: "addr1qxyz".padEnd(40, "q"), action: "post", terms: TERMS },
    { address: addressOf(ALICE), action: "publish", terms: TERMS },
    { address: addressOf(ALICE), action: "post", terms: TERMS, extra: 1 },
    // A post needs terms; a cancel needs a request and no terms.
    { address: addressOf(ALICE), action: "post" },
    { address: addressOf(ALICE), action: "cancel", terms: TERMS },
    // Out of range or malformed terms.
    ...[
      { principal: "0" },
      { principal: "1000000000001" },
      { principal: "01" },
      { maxRateBps: 0 },
      { maxRateBps: 10_001 },
      { maxRateBps: 4.5 },
      { termDays: 0 },
      { termDays: 366 },
      { maxCollateralAda: "1" },
      { maxCollateralAda: "1000001" },
      { expiryDays: 0 },
      { expiryDays: 31 },
      { wantsProtection: "yes" },
    ].map((t) => ({
      address: addressOf(ALICE),
      action: "post",
      terms: { ...TERMS, ...t },
    })),
  ];
  for (const body of bad) {
    const r = await call("POST", "/api/v1/requests/challenges", body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error.code, "INVALID_INPUT");
  }
  assert.deepEqual(error(await call("GET", "/api/v1/requests?limit=101")), [
    400,
    "INVALID_INPUT",
    "limit",
  ]);
  assert.equal(
    (await call("GET", "/api/v1/requests?sort=principal")).status,
    400,
  );
});

test("nothing is listed before a request is posted", async () => {
  assert.deepEqual(await list(), { items: [], nextCursor: null });
});

test("a verified post lists the request and stores no proof material", async () => {
  const r = await post(ALICE);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const item = r.body.data;
  assert.match(item.requestId, /^[0-9a-f]{32}$/);
  assert.deepEqual(
    {
      borrower: item.borrower,
      borrowerAddress: item.borrowerAddress,
      principal: item.principal,
      maxRateBps: item.maxRateBps,
      maxInterest: item.maxInterest,
      termDays: item.termDays,
      maxCollateralLovelace: item.maxCollateralLovelace,
      wantsProtection: item.wantsProtection,
      expiresAt: item.expiresAt,
      binding: item.binding,
      holdsFunds: item.holdsFunds,
    },
    {
      borrower: keyHashOf(ALICE),
      borrowerAddress: addressOf(ALICE),
      principal: "1000",
      maxRateBps: 400,
      maxInterest: "40",
      termDays: 30,
      maxCollateralLovelace: "1500000000",
      wantsProtection: true,
      expiresAt: new Date(clock + 7 * DAY).toISOString(),
      binding: false,
      holdsFunds: false,
    },
  );
  const board = await list();
  assert.deepEqual(
    board.items.map((x) => x.requestId),
    [item.requestId],
  );
  for (const name of ["loanRequests", "challenges"])
    for (const doc of await db.collection(name).find().toArray())
      assert.doesNotMatch(JSON.stringify(doc), /signature|"key"|cose/i);
});

test("the most interest is floored from exact integers", async () => {
  clock += 1000;
  const r = await post(BOB, {
    ...TERMS,
    principal: "999999999999",
    maxRateBps: 333,
    termDays: 14,
    wantsProtection: false,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // 999,999,999,999 × 333 ÷ 10,000 = 33,299,999,999.9667 -> 33,299,999,999.
  assert.equal(r.body.data.maxInterest, "33299999999");
});

test("a used nonce cannot be replayed", async () => {
  clock += 1000;
  const { nonce } = await challenge(CAROL, { action: "post", terms: TERMS });
  const body = {
    ...proof(CAROL, nonce, requestMessage("post", TERMS, nonce)),
    terms: TERMS,
  };
  assert.equal((await call("POST", "/api/v1/requests", body)).status, 201);
  assert.deepEqual(
    error(await call("POST", "/api/v1/requests", body)).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
});

test("an expired nonce is refused", async () => {
  const { nonce } = await challenge(DAVE, { action: "post", terms: TERMS });
  clock += 5 * 60_000 + 1;
  const r = await call("POST", "/api/v1/requests", {
    ...proof(DAVE, nonce, requestMessage("post", TERMS, nonce)),
    terms: TERMS,
  });
  assert.deepEqual(error(r).slice(0, 2), [409, "SESSION_EXPIRED"]);
  assert.equal(
    (await list(`?borrower=${encodeURIComponent(addressOf(DAVE))}`)).items
      .length,
    0,
  );
});

test("a nonce is bound to its address, its action and its terms", async () => {
  // Issued to Carol, used by Dave.
  const theirs = await challenge(CAROL, { action: "post", terms: TERMS });
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests", {
        ...proof(
          DAVE,
          theirs.nonce,
          requestMessage("post", TERMS, theirs.nonce),
        ),
        terms: TERMS,
      }),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  // Issued for other terms: a signed bigger amount does not fit this nonce.
  const other = { ...TERMS, principal: "5000" };
  const mine = await challenge(DAVE, { action: "post", terms: TERMS });
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests", {
        ...proof(DAVE, mine.nonce, requestMessage("post", other, mine.nonce)),
        terms: other,
      }),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  // Terms changed after signing: the proof no longer covers the text.
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests", {
        ...proof(DAVE, mine.nonce, requestMessage("post", TERMS, mine.nonce)),
        terms: other,
      }),
    ),
    [403, "INVALID_WITNESS", "PAYLOAD_MISMATCH"],
  );
  // A nonce the server never issued.
  const never = "ab".repeat(32);
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests", {
        ...proof(DAVE, never, requestMessage("post", TERMS, never)),
        terms: TERMS,
      }),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
});

test("a bad signature is refused and does not burn the nonce", async () => {
  const { nonce } = await challenge(DAVE, { action: "post", terms: TERMS });
  const good = {
    ...proof(DAVE, nonce, requestMessage("post", TERMS, nonce)),
    terms: TERMS,
  };
  const flipped =
    good.signature.slice(0, -2) +
    (Number.parseInt(good.signature.slice(-2), 16) ^ 1)
      .toString(16)
      .padStart(2, "0");
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests", { ...good, signature: flipped }),
    ),
    [403, "INVALID_WITNESS", "BAD_SIGNATURE"],
  );
  // Alice's key over Dave's address, and Alice's own proof presented as Dave.
  const text = requestMessage("post", TERMS, nonce);
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests", {
        ...proof(DAVE, nonce, text, { signer: ALICE }),
        terms: TERMS,
      }),
    ),
    [403, "INVALID_WITNESS", "WRONG_KEY"],
  );
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests", {
        ...proof(DAVE, nonce, text, {
          signer: ALICE,
          address: addressOf(ALICE),
        }),
        terms: TERMS,
      }),
    ),
    [403, "INVALID_WITNESS", "WRONG_ADDRESS"],
  );
  for (const signature of ["a1", "8301"])
    assert.deepEqual(
      error(await call("POST", "/api/v1/requests", { ...good, signature })),
      [403, "INVALID_WITNESS", "MALFORMED_PROOF"],
    );
  assert.equal(
    (await call("POST", "/api/v1/requests", { ...good, signature: "zz" }))
      .status,
    400,
  );
  // The honest proof still works with the same nonce.
  assert.equal((await call("POST", "/api/v1/requests", good)).status, 201);
});

test("a wallet has at most three open requests", async () => {
  // Alice has one; two more fit.
  clock += 1000;
  assert.equal(
    (await post(ALICE, { ...TERMS, principal: "2000" })).status,
    201,
  );
  clock += 1000;
  assert.equal(
    (await post(ALICE, { ...TERMS, principal: "3000" })).status,
    201,
  );
  // A fourth: no challenge is issued...
  const r = await call("POST", "/api/v1/requests/challenges", {
    address: addressOf(ALICE),
    action: "post",
    terms: TERMS,
  });
  assert.deepEqual(error(r), [409, "INVALID_INPUT", "openRequests"]);
  // ...and the cap is checked again when posting.
  assert.equal(
    await db
      .collection("loanRequests")
      .countDocuments({ borrower: keyHashOf(ALICE) }),
    3,
  );
});

test("filters: amount, term, rate, protection and borrower", async () => {
  const ids = async (q) => (await list(q)).items.map((x) => x.principal);
  // Newest first: Alice 3000, 2000, Dave 1000, Carol 1000, Bob 999…, Alice 1000.
  assert.deepEqual(await ids(""), [
    "3000",
    "2000",
    "1000",
    "1000",
    "999999999999",
    "1000",
  ]);
  assert.deepEqual(await ids("?minPrincipal=2000"), [
    "3000",
    "2000",
    "999999999999",
  ]);
  assert.deepEqual(await ids("?minPrincipal=2000&maxPrincipal=2999"), ["2000"]);
  // The padded key compares as numbers: 999… is above 3000, not below.
  assert.deepEqual(await ids("?maxPrincipal=3000"), [
    "3000",
    "2000",
    "1000",
    "1000",
    "1000",
  ]);
  assert.deepEqual(await ids("?maxTermDays=14"), ["999999999999"]);
  assert.deepEqual(await ids("?minRateBps=334"), [
    "3000",
    "2000",
    "1000",
    "1000",
    "1000",
  ]);
  assert.deepEqual(await ids("?protection=not-needed"), ["999999999999"]);
  assert.deepEqual(
    await ids(`?borrower=${encodeURIComponent(addressOf(ALICE))}`),
    ["3000", "2000", "1000"],
  );
});

test("paging walks every open request once", async () => {
  const seen = [];
  let cursor = null;
  do {
    const page = await list(
      `?limit=4${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    seen.push(...page.items.map((x) => x.requestId));
    cursor = page.nextCursor;
  } while (cursor);
  assert.equal(seen.length, 6);
  assert.equal(new Set(seen).size, 6);
  assert.deepEqual(
    seen,
    (await list()).items.map((x) => x.requestId),
  );
  assert.deepEqual(error(await call("GET", "/api/v1/requests?cursor=nope")), [
    400,
    "INVALID_INPUT",
    "cursor",
  ]);
});

test("cancelling needs the owner's proof for that request", async () => {
  const [mine] = (
    await list(`?borrower=${encodeURIComponent(addressOf(ALICE))}`)
  ).items;
  // Another wallet gets no challenge for Alice's request.
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests/challenges", {
        address: addressOf(BOB),
        action: "cancel",
        requestId: mine.requestId,
      }),
    ).slice(0, 2),
    [404, "NOT_FOUND"],
  );
  // The post text cannot cancel.
  const { nonce } = await challenge(ALICE, {
    action: "cancel",
    requestId: mine.requestId,
  });
  assert.deepEqual(
    error(
      await call("DELETE", `/api/v1/requests/${mine.requestId}`, {
        ...proof(ALICE, nonce, requestMessage("post", TERMS, nonce)),
      }),
    ),
    [403, "INVALID_WITNESS", "PAYLOAD_MISMATCH"],
  );
  // A cancel nonce for one request cannot cancel another.
  const [, second] = (
    await list(`?borrower=${encodeURIComponent(addressOf(ALICE))}`)
  ).items;
  assert.deepEqual(
    error(
      await call("DELETE", `/api/v1/requests/${second.requestId}`, {
        ...proof(
          ALICE,
          nonce,
          requestMessage("cancel", second.requestId, nonce),
        ),
      }),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  const r = await call("DELETE", `/api/v1/requests/${mine.requestId}`, {
    ...proof(ALICE, nonce, requestMessage("cancel", mine.requestId, nonce)),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.data, {
    requestId: mine.requestId,
    status: "cancelled",
  });
  // Nothing of it is kept.
  assert.equal(
    await db
      .collection("loanRequests")
      .countDocuments({ requestId: mine.requestId }),
    0,
  );
  // Cancelling again: no open request with that ID.
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/requests/challenges", {
        address: addressOf(ALICE),
        action: "cancel",
        requestId: mine.requestId,
      }),
    ).slice(0, 2),
    [404, "NOT_FOUND"],
  );
  assert.equal((await call("DELETE", "/api/v1/requests/xyz", {})).status, 400);
  // Back under the cap, Alice may post again.
  clock += 1000;
  assert.equal(
    (await post(ALICE, { ...TERMS, principal: "4000" })).status,
    201,
  );
  // And cancel through the helper too.
  const [latest] = (
    await list(`?borrower=${encodeURIComponent(addressOf(ALICE))}`)
  ).items;
  assert.equal((await cancel(ALICE, latest.requestId)).status, 200);
});

test("requests expire by themselves and free the cap", async () => {
  // Bob's request was open for 7 days.
  clock += 7 * DAY;
  const board = await list();
  assert.deepEqual(board.items, []);
  // Expired requests no longer count toward the cap.
  assert.equal((await post(ALICE)).status, 201);
  assert.equal((await list()).items.length, 1);
  // The collection removes them after expiry (TTL index on expiresAt).
  const indexes = await db.collection("loanRequests").listIndexes().toArray();
  const ttl = indexes.find((i) => i.name === "request_expiry_ttl");
  assert.deepEqual([ttl.key, ttl.expireAfterSeconds], [{ expiresAt: 1 }, 0]);
});

test("the collection validator refuses a malformed request", async () => {
  const now = new Date(clock);
  await assert.rejects(
    db.collection("loanRequests").insertOne({
      ...scope,
      schemaVersion: 1,
      createdAt: now,
      updatedAt: now,
      requestId: "ab".repeat(16),
      borrower: keyHashOf(ALICE),
      borrowerAddress: addressOf(ALICE),
      principal: "1000",
      principalKey: "1000",
      maxRateBps: 400,
      termDays: 30,
      maxCollateralLovelace: "1500000000",
      wantsProtection: true,
      expiresAt: now,
      verifiedProofDigest: "cd".repeat(32),
      signature: "a1",
    }),
  );
});

test("request writes are rate limited like the other write routes", async () => {
  const s = createServer(app({ evaluate: 2 }));
  s.listen(0, "127.0.0.1");
  await new Promise((done) => s.once("listening", done));
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    const statuses = [];
    for (let i = 0; i < 3; i++)
      statuses.push(
        (
          await fetch(`${base}/api/v1/requests/challenges`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              address: addressOf(BOB),
              action: "post",
              terms: TERMS,
            }),
          })
        ).status,
      );
    assert.deepEqual(statuses, [200, 200, 429]);
    // Reading stays open.
    assert.equal((await fetch(`${base}/api/v1/requests`)).status, 200);
  } finally {
    s.closeAllConnections?.();
    await new Promise((done) => s.close(done));
  }
});

nodeTest("the client signs the server's exact request text", async (t) => {
  const built = new URL(
    "../../client/dist/features/requests/board.js",
    import.meta.url,
  );
  if (!existsSync(built)) {
    t.skip("client pure modules not built");
    return;
  }
  const { requestMessage: clientMessage } = await import(built.href);
  const nonce = "ef".repeat(32);
  for (const terms of [
    TERMS,
    { ...TERMS, termDays: 1, expiryDays: 1, maxRateBps: 1 },
    { ...TERMS, maxRateBps: 10_000, wantsProtection: false },
    { ...TERMS, principal: "1000000000000", maxCollateralAda: "2" },
  ])
    assert.equal(
      clientMessage("post", terms, nonce),
      requestMessage("post", terms, nonce),
    );
  const id = "01".repeat(16);
  assert.equal(
    clientMessage("cancel", id, nonce),
    requestMessage("cancel", id, nonce),
  );
});
