// Read API tests (T46/T47). They build a real index from confirmed
// Preprod blocks (tests/indexer fixture) in the local MongoDB replica set and
// exercise the HTTP API over it. Without a replica set the index-backed tests
// are skipped, unless REQUIRE_MONGODB=1 makes that a failure.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";
import { bech32 } from "@scure/base";
import { MongoClient } from "mongodb";
import * as S from "../../server/dist/api/schemas.js";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import { Indexer } from "../../server/dist/indexer/indexer.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { ApiError } from "../../server/dist/middleware/envelope.js";
import { ensureSchema } from "../../server/dist/models/schema.js";
import { koiosSubsetProvider } from "../../server/dist/provider/preprod.js";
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
const openapiFile = JSON.parse(
  readFileSync(new URL("../../docs/api/openapi.json", import.meta.url), "utf8"),
);
const uri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const HASH = "ab".repeat(32);
const ADDRESS =
  "addr_test1qqthhy8auvm9pekrejnxgmfsvtrcc3emdmcnx7zplgvw0czwvhpyt45ftvmydj7qq338gmvf0763wg2xhzn2dsj8pevss60k7t";

/** Enterprise test address for a payment key hash. */
const addressFor = (keyHash) =>
  bech32.encode(
    "addr_test",
    bech32.toWords(Uint8Array.from([0x60, ...Buffer.from(keyHash, "hex")])),
    200,
  );

/** A chain provider double with switchable faults; it records every call. */
function fakeProvider() {
  const p = {
    calls: [],
    fault: null,
    record(name) {
      p.calls.push(name);
      if (p.fault === "outage")
        throw new ApiError(
          503,
          "PROVIDER_UNAVAILABLE",
          "The chain provider is unavailable.",
          true,
        );
      if (p.fault === "rate")
        throw new ApiError(
          429,
          "PROVIDER_RATE_LIMIT",
          "The chain provider rate limit was reached.",
          true,
        );
    },
    async tip() {
      p.record("tip");
      return { height: 5_508_300, slot: 141_124_000, hash: HASH };
    },
    async addressUtxos(address) {
      p.record("addressUtxos");
      return [
        {
          txHash: HASH,
          outputIndex: 1,
          address,
          lovelace: "5000000",
          assets: [],
        },
      ];
    },
    async transaction(hash) {
      p.record("transaction");
      return {
        txHash: hash,
        blockHash: HASH,
        blockHeight: 5_508_290,
        slot: 141_123_900,
        cbor: "84a0a0f5f6",
      };
    },
    async feeParameters() {
      p.record("feeParameters");
      return {
        minFeeA: "44",
        minFeeB: "155381",
        maxTxSize: 16384,
        coinsPerUtxoByte: "4310",
      };
    },
    async outputExists() {
      p.record("outputExists");
      return false;
    },
    async evaluate() {
      p.record("evaluate");
      return [
        { purpose: "spend", index: 0, memory: "225595", steps: "91510337" },
      ];
    },
  };
  return p;
}

async function listen(handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

async function withApp(options, fn) {
  const { server, url } = await listen(
    createApp(config, { root, provider: fakeProvider(), ...options }),
  );
  try {
    return await fn(url);
  } finally {
    server.closeAllConnections?.();
    await new Promise((done) => server.close(done));
  }
}

const get = async (url, init) => {
  const response = await fetch(url, init);
  const text = await response.text();
  return { response, text, body: text ? JSON.parse(text) : null };
};

/** Reads SSE frames until `until(frames)` holds or the timeout passes. */
async function readStream(url, headers, until, timeoutMs = 10_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const frames = [];
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/event-stream/);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (!until(frames)) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut = buffer.indexOf("\n\n");
      while (cut >= 0) {
        const raw = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const frame = { comment: raw.startsWith(":") };
        for (const line of raw.split("\n")) {
          const at = line.indexOf(": ");
          if (at > 0) frame[line.slice(0, at)] = line.slice(at + 2);
        }
        if (frame.data) frame.data = JSON.parse(frame.data);
        frames.push(frame);
        cut = buffer.indexOf("\n\n");
      }
    }
    return frames;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

