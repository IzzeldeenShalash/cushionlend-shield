import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adaOf,
  borrowerFromParams,
  bpsText,
  describeRequest,
  enterpriseAddress,
  expiresText,
  isExpectedCancel,
  isExpectedPost,
  keyOfAddress,
  maxInterest,
  offerPath,
  pctToBps,
  requestMessage,
  validateRequest,
} from "../dist/features/requests/board.js";
import {
  alertInput,
  alertStorageKey,
  describeAlert,
  emptyAlerts,
  findNewRequestMatches,
  MAX_ALERTS,
  matchesAlert,
  parseAlertState,
  rateAtLeast,
  recordRequestMatches,
  requestNotification,
  validateAlert,
} from "../dist/features/requests/request-alerts.js";

const KEY = "ab".repeat(28);
const ADDRESS =
  "addr_test1vz46h2at4w46h2at4w46h2at4w46h2at4w46h2at4w46h2cw5nyuy";
const NONCE = "0f".repeat(32);
const ID = "c1".repeat(16);
const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

const TERMS = {
  principal: "1000",
  maxRateBps: 400,
  termDays: 30,
  maxCollateralAda: "1500",
  wantsProtection: true,
  expiryDays: 7,
};

const request = (o = {}) => ({
  requestId: ID,
  borrower: KEY,
  borrowerAddress: ADDRESS,
  principal: "1000",
  maxRateBps: 400,
  maxInterest: "40",
  termDays: 30,
  maxCollateralLovelace: "1500000000",
  wantsProtection: true,
  createdAt: new Date(NOW - DAY).toISOString(),
  expiresAt: new Date(NOW + 6 * DAY).toISOString(),
  ...o,
});

/* ------------------------------------------------------------ signing */

test("the wallet signs the exact post text, naming every term", () => {
  assert.equal(
    requestMessage("post", TERMS, NONCE),
    `Post my CushionLend loan request: 1000 tUSDM for 30 days, up to 4.00% interest for the term, up to 1500 ADA collateral, protection wanted, open for 7 days. One-time code: ${NONCE}`,
  );
  assert.equal(
    requestMessage(
      "post",
      {
        ...TERMS,
        termDays: 1,
        expiryDays: 1,
        maxRateBps: 5,
        wantsProtection: false,
      },
      NONCE,
    ),
    `Post my CushionLend loan request: 1000 tUSDM for 1 day, up to 0.05% interest for the term, up to 1500 ADA collateral, protection not needed, open for 1 day. One-time code: ${NONCE}`,
  );
  assert.equal(
    requestMessage("cancel", ID, NONCE),
    `Cancel my CushionLend loan request ${ID}. One-time code: ${NONCE}`,
  );
});

test("any other text from the server is refused before signing", () => {
  const ok = requestMessage("post", TERMS, NONCE);
  assert.equal(isExpectedPost(TERMS, NONCE, ok), true);
  // Other terms, another nonce, extra text, a malformed nonce.
  assert.equal(
    isExpectedPost({ ...TERMS, principal: "1001" }, NONCE, ok),
    false,
  );
  assert.equal(isExpectedPost(TERMS, "ab".repeat(32), ok), false);
  assert.equal(isExpectedPost(TERMS, NONCE, `${ok}\nAnd more`), false);
  const upper = NONCE.toUpperCase();
  assert.equal(
    isExpectedPost(TERMS, upper, requestMessage("post", TERMS, upper)),
    false,
  );
  const cancel = requestMessage("cancel", ID, NONCE);
  assert.equal(isExpectedCancel(ID, NONCE, cancel), true);
  assert.equal(isExpectedCancel("d2".repeat(16), NONCE, cancel), false);
  assert.equal(isExpectedCancel(ID, NONCE, ok), false);
});

/* --------------------------------------------------------------- form */

test("rates are exact basis points with at most two decimals", () => {
  assert.deepEqual(
    ["4", "4.5", "4.25", "0.01", "100", "4.", "4.255", "-1", "abc", ""].map(
      pctToBps,
    ),
    [400, 450, 425, 1, 10_000, null, null, null, null, null],
  );
  assert.deepEqual([400, 450, 5, 10_000, 1].map(bpsText), [
    "4.00",
    "4.50",
    "0.05",
    "100.00",
    "0.01",
  ]);
});

