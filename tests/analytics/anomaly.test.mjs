// The X-Ray's learned anomaly check over HTTP: input validation, the
// insufficient-data answer on the small confirmed Preprod fixture, a scored
// answer once the index holds enough transactions, and the standard
// envelope. Each case uses its own throwaway database.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import * as S from "../../server/dist/api/schemas.js";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import { Indexer } from "../../server/dist/indexer/indexer.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { ensureSchema } from "../../server/dist/models/schema.js";
import { MIN_TRAINING } from "../../server/dist/services/analytics/anomaly.js";
import { ReadService } from "../../server/dist/services/read.js";
import { ScriptedChain } from "../indexer/scripted-chain.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fixture = JSON.parse(
  readFileSync(
    new URL("../indexer/fixtures/preprod-chain.json", import.meta.url),
    "utf8",
  ),
);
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

async function indexed(tag) {
  const name = `shield_anomaly_${tag}_${process.pid}`;
  databases.push(name);
  const db = client.db(name);
  await db.dropDatabase();
  await ensureSchema(db);
  const chain = new ScriptedChain(fixture.blocks);
  const ix = new Indexer(client, db, chain, {
    ...scope,
    lanes: deployment.lanes,
    source: "scripted",
    coverageStart: chain.start,
    batch: 40,
  });
  for (let i = 0; i < 500 && !(await ix.step()).atTip; i++);
  return db;
}

/** A throwaway copy of the indexed fixture, so each case starts the same. */
let base;
before(async () => {
  if (client) base = await indexed("base");
});
async function copy(tag) {
  const name = `shield_anomaly_${tag}_${process.pid}`;
  databases.push(name);
  const db = client.db(name);
  await db.dropDatabase();
  await ensureSchema(db);
  for (const { name: collection } of await base.listCollections().toArray()) {
    const docs = await base.collection(collection).find().toArray();
    // Read back, 64-bit integers become numbers: the copy skips validation.
    if (docs.length)
      await db
        .collection(collection)
        .insertMany(docs, { bypassDocumentValidation: true });
  }
  return db;
}

async function withApp(read, fn) {
  const server = createServer(
    createApp(config, { root, provider: null, read, builder: null }),
  );
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise((done) => server.close(done));
  }
}
const get = async (url) => {
  const response = await fetch(url);
  return { status: response.status, body: await response.json() };
};
const sha = (text) => createHash("sha256").update(text).digest("hex");

/** The envelope and published schema of one successful answer. */
function valid(r) {
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, true);
  assert.equal(r.body.meta.network, "preprod");
  assert.equal(typeof r.body.meta.stale, "boolean");
  assert.match(r.body.meta.requestId, /^[A-Za-z0-9-]{8,64}$/);
  const parsed = S.AnomalyView.safeParse(r.body.data);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues?.[0]));
  return r.body.data;
}

/**
 * Copies of every indexed transition under new transaction hashes, agreement
 * IDs and later slots: more history of the same shape, so the index holds
 * enough transactions to train on.
 */
async function replicate(db, copies) {
  const docs = await db.collection("transitions").find(scope).toArray();
  const top = Math.max(...docs.map((d) => d.blockHeight));
  const out = [];
  for (let k = 1; k <= copies; k++)
    for (const { _id, ...d } of docs) {
      const txHash = sha(`copy${k}:${d.txHash}`);
      out.push({
        ...d,
        txHash,
        eventId: `${txHash}:${sha(`copy${k}:${d.eventId}`)}`,
        loanId: d.loanId ? sha(`copy${k}:${d.loanId}`) : null,
        blockHash: sha(`copy${k}:${d.blockHash}`),
        blockHeight: d.blockHeight + k * (top + 1),
        slot: String(BigInt(d.slot) + BigInt(k) * 10_000_000n),
      });
    }
  await db.collection("transitions").insertMany(out);
}

test("input is validated before anything is read", async () => {
  const db = base;
  await withApp(new ReadService(db, scope), async (url) => {
    for (const path of [
      "/api/v1/analytics/anomaly/xyz",
      `/api/v1/analytics/anomaly/${"AB".repeat(32)}`,
      `/api/v1/analytics/anomaly/${"ab".repeat(31)}`,
      `/api/v1/analytics/anomaly/${"ab".repeat(32)}?limit=1`,
    ]) {
      const r = await get(url + path);
      assert.equal(r.status, 400, path);
      assert.equal(r.body.ok, false);
      assert.equal(r.body.error.code, "INVALID_INPUT");
      assert.equal(r.body.data, undefined);
    }
  });
  // Without the index there is nothing to train on.
  await withApp(null, async (url) => {
    const r = await get(`${url}/api/v1/analytics/anomaly/${"ab".repeat(32)}`);
    assert.equal(r.status, 503);
    assert.equal(r.body.error.code, "STALE_INDEX");
    assert.equal(r.body.error.retryable, true);
  });
});

