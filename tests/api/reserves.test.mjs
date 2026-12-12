// Proof of reserves over a real index: the confirmed Preprod blocks of the
// indexer fixture, indexed into the local MongoDB replica set. Every listed
// output and every total is checked against an independent replay of the
// transitions log (outputs created and not yet spent), so no figure can be
// invented. Without a replica set the tests are skipped, unless
// REQUIRE_MONGODB=1 makes that a failure.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { ReservesView } from "../../server/dist/api/reserves.js";
import { NetworkView } from "../../server/dist/api/schemas.js";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import { Indexer } from "../../server/dist/indexer/indexer.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { ensureSchema } from "../../server/dist/models/schema.js";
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

let db;
let server;
let url;

before(async () => {
  if (!client) return;
  db = client.db(`shield_reserves_${process.pid}`);
  await db.dropDatabase();
  await ensureSchema(db);
  const chain = new ScriptedChain(fixture.blocks);
  const indexer = new Indexer(client, db, chain, {
    ...scope,
    lanes: deployment.lanes,
    source: "scripted",
    coverageStart: chain.start,
    batch: 40,
  });
  for (let i = 0; i < 500 && !(await indexer.step()).atTip; i++);
  const read = new ReadService(db, scope);
  server = createServer(
    createApp(config, { root, provider: null, read, builder: null }),
  );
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

const get = async (path) => {
  const response = await fetch(url + path);
  return { status: response.status, body: await response.json() };
};

/** The open outputs by an independent replay of the transitions log. */
async function replay() {
  const log = await db
    .collection("transitions")
    .find(scope)
    .sort({ blockHeight: 1, txIndex: 1, seq: 1 })
    .toArray();
  const open = new Map();
  for (const t of log) {
    if (t.inputRef) open.delete(t.inputRef);
    if (t.outputRef) open.set(t.outputRef, t);
  }
  return open;
}

/** Every page of the list, following the cursors. */
async function allPages(query = "") {
  const items = [];
  let cursor = null;
  let pages = 0;
  do {
    const r = await get(
      `/api/v1/reserves?limit=7${query}${cursor ? `&cursor=${cursor}` : ""}`,
    );
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const parsed = ReservesView.safeParse(r.body.data);
    assert.ok(parsed.success, JSON.stringify(parsed.error?.issues?.[0]));
    items.push(...r.body.data.items);
    cursor = r.body.data.nextCursor;
    pages++;
  } while (cursor && pages < 100);
  return items;
}

test("every listed output is open in the replayed log, with its exact value", async () => {
  const open = await replay();
  assert.ok(open.size > 0, "the fixture leaves outputs at the scripts");
  const items = await allPages();
  assert.equal(items.length, open.size);
  assert.equal(new Set(items.map((i) => i.ref)).size, items.length);
  const kindOf = {
    LendingOffer: "offer",
    ProtectionOffer: "protection",
    Agreement: "agreement",
  };
  for (const item of items) {
    const t = open.get(item.ref);
    assert.ok(t, `${item.ref} is not open`);
    assert.equal(item.kind, kindOf[t.kind]);
    assert.deepEqual(item.value, t.value);
    assert.equal(item.slot, t.slot);
    assert.equal(item.blockHeight, t.blockHeight);
    assert.equal(
      item.address,
      deployment.lanes.find((l) => l.name === t.lane).custodyAddress,
    );
    if (item.kind === "agreement") assert.equal(item.loanId, t.loanId);
  }
  // Newest first.
  const slots = items.map((i) => BigInt(i.slot));
  for (let i = 1; i < slots.length; i++) assert.ok(slots[i - 1] >= slots[i]);
});

test("totals are the exact sums of the open outputs' values", async () => {
  const open = await replay();
  const { body } = await get("/api/v1/reserves");
  const t = body.data.totals;
  assert.equal(t.outputs, open.size);
  assert.equal(t.unvalued, 0);
  const auth = new Set(deployment.lanes.map((l) => l.identity.scriptHash));
  const sums = new Map();
  for (const o of open.values())
    for (const [unit, q] of Object.entries(o.value)) {
      const key = auth.has(unit.slice(0, 56)) ? unit.slice(0, 56) : unit;
      sums.set(key, (sums.get(key) ?? 0n) + BigInt(q));
    }
  assert.deepEqual(
    Object.fromEntries(t.byAsset.map((a) => [a.unit, a.quantity])),
    Object.fromEntries([...sums].map(([k, v]) => [k, v.toString()])),
  );
  // Per kind adds up to the whole, unit by unit.
  const byKind = new Map();
  for (const k of t.byKind)
    for (const a of k.assets)
      byKind.set(a.unit, (byKind.get(a.unit) ?? 0n) + BigInt(a.quantity));
  for (const a of t.byAsset)
    assert.equal(byKind.get(a.unit), BigInt(a.quantity));
  assert.equal(
    t.byKind.reduce((n, k) => n + k.outputs, 0),
    open.size,
  );
  // Collateral as the active agreements' datums record it.
  const active = await db
    .collection("agreements")
    .find({ ...scope, status: "active" })
    .toArray();
  assert.equal(
    t.collateralLovelace,
    active
      .reduce(
        (n, a) => n + BigInt(a.datumSnapshot.remaining_collateral_ada),
        0n,
      )
      .toString(),
  );
  // The as-of block is the index checkpoint's, and the scripts the manifest's.
  const checkpoint = await db.collection("indexerCheckpoints").findOne(scope);
  assert.equal(body.data.asOf.indexedHeight, checkpoint.cursor);
  assert.equal(body.data.asOf.slot, checkpoint.slot ?? null);
  assert.deepEqual(
    body.data.scripts.map((s) => [s.lane, s.vaultAddress, s.loanAuthPolicy]),
    deployment.lanes.map((l) => [
      l.name,
      l.custodyAddress,
      l.identity.scriptHash,
    ]),
  );
});

test("the kind filter narrows the list but never the totals", async () => {
  const all = (await get("/api/v1/reserves")).body.data;
  for (const kind of ["offer", "protection", "agreement"]) {
    const items = await allPages(`&kind=${kind}`);
    assert.ok(items.every((i) => i.kind === kind));
    assert.equal(
      items.length,
      all.totals.byKind.find((k) => k.kind === kind).outputs,
    );
    const page = (await get(`/api/v1/reserves?kind=${kind}`)).body.data;
    assert.deepEqual(page.totals, all.totals);
  }
  const bad = await get("/api/v1/reserves?cursor=not-a-cursor");
  assert.equal(bad.status, 400);
});

test("the network route names the indexed block and its newest transition", async () => {
  const { body } = await get("/api/v1/network");
  const parsed = NetworkView.safeParse(body.data);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues?.[0]));
  const checkpoint = await db.collection("indexerCheckpoints").findOne(scope);
  const index = body.data.index;
  assert.equal(index.height, checkpoint.cursor);
  assert.equal(index.height, body.data.freshness.indexedHeight);
  assert.equal(index.blockHash, checkpoint.blockHash ?? null);
  const newest = await db
    .collection("transitions")
    .find(scope)
    .sort({ blockHeight: -1, seq: -1 })
    .limit(1)
    .next();
  assert.equal(index.lastTransition.txHash, newest.txHash);
  assert.equal(index.lastTransition.blockHeight, newest.blockHeight);
});
