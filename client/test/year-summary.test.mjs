import assert from "node:assert/strict";
import { test } from "node:test";
import {
  rowsInYear,
  summaryYears,
  yearChoices,
  yearCsv,
  yearFileName,
  yearOf,
  yearSummary,
} from "../dist/features/portfolio/year-summary.js";
import { CSV_HEADER } from "../dist/features/report/accounting.js";

const at = (iso) => Date.parse(iso);
let n = 0;
const row = (o) => ({
  atMs: at("2026-03-10T12:00:00Z"),
  loanId: "a".repeat(64),
  role: "lender",
  event: "interest earned",
  asset: "tUSDM",
  amount: 0n,
  txHash: (n++).toString(16).padStart(64, "0"),
  ...o,
});

// A year of a wallet that lends, borrows and protects, across two years.
const L1 = "1".repeat(64);
const L2 = "2".repeat(64);
const B1 = "3".repeat(64);
const P1 = "4".repeat(64);
const P2 = "5".repeat(64);
const ROWS = [
  // 2025: a loan funded, repaid in 2026.
  row({
    atMs: at("2025-12-20T10:00:00Z"),
    loanId: L1,
    event: "origination",
    amount: -1000n,
  }),
  row({
    atMs: at("2026-01-15T10:00:00Z"),
    loanId: L1,
    event: "full repayment",
    amount: 1050n,
  }),
  row({
    atMs: at("2026-01-15T10:00:00Z"),
    loanId: L1,
    event: "interest earned",
    amount: 50n,
  }),
  // 2026: a loan funded that defaults; ADA and tokens claimed.
  row({
    atMs: at("2026-02-01T00:00:00Z"),
    loanId: L2,
    event: "origination",
    amount: -2000n,
  }),
  row({
    atMs: at("2026-05-01T00:00:00Z"),
    loanId: L2,
    event: "partial repayment",
    amount: 500n,
  }),
  row({
    atMs: at("2026-06-01T00:00:00Z"),
    loanId: L2,
    event: "default claim",
    asset: "ADA",
    amount: 4_000_000_000n,
  }),
  row({
    atMs: at("2026-06-01T00:00:00Z"),
    loanId: L2,
    event: "default claim",
    amount: 250n,
  }),
  // 2026: borrowing with a premium paid, a partial with no stated amount.
  row({
    atMs: at("2026-03-01T00:00:00Z"),
    loanId: B1,
    role: "borrower",
    event: "origination",
    amount: 1500n,
  }),
  row({
    atMs: at("2026-03-01T00:00:00Z"),
    loanId: B1,
    role: "borrower",
    event: "premium paid",
    amount: -22n,
  }),
  row({
    atMs: at("2026-04-01T00:00:00Z"),
    loanId: B1,
    role: "borrower",
    event: "partial repayment",
    amount: null,
  }),
  row({
    atMs: at("2026-12-31T23:59:59Z"),
    loanId: B1,
    role: "borrower",
    event: "full repayment",
    amount: -1000n,
  }),
  // 2026: protection, one released, one forfeited at default.
  row({
    atMs: at("2026-02-10T00:00:00Z"),
    loanId: P1,
    role: "protector",
    event: "origination",
    amount: -300n,
  }),
  row({
    atMs: at("2026-02-10T00:00:00Z"),
    loanId: P1,
    role: "protector",
    event: "premium received",
    amount: 18n,
  }),
  row({
    atMs: at("2026-04-10T00:00:00Z"),
    loanId: P1,
    role: "protector",
    event: "full repayment",
    amount: 300n,
  }),
  row({
    atMs: at("2026-07-10T00:00:00Z"),
    loanId: P2,
    role: "protector",
    event: "premium received",
    amount: 12n,
  }),
  row({
    atMs: at("2026-09-10T00:00:00Z"),
    loanId: P2,
    role: "protector",
    event: "default claim",
    amount: -200n,
  }),
  // 2027: a lender position bought.
  row({
    atMs: at("2027-01-01T00:00:00Z"),
    loanId: L2.replace(/2/g, "6"),
    event: "position sale",
    amount: -900n,
  }),
];

