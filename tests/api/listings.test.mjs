// Secondary-market listing API (T45): signed nonbinding listings, single-use
// purpose-bound challenges, exact CIP-8 verification and stale
// invalidation. Listings never touch the chain provider or any funds.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";
import { listingPayload, signDataWith, utf8 } from "@cushionlend/shared/xray";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { bech32 } from "@scure/base";
import { MongoClient } from "mongodb";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { ensureSchema } from "../../server/dist/models/schema.js";
import { ListingService } from "../../server/dist/services/listings.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const deployment = loadDeployment(root, "deployments/preprod.json");
const scope = { network: "preprod", deploymentId: deployment.deploymentId };
const DOMAIN = "http://localhost:5173";
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  CLIENT_ORIGIN: DOMAIN,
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
const LENDER = secret(1);
const PROTECTOR = secret(2);
const STRANGER = secret(3);
const BORROWER = secret(4);
const POLICY = "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9";
const NAME = "0014df10745553444d";
const LOAN = "ab".repeat(32);
const REF = `${"cd".repeat(32)}#0`;

let clock = 1_800_000_000_000;
const MATURITY = clock + 10 * 86_400_000;

/** Records any call: a listing flow must never reach the chain provider. */
const providerCalls = [];
const recorder = new Proxy(
  {},
  {
    get: (_t, name) => {
      if (name === "then") return undefined;
      return async () => {
        providerCalls.push(String(name));
        throw new Error("no chain access expected");
      };
    },
  },
);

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

const agreement = (over = {}) => {
  const now = new Date(clock);
  return {
    ...scope,
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    loanId: LOAN,
    lane: "native",
    authAsset: `${"00".repeat(28)}${LOAN}`,
    currentRef: REF,
    version: "0",
    datumSnapshot: {
      principal_asset: { kind: "AssetId", policy_id: POLICY, asset_name: NAME },
    },
    status: "active",
    borrower: keyHashOf(BORROWER),
    lender: keyHashOf(LENDER),
    protectors: [keyHashOf(PROTECTOR)],
    maturityMs: String(MATURITY),
    ...over,
  };
};

