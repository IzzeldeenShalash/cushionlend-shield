import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DAY_MS,
  formatBp,
  MAX_RUNG_PRINCIPAL,
  mulDivRound,
  PRESETS,
  parseRateBp,
  planLadder,
  rungFromParams,
  rungHref,
  rungInterest,
  spacedTerms,
  splitExact,
  weightsFor,
} from "../dist/features/market/ladder.js";

const START = Date.UTC(2026, 11, 12, 9, 0, 0);
const sum = (xs) => xs.reduce((a, b) => a + b, 0n);
const base = {
  total: 3000n,
  termsDays: [7, 30, 90],
  rateBp: 800n,
  basis: "annual",
  collateralAda: 300n,
  startMs: START,
};

test("splitExact sums exactly to the total, leftovers to the largest remainders", () => {
  assert.deepEqual(splitExact(1000n, [1n, 1n, 1n]), [334n, 333n, 333n]);
  assert.deepEqual(splitExact(10n, [1n, 2n, 3n, 4n]), [1n, 2n, 3n, 4n]);
  assert.deepEqual(splitExact(11n, [1n, 1n, 1n, 1n, 1n, 1n]), [
    2n,
    2n,
    2n,
    2n,
    2n,
    1n,
  ]);
  assert.deepEqual(splitExact(0n, [1n, 1n]), [0n, 0n]);
  // Above JavaScript's safe integers, still exact.
  const big = 18_446_744_073_709_551_615n;
  assert.equal(sum(splitExact(big, [3n, 5n, 7n])), big);
  for (let t = 0n; t < 200n; t += 7n)
    for (const w of [
      [1n, 1n],
      [1n, 2n, 3n],
      [5n, 1n, 1n, 9n],
      weightsFor(6, "longer"),
    ])
      assert.equal(sum(splitExact(t, w)), t);
  assert.throws(() => splitExact(10n, []), RangeError);
  assert.throws(() => splitExact(10n, [1n, 0n]), RangeError);
  assert.throws(() => splitExact(-1n, [1n]), RangeError);
});

test("weights: even, more on shorter, more on longer", () => {
  assert.deepEqual(weightsFor(3), [1n, 1n, 1n]);
  assert.deepEqual(weightsFor(3, "shorter"), [3n, 2n, 1n]);
  assert.deepEqual(weightsFor(4, "longer"), [1n, 2n, 3n, 4n]);
});

test("rates parse to basis points and read back", () => {
  assert.equal(parseRateBp("8"), 800n);
  assert.equal(parseRateBp("7.5"), 750n);
  assert.equal(parseRateBp("12.25"), 1225n);
  assert.equal(parseRateBp("0"), 0n);
  for (const bad of ["", "-1", "1.234", "abc", "1e2", ".5", "12345"])
    assert.equal(parseRateBp(bad), null, bad);
  assert.equal(formatBp(800n), "8%");
  assert.equal(formatBp(750n), "7.5%");
  assert.equal(formatBp(1225n), "12.25%");
  assert.equal(formatBp(5n), "0.05%");
});

test("interest: per term or simple annual, rounded half up", () => {
  assert.equal(mulDivRound(1n, 1n, 2n), 1n);
  assert.equal(mulDivRound(1n, 1n, 3n), 0n);
  assert.equal(rungInterest(1000n, 500n, 30, "term"), 50n);
  // 1,000 × 8% × 30/365 = 6.575… → 7
  assert.equal(rungInterest(1000n, 800n, 30, "annual"), 7n);
  // 1,000 × 8% × 90/365 = 19.72… → 20
  assert.equal(rungInterest(1000n, 800n, 90, "annual"), 20n);
  // 1,000 × 8% × 7/365 = 1.534… → 2
  assert.equal(rungInterest(1000n, 800n, 7, "annual"), 2n);
  // Exactly a half rounds up: 5 × 10% = 0.5 → 1
  assert.equal(rungInterest(5n, 1000n, 1, "term"), 1n);
  assert.equal(rungInterest(1000n, 0n, 365, "annual"), 0n);
});

test("a 7/30/90 ladder: amounts, interest, collateral, maturities and totals", () => {
  const plan = planLadder(base);
  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.rungs.map((r) => [
      r.termDays,
      r.principal,
      r.interest,
      r.collateralAda,
    ]),
    [
      [7, 1000n, 2n, 100n],
      [30, 1000n, 7n, 100n],
      [90, 1000n, 20n, 100n],
    ],
  );
  assert.deepEqual(
    plan.rungs.map((r) => r.maturityMs),
    [START + 7 * DAY_MS, START + 30 * DAY_MS, START + 90 * DAY_MS],
  );
  assert.deepEqual(plan.totals, {
    principal: 3000n,
    interest: 29n,
    repay: 3029n,
    collateralAda: 300n,
  });
  assert.deepEqual(
    plan.rungs.map((r) => r.repay),
    [1002n, 1007n, 1020n],
  );
});

