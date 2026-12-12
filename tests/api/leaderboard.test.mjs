// Opt-in public leaderboard: a wallet appears only after a CIP-8 proof by
// its address's payment key over a single-use, short-lived server nonce.
// Opting out deletes the record; the list never shows anyone else. Every
// figure comes from the indexed agreements and their close transitions.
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
  gradeOf,
  LeaderboardService,
  leaderboardMessage,
} from "../../server/dist/services/leaderboard.js";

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
const ALICE = secret(11); // borrower, opts in
const BOB = secret(12); // protector, opts in
const CAROL = secret(13); // borrower and protector, never opts in
const DAVE = secret(14); // opts in, then out
const LENDER = secret(15);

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

const hex = (n, bytes) => n.toString(16).padStart(bytes * 2, "0");
let seq = 0;
/** An indexed agreement and, when closed, its close transition. */
async function agreement({ borrower, protectors = [], outcome, lane }) {
  seq++;
  const loanId = hex(seq, 32);
  const now = new Date(clock);
  const common = {
    ...scope,
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
  };
  const owner = (sk) => ({ payment_key_hash: keyHashOf(sk) });
  await db.collection("agreements").insertOne({
    ...common,
    loanId,
    lane: lane ?? "native",
    authAsset: `${"00".repeat(28)}${loanId}`,
    currentRef: `${hex(seq, 32)}#0`,
    version: "0",
    datumSnapshot: {
      protectors: protectors.map(([sk, premium]) => ({
        owner: owner(sk),
        original_reserve: "100",
        remaining_reserve: "100",
        premium_paid: String(premium),
      })),
    },
    status: outcome === "active" ? "active" : "closed",
    borrower: keyHashOf(borrower),
    lender: keyHashOf(LENDER),
    protectors: protectors.map(([sk]) => keyHashOf(sk)),
    maturityMs: String(clock + 86_400_000),
  });
  if (outcome !== "active")
    await db.collection("transitions").insertOne({
      ...common,
      eventId: `${loanId}:agreement-closed`,
      lane: "native",
      kind: "Agreement",
      action: "agreement-closed",
      txHash: hex(1000 + seq, 32),
      txIndex: 0,
      seq: 0,
      blockHash: "ee".repeat(32),
      blockHeight: 100 + seq,
      slot: String(1000 + seq),
      loanId,
      flows: {
        closeAction: { repaid: "RepayTag", defaulted: "DefaultTag" }[outcome],
      },
    });
}