// ── Index-backed setup ──────────────────────────────────────────────────────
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
const dbName = `shield_api_${process.pid}`;
let db;
let read;
let chain;
let indexer;
// Fixture time: just after the first block, when its offers were unexpired.
let clockMs = 0;

before(async () => {
  if (!client) return;
  db = client.db(dbName);
  await db.dropDatabase();
  await ensureSchema(db);
  chain = new ScriptedChain(fixture.blocks);
  indexer = new Indexer(client, db, chain, {
    ...scope,
    lanes: deployment.lanes,
    source: "scripted",
    coverageStart: chain.start,
    batch: 40,
  });
  for (let i = 0; i < 500 && !(await indexer.step()).atTip; i++);
  const first = await db
    .collection("offers")
    .find(scope)
    .sort({ position: 1 })
    .limit(1)
    .next();
  clockMs = Number(first.createdSlot) * 1000 + 1_655_683_200_000; // Preprod slot 0 = Unix time 1655683200 s
  read = new ReadService(db, scope, () => clockMs);
});
after(async () => {
  if (!client) return;
  await db.dropDatabase();
  await client.close();
});

// ── Contract ────────────────────────────────────────────────────────────────
nodeTest(
  "the served OpenAPI document is generated, committed and keyless",
  async () => {
    await withApp({}, async (url) => {
      const { response, body, text } = await get(`${url}/api/v1/openapi.json`);
      assert.equal(response.status, 200);
      assert.deepEqual(
        body,
        openapiFile,
        "docs/api/openapi.json is stale: run npm run openapi -w server",
      );
      assert.equal(body.openapi, "3.1.0");
      for (const banned of [
        "koios.rest",
        "127.0.0.1",
        "Bearer",
        "KOIOS_API_TOKEN",
        "MONGODB_URI",
      ])
        assert.ok(!text.includes(banned), banned);
      for (const path of [
        "/api/v1/network",
        "/api/v1/offers",
        "/api/v1/offers/{ref}",
        "/api/v1/protection-offers",
        "/api/v1/loans",
        "/api/v1/loans/{id}",
        "/api/v1/wallet/{address}/positions",
        "/api/v1/utxos/{address}",
        "/api/v1/tx/{hash}",
        "/api/v1/protocol-parameters",
        "/api/v1/evaluate",
        "/api/v1/simulate",
        "/api/v1/events",
        "/api/v1/openapi.json",
      ])
        assert.ok(body.paths[path], `undocumented ${path}`);
    });
  },
);

