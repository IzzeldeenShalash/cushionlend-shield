import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../dist/app.js";
import { readServerConfig } from "../dist/config.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const base = {
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  KOIOS_API_TOKEN: "fixtureSecretTokenDoNotLeak",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
};

async function serve(env, fn) {
  const logged = [];
  const app = createApp(readServerConfig(env), {
    root,
    log: (error) => logged.push(error),
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(url, logged);
  } finally {
    await new Promise((done) => server.close(done));
  }
}

test("liveness and readiness are separate and expose no credentials", async () => {
  await serve(base, async (url) => {
    const live = await fetch(`${url}/health`);
    assert.equal(live.status, 200);
    const body = await live.json();
    assert.equal(body.ok, true);
    assert.deepEqual(body.data, {
      status: "ok",
      network: "preprod",
      provider: "koios",
    });
    assert.equal(body.meta.network, "preprod");
    assert.match(body.meta.requestId, /^[A-Za-z0-9-]{8,64}$/);
    const ready = await fetch(`${url}/health/ready`);
    assert.equal(ready.status, 200);
    const text = JSON.stringify(await ready.json());
    assert.doesNotMatch(text, /fixtureSecretTokenDoNotLeak/);
  });
});

test("readiness fails closed when the deployment manifest is missing", async () => {
  await serve(
    { ...base, DEPLOYMENT_MANIFEST: "deployments/absent-fixture.json" },
    async (url) => {
      const response = await fetch(`${url}/health/ready`);
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(body.ok, false);
      assert.equal(body.error.code, "PROVIDER_UNAVAILABLE");
      assert.equal(body.error.retryable, true);
    },
  );
});

test("unknown routes and malformed or oversized bodies use the sanitized envelope", async () => {
  await serve(base, async (url, logged) => {
    const missing = await fetch(`${url}/api/v1/unknown`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, "NOT_FOUND");
    for (const [body, status] of [
      ["{not json", 400],
      [JSON.stringify({ pad: "x".repeat(70_000) }), 413],
    ]) {
      const response = await fetch(`${url}/health`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      assert.equal(response.status, status);
      const text = await response.text();
      const parsed = JSON.parse(text);
      assert.equal(parsed.error.code, "INVALID_INPUT");
      assert.doesNotMatch(text, /at |node_modules|\\|stack/i);
    }
    assert.equal(logged.length, 0);
  });
});

test("security headers are set and the framework is not advertised", async () => {
  await serve(base, async (url) => {
    const response = await fetch(`${url}/health`, {
      headers: { "X-Request-Id": "bad id with spaces" },
    });
    assert.equal(response.headers.get("x-powered-by"), null);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(
      response.headers.get("content-security-policy"),
      /default-src 'none'/,
    );
    assert.notEqual(response.headers.get("x-request-id"), "bad id with spaces");
  });
});