test("the post form gives exact terms or field errors", () => {
  const input = {
    principal: " 01000 ",
    maxRatePct: "4",
    termDays: "30",
    maxCollateralAda: "1500",
    wantsProtection: true,
    expiryDays: "7",
  };
  assert.deepEqual(validateRequest(input), { errors: {}, terms: TERMS });
  const { errors, terms } = validateRequest({
    principal: "0",
    maxRatePct: "100.01",
    termDays: "366",
    maxCollateralAda: "1",
    wantsProtection: false,
    expiryDays: "31",
  });
  assert.equal(terms, undefined);
  assert.deepEqual(Object.keys(errors).sort(), [
    "expiryDays",
    "maxCollateralAda",
    "maxRatePct",
    "principal",
    "termDays",
  ]);
  assert.equal(
    validateRequest({ ...input, principal: "1000000000001" }).errors.principal,
    "Enter a whole amount between 1 and 1,000,000,000,000 tUSDM.",
  );
  assert.ok(validateRequest({ ...input, maxRatePct: "0" }).errors.maxRatePct);
  assert.equal(
    validateRequest({ ...input, principal: "1000000000000" }).terms?.principal,
    "1000000000000",
  );
});

test("the most interest is floored from exact integers", () => {
  assert.equal(maxInterest("1000", 400), "40");
  assert.equal(maxInterest("999", 333), "33");
  // 999,999,999,999 × 333 ÷ 10,000 = 33,299,999,999.9667.
  assert.equal(maxInterest("999999999999", 333), "33299999999");
  assert.equal(maxInterest("1000000000000", 10_000), "1000000000000");
});

test("a request reads as one line and counts down to expiry", () => {
  assert.equal(
    describeRequest(request()),
    "1,000 tUSDM for 30 days · up to 4.00% for the term · up to 1,500 ADA collateral · protection wanted",
  );
  assert.equal(
    describeRequest(request({ termDays: 1, wantsProtection: false })),
    "1,000 tUSDM for 1 day · up to 4.00% for the term · up to 1,500 ADA collateral · no protection needed",
  );
  const at = new Date(NOW + 6 * DAY + 5 * 3_600_000).toISOString();
  assert.equal(expiresText(at, NOW), "Expires in 6 days");
  assert.equal(
    expiresText(new Date(NOW + DAY).toISOString(), NOW),
    "Expires in 1 day",
  );
  assert.equal(
    expiresText(new Date(NOW + 5 * 3_600_000).toISOString(), NOW),
    "Expires in 5 hours",
  );
  assert.equal(
    expiresText(new Date(NOW + 60_000).toISOString(), NOW),
    "Expires within the hour",
  );
  assert.equal(expiresText(new Date(NOW).toISOString(), NOW), "Expired");
  assert.equal(adaOf("1500999999"), "1500");
});

/* ------------------------------------------------------ private offers */

test("a private offer link carries the request's terms for review", () => {
  const path = offerPath(request({ maxRateBps: 333, principal: "999" }));
  const [route, query] = path.split("?");
  assert.equal(route, "/app/market/new");
  const q = new URLSearchParams(query);
  assert.deepEqual(Object.fromEntries(q), {
    principal: "999",
    interest: "33",
    collateral: "1500",
    days: "30",
    borrower: KEY,
    borrowerAddress: ADDRESS,
    from: "request",
    request: ID,
  });
  assert.deepEqual(borrowerFromParams(q), {
    key: KEY,
    address: ADDRESS,
    requestId: ID,
  });
});

test("the form shows a record only for an address of the named borrower", () => {
  const q = (o) => new URLSearchParams(o);
  assert.equal(borrowerFromParams(q({})), null);
  assert.equal(borrowerFromParams(q({ borrower: "zz" })), null);
  // The assistant's private offer: a key, no address.
  assert.deepEqual(borrowerFromParams(q({ borrower: KEY })), {
    key: KEY,
    address: null,
    requestId: null,
  });
  // An address of another key is not shown as this borrower's record.
  assert.equal(
    borrowerFromParams(
      q({ borrower: "12".repeat(28), borrowerAddress: ADDRESS }),
    )?.address,
    null,
  );
});