before(async () => {
  if (!client) return;
  db = client.db(`shield_listings_${process.pid}`);
  await db.dropDatabase();
  await ensureSchema(db);
  await db.collection("agreements").insertOne(agreement());
  const app = createApp(config, {
    root,
    provider: recorder,
    read: null,
    builder: null,
    limits: { evaluate: 1000 },
    listings: new ListingService(db, scope, DOMAIN, () => clock),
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

async function challenge(sk, action = "create-listing", listingId = null) {
  const r = await call("POST", "/api/v1/listing-challenges", {
    wallet: addressOf(sk),
    action,
    listingId,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.data;
}

const terms = (sk, over = {}) => ({
  seller: addressOf(sk),
  loanId: LOAN,
  stateVersion: "0",
  currentRef: REF,
  role: "lender",
  index: null,
  price: "1000000",
  expiresAt: String(clock + 86_400_000),
  ...over,
});

/** A create request; `signed` overrides what the wallet actually signed. */
function createBody(sk, nonce, over = {}, signed = {}, signer = sk) {
  const t = terms(sk, over);
  const statement = {
    action: "create-listing",
    domain: DOMAIN,
    network: "preprod",
    deploymentId: scope.deploymentId,
    asset: POLICY + NAME,
    nonce,
    ...t,
    ...signed,
  };
  const proof = signDataWith(signer, t.seller, utf8(listingPayload(statement)));
  return { ...t, nonce, ...proof };
}

function deleteBody(sk, nonce, listingId, signed = {}) {
  const statement = {
    action: "delete-listing",
    domain: DOMAIN,
    network: "preprod",
    deploymentId: scope.deploymentId,
    seller: addressOf(sk),
    nonce,
    listingId,
    ...signed,
  };
  return {
    seller: addressOf(sk),
    nonce,
    ...signDataWith(sk, addressOf(sk), utf8(listingPayload(statement))),
  };
}

const proofError = (r) => [r.status, r.body.error?.code, r.body.error?.field];

test("a verified listing is created, listed and holds no funds", async () => {
  const { nonce, domain, network, deploymentId } = await challenge(LENDER);
  assert.deepEqual(
    [domain, network, deploymentId],
    [DOMAIN, "preprod", scope.deploymentId],
  );
  const r = await call("POST", "/api/v1/listings", createBody(LENDER, nonce));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.data.validity, "valid");
  assert.equal(r.body.data.holdsFunds, false);
  assert.equal(r.body.data.asset, POLICY + NAME);
  const listed = await call("GET", "/api/v1/listings");
  assert.deepEqual(
    listed.body.data.items.map((l) => l.listingId),
    [r.body.data.listingId],
  );
  // Neither the challenge nor the listing stores a key or a signature.
  for (const name of ["positionListings", "challenges"])
    for (const doc of await db.collection(name).find().toArray()) {
      const text = JSON.stringify(doc);
      assert.doesNotMatch(text, /signature|"key"|cose/i);
      assert.doesNotMatch(text, new RegExp(nonce));
    }
});

test("a replayed challenge and proof are refused (T45)", async () => {
  const { nonce } = await challenge(LENDER);
  const body = createBody(LENDER, nonce, { price: "2000000" });
  assert.equal((await call("POST", "/api/v1/listings", body)).status, 201);
  const replay = await call("POST", "/api/v1/listings", body);
  assert.deepEqual(proofError(replay).slice(0, 2), [409, "SESSION_EXPIRED"]);
});

test("of two concurrent uses of one challenge, exactly one wins", async () => {
  const { nonce } = await challenge(LENDER);
  const body = createBody(LENDER, nonce, { price: "3000000" });
  const results = await Promise.all(
    Array.from({ length: 4 }, () => call("POST", "/api/v1/listings", body)),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409]);
});

test("a proof for another domain, network or terms is refused", async () => {
  const { nonce } = await challenge(LENDER);
  for (const signed of [
    { domain: "http://evil.example" },
    { network: "preview" },
    { deploymentId: "ee".repeat(32) },
    { price: "1" }, // changed hash: signed 1, submitted 1000000
    { stateVersion: "1" },
    { expiresAt: String(clock + 2 * 86_400_000) },
  ])
    assert.deepEqual(
      proofError(
        await call(
          "POST",
          "/api/v1/listings",
          createBody(LENDER, nonce, {}, signed),
        ),
      ),
      [403, "INVALID_WITNESS", "PAYLOAD_MISMATCH"],
    );
  // Failed proofs do not burn the challenge; the honest proof still works.
  const ok = await call(
    "POST",
    "/api/v1/listings",
    createBody(LENDER, nonce, { price: "4000000" }),
  );
  assert.equal(ok.status, 201);
});

test("a wrong key, wrong address or malformed proof is refused", async () => {
  const { nonce } = await challenge(LENDER);
  const forged = createBody(LENDER, nonce, {}, {}, STRANGER);
  assert.deepEqual(proofError(await call("POST", "/api/v1/listings", forged)), [
    403,
    "INVALID_WITNESS",
    "WRONG_KEY",
  ]);
  const good = createBody(LENDER, nonce);
  const otherAddress = signDataWith(
    LENDER,
    addressOf(STRANGER),
    utf8("anything"),
  );
  assert.deepEqual(
    proofError(
      await call("POST", "/api/v1/listings", {
        ...good,
        signature: otherAddress.signature,
      }),
    ),
    [403, "INVALID_WITNESS", "WRONG_ADDRESS"],
  );
  for (const signature of ["a1", "8301", "d28440", good.key])
    assert.deepEqual(
      proofError(
        await call("POST", "/api/v1/listings", { ...good, signature }),
      ),
      [403, "INVALID_WITNESS", "MALFORMED_PROOF"],
    );
  for (const signature of ["", "zz", "A1", "a".repeat(4002)])
    assert.equal(
      (await call("POST", "/api/v1/listings", { ...good, signature })).status,
      400,
    );
});

test("only the current owner can list, and only the live state", async () => {
  const stranger = await challenge(STRANGER);
  assert.deepEqual(
    proofError(
      await call(
        "POST",
        "/api/v1/listings",
        createBody(STRANGER, stranger.nonce),
      ),
    ).slice(0, 2),
    [403, "INVALID_WITNESS"],
  );
  const { nonce } = await challenge(LENDER);
  assert.deepEqual(
    proofError(
      await call(
        "POST",
        "/api/v1/listings",
        createBody(LENDER, nonce, { stateVersion: "1" }),
      ),
    ).slice(0, 2),
    [409, "UTXO_SPENT"],
  );
  assert.deepEqual(
    proofError(
      await call(
        "POST",
        "/api/v1/listings",
        createBody(LENDER, nonce, { currentRef: `${"ef".repeat(32)}#1` }),
      ),
    ).slice(0, 2),
    [409, "UTXO_SPENT"],
  );
  assert.deepEqual(
    proofError(
      await call(
        "POST",
        "/api/v1/listings",
        createBody(LENDER, nonce, { expiresAt: String(MATURITY + 1) }),
      ),
    ).slice(0, 2),
    [422, "MATURITY_BOUNDARY"],
  );
  assert.equal(
    (
      await call(
        "POST",
        "/api/v1/listings",
        createBody(
          LENDER,
          nonce,
          { role: "lender", index: 0 },
          { index: null },
        ),
      )
    ).status,
    400,
  );
  // The protector lists its own slot with the same flow.
  const p = await challenge(PROTECTOR);
  assert.equal(
    (
      await call(
        "POST",
        "/api/v1/listings",
        createBody(PROTECTOR, p.nonce, { role: "protector", index: 0 }),
      )
    ).status,
    201,
  );
});

test("a challenge is bound to its wallet, purpose and lifetime", async () => {
  // Issued to the stranger, used by the lender.
  const theirs = await challenge(STRANGER);
  assert.deepEqual(
    proofError(
      await call(
        "POST",
        "/api/v1/listings",
        createBody(LENDER, theirs.nonce, { price: "5000000" }),
      ),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  // Expired after five minutes.
  const { nonce } = await challenge(LENDER);
  clock += 5 * 60_000 + 1;
  const late = await call(
    "POST",
    "/api/v1/listings",
    createBody(LENDER, nonce, {
      price: "5000000",
      expiresAt: String(clock + 86_400_000),
    }),
  );
  assert.deepEqual(proofError(late).slice(0, 2), [409, "SESSION_EXPIRED"]);
});

test("deletion needs its own challenge for that listing (purpose-bound)", async () => {
  const listed = await call("GET", "/api/v1/listings?role=lender");
  const [listing] = listed.body.data.items;
  assert.ok(listing);
  const id = listing.listingId;
  // A create challenge cannot delete.
  const create = await challenge(LENDER);
  assert.deepEqual(
    proofError(
      await call(
        "DELETE",
        `/api/v1/listings/${id}`,
        deleteBody(LENDER, create.nonce, id),
      ),
    ).slice(0, 2),
    [409, "SESSION_EXPIRED"],
  );
  // Another wallet cannot even get a delete challenge for it.
  const foreign = await call("POST", "/api/v1/listing-challenges", {
    wallet: addressOf(STRANGER),
    action: "delete-listing",
    listingId: id,
  });
  assert.equal(foreign.status, 404);
  // A delete proof signed for another listing is refused.
  const d = await challenge(LENDER, "delete-listing", id);
  assert.deepEqual(
    proofError(
      await call(
        "DELETE",
        `/api/v1/listings/${id}`,
        deleteBody(LENDER, d.nonce, id, { listingId: "11".repeat(32) }),
      ),
    ),
    [403, "INVALID_WITNESS", "PAYLOAD_MISMATCH"],
  );
  const removed = await call(
    "DELETE",
    `/api/v1/listings/${id}`,
    deleteBody(LENDER, d.nonce, id),
  );
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.equal(removed.body.data.status, "withdrawn");
  const again = await call(
    "DELETE",
    `/api/v1/listings/${id}`,
    deleteBody(LENDER, d.nonce, id),
  );
  assert.equal(again.status, 404);
  assert.equal(
    (await call("GET", `/api/v1/listings/${id}`)).body.data.validity,
    "withdrawn",
  );
});

test("a state change makes listings stale; closing makes them closed", async () => {
  const before = await call("GET", "/api/v1/listings");
  assert.ok(before.body.data.items.length > 0);
  await db
    .collection("agreements")
    .updateOne(
      { loanId: LOAN },
      { $set: { version: "1", currentRef: `${"ef".repeat(32)}#0` } },
    );
  const after = await call("GET", "/api/v1/listings");
  assert.deepEqual(after.body.data.items, []);
  const all = await call("GET", "/api/v1/listings?includeStale=true");
  assert.ok(all.body.data.items.every((l) => l.validity === "stale"));
  await db
    .collection("agreements")
    .updateOne({ loanId: LOAN }, { $set: { status: "closed" } });
  const closed = await call("GET", "/api/v1/listings?includeStale=true");
  assert.ok(closed.body.data.items.every((l) => l.validity === "closed"));
});

test("no listing request touched the chain provider (no funds moved)", () => {
  assert.deepEqual(providerCalls, []);
});
