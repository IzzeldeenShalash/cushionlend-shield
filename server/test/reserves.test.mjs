// Proof of reserves, without a database: exact BigInt totals per asset and
// per kind, auth tokens grouped by policy, the manifest's scripts decoded
// from their addresses, and the route's answer without an index.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createApp, loadPublicDeployment } from "../dist/app.js";
import { readServerConfig } from "../dist/config.js";
import {
  assetClass,
  credentials,
  reserveScripts,
  reserveTotals,
} from "../dist/services/reserves.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  CLIENT_ORIGIN: "http://localhost:5173",
});
const deployment = loadPublicDeployment(config, root);
const scripts = reserveScripts(deployment);
const native = scripts.find((s) => s.lane === "native");
const USD = native.principalUnit;
const AUTH = native.loanAuthPolicy;

const item = (over) => ({
  ref: `${"a".repeat(64)}#0`,
  kind: "offer",
  lane: "native",
  address: native.vaultAddress,
  loanId: null,
  offerRef: null,
  slot: "100",
  blockHeight: 1,
  value: null,
  collateralLovelace: null,
  reserve: null,
  reserveUnit: null,
  principal: null,
  principalUnit: null,
  ...over,
});

test("the manifest's scripts: vault addresses decode to their script hashes", () => {
  assert.equal(scripts.length, 2);
  for (const s of scripts) {
    assert.match(s.paymentScriptHash, /^[a-f0-9]{56}$/);
    assert.match(s.loanAuthPolicy, /^[a-f0-9]{56}$/);
    assert.equal(credentials(s.vaultAddress).paymentScript, true);
  }
  // The programmable lane's custody address carries a stake credential.
  assert.match(
    scripts.find((s) => s.lane === "programmable").stakeCredential,
    /^[a-f0-9]{56}$/,
  );
  assert.equal(credentials("not an address"), null);
  assert.deepEqual(reserveScripts(null), []);
});

test("units are classed against the deployment's own policies", () => {
  assert.equal(assetClass("lovelace", scripts), "ada");
  assert.equal(assetClass(USD, scripts), "principal");
  assert.equal(assetClass(`${AUTH}${"0".repeat(64)}`, scripts), "auth");
  assert.equal(assetClass(`${"9".repeat(56)}abcd`, scripts), "other");
});

test("totals are exact sums of the indexed values, per asset and per kind", () => {
  // Beyond Number precision: the totals must stay exact.
  const huge = 9_007_199_254_740_993n;
  const items = [
    item({
      kind: "offer",
      value: { lovelace: "3000000", [USD]: "1000" },
      principal: "1000",
      principalUnit: USD,
    }),
    item({
      kind: "protection",
      value: { lovelace: "2000000", [USD]: huge.toString() },
      reserve: huge.toString(),
      reserveUnit: USD,
    }),
    item({
      kind: "agreement",
      loanId: "1".repeat(64),
      value: {
        lovelace: "53000000",
        [USD]: "450",
        [`${AUTH}${"1".repeat(64)}`]: "1",
      },
      collateralLovelace: "50000000",
      reserve: "450",
      reserveUnit: USD,
    }),
    item({
      kind: "agreement",
      loanId: "2".repeat(64),
      value: { lovelace: "23000000", [`${AUTH}${"2".repeat(64)}`]: "1" },
      collateralLovelace: "20000000",
      reserve: "0",
      reserveUnit: USD,
    }),
    // An output the index holds no value for is counted, never guessed.
    item({ kind: "offer", value: null, principal: "5", principalUnit: USD }),
  ];
  const t = reserveTotals(items, scripts);
  assert.equal(t.outputs, 5);
  assert.equal(t.unvalued, 1);
  assert.deepEqual(t.byAsset, [
    { unit: "lovelace", class: "ada", quantity: "81000000", outputs: 4 },
    // Each agreement's auth token is unique: grouped under the policy.
    { unit: AUTH, class: "auth", quantity: "2", outputs: 2 },
    {
      unit: USD,
      class: "principal",
      quantity: (huge + 1450n).toString(),
      outputs: 3,
    },
  ]);
  assert.deepEqual(
    t.byKind.map((k) => [k.kind, k.outputs]),
    [
      ["agreement", 2],
      ["protection", 1],
      ["offer", 2],
    ],
  );
  const agreements = t.byKind[0].assets;
  assert.deepEqual(
    agreements.map((a) => [a.unit, a.quantity]),
    [
      ["lovelace", "76000000"],
      [AUTH, "2"],
      [USD, "450"],
    ],
  );
  assert.equal(t.collateralLovelace, "70000000");
  assert.deepEqual(t.reserves, [
    { unit: USD, quantity: (huge + 450n).toString() },
  ]);
  assert.deepEqual(t.offeredPrincipal, [{ unit: USD, quantity: "1005" }]);

  const empty = reserveTotals([], scripts);
  assert.deepEqual(
    [empty.outputs, empty.byAsset, empty.collateralLovelace],
    [0, [], "0"],
  );
  assert.deepEqual(
    empty.byKind.map((k) => k.outputs),
    [0, 0, 0],
  );
});

test("without the index the route answers STALE_INDEX, never a figure", async () => {
  const server = createServer(
    createApp(config, { root, provider: null, read: null, builder: null }),
  );
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = await fetch(`${url}/api/v1/reserves`);
    const body = await r.json();
    assert.equal(r.status, 503);
    assert.deepEqual(
      [body.ok, body.error.code, body.error.retryable],
      [false, "STALE_INDEX", true],
    );
    // Inputs are strict even so.
    const bad = await fetch(`${url}/api/v1/reserves?kind=vault`);
    assert.equal(bad.status, 400);
    const extra = await fetch(`${url}/api/v1/reserves?limit=500`);
    assert.equal(extra.status, 400);
    // The network route says there is no indexed block.
    const network = await (await fetch(`${url}/api/v1/network`)).json();
    assert.equal(network.data.index, null);
  } finally {
    server.closeAllConnections?.();
    await new Promise((done) => server.close(done));
  }
});