test("uneven totals and weights still sum exactly; collateral follows principal", () => {
  const plan = planLadder({
    ...base,
    total: 1001n,
    termsDays: [7, 14, 21, 28],
    weighting: "shorter",
    collateralAda: 103n,
    basis: "term",
    rateBp: 250n,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.rungs.map((r) => r.principal),
    [401n, 300n, 200n, 100n],
  );
  assert.equal(plan.totals.principal, 1001n);
  assert.equal(plan.totals.collateralAda, 103n);
  assert.deepEqual(
    plan.rungs.map((r) => r.collateralAda),
    [41n, 31n, 21n, 10n],
  );
  // Same rate for every term: 2.5% each.
  assert.deepEqual(
    plan.rungs.map((r) => r.interest),
    [10n, 8n, 5n, 3n],
  );
});

test("per-rung rates override the target rate; blanks keep it", () => {
  const plan = planLadder({
    ...base,
    basis: "term",
    rungRatesBp: [100n, null, 1000n],
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.rungs.map((r) => [r.rateBp, r.interest]),
    [
      [100n, 10n],
      [800n, 80n],
      [1000n, 100n],
    ],
  );
});

test("collateral is optional", () => {
  const plan = planLadder({ ...base, collateralAda: null });
  assert.equal(plan.ok, true);
  assert.equal(plan.totals.collateralAda, null);
  assert.equal(plan.rungs[0].collateralAda, null);
});

test("refused ladders say why", () => {
  const no = (input, pattern) => {
    const plan = planLadder({ ...base, ...input });
    assert.equal(plan.ok, false);
    assert.match(plan.error, pattern);
  };
  no({ termsDays: [30] }, /2 to 6 rungs/);
  no({ termsDays: [1, 2, 3, 4, 5, 6, 7] }, /2 to 6 rungs/);
  no({ termsDays: [30, 7, 90] }, /longer than the one before/);
  no({ termsDays: [7, 7] }, /longer than the one before/);
  no({ termsDays: [7, 400] }, /1 to 365 whole days/);
  no({ termsDays: [0, 7] }, /1 to 365 whole days/);
  no({ total: 0n }, /above zero/);
  no({ total: 2n }, /cannot give 3 offers of at least 1/);
  no({ total: 30n, minPrincipal: 20n }, /cannot give 3 offers of at least 20/);
  // Weighted toward the longer rungs, the first rung falls below 10.
  no(
    {
      total: 60n,
      minPrincipal: 10n,
      termsDays: [7, 14, 21, 28, 35],
      weighting: "longer",
    },
    /Rung 1 would lend 4, below the minimum of 10/,
  );
  no({ total: MAX_RUNG_PRINCIPAL * 3n + 3n }, /the most one offer holds/);
  no({ collateralAda: 5n }, /at least 2 ADA each/);
  no(
    { total: 1000n, weighting: "shorter", collateralAda: 7n },
    /Rung 3 would ask under 2 ADA/,
  );
  no({ rateBp: -1n }, /cannot be negative/);
});

test("presets and spaced terms", () => {
  assert.deepEqual(PRESETS[0].days, [7, 30, 90]);
  for (const p of PRESETS)
    assert.equal(planLadder({ ...base, termsDays: [...p.days] }).ok, true);
  assert.deepEqual(spacedTerms(4, 7, 7), [7, 14, 21, 28]);
  assert.deepEqual(spacedTerms(3, 30, 0), [30, 30, 30]);
});

test("each rung opens the offer form with its own terms, and is read back", () => {
  const plan = planLadder(base);
  const href = rungHref(plan.rungs[1], 3);
  assert.equal(
    href,
    "/app/market/new?principal=1000&interest=7&days=30&collateral=100&from=ladder&rung=2-of-3",
  );
  const params = new URL(href, "https://x.example").searchParams;
  assert.deepEqual(rungFromParams(params), { index: 2, of: 3 });
  assert.equal(
    rungHref(planLadder({ ...base, collateralAda: null }).rungs[0], 3).includes(
      "collateral",
    ),
    false,
  );
  assert.equal(rungFromParams(new URLSearchParams("rung=1-of-3")), null);
  assert.equal(
    rungFromParams(new URLSearchParams("from=ladder&rung=4-of-3")),
    null,
  );
  assert.equal(rungFromParams(new URLSearchParams("from=ladder&rung=x")), null);
});
