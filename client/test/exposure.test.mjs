import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bps,
  bpsText,
  CONCENTRATION_BPS,
  DAY_MS,
  exposure,
  WINDOWS,
  windowOf,
} from "../dist/features/protection/exposure.js";

const NOW = 1_800_000_000_000n;
const A = "a".repeat(56);
const B = "b".repeat(56);
const C = "c".repeat(56);
const loan = (id, borrower, days, reserve, premium, native = true) => ({
  loanId: id.repeat(64).slice(0, 64),
  borrower,
  maturityMs: String(NOW + BigInt(Math.round(days * 86_400_000))),
  native,
  reserve,
  premium,
});

test("windows by time to maturity, edges included", () => {
  assert.equal(windowOf(NOW, NOW), "matured");
  assert.equal(windowOf(NOW - 1n, NOW), "matured");
  assert.equal(windowOf(NOW + 1n, NOW), "week");
  assert.equal(windowOf(NOW + 7n * DAY_MS, NOW), "week");
  assert.equal(windowOf(NOW + 7n * DAY_MS + 1n, NOW), "month");
  assert.equal(windowOf(NOW + 30n * DAY_MS, NOW), "month");
  assert.equal(windowOf(NOW + 90n * DAY_MS, NOW), "quarter");
  assert.equal(windowOf(NOW + 90n * DAY_MS + 1n, NOW), "later");
  assert.deepEqual(
    WINDOWS.map((w) => w.id),
    ["matured", "week", "month", "quarter", "later"],
  );
});

test("basis points round down; text has two decimals", () => {
  assert.equal(bps(1n, 3n), 3333n);
  assert.equal(bps(2n, 3n), 6666n);
  assert.equal(bps(5n, 0n), 0n);
  assert.equal(bpsText(6666n), "66.66%");
  assert.equal(bpsText(10_000n), "100.00%");
  assert.equal(bpsText(5n), "0.05%");
  assert.equal(CONCENTRATION_BPS, 4000n);
});

test("per borrower and per window, shares, premiums and the worst case", () => {
  const e = exposure(
    [
      loan("1", A, 5, 600n, 30n),
      loan("2", A, 20, 200n, 12n),
      loan("3", B, 45, 150n, 9n),
      loan("4", C, -1, 50n, 4n),
      loan("5", C, 200, 999n, 99n, false),
    ],
    NOW,
  );
  assert.equal(e.total, 1000n);
  assert.equal(e.premiums, 55n);
  assert.equal(e.premiumBps, 550n);
  assert.equal(e.loans, 4);
  assert.equal(e.otherAsset, 1);
  assert.deepEqual(
    e.borrowers.map((b) => [
      b.borrower,
      b.loans,
      b.reserve,
      b.premium,
      b.shareBps,
      b.concentrated,
    ]),
    [
      [A, 2, 800n, 42n, 8000n, true],
      [B, 1, 150n, 9n, 1500n, false],
      [C, 1, 50n, 4n, 500n, false],
    ],
  );
  assert.deepEqual(
    e.windows.map((w) => [w.id, w.loans, w.reserve, w.shareBps]),
    [
      ["matured", 1, 50n, 500n],
      ["week", 1, 600n, 6000n],
      ["month", 1, 200n, 2000n],
      ["quarter", 1, 150n, 1500n],
      ["later", 0, 0n, 0n],
    ],
  );
  assert.deepEqual(e.warnings, [
    { kind: "concentration", borrower: A, shareBps: 8000n, reserve: 800n },
    { kind: "matured", loans: 1, reserve: 50n },
  ]);
  assert.deepEqual(e.worst, {
    borrower: A,
    loss: 800n,
    premiumsKept: 42n,
    net: -758n,
    remaining: 200n,
    shareBps: 8000n,
  });
});

test("exactly 40% is not flagged; just above is", () => {
  const at = exposure(
    [
      loan("1", A, 10, 400n, 0n),
      loan("2", B, 10, 300n, 0n),
      loan("3", C, 10, 300n, 0n),
    ],
    NOW,
  );
  assert.equal(at.borrowers[0].shareBps, 4000n);
  assert.equal(at.borrowers[0].concentrated, false);
  assert.equal(at.warnings.length, 0);
  const above = exposure(
    [loan("1", A, 10, 4001n, 0n), loan("2", B, 10, 5999n, 0n)],
    NOW,
  );
  assert.deepEqual(
    above.warnings.map((w) => [w.borrower, w.shareBps]),
    [
      [B, 5999n],
      [A, 4001n],
    ],
  );
});

test("one borrower is all of it; huge amounts stay exact", () => {
  const big = 123_456_789_012_345_678_901_234_567n;
  const e = exposure([loan("1", A, 3, big, 7n)], NOW);
  assert.equal(e.total, big);
  assert.equal(e.borrowers[0].shareBps, 10_000n);
  assert.equal(e.worst.net, 7n - big);
  assert.equal(e.worst.remaining, 0n);
  assert.equal(e.premiumBps, 0n);
});

test("ties sort by borrower; nothing at risk has no worst case", () => {
  const tie = exposure(
    [loan("1", B, 3, 10n, 0n), loan("2", A, 3, 10n, 0n)],
    NOW,
  );
  assert.deepEqual(
    tie.borrowers.map((b) => b.borrower),
    [A, B],
  );
  assert.equal(tie.worst.borrower, A);
  const none = exposure([], NOW);
  assert.equal(none.total, 0n);
  assert.equal(none.premiumBps, null);
  assert.equal(none.worst, null);
  assert.deepEqual(none.warnings, []);
  const zero = exposure([loan("1", A, 3, 0n, 5n)], NOW);
  assert.equal(zero.worst, null);
  assert.equal(zero.borrowers[0].concentrated, false);
});