test("below the minimum training size the answer says there is not enough data", async () => {
  // The fixture's first twenty protocol transactions: a young index.
  const db = await copy("small");
  const all = await db
    .collection("transitions")
    .find(scope)
    .sort({ blockHeight: 1, seq: 1 })
    .toArray();
  const hashes = new Set();
  for (const t of all) if (hashes.size < 20) hashes.add(t.txHash);
  await db
    .collection("transitions")
    .deleteMany({ ...scope, txHash: { $nin: [...hashes] } });
  assert.ok(hashes.size === 20 && 20 < MIN_TRAINING);
  await withApp(new ReadService(db, scope), async (url) => {
    const [hash] = hashes;
    const d = valid(await get(`${url}/api/v1/analytics/anomaly/${hash}`));
    assert.equal(d.status, "insufficient-data");
    assert.equal(d.minimumTrainingSize, MIN_TRAINING);
    assert.equal(MIN_TRAINING, 50);
    assert.equal(d.trainingSize, hashes.size);
    assert.equal(d.score, null);
    assert.equal(d.percentile, null);
    assert.equal(d.verdict, null);
    assert.deepEqual(d.contributions, []);
    assert.match(d.note, /Experimental and informational/);
    assert.match(d.note, /Preprod has limited history/);
    assert.equal(d.coverage.complete, true);
  });
});

test("with enough history a transaction is scored against the training set", async () => {
  const db = await copy("scored");
  await replicate(db, 2);
  const docs = await db.collection("transitions").find(scope).toArray();
  const hashes = [...new Set(docs.map((t) => t.txHash))];
  assert.ok(hashes.length >= MIN_TRAINING, `${hashes.length}`);
  // One planted outlier: a default paying out far more than anything else.
  const { _id, ...close } = docs.find((d) => d.action === "agreement-closed");
  const outlier = sha("outlier");
  await db.collection("transitions").insertOne({
    ...close,
    txHash: outlier,
    eventId: `${outlier}:agreement-closed`,
    loanId: sha("outlier-loan"),
    blockHeight: close.blockHeight + 1_000_000,
    slot: String(BigInt(close.slot) + 90_000_000n),
    flows: { closeAction: "DefaultTag", "tokens:Lender": "900000000000" },
  });
  let first;
  await withApp(new ReadService(db, scope), async (url) => {
    const scored = [];
    for (const hash of hashes.slice(0, 12)) {
      const d = valid(await get(`${url}/api/v1/analytics/anomaly/${hash}`));
      assert.equal(d.status, "scored");
      assert.equal(d.trainingSize, hashes.length + 1);
      assert.ok(d.score > 0 && d.score <= 1);
      assert.ok(Number.isInteger(d.percentile));
      assert.ok(["typical", "unusual"].includes(d.verdict));
      assert.ok(d.contributions.length <= 3);
      for (const c of d.contributions) {
        assert.ok(c.weight > 1);
        assert.match(c.detail, /^[A-Z0-9].*\.$/);
        assert.doesNotMatch(c.detail, /NaN|undefined|Infinity/);
      }
      assert.equal(d.model.method, "isolation-forest");
      assert.equal(d.model.trees, 100);
      scored.push(d);
    }
    const odd = valid(await get(`${url}/api/v1/analytics/anomaly/${outlier}`));
    assert.equal(odd.status, "scored");
    assert.equal(odd.verdict, "unusual");
    assert.ok(odd.percentile >= 95, `${odd.percentile}`);
    assert.ok(odd.contributions.length > 0);
    for (const d of scored) assert.ok(odd.score > d.score);
    // A transaction the index does not hold has nothing to score.
    const none = valid(
      await get(`${url}/api/v1/analytics/anomaly/${"0".repeat(64)}`),
    );
    assert.equal(none.status, "not-indexed");
    assert.equal(none.score, null);
    // The model is cached: a second answer is the same.
    const again = valid(
      await get(`${url}/api/v1/analytics/anomaly/${outlier}`),
    );
    assert.equal(again.score, odd.score);
    assert.equal(again.trainedAt, odd.trainedAt);
    first = odd;
  });
  // Training is deterministic: a fresh server trains the same model.
  await withApp(new ReadService(db, scope), async (url) => {
    const d = valid(await get(`${url}/api/v1/analytics/anomaly/${outlier}`));
    assert.equal(d.score, first.score);
    assert.equal(d.percentile, first.percentile);
    assert.deepEqual(d.contributions, first.contributions);
  });
});
