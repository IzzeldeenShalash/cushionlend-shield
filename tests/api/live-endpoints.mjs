// Live read API check: every read endpoint against Preprod (self-hosted relay
// gateway) and the real MongoDB index, each answer validated against its
// published schema, plus abuse probes. Writes evidence/stages/26/live-endpoints.json.
// Usage (from the repository root, server built, gateway and MongoDB up):
//   node tests/api/live-endpoints.mjs <mongodb-db>
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { MongoClient } = createRequire(
  new URL("../../server/package.json", import.meta.url),
)("mongodb");

const root = fileURLToPath(new URL("../../", import.meta.url));
const dist = new URL("../../server/dist/", import.meta.url);
const { createApp, loadPublicDeployment } = await import(
  new URL("app.js", dist)
);
const { readServerConfig } = await import(new URL("config.js", dist));
const { ReadService } = await import(new URL("services/read.js", dist));
const S = await import(new URL("api/schemas.js", dist));

const dbName = process.argv[2] ?? "cushionlend_shield_preprod";
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "gateway",
  PREPROD_GATEWAY_URL:
    process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  PORT: "4020",
  LOG_LEVEL: "silent",
});
const deployment = loadPublicDeployment(config, root);
const client = new MongoClient("mongodb://127.0.0.1:27017/?replicaSet=rs0", {
  serverSelectionTimeoutMS: 3000,
});
const read = new ReadService(client.db(dbName), {
  network: "preprod",
  deploymentId: deployment.deploymentId,
});
const app = createApp(config, { root, deployment, read });
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;

const results = [];
async function call(name, path, schema, init) {
  const started = Date.now();
  const response = await fetch(base + path, init);
  const body = await response.json();
  const parsed = schema && body.ok ? schema.safeParse(body.data) : null;
  const raw = body.openapi === "3.1.0";
  const row = {
    name,
    path: path.length > 120 ? `${path.slice(0, 117)}...` : path,
    status: response.status,
    ok: body.ok === true || raw,
    schemaValid: parsed ? parsed.success : null,
    stale: body.meta?.stale ?? null,
    error: body.error?.code ?? null,
    ms: Date.now() - started,
  };
  results.push(row);
  return body;
}

const network = await call("network", "/api/v1/network", S.NetworkView);
const page1 = await call(
  "offers page 1",
  "/api/v1/offers?limit=3",
  S.OffersPage,
);
if (page1.data?.nextCursor)
  await call(
    "offers page 2 (cursor)",
    `/api/v1/offers?limit=3&cursor=${page1.data.nextCursor}`,
    S.OffersPage,
  );
await call(
  "offers filtered",
  "/api/v1/offers?lane=native&maxPrincipal=100000000",
  S.OffersPage,
);
// Unexpired offers may be absent on Preprod; the detail check then uses the
// newest indexed offer, which the live check reports as spent or unspent.
const offer =
  page1.data?.items?.[0] ??
  (await client
    .db(dbName)
    .collection("offers")
    .find({ deploymentId: deployment.deploymentId }, { projection: { ref: 1 } })
    .sort({ position: -1 })
    .limit(1)
    .next());
if (offer) {
  await call(
    "offer detail with live check",
    `/api/v1/offers/${encodeURIComponent(offer.ref)}`,
    S.OfferDetail,
  );
  await call(
    "protection for offer",
    `/api/v1/protection-offers?offerRef=${encodeURIComponent(offer.ref)}`,
    S.ProtectionPage,
  );
}
const loans = await call("loans", "/api/v1/loans?limit=3", S.LoansPage);
const loan = loans.data?.items?.[0];
if (loan)
  await call("loan detail", `/api/v1/loans/${loan.loanId}`, S.LoanDetail);
const wallet =
  "addr_test1vqmrp70xsp7rt8x8cwexkz28ehdh7nxc84ualtmd8g0n7zqjyu57r";
await call(
  "wallet positions",
  `/api/v1/wallet/${wallet}/positions`,
  S.PositionsView,
);
await call("utxos", `/api/v1/utxos/${wallet}`, S.UtxosView);
await call(
  "tx status",
  "/api/v1/tx/e0a1ac8486f7f1420f098a77f1f02820bd5e2170bd598b9f2f007410b494031a",
  S.TxStatusView,
);
await call(
  "protocol parameters",
  "/api/v1/protocol-parameters",
  S.ProtocolParametersView,
);
await call("simulate", "/api/v1/simulate", S.SimulateView, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    debt: "1050",
    collateralLovelace: "100000000",
    assetDecimals: 6,
    adaPrice: "0.5",
    tokenPrice: "1",
    haircut: "0.2",
    defaultProbability: "0.05",
    protectors: [{ remainingReserve: "500", premium: "20", costs: "0" }],
  }),
});
await call(
  "events since",
  `/api/v1/events/since?lastEventId=${network.data.freshness.indexedHeight}-${"0".repeat(64)}`,
  null,
);
await call("openapi", "/api/v1/openapi.json", null);

// SSE: the stream opens with a status point naming the indexed block.
const controller = new AbortController();
const sse = await fetch(`${base}/api/v1/events`, { signal: controller.signal });
const reader = sse.body.getReader();
let text = "";
const until = Date.now() + 10_000;
while (!text.includes("event: status") && Date.now() < until) {
  const { value, done } = await reader.read();
  if (done) break;
  text += new TextDecoder().decode(value);
}
controller.abort();
const statusId = /id: (\d+-[0-9a-f]{64})/.exec(text)?.[1] ?? null;
results.push({
  name: "events stream status",
  path: "/api/v1/events",
  status: sse.status,
  ok: Boolean(statusId),
  statusId,
});

// Abuse probes on the live server.
await call("NoSQL operator key", "/api/v1/offers?lane[$ne]=x", null);
await call("unknown key", "/api/v1/offers?where=1", null);
await call(
  "script payload",
  `/api/v1/offers/${encodeURIComponent("<script>alert(1)</script>")}`,
  null,
);
await call(
  "open proxy attempt",
  "/api/v1/utxos/https%3A%2F%2Fexample.invalid",
  null,
);

server.close();
await client.close();
const expectations = results.every((r) =>
  [
    "NoSQL operator key",
    "unknown key",
    "script payload",
    "open proxy attempt",
  ].includes(r.name)
    ? r.status === 400 && r.ok === false
    : r.ok === true && r.schemaValid !== false,
);
const record = {
  generatedAt: new Date().toISOString(),
  network: network.data.network,
  deploymentId: network.data.deploymentId,
  freshness: network.data.freshness,
  results,
  allExpected: expectations,
};
writeFileSync(
  new URL("../../evidence/stages/26/live-endpoints.json", import.meta.url),
  `${JSON.stringify(record, null, 2)}\n`,
);
console.log(
  JSON.stringify({ allExpected: expectations, endpoints: results.length }),
);
process.exit(expectations ? 0 : 1);
