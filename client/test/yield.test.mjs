import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bpsText,
  compareAnnualized,
  compareReturn,
  DAY_MS,
  positionYield,
  signedText,
} from "../dist/features/positions/yield.js";

const NOW = 1_800_000_000_000n;

const loan = (over = {}) => ({
  remainingDebt: "2100",
  remainingCollateralLovelace: "20000000",
  maturityMs: String(NOW + 20n * DAY_MS),
  protectors: [{ remainingReserve: "250" }, { remainingReserve: "200" }],
  ...over,
});

test("a lender position pays the remaining debt if repaid", () => {
  const y = positionYield(
    { role: "lender", index: null, price: "1980" },
    loan(),
    NOW,
  );
  assert.equal(y.payoff, 2100n);
  assert.equal(y.gain, 120n);
  // 120 / 1980 = 6.0606…% → 606 bps, rounded down.
  assert.equal(y.gainBps, 606n);
  assert.equal(y.daysLeft, 20n);
  assert.equal(y.matured, false);
  // 120 / 1980 × 365 / 20 = 110.606…% → 11060 bps.
  assert.equal(y.annualBps, 11_060n);
  assert.equal(bpsText(y.annualBps), "+110.60%");
  // At default: the collateral and every remaining reserve, in kind.
  assert.deepEqual(y.atDefault, {
    tokens: 450n,
    lovelace: 20_000_000n,
    tokenGain: 450n - 1980n,
  });
  assert.equal(y.reserveAtRisk, 0n);
});

test("a protector slot pays its remaining reserve, and loses it on default", () => {
  const y = positionYield(
    { role: "protector", index: 1, price: "190" },
    loan(),
    NOW,
  );
  assert.equal(y.payoff, 200n);
  assert.equal(y.gain, 10n);
  assert.equal(y.gainBps, 526n);
  // 10 / 190 × 365 / 20 = 96.052…% → 9605 bps.
  assert.equal(y.annualBps, 9_605n);
  assert.equal(y.reserveAtRisk, 200n);
  assert.deepEqual(y.atDefault, { tokens: 0n, lovelace: 0n, tokenGain: -190n });
});

test("a slot the agreement does not have gives no figures", () => {
  assert.equal(
    positionYield({ role: "protector", index: 2, price: "1" }, loan(), NOW),
    null,
  );
  assert.equal(
    positionYield({ role: "protector", index: null, price: "1" }, loan(), NOW),
    null,
  );
});

test("a price above the payoff is a negative return, rounded down", () => {
  const y = positionYield(
    { role: "lender", index: null, price: "2900" },
    loan({ remainingDebt: "2763" }),
    NOW,
  );
  assert.equal(y.gain, -137n);
  // −137 / 2900 = −4.7241…% → −473 bps (down, never flattering).
  assert.equal(y.gainBps, -473n);
  assert.ok(y.annualBps < 0n);
  assert.equal(bpsText(y.gainBps), "−4.73%");
  assert.equal(signedText(y.gain), "−137");
});

test("past maturity: no annualized figure and zero days left", () => {
  const y = positionYield(
    { role: "lender", index: null, price: "1000" },
    loan({ maturityMs: String(NOW - DAY_MS) }),
    NOW,
  );
  assert.equal(y.matured, true);
  assert.equal(y.daysLeft, 0n);
  assert.equal(y.annualBps, null);
  // The repaid figures stay exact even though repayment is no longer possible.
  assert.equal(y.gain, 1100n);
  const atMaturity = positionYield(
    { role: "lender", index: null, price: "1000" },
    loan({ maturityMs: String(NOW) }),
    NOW,
  );
  assert.equal(atMaturity.matured, true);
  assert.equal(atMaturity.annualBps, null);
});

test("less than a day left counts as one day; amounts beyond 2^53 stay exact", () => {
  const y = positionYield(
    { role: "lender", index: null, price: "9007199254740993" },
    loan({
      remainingDebt: "9007199254740995",
      maturityMs: String(NOW + 3_600_000n),
    }),
    NOW,
  );
  assert.equal(y.daysLeft, 1n);
  assert.equal(y.gain, 2n);
  assert.equal(y.payoff, 9_007_199_254_740_995n);
});

test("a zero price has no return share", () => {
  const y = positionYield(
    { role: "lender", index: null, price: "0" },
    loan(),
    NOW,
  );
  assert.equal(y.gainBps, null);
  assert.equal(y.annualBps, null);
  assert.equal(bpsText(null), "—");
});

test("sorting by return and annualized: highest first, missing last", () => {
  const at = (price, maturityDays) =>
    positionYield(
      { role: "lender", index: null, price },
      loan({ maturityMs: String(NOW + BigInt(maturityDays) * DAY_MS) }),
      NOW,
    );
  const short = at("2000", 5); // +5.00% in 5 days
  const long = at("1900", 60); // +10.52% in 60 days
  const matured = at("1500", -1);
  const rows = [matured, null, short, long];
  assert.deepEqual(
    [...rows].sort((a, b) => compareReturn(a, b)),
    [matured, long, short, null],
  );
  // Annualized favours the short loan; the matured one has no figure.
  const byYear = [...rows].sort((a, b) => compareAnnualized(a, b));
  assert.equal(byYear[0], short);
  assert.equal(byYear[1], long);
  assert.equal(compareAnnualized(matured, null, -1), -1);
});
