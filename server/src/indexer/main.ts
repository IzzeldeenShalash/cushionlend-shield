/**
 * Indexer runner. `node dist/indexer/main.js` follows the chain;
 * `--once` syncs to the tip and exits; `--reconcile` also compares the index
 * with live vault outputs; `--reset` deletes this deployment's derived index.
 */
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { readServerConfig } from "../config.js";
import { ensureSchema } from "../models/schema.js";
import { Indexer } from "./indexer.js";
import { loadDeployment } from "./lanes.js";
import { resetIndex } from "./reset.js";
import { retryReason } from "./retry.js";
import { koiosChainSource } from "./source.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const args = new Set(process.argv.slice(2));
/**
 * How long to wait at the tip before asking again (INDEXER_IDLE_MS, 5 s to
 * 10 min; 10 s by default). A block comes about every 20 s; on a provider
 * with a daily request allowance (public Koios: 5,000) a minute keeps the
 * index current within a block or three and leaves the allowance for
 * visitors.
 */
const idleMs = (() => {
  const raw = process.env.INDEXER_IDLE_MS?.trim();
  if (!raw) return 10_000;
  const ms = Number(raw);
  if (!/^\d{4,6}$/.test(raw) || ms < 5_000 || ms > 600_000)
    throw new Error("INDEXER_IDLE_MS must be 5000 to 600000 milliseconds.");
  return ms;
})();
const config = readServerConfig(process.env);
const uri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(uri))
  throw new Error("MONGODB_URI must be a loopback MongoDB URI.");
if (config.network !== "preprod")
  throw new Error(
    "The indexer runner reads Preprod; devnet uses its own fixtures.",
  );
const baseUrl =
  config.provider === "gateway"
    ? config.gatewayUrl.href
    : "https://preprod.koios.rest/api/v1/";
const source = koiosChainSource({
  baseUrl,
  token: config.provider === "koios" ? config.koiosToken : undefined,
});
const deployment = loadDeployment(root, config.deploymentManifest);
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
await client.connect();
const db = client.db(process.env.MONGODB_DB ?? "cushionlend_shield");
const scope = {
  network: "preprod" as const,
  deploymentId: deployment.deploymentId,
};
try {
  await ensureSchema(db);
  if (args.has("--reset")) {
    console.log(JSON.stringify({ reset: await resetIndex(db, scope) }));
    if (!args.has("--once")) process.exit(0);
  }
  // The deployment's own transactions set where indexing starts. A rate
  // limit or outage at start-up is waited out like one while running.
  let heights: (number | null)[] = [];
  for (let wait = 2_000; ; wait = Math.min(wait * 2, 120_000)) {
    try {
      heights = await Promise.all(
        deployment.originTxs.map((tx) => source.txHeight(tx)),
      );
      break;
    } catch (error) {
      const reason = retryReason(error);
      if (!reason || args.has("--once")) throw error;
      console.error(`${reason}; retrying in ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  if (heights.some((h) => h === null))
    throw new Error(
      "Deployment transactions are outside the provider's coverage.",
    );
  const coverageStart = Math.min(...(heights as number[])) - 1;
  const indexer = new Indexer(client, db, source, {
    ...scope,
    lanes: deployment.lanes,
    source: "koios-v1",
    coverageStart,
  });
  let backoff = 2_000;
  for (;;) {
    try {
      const step = await indexer.step();
      backoff = 2_000;
      if (step.processed)
        console.log(
          JSON.stringify({
            height: step.height,
            processed: step.processed,
            rolledBackTo: step.rolledBackTo,
          }),
        );
      if (step.atTip) {
        if (args.has("--once")) break;
        await new Promise((r) => setTimeout(r, idleMs));
      }
    } catch (error) {
      const reason = retryReason(error);
      if (!reason || args.has("--once")) throw error;
      console.error(`${reason}; retrying in ${backoff / 1000}s`);
      await new Promise((r) => setTimeout(r, backoff));
      backoff = Math.min(backoff * 2, 120_000);
    }
  }
  if (args.has("--reconcile"))
    console.log(JSON.stringify({ reconcile: await indexer.reconcile() }));
  console.log(JSON.stringify({ checkpoint: await indexer.checkpoint() }));
} finally {
  await client.close();
}