test("years are UTC calendar years", () => {
  assert.equal(yearOf(at("2026-12-31T23:59:59Z")), 2026);
  assert.equal(yearOf(at("2027-01-01T00:00:00Z")), 2027);
  assert.deepEqual(summaryYears(ROWS), [2027, 2026, 2025]);
  assert.deepEqual(yearChoices(ROWS, 2028), [2028, 2027, 2026, 2025]);
  assert.deepEqual(yearChoices([], 2026), [2026]);
  assert.equal(rowsInYear(ROWS, 2025).length, 1);
  assert.equal(rowsInYear(ROWS, 2027).length, 1);
  assert.equal(rowsInYear(ROWS, 2026).length, ROWS.length - 2);
});

test("income is interest and premiums only; principal is never added in", () => {
  const s = yearSummary(ROWS, 2026);
  assert.equal(s.year, 2026);
  assert.equal(s.events, ROWS.length - 2);
  assert.deepEqual(
    s.assets.map((a) => a.asset),
    ["tUSDM", "ADA"],
  );
  const t = s.assets[0];
  assert.equal(t.sums.interest, 50n);
  assert.equal(t.sums.premiumIn, 30n);
  assert.equal(t.sums.premiumOut, -22n);
  // Net income: 50 + 30 − 22, never the 1,050 repayment or the claims.
  assert.equal(t.netIncome, 58n);
  // Principal flows, each apart.
  assert.equal(t.sums.repaidIn, 1550n);
  assert.equal(t.sums.repaidOut, -1000n);
  assert.equal(t.sums.reserveBack, 300n);
  assert.equal(t.sums.claimIn, 250n);
  assert.equal(t.sums.claimOut, -200n);
  // The partial repayment with no amount is counted, not summed.
  assert.equal(t.counts.repaidOut, 2);
  assert.equal(t.unstated.repaidOut, 1);
  // ADA is its own asset: the claimed collateral in lovelace.
  const ada = s.assets[1];
  assert.equal(ada.sums.claimIn, 4_000_000_000n);
  assert.equal(ada.netIncome, 0n);
});

test("loans by role: started, closed and touched in the year", () => {
  const s = yearSummary(ROWS, 2026);
  // L1 started in 2025 and closed in 2026; L2 started and defaulted in 2026.
  assert.deepEqual(s.loans.lender, { started: 1, closed: 2, touched: 2 });
  assert.deepEqual(s.loans.borrower, { started: 1, closed: 1, touched: 1 });
  // P2's start is not in the rows (no stated origination): touched only.
  assert.deepEqual(s.loans.protector, { started: 1, closed: 2, touched: 2 });
  const y27 = yearSummary(ROWS, 2027);
  // A bought position counts as a loan started, never as income.
  assert.deepEqual(y27.loans.lender, { started: 1, closed: 0, touched: 1 });
  assert.equal(y27.assets.length, 0);
});

test("an empty year has no assets and no loans", () => {
  const s = yearSummary(ROWS, 2024);
  assert.equal(s.events, 0);
  assert.deepEqual(s.assets, []);
  for (const role of ["borrower", "lender", "protector"])
    assert.deepEqual(s.loans[role], { started: 0, closed: 0, touched: 0 });
});

test("the year's CSV holds only that year's rows, in the export format", () => {
  const csv = yearCsv(ROWS, 2025);
  const lines = csv.trimEnd().split("\r\n");
  assert.equal(lines[0], CSV_HEADER.join(","));
  assert.equal(lines.length, 2);
  assert.match(
    lines[1],
    /^2025-12-20T10:00:00\.000Z,1{64},lender,origination,tUSDM,-1000,/,
  );
  const all = yearCsv(ROWS, 2026).trimEnd().split("\r\n");
  assert.equal(all.length, 1 + ROWS.length - 2);
  assert.ok(all.slice(1).every((l) => l.startsWith("2026-")));
  // ADA amounts keep six decimals.
  assert.ok(all.some((l) => l.includes(",ADA,4000.000000,")));
  assert.equal(yearCsv(ROWS, 2024), `${CSV_HEADER.join(",")}\r\n`);
  assert.equal(
    yearFileName("preprod", "addr_test1qxyz12345678", 2026),
    "cushionlend-preprod-2026-summary-12345678.csv",
  );
});