test("every endpoint answers with its published schema and freshness", async () => {
  await withApp({ read }, async (url) => {
    const ok = async (path, schema, init) => {
      const { response, body } = await get(`${url}${path}`, init);
      assert.equal(response.status, 200, `${path}: ${JSON.stringify(body)}`);
      assert.equal(body.ok, true);
      assert.equal(body.meta.network, "preprod");
      assert.match(body.meta.requestId, /^[A-Za-z0-9-]{8,64}$/);
      const parsed = schema.safeParse(body.data);
      assert.ok(
        parsed.success,
        `${path}: ${JSON.stringify(parsed.error?.issues?.[0])}`,
      );
      return body;
    };
    const network = await ok("/api/v1/network", S.NetworkView);
    assert.equal(network.data.deploymentId, deployment.deploymentId);
    assert.equal(network.data.freshness.stale, false);
    // Readiness includes a reachable, current index.
    const ready = await get(`${url}/health/ready`);
    assert.equal(ready.response.status, 200);
    assert.equal(ready.body.data.status, "ready");
    assert.equal(
      ready.body.data.index.indexedHeight,
      network.data.freshness.indexedHeight,
    );

    const offers = await ok("/api/v1/offers?limit=100", S.OffersPage);
    assert.ok(offers.data.items.length > 0, "fixture time has open offers");
    for (const o of offers.data.items) {
      assert.equal(o.status, "open");
      assert.ok(BigInt(o.expiryMs) > BigInt(clockMs));
    }
    const offer = offers.data.items[0];
    const detail = await ok(
      `/api/v1/offers/${encodeURIComponent(offer.ref)}`,
      S.OfferDetail,
    );
    // Indexed open, but the provider reports it spent: the live check wins.
    assert.equal(detail.data.live, false);
    await ok(
      `/api/v1/protection-offers?offerRef=${encodeURIComponent(offer.ref)}`,
      S.ProtectionPage,
    );

    const loans = await ok("/api/v1/loans?limit=100", S.LoansPage);
    assert.ok(loans.data.items.length > 0);
    const loan = loans.data.items[0];
    const loanDetail = await ok(`/api/v1/loans/${loan.loanId}`, S.LoanDetail);
    assert.ok(loanDetail.data.transitions.length > 0);
    const lender = addressFor(loan.lender);
    const roles = await ok(
      `/api/v1/loans?role=lender&address=${lender}`,
      S.LoansPage,
    );
    assert.ok(roles.data.items.every((l) => l.lender === loan.lender));
    await ok(`/api/v1/wallet/${lender}/positions`, S.PositionsView);

    // A protector with an open commitment sees it, with its locked ADA.
    let commitment;
    for (const o of offers.data.items) {
      const page = await ok(
        `/api/v1/protection-offers?offerRef=${encodeURIComponent(o.ref)}`,
        S.ProtectionPage,
      );
      commitment = page.data.items.find((p) => p.status === "open");
      if (commitment) break;
    }
    assert.ok(commitment, "fixture time has an open commitment");
    const own = await ok(
      `/api/v1/wallet/${addressFor(commitment.protector)}/positions`,
      S.PositionsView,
    );
    const seen = own.data.openProtection.find((p) => p.ref === commitment.ref);
    assert.ok(seen, "the protector's positions list the commitment");
    assert.equal(seen.depositLovelace, commitment.depositLovelace);
    assert.ok(BigInt(seen.depositLovelace) > 0n);

    await ok(`/api/v1/utxos/${ADDRESS}`, S.UtxosView);
    // The confirmed body is served for the Transaction X-Ray to decode.
    const tx = await ok(`/api/v1/tx/${HASH}`, S.TxStatusView);
    assert.equal(tx.data.cbor, "84a0a0f5f6");
    await ok("/api/v1/protocol-parameters", S.ProtocolParametersView);
    await ok("/api/v1/evaluate", S.EvaluateView, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cbor: "84a400" }),
    });
    await ok("/api/v1/simulate", S.SimulateView, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        debt: "100000000",
        collateralLovelace: "300000000",
        assetDecimals: 6,
        adaPrice: "0.45",
        tokenPrice: "1",
        haircut: "0.2",
        defaultProbability: "0.05",
        protectors: [
          { remainingReserve: "50000000", premium: "1000000", costs: "0" },
        ],
      }),
    });
  });
});

test("expired open offers leave the market but stay in their owner's positions", async () => {
  // Long after every fixture expiry: nobody can accept, owners can still cancel.
  const later = new ReadService(
    db,
    scope,
    () => clockMs + 10 * 365 * 86_400_000,
  );
  const market = await later.offers({ limit: 100 });
  assert.equal(
    market.items.length,
    0,
    "the public listing drops expired offers",
  );
  const open = await db
    .collection("offers")
    .find({ ...scope, status: "open" })
    .toArray();
  assert.ok(open.length > 0, "fixture has indexed open offers");
  const lender = open[0].lenderCredential;
  const own = await later.positions(lender);
  const mine = open.filter((o) => o.lenderCredential === lender);
  assert.equal(own.openOffers.length, mine.length);
  for (const o of own.openOffers)
    assert.ok(BigInt(o.expiryMs) <= BigInt(clockMs + 10 * 365 * 86_400_000));
  const commitment = await db
    .collection("protectionOffers")
    .findOne({ ...scope, status: "open" });
  if (commitment) {
    const p = await later.positions(commitment.protector);
    assert.ok(
      p.openProtection.some((c) => c.ref === commitment.ref),
      "an expired commitment stays cancellable in its owner's view",
    );
  }
});

