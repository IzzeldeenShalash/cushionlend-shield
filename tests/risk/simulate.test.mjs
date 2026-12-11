// The Risk Lab API returns exactly the independent golden vectors
// (tests/risk/golden.py) at 12 places, documents itself and refuses scenarios
// outside protocol bounds without echoing them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Decimal } from "decimal.js";
import * as S from "../../server/dist/api/schemas.js";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const golden = JSON.parse(
  readFileSync(new URL("./golden.json", import.meta.url), "utf8"),
);
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  CLIENT_ORIGIN: "http://localhost:5173",
});

const fixed = (v) =>
  v === null
    ? null
    : typeof v === "string" && /^-?[\d.]+(E-?\d+)?$/i.test(v)
      ? new Decimal(v).toFixed(12, Decimal.ROUND_HALF_EVEN)
      : Array.isArray(v)
        ? v.map(fixed)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fixed(x)]))
          : v;

async function withApp(fn) {
  const server = createServer(
    createApp(config, {
      root,
      provider: null,
      read: null,
      builder: null,
      limits: { evaluate: 1000 },
    }),
  );
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((done) => server.close(done));
  }
}
const post = (url, body) =>
  fetch(`${url}/api/v1/simulate/lab`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("every golden scenario matches the API at 12 places", async () => {
  await withApp(async (url) => {
    for (const s of golden.scenarios) {
      const { status, body } = await post(url, s.input);
      assert.equal(status, 200, `${s.name}: ${JSON.stringify(body)}`);
      assert.ok(S.LabView.safeParse(body.data).success, s.name);
      const { principalValue: _p, ...point } = body.data.point;
      assert.deepEqual(fixed(point), fixed(s.point), s.name);
      assert.deepEqual(
        fixed(
          body.data.recovery.map((r) => ({
            adaPrice: r.adaPrice,
            unprotectedCoverage: r.unprotectedCoverage,
            protectedCoverage: r.protectedCoverage,
          })),
        ),
        fixed(s.recovery),
        s.name,
      );
      assert.deepEqual(fixed(body.data.payoff), fixed(s.payoff), s.name);
      assert.ok(body.data.assumptions.length >= 4);
    }
  });
});

test("scenarios outside the bounds are refused", async () => {
  const base = golden.scenarios[0].input;
  await withApp(async (url) => {
    const cases = [
      [{ ...base, principal: "106" }, 422],
      [
        {
          ...base,
          protectors: [{ remainingReserve: "106", premium: "1", costs: "0" }],
        },
        422,
      ],
      [{ ...base, protectors: Array(4).fill(base.protectors[0]) }, 400],
      [{ ...base, haircut: "1.5" }, 400],
      [{ ...base, adaPrice: "-1" }, 400],
      [{ ...base, principal: "1.5" }, 400],
      [{ ...base, extra: 1 }, 400],
    ];
    for (const [body, code] of cases) {
      const r = await post(url, body);
      assert.equal(r.status, code, JSON.stringify(body));
      assert.equal(r.body.ok, false);
      assert.ok(!JSON.stringify(r.body).includes('"106"'));
    }
    const spec = await fetch(`${url}/api/v1/openapi.json`).then((r) =>
      r.json(),
    );
    assert.ok(spec.paths["/api/v1/simulate/lab"].post);
  });
});
