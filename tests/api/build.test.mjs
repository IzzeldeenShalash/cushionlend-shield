// Unsigned marketplace build endpoints: input bounds, error mapping, no
// caching, no logging of bodies, and graceful absence of the builder.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as S from "../../server/dist/api/schemas.js";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import { builderError } from "../../server/dist/services/builder.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  PORT: "4999",
  LOG_LEVEL: "silent",
});
const ADDRESS =
  "addr_test1vqmrp70xsp7rt8x8cwexkz28ehdh7nxc84ualtmd8g0n7zqjyu57r";
const SCRIPT_ADDRESS =
  "addr_test1wqzq0utuxuwq3c9shyw8ca2d3cml9r6983l5netg4sxxp2sm3zrkc";
const REF = `${"a".repeat(64)}#0`;
const wallet = {
  changeAddress: ADDRESS,
  funding: [REF],
  collateral: [],
  maxFee: "2000000",
};
const terms = {
  principal: "100",
  interest: "5",
  collateralLovelace: "10000000",
  durationMs: "86400000",
  expiryMs: "1893456000000",
  minProtection: "0",
  maxProtection: "50",
  maxPremium: "2",
  depositLovelace: "3000000",
  allowedBorrower: null,
};
const BUILT = {
  cbor: "84a0a0f5f6",
  bodyHash: "b".repeat(64),
  validity: { lowerSlot: 1, upperSlot: 91 },
  vaultAddress: SCRIPT_ADDRESS,
  principalUnit: `${"c".repeat(56)}74555344`,
  ref: `${"b".repeat(64)}#0`,
};

function fakeBuilder(fail) {
  const calls = [];
  const run = async (name, args) => {
    calls.push({ name, args });
    if (fail) throw builderError(fail);
    return BUILT;
  };
  return {
    calls,
    postOffer: (w, t) => run("postOffer", [w, t]),
    postProtection: (w, r) => run("postProtection", [w, r]),
    cancel: (role, w, target) => run(`cancel-${role}`, [w, target]),
    accept: (w, a) => run("accept", [w, a]),
    repay: (w, l) => run("repay", [w, l]),
    claim: (w, l) => run("claim", [w, l]),
    partial: (w, l, p) => run("partial", [w, l, p]),
    refinance: (w, l, a) => run("refinance", [w, l, a]),
    assign: (w, l, pos, price) => run("assign", [w, l, pos, price]),
  };
}

async function withApp(builder, fn, logs = []) {
  const server = createServer(
    createApp(config, {
      root,
      provider: null,
      builder,
      limits: { evaluate: 50 },
      log: (error) => logs.push(String(error?.stack ?? error)),
    }),
  );
  server.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

const post = async (url, body) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { response, body: await response.json() };
};

