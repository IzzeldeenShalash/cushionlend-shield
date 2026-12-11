// Live indexer evidence on Preprod: digest the index, delete it, rebuild it
// from the chain, compare digests, reconcile with live vault outputs and
// record the schema. Usage (from server/):
//   PREPROD_GATEWAY_URL=... node ../tests/indexer/live-rebuild.mjs <out.json>
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { Indexer } from "../../server/dist/indexer/indexer.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { resetIndex } from "../../server/dist/indexer/reset.js";
import { koiosChainSource } from "../../server/dist/indexer/source.js";
import {
  describeSchema,
  ensureSchema,
} from "../../server/dist/models/schema.js";

const out = process.argv[2];
const root = fileURLToPath(new URL("../../", import.meta.url));
const deployment = loadDeployment(root, "deployments/preprod.json");
const source = koiosChainSource({ baseUrl: process.env.PREPROD_GATEWAY_URL });
const client = new MongoClient(
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0",
);
await client.connect();
const db = client.db(process.env.MONGODB_DB ?? "cushionlend_shield_preprod");
const scope = { network: "preprod", deploymentId: deployment.deploymentId };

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
/** Digest of the derived index up to a fixed height, so a moving tip cannot differ. */
async function digest(maxHeight) {
  const events = await db
    .collection("transitions")
    .find(
      { ...scope, blockHeight: { $lte: maxHeight } },
      { projection: { _id: 0, createdAt: 0, updatedAt: 0 } },
    )
    .sort({ eventId: 1 })
    .toArray();
  return {
    transitions: events.length,
    digest: createHash("sha256")
      .update(JSON.stringify(canonical(events)))
      .digest("hex"),
  };
}
async function syncTo(ix) {
  for (;;) {
    const step = await ix.step();
    if (step.atTip) return step.height;
  }
}

try {
  await ensureSchema(db);
  const heights = await Promise.all(
    deployment.originTxs.map((tx) => source.txHeight(tx)),
  );
  const coverageStart = Math.min(...heights) - 1;
  const make = () =>
    new Indexer(client, db, source, {
      ...scope,
      lanes: deployment.lanes,
      source: "koios-v1",
      coverageStart,
    });
  const first = await syncTo(make());
  const before = await digest(first);
  const snapshotCounts = async () =>
    Object.fromEntries(
      await Promise.all(
        ["offers", "protectionOffers", "agreements"].map(async (n) => [
          n,
          await db.collection(n).countDocuments(scope),
        ]),
      ),
    );
  const countsBefore = await snapshotCounts();
  const started = Date.now();
  const removed = await resetIndex(db, scope);
  const ix = make();
  const second = await syncTo(ix);
  const after = await digest(first);
  const reconcile = await ix.reconcile();
  const checkpoint = await ix.checkpoint();
  const report = {
    generatedAt: new Date().toISOString(),
    network: "preprod",
    deploymentId: deployment.deploymentId,
    source: "self-hosted Preprod relay through the Koios v1 subset gateway",
    coverage: {
      startHeight: coverageStart + 1,
      firstSyncHeight: first,
      rebuildHeight: second,
    },
    beforeReset: { ...before, snapshots: countsBefore },
    removed,
    afterRebuild: {
      ...after,
      snapshots: await snapshotCounts(),
      rebuildMs: Date.now() - started,
    },
    identicalUpToFirstHeight: before.digest === after.digest,
    reconcile,
    checkpoint: {
      cursor: checkpoint.cursor,
      blockHash: checkpoint.blockHash,
      stale: checkpoint.stale,
    },
    schema: await describeSchema(db),
  };
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    JSON.stringify({
      identical: report.identicalUpToFirstHeight,
      before,
      after,
      reconcile: reconcile.map((r) => ({
        lane: r.lane,
        live: r.live,
        indexed: r.indexed,
        match: r.match,
      })),
    }),
  );
  if (!report.identicalUpToFirstHeight || reconcile.some((r) => !r.match))
    process.exitCode = 1;
} finally {
  await client.close();
}