test("a payment key is read from a checked Preprod key-hash address", () => {
  assert.equal(keyOfAddress(ADDRESS), KEY);
  // And a key alone gives its enterprise address, the same credential.
  assert.equal(enterpriseAddress(KEY), ADDRESS);
  for (let i = 0; i < 20; i++) {
    const key = (i * 7919 + 13)
      .toString(16)
      .padStart(4, "0")
      .slice(-4)
      .repeat(14);
    assert.equal(keyOfAddress(enterpriseAddress(key)), key);
  }
  assert.throws(() => enterpriseAddress("xyz"), RangeError);
  // A base address: the payment part is the key.
  assert.equal(
    keyOfAddress(
      "addr_test1qz46h2at4w46h2at4w46h2at4w46h2at4w46h2at4w46h2cjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfqjg5nrs",
    ),
    KEY,
  );
  for (const bad of [
    // A script address, a mainnet header, a mainnet prefix.
    "addr_test1wz46h2at4w46h2at4w46h2at4w46h2at4w46h2at4w46h2c8u0yty",
    "addr_test1vx46h2at4w46h2at4w46h2at4w46h2at4w46h2at4w46h2cwxr4ur",
    "addr1vx46h2at4w46h2at4w46h2at4w46h2at4w46h2at4w46h2c4u8cnp",
    // One changed character breaks the checksum.
    `${ADDRESS.slice(0, -1)}z`,
    "",
  ])
    assert.equal(keyOfAddress(bad), null, bad);
});

/* -------------------------------------------------------------- alerts */

const ALERT = {
  id: "a1",
  minPrincipal: "500",
  maxPrincipal: "2000",
  maxTermDays: "30",
  minRatePct: "3.5",
  createdAt: 0,
};
const ctx = { viewer: "77".repeat(28), nowMs: NOW };

test("alert rates compare as exact fractions", () => {
  // 4.00% >= 3.5%; 3.50% >= 3.5%; 3.49% < 3.5%.
  assert.equal(rateAtLeast(400, "3.5"), true);
  assert.equal(rateAtLeast(350, "3.5"), true);
  assert.equal(rateAtLeast(349, "3.5"), false);
  // 3.4999% needs more than whole basis points: 350 bps meets it, 349 not.
  assert.equal(rateAtLeast(350, "3.4999"), true);
  assert.equal(rateAtLeast(349, "3.4901"), false);
  assert.equal(rateAtLeast(349, "3.49"), true);
  assert.equal(rateAtLeast(0, "0"), true);
});

test("a request matches only within every bound", () => {
  assert.equal(matchesAlert(request(), ALERT, ctx), true);
  const no = (o, why) =>
    assert.equal(matchesAlert(request(o), ALERT, ctx), false, why);
  no({ principal: "499" }, "below the minimum");
  no({ principal: "2001" }, "above the maximum");
  no({ termDays: 31 }, "too long");
  no({ maxRateBps: 349 }, "too cheap");
  no({ borrower: ctx.viewer }, "the viewer's own");
  no({ expiresAt: new Date(NOW).toISOString() }, "expired");
  no({ principal: "x" }, "malformed");
  // Edges are inclusive.
  assert.equal(
    matchesAlert(
      request({ principal: "2000", termDays: 30, maxRateBps: 350 }),
      ALERT,
      ctx,
    ),
    true,
  );
  // No upper amount: any amount from the minimum.
  assert.equal(
    matchesAlert(
      request({ principal: "1000000000000" }),
      { ...ALERT, maxPrincipal: null },
      ctx,
    ),
    true,
  );
});

