import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountText,
  FLOW_VIEWS,
  flowAssets,
  flowOf,
  flowTotals,
  monthKey,
  monthLabel,
  monthlyFlows,
  netIncome,
  presentKinds,
} from "../dist/features/portfolio/monthly-flows.js";

const at = (iso) => Date.parse(iso);
const row = (o) => ({
  atMs: at("2026-03-10T12:00:00Z"),
  loanId: "a".repeat(64),
  role: "lender",
  event: "interest earned",
  asset: "tUSDM",
  amount: 0n,
  txHash: "b".repeat(64),
  ...o,
});

test("each accounting event maps to one kind of flow, or none", () => {
  const kind = (event, role) => flowOf({ event, role });
  assert.equal(kind("interest earned", "lender"), "interest");
  assert.equal(kind("premium received", "protector"), "premiumIn");
  assert.equal(kind("premium paid", "borrower"), "premiumOut");
  for (const e of ["partial repayment", "full repayment", "refinance"]) {
    assert.equal(kind(e, "borrower"), "repaidOut");
    assert.equal(kind(e, "lender"), "repaidIn");
    assert.equal(kind(e, "protector"), "reserveBack");
  }
  assert.equal(kind("default claim", "lender"), "claimIn");
  assert.equal(kind("default claim", "borrower"), "claimOut");
  assert.equal(kind("default claim", "protector"), "claimOut");
  // Capital put in is not a flow back.
  assert.equal(kind("origination", "lender"), null);
  assert.equal(kind("position sale", "lender"), null);
  // The two views never share a kind.
  const income = new Set(FLOW_VIEWS.income);
  assert.ok(FLOW_VIEWS.principal.every((k) => !income.has(k)));
});

test("months are UTC calendar months", () => {
  assert.equal(monthKey(at("2026-01-31T23:59:59.999Z")), "2026-01");
  assert.equal(monthKey(at("2026-02-01T00:00:00.000Z")), "2026-02");
  assert.equal(monthKey(at("2025-12-31T23:30:00-02:00")), "2026-01");
  assert.equal(monthLabel("2026-09"), "September 2026");
  assert.equal(monthLabel("2026-09", true), "Sep");
});

test("rows sum exactly per month and kind, with empty months filled", () => {
  const big = 9_007_199_254_740_993n; // above Number.MAX_SAFE_INTEGER
  const rows = [
    row({ atMs: at("2025-11-03T00:00:00Z"), amount: big }),
    row({ atMs: at("2025-11-30T23:59:59Z"), amount: 2n }),
    row({
      atMs: at("2025-11-15T00:00:00Z"),
      event: "premium received",
      role: "protector",
      amount: 15n,
    }),
    row({
      atMs: at("2026-02-01T00:00:00Z"),
      event: "premium paid",
      role: "borrower",
      amount: -7n,
    }),
  ];
  const months = monthlyFlows(rows, "tUSDM");
  assert.deepEqual(
    months.map((m) => m.month),
    ["2025-11", "2025-12", "2026-01", "2026-02"],
  );
  const [nov, dec, , feb] = months;
  assert.equal(nov.sums.interest, big + 2n);
  assert.equal(nov.sums.premiumIn, 15n);
  assert.equal(nov.counts.interest, 2);
  assert.equal(dec.counts.interest, 0);
  assert.equal(dec.sums.interest, 0n);
  assert.equal(feb.sums.premiumOut, -7n);
  assert.equal(netIncome(nov), big + 17n);
  assert.equal(netIncome(feb), -7n);
  const total = flowTotals(months);
  assert.equal(total.sums.interest, big + 2n);
  assert.equal(netIncome(total), big + 10n);
});

test("a lender's repayment stays out of income: nothing is counted twice", () => {
  // A repaid loan: the closing row carries principal and interest, and the
  // interest also has its own row.
  const closed = at("2026-04-02T10:00:00Z");
  const rows = [
    row({ atMs: closed, event: "full repayment", amount: 1050n }),
    row({ atMs: closed, event: "interest earned", amount: 50n }),
    row({
      atMs: at("2026-03-01T00:00:00Z"),
      event: "origination",
      amount: -1000n,
    }),
  ];
  const [m] = monthlyFlows(rows, "tUSDM");
  assert.equal(m.month, "2026-04");
  assert.equal(netIncome(m), 50n);
  assert.equal(m.sums.repaidIn, 1050n);
  // The origination is not charted, so it does not open an earlier month.
  assert.equal(monthlyFlows(rows, "tUSDM").length, 1);
  assert.deepEqual(presentKinds([m], "income"), ["interest"]);
  assert.deepEqual(presentKinds([m], "principal"), ["repaidIn"]);
});

test("unstated amounts are counted, never summed", () => {
  const rows = [
    row({ event: "partial repayment", role: "borrower", amount: null }),
    row({ event: "partial repayment", role: "borrower", amount: -300n }),
    row({ event: "partial repayment", role: "lender", amount: null }),
  ];
  const [m] = monthlyFlows(rows, "tUSDM");
  assert.equal(m.sums.repaidOut, -300n);
  assert.equal(m.counts.repaidOut, 2);
  assert.equal(m.unstated.repaidOut, 1);
  assert.equal(m.sums.repaidIn, 0n);
  assert.equal(m.unstated.repaidIn, 1);
  assert.deepEqual(presentKinds([m], "principal"), ["repaidIn", "repaidOut"]);
});

test("assets are never mixed", () => {
  const rows = [
    row({ event: "default claim", amount: 5_000_000n, asset: "ADA" }),
    row({ event: "default claim", amount: 40n }),
    row({ event: "origination", amount: -1n, asset: "OTHER" }),
  ];
  assert.deepEqual(flowAssets(rows), ["ADA", "tUSDM"]);
  assert.equal(monthlyFlows(rows, "ADA")[0].sums.claimIn, 5_000_000n);
  assert.equal(monthlyFlows(rows, "tUSDM")[0].sums.claimIn, 40n);
  assert.deepEqual(monthlyFlows(rows, "OTHER"), []);
  assert.deepEqual(monthlyFlows([], "tUSDM"), []);
});

test("amounts print exactly, signed and grouped", () => {
  assert.equal(amountText(-8400n, 0), "−8,400");
  assert.equal(amountText(15n, 0), "+15");
  assert.equal(amountText(0n, 0), "0");
  assert.equal(amountText(1_234_567_890n, 6), "+1,234.56789");
  assert.equal(amountText(-5_000_000n, 6), "−5");
  assert.equal(amountText(1050n, 0, false), "1,050");
  assert.equal(amountText(9_007_199_254_740_993n, 0), "+9,007,199,254,740,993");
});
