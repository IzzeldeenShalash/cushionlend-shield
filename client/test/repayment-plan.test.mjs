import assert from "node:assert/strict";
import { test } from "node:test";
import {
  collateralAt,
  DAY_MS,
  HOUR_MS,
  instalmentPath,
  leadTime,
  MINUTE_MS,
  planRepayments,
  SIGNING_WINDOW_MS,
  scheduleCalendar,
  scheduleFileName,
  splitDebt,
} from "../dist/features/loans/repayment-plan.js";

const LOAN = "21fe4fb17025f1634bf800777148e9cd18ab7be70157c6c15edbd65c7356b9a2";
// Ledger time 2026-12-12 09:05:07 UTC; maturity 24 days later at 14:30.
const NOW = Date.UTC(2026, 11, 12, 9, 5, 7);
const MATURITY = Date.UTC(2027, 0, 5, 14, 30, 0);
const sum = (xs) => xs.reduce((a, b) => a + b, 0n);
const plan = (extra = {}) =>
  planRepayments({
    remainingDebt: 2100n,
    nowMs: NOW,
    maturityMs: MATURITY,
    payments: 3,
    ...extra,
  });

test("splitDebt: equal parts, the leftover on the last, exact sum", () => {
  assert.deepEqual(splitDebt(2100n, 3), [700n, 700n, 700n]);
  assert.deepEqual(splitDebt(1050n, 4), [262n, 262n, 262n, 264n]);
  assert.deepEqual(splitDebt(7n, 6), [1n, 1n, 1n, 1n, 1n, 2n]);
  const big = 9_223_372_036_854_775_807n;
  for (let n = 2; n <= 6; n++) {
    assert.equal(sum(splitDebt(big, n)), big);
    for (let d = 1n; d < 100n; d += 3n) assert.equal(sum(splitDebt(d, n)), d);
  }
});

test("collateral after a payment is ceil(C0 × D′ ÷ D0), as the validator", () => {
  // The protocol's partial vector: D0 1,050,000,000, x 350,000,000.
  assert.equal(
    collateralAt(10_000_000_000n, 1_050_000_000n, 700_000_000n),
    6_666_666_667n,
  );
  assert.equal(collateralAt(20_000_000n, 1050n, 1n), 19_048n);
  assert.equal(collateralAt(20_000_000n, 1050n, 0n), 0n);
});

test("three payments: partial, partial, then the rest in full, before maturity", () => {
  const p = plan({ originalDebt: 2100n, originalCollateral: 30_000_000n });
  assert.equal(p.ok, true);
  const items = p.instalments;
  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((i) => [i.index, i.kind, i.amount, i.debtAfter]),
    [
      [1, "partial", 700n, 1400n],
      [2, "partial", 700n, 700n],
      [3, "full", 700n, 0n],
    ],
  );
  assert.equal(sum(items.map((i) => i.amount)), 2100n);
  assert.deepEqual(
    items.map((i) => i.collateralAfter),
    [20_000_000n, 10_000_000n, 0n],
  );
  // A day's lead before maturity; even spacing; whole minutes.
  assert.equal(p.leadMs, DAY_MS);
  for (const i of items) assert.equal(i.dueMs % MINUTE_MS, 0);
  assert.ok(items[0].dueMs > NOW);
  for (let k = 1; k < items.length; k++)
    assert.ok(items[k].dueMs > items[k - 1].dueMs);
  const last = items[items.length - 1];
  assert.ok(last.dueMs <= MATURITY - DAY_MS);
  assert.ok(last.dueMs > MATURITY - DAY_MS - MINUTE_MS);
  // Every partial is at least one unit and below the debt then outstanding.
  let debt = 2100n;
  for (const i of items) {
    if (i.kind === "partial") {
      assert.ok(i.amount >= 1n);
      assert.ok(i.amount < debt);
    } else assert.equal(i.amount, debt);
    debt -= i.amount;
  }
});

test("collateral is left out when the originals are unknown", () => {
  const p = plan();
  assert.equal(p.ok, true);
  assert.ok(p.instalments.every((i) => i.collateralAfter === null));
  // A debt above the original cannot be read against it.
  const odd = plan({ originalDebt: 1050n, originalCollateral: 20_000_000n });
  assert.ok(odd.instalments.every((i) => i.collateralAfter === null));
});

test("2 to 6 payments always sum to the debt and end in one full payment", () => {
  for (let n = 2; n <= 6; n++)
    for (const debt of [6n, 13n, 1050n, 2763n, 1_000_000_007n]) {
      const p = plan({ payments: n, remainingDebt: debt });
      assert.equal(p.ok, true, `${n} ${debt}`);
      assert.equal(sum(p.instalments.map((i) => i.amount)), debt);
      assert.deepEqual(
        p.instalments.map((i) => i.kind),
        [...Array(n - 1).fill("partial"), "full"],
      );
      assert.equal(p.instalments[n - 1].debtAfter, 0n);
    }
});