test("cursor pagination is stable, bounded and opaque", async () => {
  await withApp({ read }, async (url) => {
    const seen = [];
    let cursor = null;
    for (let page = 0; page < 100; page++) {
      const { body } = await get(
        `${url}/api/v1/loans?limit=2${cursor ? `&cursor=${cursor}` : ""}`,
      );
      assert.ok(body.data.items.length <= 2);
      seen.push(...body.data.items.map((l) => l.loanId));
      cursor = body.data.nextCursor;
      if (!cursor) break;
    }
    const all = (
      await get(`${url}/api/v1/loans?limit=100`)
    ).body.data.items.map((l) => l.loanId);
    assert.deepEqual(seen, all, "pages concatenate to the full ordered list");
    assert.equal(new Set(seen).size, seen.length, "no duplicates across pages");
    for (const bad of [
      "limit=101",
      "limit=0",
      "limit=abc",
      "cursor=%24ne",
      `cursor=${"A".repeat(65)}`,
      "cursor=Zm9v",
    ]) {
      const { response, body } = await get(`${url}/api/v1/loans?${bad}`);
      assert.equal(response.status, 400, bad);
      assert.equal(body.error.code, "INVALID_INPUT");
    }
  });
});

// ── T46: abuse ──────────────────────────────────────────────────────────────
test("NoSQL operators, unknown keys and prototype keys are rejected before any query", async () => {
  const before = await db.collection("offers").countDocuments(scope);
  await withApp({ read }, async (url) => {
    for (const path of [
      "/api/v1/offers?lane[$ne]=native",
      "/api/v1/offers?status=spent",
      "/api/v1/offers?minPrincipal[$gt]=0",
      "/api/v1/offers?__proto__[polluted]=1",
      "/api/v1/offers?constructor[prototype][x]=1",
      "/api/v1/loans?address[$regex]=.*",
      "/api/v1/loans?state=active&state=closed",
      `/api/v1/loans/${encodeURIComponent('{"$ne":null}')}`,
      `/api/v1/offers/${encodeURIComponent('{"$gt":""}')}`,
      "/api/v1/protection-offers",
    ]) {
      const { response, body } = await get(`${url}${path}`);
      assert.equal(response.status, 400, path);
      assert.equal(body.ok, false);
      assert.equal(body.error.code, "INVALID_INPUT");
    }
    for (const body of [
      { cbor: { $ne: 1 } },
      { cbor: "84a4", extra: 1 },
      { cbor: "ZZ" },
      ["84a4"],
    ]) {
      const { response, body: answer } = await get(`${url}/api/v1/evaluate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal(answer.error.code, "INVALID_INPUT");
    }
  });
  assert.equal({}.polluted, undefined);
  assert.equal(await db.collection("offers").countDocuments(scope), before);
});

test("script payloads are refused and never echoed", async () => {
  const payload = "<script>alert(1)</script>";
  await withApp({ read }, async (url) => {
    for (const path of [
      `/api/v1/offers/${encodeURIComponent(payload)}`,
      `/api/v1/loans?address=${encodeURIComponent(payload)}`,
      `/api/v1/wallet/${encodeURIComponent(payload)}/positions`,
      `/api/v1/offers?asset=${encodeURIComponent(payload)}`,
    ]) {
      const { response, text } = await get(`${url}${path}`);
      assert.equal(response.status, 400, path);
      assert.match(response.headers.get("content-type"), /application\/json/);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.ok(!text.includes("<script"), path);
      assert.ok(!text.includes("alert(1)"), path);
    }
  });
});

test("the API is not an open proxy: no caller-chosen hosts or methods reach the provider", async () => {
  const provider = fakeProvider();
  await withApp({ read, provider }, async (url) => {
    for (const path of [
      `/api/v1/utxos/${encodeURIComponent("http://169.254.169.254/latest")}`,
      `/api/v1/utxos/${ADDRESS}?url=http://evil.example`,
      `/api/v1/tx/${HASH}?provider=https://evil.example`,
      "/api/v1/protocol-parameters?host=evil.example",
      `/api/v1/offers?callback=${encodeURIComponent("http://evil.example")}`,
    ]) {
      const { response } = await get(`${url}${path}`);
      assert.equal(response.status, 400, path);
    }
    for (const method of ["PUT", "DELETE", "PATCH"]) {
      const { response } = await get(`${url}/api/v1/utxos/${ADDRESS}`, {
        method,
      });
      assert.equal(response.status, 404, method);
    }
  });
  assert.deepEqual(
    provider.calls,
    [],
    "no rejected request reached the provider",
  );
  // The provider's own requests stay on its configured host and fixed paths.
  const seen = [];
  const upstream = await listen((req, res) => {
    seen.push(`${req.headers.host} ${req.method} ${req.url}`);
    res.setHeader("content-type", "application/json");
    res.end("[]");
  });
  const real = koiosSubsetProvider({ baseUrl: `${upstream.url}/api/v1/` });
  await withApp({ provider: real }, async (url) => {
    await get(`${url}/api/v1/utxos/${ADDRESS}`);
    await get(`${url}/api/v1/tx/${HASH}`);
  });
  await new Promise((done) => upstream.server.close(done));
  const host = new URL(upstream.url).host;
  assert.ok(seen.length > 0);
  for (const line of seen) {
    assert.ok(line.startsWith(`${host} `), line);
    assert.match(
      line,
      / (GET \/api\/v1\/tip|POST \/api\/v1\/(address_utxos|tx_info))$/,
    );
  }
});

