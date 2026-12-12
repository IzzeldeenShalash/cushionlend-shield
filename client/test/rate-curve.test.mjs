import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bestRates,
  bpsText,
  bucketOf,
  curvePoints,
  DAY_MS,
  dotSize,
  longestDays,
  protectionOf,
  rateAxis,
  rateBps,
  rateY,
  TERM_BUCKETS,
  tableOrder,
  termX,
} from "../dist/features/market/rate-curve.js";

const offer = (over = {}) => ({
  ref: `${"a".repeat(64)}#0`,
  lane: "native",
  principal: "1000",
  interest: "50",
  durationMs: String(30n * DAY_MS),
  minProtection: "0",
  maxProtection: "600",
  allowedBorrower: null,
  ...over,
});

test("the rate is exact basis points of principal, rounded down", () => {
  assert.equal(rateBps("250", "2000"), 1250n);
  // 71 / 750 = 9.4666…% → 946 bps.
  assert.equal(rateBps("71", "750"), 946n);
  assert.equal(rateBps("1", "3"), 3333n);
  assert.equal(rateBps("0", "1000"), 0n);
  assert.equal(rateBps("50", "0"), null);
  // Beyond Number's exact range the division stays exact.
  assert.equal(
    rateBps("123456789012345678901", "987654321098765432109"),
    1249n,
  );
  assert.equal(bpsText(1250n), "12.50%");
  assert.equal(bpsText(946n), "9.46%");
  assert.equal(bpsText(5n), "0.05%");
  assert.equal(bpsText(0n), "0.00%");
});

test("terms fall into four ranges, each holding its upper bound", () => {
  assert.deepEqual(
    TERM_BUCKETS.map((b) => b.id),
    ["week", "month", "quarter", "long"],
  );
  assert.equal(bucketOf(1n), "week");
  assert.equal(bucketOf(7n * DAY_MS), "week");
  assert.equal(bucketOf(7n * DAY_MS + 1n), "month");
  assert.equal(bucketOf(30n * DAY_MS), "month");
  assert.equal(bucketOf(31n * DAY_MS), "quarter");
  assert.equal(bucketOf(90n * DAY_MS), "quarter");
  assert.equal(bucketOf(90n * DAY_MS + 1n), "long");
  assert.equal(bucketOf(365n * DAY_MS), "long");
});

test("protection is required, optional or not allowed", () => {
  assert.equal(protectionOf(500n, 1000n), "required");
  assert.equal(protectionOf(0n, 600n), "optional");
  assert.equal(protectionOf(0n, 0n), "none");
});

test("offers without principal or term are left off the curve", () => {
  const points = curvePoints([
    offer({ ref: "a#0" }),
    offer({ ref: "b#0", principal: "0" }),
    offer({ ref: "c#0", durationMs: "0" }),
    offer({ ref: "d#0", allowedBorrower: "9".repeat(56), maxProtection: "0" }),
  ]);
  assert.deepEqual(
    points.map((p) => p.ref),
    ["a#0", "d#0"],
  );
  assert.equal(points[0].rateBps, 500n);
  assert.equal(points[0].bucket, "month");
  assert.equal(points[0].protection, "optional");
  assert.equal(points[1].private, true);
  assert.equal(points[1].protection, "none");
});

test("the best rate of each range is its lowest, empty ranges have none", () => {
  const points = curvePoints([
    offer({ ref: "a#0", principal: "2000", interest: "250" }),
    offer({
      ref: "b#0",
      principal: "1500",
      interest: "165",
      durationMs: String(60n * DAY_MS),
    }),
    offer({ ref: "c#0", principal: "1000", interest: "105" }),
    offer({ ref: "d#0", principal: "750", interest: "71" }),
    offer({
      ref: "e#0",
      principal: "100",
      interest: "1",
      durationMs: String(3n * DAY_MS),
    }),
  ]);
  const best = bestRates(points);
  assert.deepEqual(
    best.map((s) => [s.bucket.id, s.count, s.best?.ref ?? null]),
    [
      ["week", 1, "e#0"],
      ["month", 3, "d#0"],
      ["quarter", 1, "b#0"],
      ["long", 0, null],
    ],
  );
  assert.equal(best[1].best?.rateBps, 946n);
});

