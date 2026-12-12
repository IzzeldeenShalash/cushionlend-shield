import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alertReasons,
  breakEven,
  compare,
  coverage,
  decimalText,
  healthNotification,
  healthState,
  parsePrice,
  percentText,
  priceText,
  readAlertPrices,
  withAlertPrice,
} from "../dist/features/loans/health.js";

const LOAN = "c0".repeat(32);
// 1,050 tUSDM owed on 20 ADA, with 450 tUSDM of protector reserves.
const base = {
  debt: 1050n,
  collateralLovelace: 20_000_000n,
  reserve: 450n,
};
const p = (text) => {
  const f = parsePrice(text);
  assert.ok(f, text);
  return f;
};

test("prices are plain decimals read exactly", () => {
  assert.deepEqual(parsePrice("10"), { num: 10n, den: 1n });
  assert.deepEqual(parsePrice("0.85"), { num: 85n, den: 100n });
  assert.deepEqual(parsePrice(" 52.5 "), { num: 525n, den: 10n });
  for (const bad of ["", "-1", "1e3", "01", "1.", ".5", "abc", "1,5"])
    assert.equal(parsePrice(bad), null, bad);
});

test("break-even: debt over collateral, less reserves for the lender", () => {
  assert.equal(priceText(breakEven(base, "borrower")), "52.5");
  assert.equal(priceText(breakEven(base, "lender")), "30");
  // Reserves that cover the debt make the lender's break-even zero.
  assert.equal(
    priceText(breakEven({ ...base, reserve: 1050n }, "lender")),
    "0",
  );
  assert.equal(
    priceText(breakEven({ ...base, reserve: 5000n }, "lender")),
    "0",
  );
  // Shown rounded up, so the printed price is never below the true one.
  assert.equal(
    priceText(
      breakEven(
        { ...base, debt: 1n, collateralLovelace: 3_000_000n },
        "borrower",
      ),
    ),
    "0.3334",
  );
});

test("zero collateral: no price covers the debt", () => {
  const none = { ...base, collateralLovelace: 0n };
  assert.equal(breakEven(none, "borrower"), null);
  assert.equal(breakEven(none, "lender"), null);
  assert.equal(healthState(none, "borrower", p("1000")), "below");
  assert.equal(percentText(coverage(none, "lender", p("1000"))), "42.8%");
  // Unless the reserves alone cover it.
  const covered = { ...none, reserve: 2000n };
  assert.deepEqual(breakEven(covered, "lender"), { num: 0n, den: 1n });
  assert.equal(healthState(covered, "lender", p("0")), "healthy");
});

test("no remaining debt: settled, coverage undefined", () => {
  const paid = { ...base, debt: 0n };
  assert.deepEqual(breakEven(paid, "borrower"), { num: 0n, den: 1n });
  assert.equal(coverage(paid, "borrower", p("10")), null);
  assert.equal(healthState(paid, "lender", p("10")), "settled");
});

test("coverage and state at the reference price", () => {
  // At the Risk Lab's default of 10 tUSDM per ADA.
  assert.equal(percentText(coverage(base, "borrower", p("10"))), "19%");
  assert.equal(percentText(coverage(base, "lender", p("10"))), "61.9%");
  assert.equal(healthState(base, "borrower", p("10")), "below");
  // Exactly at break-even the claim still covers the debt: thin, not below.
  assert.equal(
    compare(coverage(base, "borrower", p("52.5")), { num: 1n, den: 1n }),
    0,
  );
  assert.equal(healthState(base, "borrower", p("52.5")), "thin");
  assert.equal(healthState(base, "borrower", p("52.4999")), "below");
  // A 25% cushion is healthy: 52.5 × 1.25 = 65.625.
  assert.equal(healthState(base, "borrower", p("65.625")), "healthy");
  assert.equal(healthState(base, "borrower", p("65.62")), "thin");
  assert.equal(healthState(base, "lender", p("30")), "thin");
  assert.equal(healthState(base, "lender", p("29.99")), "below");
  assert.equal(healthState(base, "lender", p("60")), "healthy");
});

test("partial repayment lowers debt and collateral together", () => {
  // 350 repaid: D' = 700, C' = ceil(20 ADA × 700 / 1050), R' = floor(450 × 700 / 1050).
  const after = { debt: 700n, collateralLovelace: 13_333_334n, reserve: 300n };
  assert.equal(priceText(breakEven(after, "borrower")), "52.5");
  assert.equal(priceText(breakEven(after, "lender")), "30");
  assert.equal(healthState(after, "borrower", p("52.5")), "thin");
});