test("oversized queries and bodies are refused, and per-client rate limits hold", async () => {
  await withApp({ read, limits: { read: 5, evaluate: 2 } }, async (url) => {
    const long = await get(`${url}/api/v1/offers?asset=${"a".repeat(3000)}`);
    assert.equal(long.response.status, 414);
    const big = await get(`${url}/api/v1/simulate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pad: "x".repeat(70_000) }),
    });
    assert.equal(big.response.status, 413);
    const answers = [];
    for (let i = 0; i < 8; i++)
      answers.push(await get(`${url}/api/v1/network`));
    const limited = answers.find((r) => r.response.status === 429);
    assert.ok(limited, "the read limit is enforced");
    assert.ok(Number(limited.response.headers.get("retry-after")) > 0);
    const body = limited.body;
    assert.equal(body.error.code, "RATE_LIMITED");
    assert.equal(body.error.retryable, true);
    const evals = [];
    for (let i = 0; i < 4; i++)
      evals.push(
        (
          await get(`${url}/api/v1/evaluate`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ cbor: "84a400" }),
          })
        ).response.status,
      );
    assert.ok(evals.includes(429), `evaluate limit: ${evals}`);
  });
});

test("CORS is scoped to the configured client origin and security headers are set", async () => {
  await withApp({ read }, async (url) => {
    const allowed = await fetch(`${url}/api/v1/network`, {
      headers: { origin: "http://localhost:5173" },
    });
    assert.equal(
      allowed.headers.get("access-control-allow-origin"),
      "http://localhost:5173",
    );
    assert.equal(allowed.headers.get("access-control-allow-credentials"), null);
    const other = await fetch(`${url}/api/v1/network`, {
      headers: { origin: "https://evil.example" },
    });
    assert.equal(other.headers.get("access-control-allow-origin"), null);
    const preflight = await fetch(`${url}/api/v1/evaluate`, {
      method: "OPTIONS",
      headers: {
        origin: "https://evil.example",
        "access-control-request-method": "POST",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-methods"), null);
    for (const header of [
      "content-security-policy",
      "x-content-type-options",
      "strict-transport-security",
      "x-frame-options",
    ])
      assert.ok(other.headers.get(header), header);
    assert.equal(other.headers.get("x-powered-by"), null);
  });
});

test("provider secrets never reach responses, the spec or logs", async () => {
  const canary = "canary-koios-token-ZXhhbXBsZS1zZWNyZXQ";
  const auth = [];
  const upstream = await listen((req, res) => {
    auth.push(req.headers.authorization);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.setHeader("x-upstream-secret", canary);
    res.end(JSON.stringify({ error: `upstream failure for ${canary}` }));
  });
  const logs = [];
  const provider = koiosSubsetProvider({
    baseUrl: `${upstream.url}/api/v1/`,
    token: canary,
  });
  await withApp(
    {
      provider,
      log: (error, id) =>
        logs.push(
          JSON.stringify({ id, error: String(error), stack: error?.stack }),
        ),
    },
    async (url) => {
      for (const path of [
        `/api/v1/utxos/${ADDRESS}`,
        `/api/v1/tx/${HASH}`,
        "/api/v1/protocol-parameters",
        "/api/v1/openapi.json",
        "/api/v1/network",
        "/health",
      ]) {
        const response = await fetch(`${url}${path}`);
        const text = await response.text();
        assert.ok(!text.includes(canary), `${path} body`);
        for (const [, value] of response.headers)
          assert.ok(!value.includes(canary), `${path} header`);
      }
    },
  );
  await new Promise((done) => upstream.server.close(done));
  assert.ok(
    auth.some((a) => a === `Bearer ${canary}`),
    "the token is used server-side",
  );
  for (const line of logs) assert.ok(!line.includes(canary), "log line");
});

// ── Outages and stale data (T47) ────────────────────────────────────────────
test("provider outages and 429s are retryable envelopes; indexed reads keep working", async () => {
  const provider = fakeProvider();
  await withApp({ read, provider }, async (url) => {
    provider.fault = "outage";
    let r = await get(`${url}/api/v1/utxos/${ADDRESS}`);
    assert.equal(r.response.status, 503);
    assert.deepEqual(
      [r.body.error.code, r.body.error.retryable],
      ["PROVIDER_UNAVAILABLE", true],
    );
    provider.fault = "rate";
    r = await get(`${url}/api/v1/tx/${HASH}`);
    assert.equal(r.response.status, 429);
    assert.equal(r.body.error.code, "PROVIDER_RATE_LIMIT");
    // The index still answers; the offer's live status is unknown, not invented.
    provider.fault = "outage";
    const ref = (
      await db.collection("offers").findOne({ ...scope, status: "open" })
    ).ref;
    r = await get(`${url}/api/v1/offers/${encodeURIComponent(ref)}`);
    assert.equal(r.response.status, 200);
    assert.equal(r.body.data.live, null);
  });
});

test("an unavailable or missing index is STALE_INDEX, never empty success", async () => {
  const down = new MongoClient("mongodb://127.0.0.1:1/?directConnection=true", {
    serverSelectionTimeoutMS: 500,
  });
  const unreachable = new ReadService(down.db("x"), scope);
  for (const service of [unreachable, null]) {
    await withApp({ read: service }, async (url) => {
      for (const path of [
        "/api/v1/offers",
        "/api/v1/loans",
        `/api/v1/loans/${HASH}`,
        "/api/v1/events/since",
      ]) {
        const { response, body } = await get(`${url}${path}`);
        assert.equal(response.status, 503, path);
        assert.equal(body.error.code, "STALE_INDEX", path);
        assert.equal(body.error.retryable, true);
      }
      // Direct provider reads do not depend on the index.
      assert.equal(
        (await get(`${url}/api/v1/utxos/${ADDRESS}`)).response.status,
        200,
      );
      // Readiness reports an unreachable index; with no index configured
      // there is nothing to wait for.
      const ready = await get(`${url}/health/ready`);
      if (service) {
        assert.equal(ready.response.status, 503);
        assert.equal(ready.body.error.code, "STALE_INDEX");
        assert.equal(ready.body.error.retryable, true);
      } else {
        assert.equal(ready.response.status, 200);
        assert.equal(ready.body.data.index, "none");
      }
    });
  }
  await down.close();
});

test("a stale checkpoint is disclosed in every indexed answer", async () => {
  const filter = { ...scope, source: "scripted" };
  await db.collection("indexerCheckpoints").updateOne(filter, {
    $set: { stale: true, staleReason: "provider rate limit" },
  });
  try {
    await withApp({ read }, async (url) => {
      for (const path of [
        "/api/v1/offers",
        "/api/v1/loans",
        "/api/v1/network",
      ]) {
        const { body } = await get(`${url}${path}`);
        assert.equal(body.meta.stale, true, path);
        assert.equal(body.data.freshness.stale, true, path);
        assert.equal(body.data.freshness.staleReason, "provider rate limit");
      }
      const ready = await get(`${url}/health/ready`);
      assert.equal(ready.response.status, 503);
      assert.equal(ready.body.error.code, "STALE_INDEX");
      assert.equal(ready.body.error.message, "provider rate limit");
    });
  } finally {
    await db.collection("indexerCheckpoints").updateOne(filter, {
      $set: { stale: false, staleReason: null },
    });
  }
});

// ── SSE ─────────────────────────────────────────────────────────────────────
test("SSE sends a status point, heartbeats, and replays from Last-Event-ID", async () => {
  const cp = await db.collection("indexerCheckpoints").findOne(scope);
  const older = cp.recent.at(-20);
  await withApp(
    { read, events: { pollMs: 100, heartbeatMs: 200 } },
    async (url) => {
      const fresh = await readStream(
        `${url}/api/v1/events`,
        {},
        (f) => f.some((x) => x.event === "status") && f.some((x) => x.comment),
      );
      const status = fresh.find((x) => x.event === "status");
      assert.equal(status.id, `${cp.cursor}-${cp.blockHash}`);
      assert.equal(status.data.freshness.stale, false);
      assert.ok(
        fresh.some((x) => x.comment),
        "heartbeat comment",
      );

      const resumed = await readStream(
        `${url}/api/v1/events`,
        { "last-event-id": `${older.height}-${older.hash}` },
        (f) => f.some((x) => x.event === "status"),
      );
      const replayed = resumed
        .filter((x) => x.event === "transition")
        .map((x) => x.data.eventId);
      const expected = (
        await db
          .collection("transitions")
          .find({ ...scope, blockHeight: { $gt: older.height } })
          .sort({ blockHeight: 1, seq: 1 })
          .toArray()
      ).map((t) => t.eventId);
      assert.deepEqual(replayed, expected);
      // The polling fallback returns the same notices.
      const { body } = await get(
        `${url}/api/v1/events/since?lastEventId=${older.height}-${older.hash}`,
      );
      assert.deepEqual(
        body.data.notices
          .filter((n) => n.event === "transition")
          .map((n) => n.data.eventId),
        expected,
      );
      for (const bad of ["1-xyz", "abc", `${older.height}-${"g".repeat(64)}`]) {
        const r = await fetch(`${url}/api/v1/events`, {
          headers: { "last-event-id": bad },
        });
        assert.equal(r.status, 400, bad);
        await r.body?.cancel();
      }
      const outside = await get(
        `${url}/api/v1/events/since?lastEventId=1-${"0".repeat(64)}`,
      );
      assert.equal(outside.body.data.notices[0].event, "resync");
    },
  );
});

test("SSE tells a reconnecting client about a rollback and where the index rejoined", async () => {
  const forkDb = client.db(`${dbName}_fork`);
  await forkDb.dropDatabase();
  await ensureSchema(forkDb);
  const forked = new ScriptedChain(fixture.blocks);
  const ix = new Indexer(client, forkDb, forked, {
    ...scope,
    lanes: deployment.lanes,
    source: "scripted",
    coverageStart: forked.start,
    batch: 40,
  });
  for (let i = 0; i < 500 && !(await ix.step()).atTip; i++);
  const before = await forkDb.collection("indexerCheckpoints").findOne(scope);
  const clientPoint = before.recent.at(-1);
  const forkAt = before.recent.at(-10).height;
  forked.fork(forkAt);
  for (let i = 0; i < 500 && !(await ix.step()).atTip; i++);
  try {
    await withApp(
      { read: new ReadService(forkDb, scope), events: { pollMs: 100 } },
      async (url) => {
        const frames = await readStream(
          `${url}/api/v1/events`,
          { "last-event-id": `${clientPoint.height}-${clientPoint.hash}` },
          (f) => f.some((x) => x.event === "status"),
        );
        const rollback = frames.find((x) => x.event === "rollback");
        assert.ok(rollback, JSON.stringify(frames.map((x) => x.event)));
        assert.ok(rollback.data.toHeight <= forkAt);
        const after = await forkDb
          .collection("indexerCheckpoints")
          .findOne(scope);
        assert.equal(
          frames.find((x) => x.event === "status").id,
          `${after.cursor}-${after.blockHash}`,
        );
      },
    );
  } finally {
    await forkDb.dropDatabase();
  }
});