test("lead time: a tenth of the time left, between 10 minutes and a day", () => {
  assert.equal(leadTime(30 * DAY_MS), DAY_MS);
  assert.equal(leadTime(5 * HOUR_MS), 30 * MINUTE_MS);
  assert.equal(leadTime(30 * MINUTE_MS), 10 * MINUTE_MS);
});

test("a short loan: payments close together, still before maturity", () => {
  const p = plan({ maturityMs: NOW + 2 * HOUR_MS, payments: 4 });
  assert.equal(p.ok, true);
  assert.equal(p.leadMs, 12 * MINUTE_MS);
  const last = p.instalments[3];
  assert.ok(last.dueMs <= NOW + 2 * HOUR_MS - 12 * MINUTE_MS);
  for (let k = 1; k < 4; k++)
    assert.ok(
      p.instalments[k].dueMs - p.instalments[k - 1].dueMs >= 9 * MINUTE_MS,
    );
});

test("refused plans say why", () => {
  const no = (extra, pattern) => {
    const p = plan(extra);
    assert.equal(p.ok, false);
    assert.match(p.reason, pattern);
  };
  no({ payments: 1 }, /2 to 6 payments/);
  no({ payments: 7 }, /2 to 6 payments/);
  no({ payments: 2.5 }, /2 to 6 payments/);
  no({ remainingDebt: 0n }, /Nothing is left/);
  no({ maturityMs: NOW }, /too close to maturity/);
  no({ maturityMs: NOW + SIGNING_WINDOW_MS }, /too close to maturity/);
  no(
    { maturityMs: NOW + 40 * MINUTE_MS, payments: 6 },
    /Too little time .* for 6 payments/,
  );
  no({ remainingDebt: 5n, payments: 6 }, /cannot be split into 6 payments/);
  no({ remainingDebt: 100n, payments: 3, minPartial: 50n }, /at least 50 each/);
});

test("pay links: partial with the amount, the last in full", () => {
  const [a, , c] = plan().instalments;
  assert.equal(
    instalmentPath(LOAN, a),
    `/app/loans/${LOAN}/repay?mode=partial&amount=700`,
  );
  assert.equal(instalmentPath(LOAN, c), `/app/loans/${LOAN}/repay`);
});

const unfold = (ics) => ics.replace(/\r\n /g, "").split("\r\n");

test("the .ics file has one event per payment, with amounts and links", () => {
  const p = plan();
  const ics = scheduleCalendar({
    loanId: LOAN,
    instalments: p.instalments,
    maturityMs: MATURITY,
    amount: (n) => `${n.toLocaleString("en-US")} tUSDM`,
    origin: "https://shield.example",
    stampMs: NOW,
  });
  assert.ok(ics.endsWith("\r\n"));
  for (const physical of ics.split("\r\n"))
    assert.ok(Buffer.byteLength(physical, "utf8") <= 75, physical);
  const lines = unfold(ics);
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.equal(lines.at(-2), "END:VCALENDAR");
  assert.equal(lines.filter((l) => l === "BEGIN:VEVENT").length, 3);
  assert.equal(lines.filter((l) => l === "BEGIN:VALARM").length, 3);
  assert.deepEqual(
    lines.filter((l) => l.startsWith("UID:")),
    [1, 2, 3].map((i) => `UID:${LOAN}-payment-${i}-of-3@cushionlend-shield`),
  );
  const iso = (ms) =>
    `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
  assert.deepEqual(
    lines.filter((l) => l.startsWith("DTSTART:")),
    p.instalments.map((i) => `DTSTART:${iso(i.dueMs)}`),
  );
  assert.ok(lines.includes(`DTSTAMP:${iso(NOW)}`));
  assert.ok(
    lines.includes(
      "SUMMARY:CushionLend loan 21fe4fb1: payment 1 of 3\\, 700 tUSDM",
    ),
  );
  assert.ok(
    lines.includes(
      `URL:https://shield.example/app/loans/${LOAN}/repay?mode=partial&amount=700`,
    ),
  );
  assert.ok(
    lines.includes(`URL:https://shield.example/app/loans/${LOAN}/repay`),
  );
  const descriptions = lines.filter((l) => l.startsWith("DESCRIPTION:Pay "));
  assert.equal(descriptions.length, 3);
  assert.match(descriptions[0], /as a partial repayment/);
  assert.match(descriptions[0], /Debt after this payment: 1\\,400 tUSDM/);
  assert.match(descriptions[2], /to repay the agreement in full/);
  assert.match(descriptions[2], /before maturity\\, 2027-01-05 14:30 UTC/);
  assert.equal(
    scheduleFileName(LOAN),
    "cushionlend-loan-21fe4fb1-repayment-plan.ics",
  );
});
