import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../dist/app.js";
import { readServerConfig } from "../dist/config.js";
import { koiosSubsetProvider } from "../dist/provider/preprod.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
});
const ADDRESS =
  "addr_test1qqthhy8auvm9pekrejnxgmfsvtrcc3emdmcnx7zplgvw0czwvhpyt45ftvmydj7qq338gmvf0763wg2xhzn2dsj8pevss60k7t";
const HASH = "a".repeat(64);

async function listen(handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

async function withApp(provider, fn) {
  const { server, url } = await listen(createApp(config, { root, provider }));
  try {
    await fn(url);
  } finally {
    await new Promise((done) => server.close(done));
  }
}

/** A fake Koios-subset upstream that records each path it was asked for. */
async function upstream(respond) {
  const seen = [];
  const { server, url } = await listen((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    respond(req, res);
  });
  return { server, seen, baseUrl: `${url}/api/v1/` };
}

test("addresses are decoded, not pattern matched", async () => {
  const fake = await upstream((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end("[]");
  });
  await withApp(koiosSubsetProvider({ baseUrl: fake.baseUrl }), async (url) => {
    for (const bad of [
      ADDRESS.slice(0, -1) + (ADDRESS.endsWith("t") ? "q" : "t"), // checksum
      ADDRESS.replace("addr_test1", "addr1"), // mainnet prefix
      "stake_test1uzx0qqs06evy77cnpk6u5q3fc50exjpp5t4s0swl2ykc4jsmh8tej",
      "addr_test1{$ne:null}",
      "x".repeat(5000),
    ]) {
      const response = await fetch(
        `${url}/api/v1/utxos/${encodeURIComponent(bad)}`,
      );
      assert.equal(response.status, 400, bad.slice(0, 30));
      assert.equal((await response.json()).error.code, "INVALID_INPUT");
    }
    const ok = await fetch(`${url}/api/v1/utxos/${ADDRESS}`);
    assert.equal(ok.status, 200);
    assert.deepEqual((await ok.json()).data.utxos, []);
  });
  // Only the fixed subset path was requested upstream; nothing user-controlled in the URL.
  assert.deepEqual(fake.seen, ["POST /api/v1/address_utxos"]);
  fake.server.close();
});

test("provider 429 and outages map to retryable envelopes without leaking upstream detail", async () => {
  for (const [status, code, http] of [
    [429, "PROVIDER_RATE_LIMIT", 429],
    [500, "PROVIDER_UNAVAILABLE", 503],
  ]) {
    const fake = await upstream((_req, res) => {
      res.statusCode = status;
      res.end("upstream secret detail");
    });
    await withApp(
      koiosSubsetProvider({
        baseUrl: fake.baseUrl,
        token: "fixtureDoNotPrintToken12",
      }),
      async (url) => {
        const response = await fetch(`${url}/api/v1/tx/${HASH}`);
        assert.equal(response.status, http);
        const text = await response.text();
        assert.doesNotMatch(
          text,
          /upstream secret detail|fixtureDoNotPrintToken12/,
        );
        const body = JSON.parse(text);
        assert.equal(body.error.code, code);
        assert.equal(body.error.retryable, true);
      },
    );
    fake.server.close();
  }
  await withApp(
    koiosSubsetProvider({
      baseUrl: "http://127.0.0.1:9/api/v1/",
      timeoutMs: 500,
    }),
    async (url) => {
      const response = await fetch(`${url}/api/v1/protocol-parameters`);
      assert.equal(response.status, 503);
      assert.equal((await response.json()).error.code, "PROVIDER_UNAVAILABLE");
    },
  );
});

test("malformed upstream data is refused, not relayed", async () => {
  const fake = await upstream((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify([
        { tx_hash: "<script>", tx_index: 0, address: ADDRESS, value: "1" },
      ]),
    );
  });
  await withApp(koiosSubsetProvider({ baseUrl: fake.baseUrl }), async (url) => {
    const response = await fetch(`${url}/api/v1/utxos/${ADDRESS}`);
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /<script>/);
  });
  fake.server.close();
});

test("transaction hashes are validated and no provider means 503", async () => {
  await withApp(null, async (url) => {
    assert.equal((await fetch(`${url}/api/v1/tx/xyz`)).status, 400);
    const response = await fetch(`${url}/api/v1/tx/${HASH}`);
    assert.equal(response.status, 503);
  });
});

const gateway = process.env.PREPROD_GATEWAY_URL;
test("live Preprod reads through the self-hosted relay gateway", {
  skip: !gateway && "PREPROD_GATEWAY_URL not set",
}, async () => {
  await withApp(koiosSubsetProvider({ baseUrl: gateway }), async (url) => {
    const params = await (
      await fetch(`${url}/api/v1/protocol-parameters`)
    ).json();
    assert.equal(params.ok, true);
    assert.equal(params.data.minFeeA, "44");
    const utxos = await (await fetch(`${url}/api/v1/utxos/${ADDRESS}`)).json();
    assert.equal(utxos.ok, true);
    assert.ok(utxos.data.utxos.length > 0);
    const first = utxos.data.utxos[0];
    const tx = await (await fetch(`${url}/api/v1/tx/${first.txHash}`)).json();
    assert.equal(tx.data.status, "confirmed");
    assert.ok(tx.data.confirmations >= 1);
  });
});