test("a private offer to someone else is shown but is never the best rate", () => {
  const mine = "9".repeat(56);
  const list = [
    offer({ ref: "a#0", principal: "2000", interest: "250" }),
    offer({ ref: "c#0", principal: "1000", interest: "105" }),
    offer({
      ref: "d#0",
      principal: "750",
      interest: "71",
      allowedBorrower: mine,
    }),
  ];
  const month = (points) =>
    bestRates(points).find((s) => s.bucket.id === "month");
  const anyone = curvePoints(list);
  assert.equal(anyone.length, 3);
  assert.equal(anyone[2].restricted, true);
  assert.equal(month(anyone).best?.ref, "c#0");
  assert.equal(month(anyone).count, 3);
  // To its own borrower it is open, and the best.
  const own = curvePoints(list, mine);
  assert.equal(own[2].restricted, false);
  assert.equal(own[2].private, true);
  assert.equal(month(own).best?.ref, "d#0");
  // A range holding only private offers to others has no best rate.
  const only = bestRates(curvePoints([list[2]]));
  assert.equal(only[1].count, 1);
  assert.equal(only[1].best, null);
});

test("at the same rate the larger principal is best, and order never depends on input", () => {
  const a = offer({ ref: "a#0", principal: "1000", interest: "100" });
  const b = offer({ ref: "b#0", principal: "2000", interest: "200" });
  const c = offer({ ref: "c#0", principal: "2000", interest: "200" });
  for (const list of [
    [a, b, c],
    [c, b, a],
    [b, a, c],
  ]) {
    const [month] = bestRates(curvePoints(list)).filter(
      (s) => s.bucket.id === "month",
    );
    assert.equal(month.best?.ref, "b#0");
  }
  const order = tableOrder(
    curvePoints([
      offer({ ref: "x#0", interest: "90", durationMs: String(100n * DAY_MS) }),
      a,
      offer({ ref: "y#0", interest: "10", durationMs: String(2n * DAY_MS) }),
      offer({ ref: "z#0", interest: "20" }),
    ]),
  );
  assert.deepEqual(
    order.map((p) => p.ref),
    ["y#0", "z#0", "a#0", "x#0"],
  );
});

test("each range takes a quarter of the axis and no dot sits on a border", () => {
  const longest = 180n;
  const x = (days) => termX(days * DAY_MS, longest);
  // Inside its quarter, with padding at both ends.
  assert.ok(x(1n) > 0 && x(1n) < 0.25);
  assert.ok(x(7n) < 0.25);
  assert.ok(x(8n) > 0.25 && x(30n) < 0.5);
  assert.ok(x(31n) > 0.5 && x(90n) < 0.75);
  assert.ok(x(91n) > 0.75 && x(180n) < 1);
  // Monotonic within and across ranges.
  const days = [1n, 3n, 7n, 8n, 20n, 30n, 31n, 60n, 90n, 91n, 120n, 180n];
  for (let i = 1; i < days.length; i++) assert.ok(x(days[i]) > x(days[i - 1]));
  // The longest term lands at the end of the last band.
  assert.ok(Math.abs(x(180n) - 0.975) < 1e-9);
  // A term past the axis end stays inside.
  assert.ok(Math.abs(termX(400n * DAY_MS, longest) - 0.975) < 1e-9);
});

test("the last range ends at the longest term rounded up to 30 days, at least 180", () => {
  assert.equal(longestDays([]), 180n);
  assert.equal(
    longestDays(curvePoints([offer({ durationMs: String(30n * DAY_MS) })])),
    180n,
  );
  assert.equal(
    longestDays(
      curvePoints([offer({ durationMs: String(200n * DAY_MS + 1n) })]),
    ),
    210n,
  );
});

test("the rate axis has a round step and room above the highest rate", () => {
  assert.deepEqual(rateAxis(1250n), { step: 500n, top: 1500n });
  assert.deepEqual(rateAxis(946n), { step: 250n, top: 1000n });
  assert.deepEqual(rateAxis(0n), { step: 100n, top: 100n });
  assert.deepEqual(rateAxis(9n), { step: 5n, top: 10n });
  for (const max of [1n, 7n, 10n, 99n, 100n, 333n, 2500n, 12_345n]) {
    const { step, top } = rateAxis(max);
    assert.ok(top > max, `top above ${max}`);
    assert.equal(top % step, 0n);
    assert.ok(top / step <= 6n, `few ticks for ${max}`);
  }
  assert.equal(rateY(0n, 1500n), 1);
  assert.equal(rateY(1500n, 1500n), 0);
  assert.equal(rateY(750n, 1500n), 0.5);
});

test("dot area grows with principal between the sizes", () => {
  assert.equal(dotSize(3000n, 3000n), 30);
  assert.equal(dotSize(0n, 3000n), 12);
  const quarter = dotSize(750n, 3000n);
  // sqrt(1/4) = 1/2 of the range above the minimum.
  assert.equal(quarter, 21);
  assert.ok(dotSize(1500n, 3000n) > quarter);
});