test("rounding is directional and exact beyond the float range", () => {
  assert.equal(decimalText({ num: 2n, den: 3n }, 4, "down"), "0.6666");
  assert.equal(decimalText({ num: 2n, den: 3n }, 4, "up"), "0.6667");
  assert.equal(decimalText({ num: 5n, den: 1n }, 4, "up"), "5");
  assert.equal(
    decimalText({ num: 12_345_678n, den: 1n }, 2, "down"),
    "12,345,678",
  );
  // Just under 100% never shows as 100%.
  assert.equal(percentText({ num: 99_999n, den: 100_000n }), "99.9%");
  const big = 2n ** 64n;
  const f = breakEven(
    { debt: big, collateralLovelace: 1_000_000n, reserve: 0n },
    "borrower",
  );
  assert.equal(decimalText(f, 0, "down"), big.toLocaleString("en-US"));
});

test("settlement-asset decimals scale the debt", () => {
  // 1,050.000000 of a six-decimal asset over 20 ADA.
  const six = {
    debt: 1_050_000_000n,
    collateralLovelace: 20_000_000n,
    reserve: 0n,
    decimals: 6,
  };
  assert.equal(priceText(breakEven(six, "borrower")), "52.5");
  assert.equal(healthState(six, "borrower", p("52.5")), "thin");
});

test("alerts: at or below the user's price, or below break-even", () => {
  assert.deepEqual(alertReasons(base, "lender", p("40"), null), []);
  assert.deepEqual(alertReasons(base, "lender", p("40"), p("40")), [
    "threshold",
  ]);
  assert.deepEqual(alertReasons(base, "lender", p("40.01"), p("40")), []);
  assert.deepEqual(alertReasons(base, "lender", p("20"), null), ["break-even"]);
  assert.deepEqual(alertReasons(base, "borrower", p("10"), p("12")), [
    "threshold",
    "break-even",
  ]);
});

test("the alert notification states the assumption and dedupes by prices", () => {
  const n = healthNotification({
    loanId: LOAN,
    role: "borrower",
    reference: "10",
    threshold: "12",
    breakEven: breakEven(base, "borrower"),
    reasons: ["threshold", "break-even"],
    atMs: 5,
  });
  assert.equal(n.kind, "alert");
  assert.equal(n.id, `alert:${LOAN}:borrower:threshold+break-even:10:12`);
  assert.equal(n.title, "Collateral health alert");
  assert.equal(n.atMs, 5);
  assert.equal(n.txHash, null);
  assert.match(
    n.body,
    /^At your assumed price of 10 tUSDM per ADA \(an assumption, not a price feed\)/,
  );
  assert.match(n.body, /below the break-even of 52\.5 tUSDM per ADA/);
  assert.match(n.body, /at or below your alert price of 12 tUSDM per ADA\.$/);
  const lender = healthNotification({
    loanId: LOAN,
    role: "lender",
    reference: "1",
    threshold: null,
    breakEven: null,
    reasons: ["break-even"],
    atMs: 6,
  });
  assert.equal(lender.id, `alert:${LOAN}:lender:break-even:1:-`);
  assert.match(lender.body, /where no collateral covers the remaining debt\.$/);
});

test("saved alert prices: validated, set, cleared and bounded", () => {
  assert.deepEqual(readAlertPrices(null), {});
  assert.deepEqual(readAlertPrices("not json"), {});
  assert.deepEqual(readAlertPrices("[1]"), {});
  assert.deepEqual(
    readAlertPrices(
      JSON.stringify({ [LOAN]: "12.5", short: "3", ["ab".repeat(32)]: "x" }),
    ),
    { [LOAN]: "12.5" },
  );
  const one = withAlertPrice({}, LOAN, " 9 ");
  assert.deepEqual(one, { [LOAN]: "9" });
  assert.deepEqual(withAlertPrice(one, LOAN, null), {});
  let many = {};
  for (let i = 0; i < 60; i++)
    many = withAlertPrice(many, i.toString(16).padStart(64, "0"), "1");
  assert.equal(Object.keys(many).length, 50);
  assert.ok(!("0".repeat(64) in many));
});