before(async () => {
  if (!client) return;
  db = client.db(`shield_leaderboard_${process.pid}`);
  await db.dropDatabase();
  await ensureSchema(db);
  // Alice: 5 repaid as borrower (A+). Carol: 3 repaid, 1 defaulted (C),
  // never opted in. Dave: 2 repaid.
  for (let i = 0; i < 5; i++)
    await agreement({
      borrower: ALICE,
      protectors: [
        [BOB, 15],
        [CAROL, 40],
      ],
      outcome: "repaid",
    });
  await agreement({ borrower: ALICE, outcome: "active" });
  for (let i = 0; i < 3; i++)
    await agreement({ borrower: CAROL, outcome: "repaid" });
  await agreement({
    borrower: CAROL,
    protectors: [[BOB, 20]],
    outcome: "defaulted",
  });
  for (let i = 0; i < 2; i++)
    await agreement({
      borrower: DAVE,
      protectors: [[CAROL, 99]],
      outcome: "repaid",
    });
  // A programmable-lane premium is not tUSDM and is not summed.
  await agreement({
    borrower: DAVE,
    protectors: [[BOB, 1000]],
    outcome: "active",
    lane: "programmable",
  });
  const app = createApp(config, {
    root,
    provider: null,
    read: null,
    builder: null,
    limits: { evaluate: 1000 },
    listings: null,
    leaderboard: new LeaderboardService(db, scope, () => clock),
  });
  server = createServer(app);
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

async function challenge(sk, action = "opt-in") {
  const r = await call("POST", "/api/v1/leaderboard/challenges", {
    address: addressOf(sk),
    action,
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
const join = (sk, nonce, o) =>
  call(
    "POST",
    "/api/v1/leaderboard/opt-in",
    proof(sk, nonce, leaderboardMessage("opt-in", nonce), o),
  );
const leave = (sk, nonce) =>
  call(
    "POST",
    "/api/v1/leaderboard/opt-out",
    proof(sk, nonce, leaderboardMessage("opt-out", nonce)),
  );
const error = (r) => [r.status, r.body.error?.code, r.body.error?.field];
const board = async () => (await call("GET", "/api/v1/leaderboard")).body.data;
const isIn = async (sk) =>
  (
    await call(
      "GET",
      `/api/v1/leaderboard/status?address=${encodeURIComponent(addressOf(sk))}`,
    )
  ).body.data.optedIn;

test("a challenge carries the exact message to sign and a nonce", async () => {
  const c = await challenge(ALICE);
  assert.match(c.nonce, /^[0-9a-f]{64}$/);
  assert.equal(
    c.message,
    `Show my CushionLend record on the public leaderboard: ${c.nonce}`,
  );
  const out = await challenge(ALICE, "opt-out");
  assert.equal(
    out.message,
    `Remove my CushionLend record from the public leaderboard: ${out.nonce}`,
  );
  assert.equal(new Date(c.expiresAt).getTime(), clock + 5 * 60_000);
  // Inputs are strict: no mainnet or malformed address, no other action.
  for (const body of [
    { address: "addr1qxyz".padEnd(40, "q"), action: "opt-in" },
    { address: addressOf(ALICE), action: "publish" },
    { address: addressOf(ALICE), action: "opt-in", extra: 1 },
  ])
    assert.equal(
      (await call("POST", "/api/v1/leaderboard/challenges", body)).status,
      400,
    );
});

test("nobody is listed before opting in", async () => {
  const b = await board();
  assert.deepEqual([b.optedIn, b.borrowers, b.protectors], [0, [], []]);
  assert.equal(await isIn(ALICE), false);
});

test("a verified opt-in lists the wallet and stores no proof material", async () => {
  const { nonce } = await challenge(ALICE);
  const r = await join(ALICE, nonce);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.data, { address: addressOf(ALICE), optedIn: true });
  assert.equal(await isIn(ALICE), true);
  for (const name of ["leaderboardOptIns", "challenges"])
    for (const doc of await db.collection(name).find().toArray()) {
      const text = JSON.stringify(doc);
      assert.doesNotMatch(text, /signature|"key"|cose/i);
      assert.doesNotMatch(text, new RegExp(nonce));
    }
});

test("a used nonce cannot be replayed", async () => {
  const { nonce } = await challenge(BOB);
  const body = proof(BOB, nonce, leaderboardMessage("opt-in", nonce));
  assert.equal(
    (await call("POST", "/api/v1/leaderboard/opt-in", body)).status,
    200,
  );
  const again = await call("POST", "/api/v1/leaderboard/opt-in", body);
  assert.deepEqual(error(again).slice(0, 2), [409, "SESSION_EXPIRED"]);
});

test("an expired nonce is refused", async () => {
  const { nonce } = await challenge(DAVE);
  clock += 5 * 60_000 + 1;
  assert.deepEqual(error(await join(DAVE, nonce)).slice(0, 2), [
    409,
    "SESSION_EXPIRED",
  ]);
  assert.equal(await isIn(DAVE), false);
});

test("a nonce is bound to its address and its action", async () => {
  // Issued to Carol, used by Dave.
  const theirs = await challenge(CAROL);
  assert.deepEqual(error(await join(DAVE, theirs.nonce)).slice(0, 2), [
    409,
    "SESSION_EXPIRED",
  ]);
  // An opt-out nonce cannot opt in.
  const out = await challenge(DAVE, "opt-out");
  assert.deepEqual(error(await join(DAVE, out.nonce)).slice(0, 2), [
    409,
    "SESSION_EXPIRED",
  ]);
  // A nonce the server never issued.
  assert.deepEqual(error(await join(DAVE, "ab".repeat(32))).slice(0, 2), [
    409,
    "SESSION_EXPIRED",
  ]);
});

test("a bad signature is refused and does not burn the nonce", async () => {
  const { nonce } = await challenge(DAVE);
  const good = proof(DAVE, nonce, leaderboardMessage("opt-in", nonce));
  // One flipped bit in the Ed25519 signature (the last 64 bytes).
  const flipped =
    good.signature.slice(0, -2) +
    (Number.parseInt(good.signature.slice(-2), 16) ^ 1)
      .toString(16)
      .padStart(2, "0");
  assert.deepEqual(
    error(
      await call("POST", "/api/v1/leaderboard/opt-in", {
        ...good,
        signature: flipped,
      }),
    ),
    [403, "INVALID_WITNESS", "BAD_SIGNATURE"],
  );
  // Signed over other text: the listing message, or the opt-out message.
  for (const text of [
    `Show my CushionLend record on the public leaderboard: ${"cd".repeat(32)}`,
    leaderboardMessage("opt-out", nonce),
  ])
    assert.deepEqual(
      error(
        await call(
          "POST",
          "/api/v1/leaderboard/opt-in",
          proof(DAVE, nonce, text),
        ),
      ),
      [403, "INVALID_WITNESS", "PAYLOAD_MISMATCH"],
    );
  for (const signature of ["a1", "8301", good.key])
    assert.deepEqual(
      error(
        await call("POST", "/api/v1/leaderboard/opt-in", {
          ...good,
          signature,
        }),
      ),
      [403, "INVALID_WITNESS", "MALFORMED_PROOF"],
    );
  for (const signature of ["", "zz", "A1"])
    assert.equal(
      (
        await call("POST", "/api/v1/leaderboard/opt-in", {
          ...good,
          signature,
        })
      ).status,
      400,
    );
  assert.equal(await isIn(DAVE), false);
  // The honest proof still works with the same nonce.
  assert.equal(
    (await call("POST", "/api/v1/leaderboard/opt-in", good)).status,
    200,
  );
  assert.equal(await isIn(DAVE), true);
});

test("a proof for another address or by another key is refused", async () => {
  const { nonce } = await challenge(CAROL);
  const text = leaderboardMessage("opt-in", nonce);
  // Carol's address claimed, but Alice's key signed (with Carol's address
  // in the header): the key does not control the address.
  assert.deepEqual(
    error(
      await call(
        "POST",
        "/api/v1/leaderboard/opt-in",
        proof(CAROL, nonce, text, { signer: ALICE }),
      ),
    ),
    [403, "INVALID_WITNESS", "WRONG_KEY"],
  );
  // Alice's own valid signature, presented for Carol's address.
  assert.deepEqual(
    error(
      await call(
        "POST",
        "/api/v1/leaderboard/opt-in",
        proof(CAROL, nonce, text, { signer: ALICE, address: addressOf(ALICE) }),
      ),
    ),
    [403, "INVALID_WITNESS", "WRONG_ADDRESS"],
  );
  assert.equal(await isIn(CAROL), false);
});

test("the list shows only opted-in wallets, ranked from indexed data", async () => {
  const b = await board();
  assert.equal(b.optedIn, 3);
  const carol = addressOf(CAROL);
  assert.ok(!JSON.stringify(b).includes(carol), "Carol never opted in");
  assert.ok(!JSON.stringify(b).includes(keyHashOf(CAROL)));
  assert.deepEqual(
    b.borrowers.map((x) => [x.rank, x.address, x.grade, x.repaid, x.active]),
    [
      [1, addressOf(ALICE), "A+", 5, 1],
      [2, addressOf(DAVE), "A", 2, 1],
    ],
  );
  // Bob: 5 × 15 + 20 tUSDM over 6 protected loans (the programmable-lane
  // premium is not tUSDM); one of them defaulted.
  assert.deepEqual(
    b.protectors.map((x) => [
      x.rank,
      x.address,
      x.premiumsEarned,
      x.loansProtected,
      x.repaid,
      x.defaulted,
      x.active,
    ]),
    [[1, addressOf(BOB), "95", 7, 5, 1, 1]],
  );
});

test("opting out removes the wallet and needs its own proof", async () => {
  // An opt-in nonce cannot opt out.
  const wrong = await challenge(DAVE);
  assert.deepEqual(
    error(
      await call(
        "POST",
        "/api/v1/leaderboard/opt-out",
        proof(DAVE, wrong.nonce, leaderboardMessage("opt-out", wrong.nonce)),
      ),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  // The opt-in text cannot opt out.
  const { nonce } = await challenge(DAVE, "opt-out");
  assert.deepEqual(
    error(
      await call(
        "POST",
        "/api/v1/leaderboard/opt-out",
        proof(DAVE, nonce, leaderboardMessage("opt-in", nonce)),
      ),
    ),
    [403, "INVALID_WITNESS", "PAYLOAD_MISMATCH"],
  );
  const r = await leave(DAVE, nonce);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.data, { address: addressOf(DAVE), optedIn: false });
  assert.equal(await isIn(DAVE), false);
  assert.equal(
    await db
      .collection("leaderboardOptIns")
      .countDocuments({ paymentKeyHash: keyHashOf(DAVE) }),
    0,
  );
  const b = await board();
  assert.equal(b.optedIn, 2);
  assert.deepEqual(
    b.borrowers.map((x) => x.address),
    [addressOf(ALICE)],
  );
  // The opt-out nonce is single-use too.
  assert.deepEqual(error(await leave(DAVE, nonce)).slice(0, 2), [
    409,
    "SESSION_EXPIRED",
  ]);
});

test("opt-in writes are rate limited like the other write routes", async () => {
  const limited = createApp(config, {
    root,
    provider: null,
    read: null,
    builder: null,
    limits: { evaluate: 2 },
    listings: null,
    leaderboard: new LeaderboardService(db, scope, () => clock),
  });
  const s = createServer(limited);
  s.listen(0, "127.0.0.1");
  await new Promise((done) => s.once("listening", done));
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    const statuses = [];
    for (let i = 0; i < 3; i++)
      statuses.push(
        (
          await fetch(`${base}/api/v1/leaderboard/challenges`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              address: addressOf(ALICE),
              action: "opt-in",
            }),
          })
        ).status,
      );
    assert.deepEqual(statuses, [200, 200, 429]);
    // Reading stays open.
    assert.equal((await fetch(`${base}/api/v1/leaderboard`)).status, 200);
  } finally {
    s.closeAllConnections?.();
    await new Promise((done) => s.close(done));
  }
});

nodeTest("the server's grade is the credit passport's grade", async (t) => {
  const built = new URL(
    "../../client/dist/features/credit/grade.js",
    import.meta.url,
  );
  if (!existsSync(built)) {
    t.skip("client pure modules not built");
    return;
  }
  const { grade } = await import(built.href);
  for (let repaid = 0; repaid <= 25; repaid++)
    for (let defaulted = 0; defaulted <= 25; defaulted++)
      assert.equal(
        gradeOf(repaid, defaulted),
        grade(repaid, defaulted),
        `${repaid}/${defaulted}`,
      );
});