test("a valid offer request reaches the builder with exact integers and is not cached", async () => {
  const builder = fakeBuilder();
  await withApp(builder, async (url) => {
    const { response, body } = await post(`${url}/api/v1/build/offer`, {
      wallet,
      terms,
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.ok(S.BuildView.safeParse(body.data).success);
    const [w, t] = builder.calls[0].args;
    assert.equal(w.maxFee, 2_000_000n);
    assert.deepEqual(w.funding, [{ txHash: "a".repeat(64), outputIndex: 0 }]);
    assert.equal(t.principal, 100n);
    assert.equal(t.deposit_lovelace, 3_000_000n);
    assert.deepEqual(t.allowed_borrower, { kind: "None" });
    assert.deepEqual(t.seed_ref, { kind: "None" });
  });
});

test("protection and cancel requests carry the exact offer reference", async () => {
  const builder = fakeBuilder();
  await withApp(builder, async (url) => {
    const p = await post(`${url}/api/v1/build/protection`, {
      wallet,
      offerRef: `${"d".repeat(64)}#1`,
      termsHash: "e".repeat(64),
      reserve: "50",
      premium: "2",
      expiryMs: "1893456000000",
      depositLovelace: "3000000",
    });
    assert.equal(p.response.status, 200);
    assert.deepEqual(builder.calls[0].args[1].lenderOffer, {
      txHash: "d".repeat(64),
      outputIndex: 1,
    });
    assert.equal(builder.calls[0].args[1].expectedTermsHash, "e".repeat(64));
    for (const role of ["offer", "protection"]) {
      const c = await post(`${url}/api/v1/build/${role}-cancel`, {
        wallet,
        target: REF,
      });
      assert.equal(c.response.status, 200);
    }
    assert.deepEqual(
      builder.calls.map((c) => c.name),
      ["postProtection", "cancel-offer", "cancel-protection"],
    );
  });
});

test("malformed, unbounded or hostile build inputs never reach the builder", async () => {
  const builder = fakeBuilder();
  await withApp(builder, async (url) => {
    const bad = [
      { wallet, terms: { ...terms, principal: "-1" } },
      { wallet, terms: { ...terms, principal: "1e9" } },
      { wallet, terms: { ...terms, extra: "x" } },
      { wallet: { ...wallet, maxFee: "100" }, terms },
      { wallet: { ...wallet, maxFee: "9000000" }, terms },
      { wallet: { ...wallet, funding: [] }, terms },
      { wallet: { ...wallet, funding: Array(41).fill(REF) }, terms },
      { wallet: { ...wallet, collateral: [REF] }, terms },
      { wallet: { ...wallet, changeAddress: SCRIPT_ADDRESS }, terms },
      { wallet: { ...wallet, changeAddress: "addr1qmainnet" }, terms },
      { wallet: { ...wallet, changeAddress: { $gt: "" } }, terms },
      { wallet, terms: { ...terms, allowedBorrower: "<script>" } },
      // Raw JSON text: an object literal's __proto__ would set the prototype.
      `{"wallet":${JSON.stringify(wallet)},"terms":${JSON.stringify(terms)},"__proto__":{"polluted":true}}`,
    ];
    for (const body of bad) {
      const r = await post(`${url}/api/v1/build/offer`, body);
      assert.equal(
        r.response.status,
        400,
        String(JSON.stringify(body)).slice(0, 80),
      );
      assert.equal(r.body.error.code, "INVALID_INPUT");
      assert.doesNotMatch(JSON.stringify(r.body), /<script>/);
    }
    const target = await post(`${url}/api/v1/build/offer-cancel`, {
      wallet,
      target: "https://example.invalid",
    });
    assert.equal(target.response.status, 400);
  });
  assert.equal(builder.calls.length, 0);
});

test("builder failures map to MCP error codes without leaking detail", async () => {
  const cases = [
    [
      Object.assign(new Error("Yaci op: http (HTTP 429)."), {
        name: "ProviderError",
        code: "http",
        status: 429,
      }),
      503,
      "PROVIDER_RATE_LIMIT",
      true,
    ],
    [
      Object.assign(new Error("x"), {
        name: "ProviderError",
        code: "unavailable",
      }),
      503,
      "PROVIDER_UNAVAILABLE",
      true,
    ],
    [
      Object.assign(new Error("x"), {
        name: "ProviderError",
        code: "script-rejection",
      }),
      422,
      "EVALUATION_FAILED",
      false,
    ],
    [
      new Error("Planned UTxO is unavailable or spent."),
      409,
      "UTXO_SPENT",
      true,
    ],
    [
      new Error("Protection requires a live, unexpired lender offer."),
      409,
      "UTXO_SPENT",
      true,
    ],
    [
      new Error("Insufficient approved funding or lawful wallet change."),
      422,
      "INSUFFICIENT_FUNDS",
      false,
    ],
    [
      new RangeError(
        "Posting requires a valid interval ending by the offer expiry.",
      ),
      422,
      "OFFER_EXPIRED",
      false,
    ],
    [
      new TypeError(
        "The cancellation wallet must be controlled by the lender.",
      ),
      403,
      "INVALID_WITNESS",
      false,
    ],
    [
      new TypeError("Invalid lender offer terms or value."),
      400,
      "INVALID_INPUT",
      false,
    ],
    [
      new Error("secret internal detail at /home/x/key.json"),
      500,
      "INTERNAL_ERROR",
      false,
    ],
  ];
  for (const [error, status, code, retryable] of cases) {
    const logs = [];
    await withApp(
      fakeBuilder(error),
      async (url) => {
        const r = await post(`${url}/api/v1/build/offer`, { wallet, terms });
        assert.equal(r.response.status, status, code);
        assert.equal(r.body.error.code, code);
        assert.equal(r.body.error.retryable, retryable);
        assert.doesNotMatch(
          JSON.stringify(r.body),
          /secret internal|key\.json|HTTP 429/,
        );
      },
      logs,
    );
    assert.ok(logs.every((line) => !line.includes(BUILT.cbor)));
  }
});

test("without a builder the endpoints say so and every other route still works", async () => {
  await withApp(null, async (url) => {
    const r = await post(`${url}/api/v1/build/offer`, { wallet, terms });
    assert.equal(r.response.status, 503);
    assert.equal(r.body.error.code, "FEATURE_NOT_VERIFIED");
    assert.equal(r.body.error.retryable, true);
    const health = await fetch(`${url}/health`);
    assert.equal(health.status, 200);
  });
});

test("build requests share the evaluation limit", async () => {
  const server = createServer(
    createApp(config, {
      root,
      provider: null,
      builder: fakeBuilder(),
      limits: { evaluate: 3 },
    }),
  );
  server.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const statuses = [];
    for (let i = 0; i < 5; i++)
      statuses.push(
        (await post(`${url}/api/v1/build/offer`, { wallet, terms })).response
          .status,
      );
    assert.deepEqual(statuses.slice(0, 3), [200, 200, 200]);
    assert.equal(statuses[4], 429);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

const P = (n) => n.toString(16).padStart(2, "0").repeat(28);
const acceptance = {
  offerRef: `${"d".repeat(64)}#0`,
  termsHash: "e".repeat(64),
  stateDeposit: "4200000",
  protections: [
    {
      ref: `${"c".repeat(64)}#0`,
      protector: P(0x33),
      reserve: "300",
      premium: "20",
    },
    {
      ref: `${"c".repeat(64)}#1`,
      protector: P(0x44),
      reserve: "200",
      premium: "10",
    },
  ],
};
const loan = {
  loanRef: `${"9".repeat(64)}#0`,
  loanId: "ab".repeat(32),
  version: "2",
};

test("agreement requests reach the builder with exact references and integers", async () => {
  const builder = fakeBuilder();
  await withApp(builder, async (url) => {
    assert.equal(
      (await post(`${url}/api/v1/build/accept`, { wallet, acceptance }))
        .response.status,
      200,
    );
    for (const action of ["repay", "claim"])
      assert.equal(
        (await post(`${url}/api/v1/build/${action}`, { wallet, loan })).response
          .status,
        200,
      );
    assert.equal(
      (
        await post(`${url}/api/v1/build/partial`, {
          wallet,
          loan,
          payment: "550",
        })
      ).response.status,
      200,
    );
    assert.equal(
      (
        await post(`${url}/api/v1/build/refinance`, {
          wallet,
          loan,
          acceptance,
        })
      ).response.status,
      200,
    );
  });
  const [accept, repay, claim, partial, refinance] = builder.calls;
  assert.deepEqual(accept.args[1].offer, {
    txHash: "d".repeat(64),
    outputIndex: 0,
  });
  assert.equal(accept.args[1].stateDeposit, 4_200_000n);
  assert.deepEqual(
    accept.args[1].protections.map((p) => [p.protector, p.reserve, p.premium]),
    [
      [P(0x33), 300n, 20n],
      [P(0x44), 200n, 10n],
    ],
  );
  assert.deepEqual(repay.args[1], {
    ref: { txHash: "9".repeat(64), outputIndex: 0 },
    loanId: "ab".repeat(32),
    version: 2n,
  });
  assert.equal(claim.name, "claim");
  assert.equal(partial.args[2], 550n);
  assert.equal(refinance.args[1].version, 2n);
  assert.equal(refinance.args[2].protections.length, 2);
});

test("hostile or malformed agreement requests never reach the builder", async () => {
  const builder = fakeBuilder();
  await withApp(builder, async (url) => {
    const four = {
      ...acceptance,
      protections: [0x33, 0x44, 0x55, 0x66].map((n, i) => ({
        ref: `${"c".repeat(64)}#${i}`,
        protector: P(n),
        reserve: "1",
        premium: "0",
      })),
    };
    const sameProvider = {
      ...acceptance,
      protections: acceptance.protections.map((p) => ({
        ...p,
        protector: P(0x33),
      })),
    };
    const sameRef = {
      ...acceptance,
      protections: acceptance.protections.map((p) => ({
        ...p,
        ref: acceptance.offerRef,
      })),
    };
    const bad = [
      ["accept", { wallet, acceptance: four }],
      ["accept", { wallet, acceptance: sameProvider }],
      ["accept", { wallet, acceptance: sameRef }],
      ["accept", { wallet, acceptance: { ...acceptance, stateDeposit: "-1" } }],
      ["accept", { wallet, acceptance: { ...acceptance, extra: 1 } }],
      ["repay", { wallet, loan: { ...loan, loanId: "zz" } }],
      ["claim", { wallet, loan: { ...loan, loanRef: { $ne: null } } }],
      ["partial", { wallet, loan, payment: "0" }],
      ["partial", { wallet, loan, payment: "1.5" }],
      ["refinance", { wallet, loan }],
    ];
    for (const [action, body] of bad) {
      const r = await post(`${url}/api/v1/build/${action}`, body);
      assert.equal(
        r.response.status,
        400,
        `${action} ${JSON.stringify(body).slice(0, 90)}`,
      );
      assert.equal(r.body.error.code, "INVALID_INPUT");
    }
  });
  assert.equal(builder.calls.length, 0);
});

test("agreement builder failures map to MCP codes", async () => {
  const cases = [
    [
      new Error(
        "The requested agreement ID or version does not match the live loan.",
      ),
      409,
      "UTXO_SPENT",
    ],
    [
      new Error("Refinance requires the approved live agreement version."),
      409,
      "UTXO_SPENT",
    ],
    [
      new RangeError("The default interval must start at or after maturity."),
      422,
      "MATURITY_BOUNDARY",
    ],
    [
      new RangeError("The repayment interval must end by maturity."),
      422,
      "MATURITY_BOUNDARY",
    ],
    [
      new TypeError("Default claim requires the lender key."),
      403,
      "INVALID_WITNESS",
    ],
    [
      new TypeError("Acceptance requires a live funded protection commitment."),
      409,
      "UTXO_SPENT",
    ],
    [
      new Error("Insufficient approved funding or lawful wallet change."),
      422,
      "INSUFFICIENT_FUNDS",
    ],
    [
      new RangeError("The new principal must cover the old debt."),
      422,
      "INSUFFICIENT_FUNDS",
    ],
    [
      new RangeError("Refinance must end by the old maturity."),
      422,
      "MATURITY_BOUNDARY",
    ],
    [
      new Error("The requested position ID or version is stale."),
      409,
      "UTXO_SPENT",
    ],
    [
      new TypeError("The buyer must have a distinct payment key."),
      400,
      "INVALID_INPUT",
    ],
    [
      new RangeError("The assignment interval must end by maturity."),
      422,
      "MATURITY_BOUNDARY",
    ],
  ];
  for (const [error, status, code] of cases)
    await withApp(fakeBuilder(error), async (url) => {
      const r = await post(`${url}/api/v1/build/claim`, { wallet, loan });
      assert.equal(r.response.status, status, error.message);
      assert.equal(r.body.error.code, code);
    });
});

test("assignment requests carry the exact position and purchase", async () => {
  const builder = fakeBuilder();
  await withApp(builder, async (url) => {
    for (const position of [
      { kind: "lender" },
      { kind: "protector", index: 2 },
    ])
      assert.equal(
        (
          await post(`${url}/api/v1/build/assign`, {
            wallet,
            loan,
            position,
            purchase: "1500000",
          })
        ).response.status,
        200,
      );
    for (const body of [
      { wallet, loan, position: { kind: "lender" }, purchase: "0" },
      {
        wallet,
        loan,
        position: { kind: "protector", index: 3 },
        purchase: "1",
      },
      { wallet, loan, position: { kind: "protector" }, purchase: "1" },
      { wallet, loan, position: { kind: "borrower" }, purchase: "1" },
      { wallet, loan, position: { kind: "lender", index: 0 }, purchase: "1" },
      { wallet, loan, position: { kind: "lender" }, purchase: "-1" },
      { wallet, loan, position: { kind: "lender" } },
    ]) {
      const r = await post(`${url}/api/v1/build/assign`, body);
      assert.equal(r.response.status, 400, JSON.stringify(body.position));
      assert.equal(r.body.error.code, "INVALID_INPUT");
    }
  });
  assert.equal(builder.calls.length, 2);
  const [lender, protector] = builder.calls;
  assert.deepEqual(lender.args[2], { kind: "lender" });
  assert.equal(lender.args[3], 1_500_000n);
  assert.deepEqual(protector.args[2], { kind: "protector", index: 2 });
  assert.equal(protector.args[1].version, 2n);
});
