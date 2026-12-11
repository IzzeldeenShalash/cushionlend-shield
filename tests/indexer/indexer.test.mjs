// Chain indexer tests (T47). They need the local MongoDB replica set
// (MONGODB_URI, default mongodb://127.0.0.1:27017/?replicaSet=rs0) and replay
// confirmed Preprod transactions through a scripted chain source.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";
import { decodeTransaction } from "@cushionlend/shared/xray";
import { MongoClient } from "mongodb";
import { confirmations, Indexer } from "../../server/dist/indexer/indexer.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { resetIndex } from "../../server/dist/indexer/reset.js";
import { SourceError } from "../../server/dist/indexer/source.js";
import { applyEvent } from "../../server/dist/indexer/store.js";
import { ensureSchema } from "../../server/dist/models/schema.js";
import { ScriptedChain } from "./scripted-chain.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fixture = JSON.parse(
  readFileSync(
    new URL("./fixtures/preprod-chain.json", import.meta.url),
    "utf8",
  ),
);
const deployment = loadDeployment(root, "deployments/preprod.json");
const uri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const scope = { network: "preprod", deploymentId: deployment.deploymentId };
// The suite needs a MongoDB replica set (transactions). Without one it is
// skipped with a reason, unless REQUIRE_MONGODB=1 makes that a failure.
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
const databases = [];
after(async () => {
  if (!client) return;
  for (const name of databases) await client.db(name).dropDatabase();
  await client.close();
});

async function freshDb(tag) {
  const name = `shield_t47_${tag}_${process.pid}`;
  databases.push(name);
  const db = client.db(name);
  await db.dropDatabase();
  await ensureSchema(db);
  return db;
}

function indexer(db, chain, extra = {}) {
  return new Indexer(client, db, chain, {
    ...scope,
    lanes: deployment.lanes,
    source: "scripted",
    coverageStart: chain.start,
    batch: 40,
    ...extra,
  });
}

async function sync(ix, maxSteps = 500) {
  for (let i = 0; i < maxSteps; i++) {
    const step = await ix.step();
    if (step.atTip) return step;
  }
  throw new Error("Did not reach the tip.");
}

/** Canonical JSON: sorted keys (BSON field order carries no meaning), Long as decimal. */
function canonical(value) {
  if (value?._bsontype === "Long") return value.toString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object" && !(value instanceof Date))
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  return value;
}

/** Digest of everything derived, without volatile fields. */
async function digest(db) {
  const hash = createHash("sha256");
  const counts = {};
  for (const [name, key] of [
    ["offers", "ref"],
    ["protectionOffers", "ref"],
    ["agreements", "loanId"],
    ["transitions", "eventId"],
  ]) {
    const docs = await db
      .collection(name)
      .find(scope, { projection: { _id: 0, createdAt: 0, updatedAt: 0 } })
      .sort({ [key]: 1 })
      .toArray();
    counts[name] = docs.length;
    hash.update(name).update(JSON.stringify(canonical(docs)));
  }
  return { digest: hash.digest("hex"), counts };
}

let baseline;
test("clean replay indexes every authenticated vault event and matches live outputs", async () => {
  const chain = new ScriptedChain(fixture.blocks);
  const db = await freshDb("clean");
  const ix = indexer(db, chain);
  await sync(ix);
  baseline = await digest(db);
  assert.ok(baseline.counts.transitions > 20, JSON.stringify(baseline.counts));
  assert.ok(baseline.counts.offers > 0 && baseline.counts.agreements > 0);
  const report = await ix.reconcile();
  for (const lane of report)
    assert.equal(lane.match, true, JSON.stringify(lane));
  const cp = await ix.checkpoint();
  assert.equal(cp.cursor, chain.chain.at(-1).height);
  assert.equal(cp.stale, false);
  // Confirmed depth: the newest event is provisional, an old one confirmed.
  const [newest] = await db
    .collection("transitions")
    .find(scope)
    .sort({ blockHeight: -1 })
    .limit(1)
    .toArray();
  const [oldest] = await db
    .collection("transitions")
    .find(scope)
    .sort({ blockHeight: 1 })
    .limit(1)
    .toArray();
  const shallow = { tipHeight: newest.blockHeight + 1, confirmDepth: 6 };
  assert.deepEqual(confirmations(newest.blockHeight, shallow), {
    confirmations: 2,
    confirmed: false,
  });
  assert.equal(confirmations(oldest.blockHeight, cp).confirmed, true);
  assert.deepEqual(confirmations(1, { tipHeight: null, confirmDepth: 6 }), {
    confirmations: 0,
    confirmed: false,
  });
});

test("duplicate and reordered delivery, and replayed events, change nothing", async () => {
  const chain = new ScriptedChain(fixture.blocks);
  chain.faults.shuffle = true;
  const db = await freshDb("dup");
  const ix = indexer(db, chain);
  await sync(ix, 5_000);
  assert.deepEqual(await digest(db), baseline);
  // Apply every logged event again, out of order: snapshots must not move.
  const events = await db
    .collection("transitions")
    .find(scope, { projection: { _id: 0 } })
    .toArray();
  const session = client.startSession();
  try {
    for (const e of events.reverse())
      await applyEvent(
        db,
        session,
        { ...scope, lanes: deployment.lanes },
        e,
        new Date(),
      );
  } finally {
    await session.endSession();
  }
  assert.deepEqual(await digest(db), baseline);
});