test("each new matching request notifies once, ever", () => {
  const a = request({ requestId: "a".repeat(32) });
  const b = request({ requestId: "b".repeat(32), principal: "9999" });
  const c = request({ requestId: "c".repeat(32), termDays: 7 });
  const alerts = [ALERT, { ...ALERT, id: "a2", maxPrincipal: null }];
  const found = findNewRequestMatches([a, b, c], alerts, [], ctx);
  assert.deepEqual(
    found.map((f) => [f.request.requestId[0], f.alertId]),
    [
      ["a", "a1"],
      ["b", "a2"],
      ["c", "a1"],
    ],
  );
  let state = recordRequestMatches(
    { ...emptyAlerts(), alerts },
    found,
    NOW + 1,
  );
  assert.equal(state.matches.length, 3);
  assert.deepEqual(state.seen, [a.requestId, b.requestId, c.requestId]);
  // The next refresh: nothing new.
  const again = findNewRequestMatches([a, b, c], alerts, state.seen, ctx);
  assert.deepEqual(again, []);
  assert.equal(recordRequestMatches(state, again, NOW + 2), state);
  // A new one arrives.
  const d = request({ requestId: "d".repeat(32) });
  state = recordRequestMatches(
    state,
    findNewRequestMatches([d, a], alerts, state.seen, ctx),
    NOW + 3,
  );
  assert.equal(state.matches[0]?.requestId, d.requestId);
  assert.equal(state.matches.length, 4);
});

test("a match becomes a request notification linking to the board", () => {
  const [m] = recordRequestMatches(
    emptyAlerts(),
    [{ request: request({ maxRateBps: 450 }), alertId: "a1" }],
    NOW,
  ).matches;
  const n = requestNotification(m, "tUSDM");
  assert.deepEqual(n, {
    id: `request:${ID}`,
    kind: "request",
    loanId: ID,
    role: "lender",
    title: "Matching request",
    body: "A borrower asks for 1,000 tUSDM for 30 days, up to 4.50% for the term. It matches your request alert.",
    txHash: null,
    blockHeight: null,
    atMs: NOW,
    rolledBack: false,
    href: `/app/requests?request=${ID}`,
  });
});

test("alert criteria are validated and described", () => {
  assert.deepEqual(
    validateAlert({
      minPrincipal: "0500",
      maxPrincipal: "",
      maxTermDays: "30",
      minRatePct: "3.5",
    }),
    {
      errors: {},
      criteria: {
        minPrincipal: "500",
        maxPrincipal: null,
        maxTermDays: "30",
        minRatePct: "3.5",
      },
    },
  );
  const bad = validateAlert({
    minPrincipal: "1000",
    maxPrincipal: "999",
    maxTermDays: "0",
    minRatePct: "100.5",
  });
  assert.deepEqual(Object.keys(bad.errors).sort(), [
    "maxPrincipal",
    "maxTermDays",
    "minRatePct",
  ]);
  assert.ok(
    validateAlert({ ...alertInput(ALERT), minRatePct: "x" }).errors.minRatePct,
  );
  assert.equal(
    describeAlert(ALERT, "tUSDM"),
    "500 to 2,000 tUSDM · up to 30 days · at least 3.5% for the term",
  );
  assert.equal(
    describeAlert({ ...ALERT, maxPrincipal: null, maxTermDays: "1" }, "tUSDM"),
    "At least 500 tUSDM · up to 1 day · at least 3.5% for the term",
  );
});

test("stored alerts are read field by field under their own key", () => {
  assert.equal(
    alertStorageKey("preprod", ADDRESS),
    `shield.request-alerts.v1:preprod:${ADDRESS}`,
  );
  // The offer watch's key is separate.
  assert.notEqual(
    alertStorageKey("preprod", ADDRESS),
    `shield.offer-watch.v1:preprod:${ADDRESS}`,
  );
  const state = parseAlertState({
    alerts: [
      ALERT,
      { ...ALERT, id: "bad id!" },
      { ...ALERT, id: "a3", minRatePct: "abc" },
      ...Array.from({ length: MAX_ALERTS + 2 }, (_, i) => ({
        ...ALERT,
        id: `x${i}`,
      })),
    ],
    seen: [ID, ID, "nope", 7],
    matches: [
      {
        requestId: ID,
        alertId: "a1",
        principal: "1000",
        maxRateBps: 400,
        termDays: 30,
        atMs: NOW,
      },
      { requestId: ID, alertId: "a1", principal: "-1" },
    ],
  });
  assert.equal(state.alerts.length, MAX_ALERTS);
  assert.equal(state.alerts[0]?.id, "a1");
  assert.deepEqual(state.seen, [ID]);
  assert.equal(state.matches.length, 1);
  assert.deepEqual(parseAlertState(null), emptyAlerts());
  assert.deepEqual(parseAlertState("[]"), emptyAlerts());
});
