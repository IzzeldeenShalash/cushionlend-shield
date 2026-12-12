import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ada,
  EARN_EXAMPLE,
  earn,
  money,
  percent,
  toScaled,
} from "../dist/features/earn/calculator.js";

const M = 1_000_000n;
const run = (over = {}) => {
  const out = earn({ ...EARN_EXAMPLE, ...over });
  assert.equal(out.ok, true, JSON.stringify(out.errors));
  return out.result;
};

test("the example: 5,000 at 5% for 45 days, 1,000 reserve, 12,500 ADA at 0.35", () => {
  const r = run();
  assert.equal(r.interest, 250n);
  assert.equal(r.debt, 5250n);
  assert.equal(r.termRateBp, 500n);
  // 250 × 365 / (5,000 × 45) = 40.555…% simple, rounded down.
  assert.equal(r.annualRateBp, 4055n);
  assert.equal(r.collateralValue, 4375n * M);
  assert.equal(r.recovered, 5375n * M);
  assert.equal(r.loss, 0n);
  assert.equal(r.surplus, 125n * M);
  assert.equal(r.unprotectedLoss, 875n * M);
  assert.equal(r.absorbed, 875n * M);
  assert.equal(r.coverageBp, 10238n);
  assert.equal(r.reserveCapped, false);
});

test("a lower price leaves a loss the reserve only partly absorbs", () => {
  const r = run({ adaPrice: "0.2" });
  // 12,500 × 0.2 = 2,500; + 1,000 = 3,500 against 5,250.
  assert.equal(r.collateralValue, 2500n * M);
  assert.equal(r.loss, 1750n * M);
  assert.equal(r.unprotectedLoss, 2750n * M);
  assert.equal(r.absorbed, 1000n * M);
  assert.equal(r.surplus, 0n);
  assert.equal(percent(r.coverageBp), "66.66%");
});

test("no protection: the loss is the unprotected loss", () => {
  for (const protection of ["", "0"]) {
    const r = run({ protection, adaPrice: "0.3" });
    assert.equal(r.reserve, 0n);
    assert.equal(r.loss, r.unprotectedLoss);
    assert.equal(r.loss, 1500n * M);
    assert.equal(r.absorbed, 0n);
  }
});

test("the reserve is capped at the debt, as the protocol requires", () => {
  const r = run({ protection: "9000", adaPrice: "0" });
  assert.equal(r.reserve, 5250n);
  assert.equal(r.reserveCapped, true);
  assert.equal(r.recovered, 5250n * M);
  assert.equal(r.loss, 0n);
  assert.equal(r.surplus, 0n);
  assert.equal(run({ protection: "5250" }).reserveCapped, false);
});

test("interest rounds down to whole tUSDM and the collateral value is exact", () => {
  const r = run({ principal: "999", rate: "3.33", days: "30" });
  // 999 × 3.33% = 33.2667 → 33.
  assert.equal(r.interest, 33n);
  assert.equal(r.debt, 1032n);
  const v = run({ collateral: "0.000001", adaPrice: "0.000001" });
  assert.equal(v.collateralValue, 0n);
  const w = run({ collateral: "1234.567891", adaPrice: "0.123456" });
  // 1,234,567,891 lovelace × 123,456 / 10^6 = 152,414,813.3… → 152,414,813.
  assert.equal(w.collateralValue, 152_414_813n);
});

test("large entries stay exact beyond the safe integer range", () => {
  const r = run({
    principal: "18000000000000000000",
    rate: "1",
    protection: "0",
  });
  assert.equal(r.interest, 180_000_000_000_000_000n);
  assert.equal(r.debt, 18_180_000_000_000_000_000n);
});

test("invalid entries are reported per field, nothing is computed", () => {
  const out = earn({
    principal: "0",
    rate: "1.234",
    days: "0",
    protection: "-1",
    collateral: "abc",
    adaPrice: "1e3",
  });
  assert.equal(out.ok, false);
  assert.deepEqual(Object.keys(out.errors).sort(), [
    "adaPrice",
    "collateral",
    "days",
    "principal",
    "protection",
    "rate",
  ]);
  assert.equal(earn({ ...EARN_EXAMPLE, days: "3651" }).ok, false);
  assert.equal(earn({ ...EARN_EXAMPLE, rate: "1000.01" }).ok, false);
  assert.equal(earn({ ...EARN_EXAMPLE, principal: "1.5" }).ok, false);
  assert.equal(
    earn({ ...EARN_EXAMPLE, principal: "18446744073709551616" }).ok,
    false,
  );
});

test("parsing and display helpers", () => {
  assert.equal(toScaled("12.5", 6), 12_500_000n);
  assert.equal(toScaled(" 7 ", 0), 7n);
  assert.equal(toScaled("7.", 2), 700n);
  assert.equal(toScaled(".5", 2), null);
  assert.equal(toScaled("1.2345678", 6), null);
  assert.equal(money(1_234_567_891n), "1,234.57");
  assert.equal(money(4_999n), "0.00");
  assert.equal(money(5_000n), "0.01");
  assert.equal(percent(4055n), "40.55%");
  assert.equal(percent(5n), "0.05%");
  assert.equal(ada(12_500_000_000n), "12,500");
  assert.equal(ada(1_500_000n), "1.5");
});