test("a crash between event writes and the checkpoint leaves nothing half-written", async () => {
  const chain = new ScriptedChain(fixture.blocks);
  // A block in the middle of the run that writes vault events.
  const custody = new Set(deployment.lanes.map((l) => l.custodyAddress));
  const eventful = chain.chain.filter((b) =>
    b.txs.some((t) =>
      decodeTransaction(t.cbor).outputs.some((o) => custody.has(o.address)),
    ),
  );
  const target = eventful[Math.floor(eventful.length / 2)].height;
  const db = await freshDb("crash");
  let armed = true;
  const ix = indexer(db, chain, {
    beforeCheckpoint: (height) => {
      if (armed && height === target) {
        armed = false;
        throw new Error("simulated crash before checkpoint");
      }
    },
  });
  await assert.rejects(sync(ix), /simulated crash/);
  const cp = await ix.checkpoint();
  assert.equal(
    cp.cursor,
    target - 1,
    "checkpoint stays before the crashed block",
  );
  assert.equal(
    await db
      .collection("transitions")
      .countDocuments({ ...scope, blockHeight: { $gte: target } }),
    0,
  );
  // A new process resumes from the checkpoint and converges.
  await sync(indexer(db, chain));
  assert.deepEqual(await digest(db), baseline);
});

test("rollback removes orphaned events and rebuilds snapshots to the fork's state", async () => {
  const forkAt = new ScriptedChain(fixture.blocks).chain.find(
    (b) => b.hash === fixture.blocks[fixture.blocks.length - 8].hash,
  ).height;
  // Expected: a clean index of the chain truncated at the fork point.
  const truncated = new ScriptedChain(fixture.blocks);
  truncated.fork(forkAt);
  const expectedDb = await freshDb("fork_expected");
  await sync(indexer(expectedDb, truncated));
  const expected = await digest(expectedDb);

  const chain = new ScriptedChain(fixture.blocks);
  const db = await freshDb("fork");
  const ix = indexer(db, chain);
  await sync(ix);
  chain.fork(forkAt);
  const step = await ix.step();
  assert.ok(
    step.rolledBackTo !== null && step.rolledBackTo <= forkAt,
    `rolled back to ${step.rolledBackTo}`,
  );
  await sync(ix);
  assert.deepEqual(await digest(db), expected);
  assert.notDeepEqual(expected, baseline);
  for (const lane of await ix.reconcile())
    assert.equal(lane.match, true, JSON.stringify(lane));
});

test("provider 429 and outages mark the index stale without advancing, then recover", async () => {
  const chain = new ScriptedChain(fixture.blocks);
  const db = await freshDb("ratelimit");
  const ix = indexer(db, chain);
  await ix.step();
  const before = (await ix.checkpoint()).cursor;
  chain.faults.rateLimit = 2;
  await assert.rejects(
    ix.step(),
    (e) => e instanceof SourceError && e.kind === "rate-limit",
  );
  let cp = await ix.checkpoint();
  assert.equal(cp.stale, true);
  assert.equal(cp.staleReason, "provider rate limit");
  assert.equal(cp.cursor, before);
  await assert.rejects(ix.step(), (e) => e.kind === "rate-limit");
  chain.faults.unavailable = 1;
  await assert.rejects(ix.step(), (e) => e.kind === "unavailable");
  assert.equal((await ix.checkpoint()).cursor, before);
  await sync(ix);
  cp = await ix.checkpoint();
  assert.equal(cp.stale, false);
  assert.deepEqual(await digest(db), baseline);
});

test("a reconciliation mismatch marks the index stale", async () => {
  const chain = new ScriptedChain(fixture.blocks);
  const db = await freshDb("stale");
  const ix = indexer(db, chain);
  await sync(ix);
  // Corrupt the cache: an open offer the chain no longer has.
  await db
    .collection("offers")
    .updateOne({ ...scope, status: "spent" }, { $set: { status: "open" } });
  const report = await ix.reconcile();
  assert.ok(report.some((lane) => !lane.match));
  let cp = await ix.checkpoint();
  assert.equal(cp.stale, true);
  assert.match(cp.staleReason, /reconciliation/);
  // Following the chain does not hide the mismatch; only a rebuild does.
  await sync(ix);
  cp = await ix.checkpoint();
  assert.equal(cp.stale, true);
  assert.match(cp.staleReason, /reconciliation/);
});

test("delete and rebuild reproduce the same index, from the chain or from the log", async () => {
  const chain = new ScriptedChain(fixture.blocks);
  const db = await freshDb("rebuild");
  const ix = indexer(db, chain);
  await sync(ix);
  await ix.rebuildSnapshots();
  assert.deepEqual(await digest(db), baseline);
  const removed = await resetIndex(db, scope);
  assert.ok(removed.transitions > 0);
  assert.equal((await digest(db)).counts.transitions, 0);
  await sync(indexer(db, chain));
  assert.deepEqual(await digest(db), baseline);
});

test("schema validation rejects malformed documents", async () => {
  const db = await freshDb("schema");
  const now = new Date();
  await assert.rejects(
    db.collection("offers").insertOne({
      ...scope,
      schemaVersion: 1,
      createdAt: now,
      updatedAt: now,
      ref: "not-a-ref",
      lane: "native",
      lenderCredential: "00".repeat(28),
      termsHash: "00".repeat(32),
      terms: {},
      asset: "x",
      status: "open",
      createdSlot: "1",
    }),
    /Document failed validation/,
  );
  await assert.rejects(
    db.collection("offers").insertOne({
      ...scope,
      schemaVersion: 1,
      createdAt: now,
      updatedAt: now,
      $where: "1",
    }),
  );
});
