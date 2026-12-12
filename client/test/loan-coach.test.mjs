import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adaText,
  COACH_SIZE,
  coachPicks,
  coachSummary,
  ratePercent,
  termText,
  utcMinute,
} from "../dist/features/assistant/coach.js";

const DAY = 86_400_000n;
const NOW = 1_767_225_600_000n; // 2026-01-01 00:00 UTC

let k = 0;
const offer = (principal, interest, extra = {}) => ({
  ref: `${(++k).toString(16).padStart(64, "a")}#0`,
  principal: String(principal),
  interest: String(interest),
  collateralLovelace: "20000000",
  durationMs: String(7n * DAY),
  maxProtection: "600",
  ...extra,
});

test("coach picks: the first three, with exact totals, rates, terms and maturity", () => {
  const ranked = [
    offer(2000, 40, { collateralLovelace: "45500000", maxProtection: "0" }),
    offer(1000, 30, { durationMs: String(14n * DAY) }),
    offer(1500, 75, { durationMs: String(36n * 3_600_000n) }),
    offer(1000, 90),
  ];
  const picks = coachPicks(ranked, NOW);
  assert.equal(picks.length, COACH_SIZE);
  assert.deepEqual(
    picks.map((p) => p.ref),
    ranked.slice(0, 3).map((o) => o.ref),
  );
  const [a, b, c] = picks;
  assert.equal(a.total, 2040n);
  assert.equal(a.rate, "2.00%");
  assert.equal(a.term, "7 days");
  assert.equal(a.maturityMs, NOW + 7n * DAY);
  assert.equal(a.collateralLovelace, 45_500_000n);
  assert.equal(a.maxProtection, 0n);
  assert.equal(b.total, 1030n);
  assert.equal(b.rate, "3.00%");
  assert.equal(b.term, "14 days");
  assert.equal(c.total, 1575n);
  assert.equal(c.rate, "5.00%");
  assert.equal(c.term, "1.5 days");
  // Only the lowest interest for each tUSDM is highlighted.
  assert.deepEqual(
    picks.map((p) => p.cheapest),
    [true, false, false],
  );
});

test("coach picks: equal rates share the cheapest mark; short lists stay short", () => {
  const tie = coachPicks(
    [offer(1000, 20), offer(3000, 60), offer(500, 15)],
    NOW,
  );
  assert.deepEqual(
    tie.map((p) => p.cheapest),
    [true, true, false],
  );
  assert.equal(coachPicks([offer(1000, 20)], NOW).length, 1);
  assert.deepEqual(coachPicks([], NOW), []);
});

test("figures are exact: large amounts, rounding and units", () => {
  const big = coachPicks(
    [offer("123456789012345678901", "1", { collateralLovelace: "1" })],
    NOW,
  )[0];
  assert.equal(big.total, 123456789012345678902n);
  assert.equal(big.rate, "0.00%");
  assert.equal(ratePercent("1", "3"), "33.33%");
  assert.equal(ratePercent("1", "8"), "12.50%");
  assert.equal(ratePercent("5", "0"), "–");
  assert.equal(adaText(1n), "0.000001");
  assert.equal(adaText(20_000_000n), "20");
  assert.equal(adaText("1234567890000"), "1,234,567.89");
  assert.equal(termText(DAY), "1 day");
  assert.equal(termText(DAY + DAY / 3n), "1.33 days");
  assert.equal(termText(30n * 60_000n), "30 min");
  assert.equal(termText(5n * 3_600_000n), "5 h");
  assert.equal(
    utcMinute(NOW + 7n * DAY + 90n * 60_000n),
    "2026-01-08 01:30 UTC",
  );
});

test("summary: none, fewer than three, or the top three of many", () => {
  assert.equal(
    coachSummary(0, 0, "1000", "tUSDM"),
    "No open offer lends at least 1,000 tUSDM right now.",
  );
  assert.equal(
    coachSummary(1, 1, "500", "tUSDM"),
    "Only 1 open offer lends at least 500 tUSDM right now; here it is.",
  );
  assert.equal(
    coachSummary(2, 2, "500", "tUSDM"),
    "Only 2 open offers lend at least 500 tUSDM right now; all are shown.",
  );
  assert.equal(
    coachSummary(3, 7, "1000.5", "tUSDM"),
    "The 3 cheapest of 7 open offers that lend at least 1,000 tUSDM, side by side.",
  );
});
