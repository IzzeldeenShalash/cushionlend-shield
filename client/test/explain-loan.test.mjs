import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adaText,
  explainAgreement,
  explainState,
  grouped,
  spanText,
  tokens,
  utcText,
} from "../dist/features/loans/explain.js";

const DAY = 86_400_000n;
const HOUR = 3_600_000n;
// 2026-12-19 14:30 UTC.
const MATURITY = BigInt(Date.UTC(2026, 11, 19, 14, 30, 0));
const ME = "a".repeat(56);
const OTHER = "4".repeat(56);

const loan = (extra = {}) => ({
  loanId: "7".repeat(64),
  status: "active",
  protectors: [],
  originalPrincipal: "2000",
  originalInterest: "100",
  remainingDebt: "2100",
  remainingCollateralLovelace: "20000000",
  maturityMs: String(MATURITY),
  ...extra,
});
const protectedLoan = (extra = {}) =>
  loan({
    protectors: [
      {
        protector: ME,
        originalReserve: "250",
        remainingReserve: "250",
        premiumPaid: "15",
      },
      {
        protector: OTHER,
        originalReserve: "200",
        remainingReserve: "200",
        premiumPaid: "12",
      },
    ],
    ...extra,
  });
const section = (x, id) => x.sections.find((s) => s.id === id);
const all = (x) =>
  [x.headline, ...x.sections.flatMap((s) => s.lines)].join("\n");

test("formatting is exact: grouping, ADA from lovelace, UTC and spans", () => {
  assert.equal(grouped(0n), "0");
  assert.equal(grouped(1234567n), "1,234,567");
  assert.equal(grouped(-1000n), "-1,000");
  // Beyond 2^53: no floating point anywhere.
  assert.equal(grouped(9_007_199_254_740_993n), "9,007,199,254,740,993");
  assert.equal(tokens(2100n, "tUSDM"), "2,100 tUSDM");
  assert.equal(adaText(20_000_000n), "20 ADA");
  assert.equal(adaText(20_500_000n), "20.5 ADA");
  assert.equal(adaText(1n), "0.000001 ADA");
  assert.equal(adaText(1_234_567_890_123n), "1,234,567.890123 ADA");
  assert.equal(utcText(MATURITY), "2026-12-19 14:30 UTC");
  assert.equal(utcText(MATURITY + 5000n), "2026-12-19 14:30:05 UTC");
  assert.equal(spanText(24n * DAY + 3n * HOUR), "24 days");
  assert.equal(spanText(20n * HOUR), "20 hours");
  assert.equal(spanText(HOUR), "1 hour");
  assert.equal(spanText(90_000n), "1 minute");
  assert.equal(spanText(5_000n), "under a minute");
  assert.equal(spanText(-2n * DAY), "2 days");
});

test("state follows ledger time: running, matured at maturity, unknown, closed", () => {
  assert.equal(explainState(loan(), MATURITY - 1n), "running");
  assert.equal(explainState(loan(), MATURITY), "matured");
  assert.equal(explainState(loan(), null), "unknown");
  assert.equal(explainState(loan({ status: "closed" }), MATURITY), "closed");
});

test("borrower before maturity: what is owed, by when, and every option", () => {
  const now = MATURITY - 24n * DAY;
  const x = explainAgreement(loan(), { role: "borrower", nowMs: now });
  assert.equal(x.state, "running");
  assert.equal(
    x.headline,
    "You owe 2,100 tUSDM. Repay it before 2026-12-19 14:30 UTC, in about 24 days.",
  );
  assert.deepEqual(
    x.sections.map((s) => s.id),
    ["owed", "maturity", "partial", "refinance", "protectors", "next"],
  );
  const owed = section(x, "owed").lines;
  assert.equal(
    owed[0],
    "Remaining debt: 2,100 tUSDM. At the start it was 2,100 tUSDM: 2,000 tUSDM principal plus 100 tUSDM interest.",
  );
  assert.ok(owed.some((l) => l.includes("Collateral locked: 20 ADA")));
  assert.ok(!owed.some((l) => l.startsWith("Already repaid")));
  // Partial: one base unit up to D − 1.
  assert.equal(x.figures.partialMax, 2099n);
  assert.match(
    section(x, "partial").lines[0],
    /any part from 1 tUSDM up to 2,099 tUSDM/,
  );
  assert.match(section(x, "partial").lines[1], /rounded up/);
  assert.match(
    section(x, "refinance").lines[0],
    /must cover the 2,100 tUSDM still owed/,
  );
  assert.match(section(x, "next").lines[0], /^Repay in full, repay part/);
});

test("maturity is described per the spec: no oracle, lender claim in kind, deposits returned", () => {
  const x = explainAgreement(protectedLoan(), {
    role: "lender",
    nowMs: MATURITY - DAY * 3n,
  });
  const m = section(x, "maturity").lines.join(" ");
  assert.match(m, /no price oracle and no liquidation/);
  assert.match(m, /the borrower can no longer repay/);
  assert.match(
    m,
    /pays them the remaining collateral \(20 ADA\) and the protectors' remaining reserves \(450 tUSDM\) in kind/,
  );
  assert.match(m, /deposits go back to whoever paid them/);
  assert.equal(
    x.headline,
    "You are owed 2,100 tUSDM, due before 2026-12-19 14:30 UTC, in about 3 days.",
  );
  assert.match(section(x, "next").lines[0], /Your claim opens at maturity/);
});

test("after maturity: no repayment options, the lender may claim now", () => {
  const now = MATURITY + 2n * DAY;
  const borrower = explainAgreement(protectedLoan(), {
    role: "borrower",
    nowMs: now,
  });
  assert.equal(borrower.state, "matured");
  assert.equal(
    borrower.headline,
    "This loan matured on 2026-12-19 14:30 UTC (2 days ago) with 2,100 tUSDM unpaid. It can no longer be repaid; the lender may claim the remaining collateral (20 ADA) and the protectors' remaining reserves (450 tUSDM).",
  );
  assert.equal(section(borrower, "partial"), undefined);
  assert.equal(section(borrower, "refinance"), undefined);
  assert.equal(borrower.figures.partialMax, null);
  assert.equal(
    section(borrower, "next").lines[0],
    "Nothing: only the lender's claim remains.",
  );
  const lender = explainAgreement(protectedLoan(), {
    role: "lender",
    nowMs: now,
  });
  assert.match(lender.headline, /^The borrower did not repay 2,100 tUSDM/);
  assert.match(lender.headline, /You may now claim/);
  assert.equal(
    section(lender, "next").lines[0],
    "Claim the collateral and reserves from the Actions panel.",
  );
});

test("partial payments already made show what was repaid; the last unit allows only full repayment", () => {
  const x = explainAgreement(loan({ remainingDebt: "1437" }), {
    role: "borrower",
    nowMs: MATURITY - DAY,
  });
  assert.equal(x.figures.repaid, 663n);
  assert.ok(
    section(x, "owed").lines.includes(
      "Already repaid by partial payments: 663 tUSDM.",
    ),
  );
  const one = explainAgreement(loan({ remainingDebt: "1" }), {
    role: "borrower",
    nowMs: MATURITY - DAY,
  });
  assert.equal(one.figures.partialMax, null);
  assert.match(section(one, "partial").lines[0], /only full repayment remains/);
});

test("protectors: totals, premiums kept, the viewer's own share", () => {
  const x = explainAgreement(protectedLoan(), {
    role: "protector",
    nowMs: MATURITY - 20n * DAY,
    me: ME,
  });
  assert.equal(x.figures.reserveTotal, 450n);
  assert.equal(x.figures.premiumTotal, 27n);
  assert.match(x.headline, /^Your reserve of 250 tUSDM backs this loan/);
  const p = section(x, "protectors").lines;
  assert.equal(
    p[0],
    "2 protectors back this loan with 450 tUSDM of reserve in total. The borrower paid them 27 tUSDM in premiums at the start, and they keep it.",
  );
  assert.equal(
    p[1],
    "Your share: a reserve of 250 tUSDM (250 tUSDM at the start) and a premium of 15 tUSDM, already paid to you.",
  );
  assert.match(p.join(" "), /each reserve goes back to its protector/);
  const bare = explainAgreement(loan(), { role: null, nowMs: null });
  assert.equal(bare.state, "unknown");
  assert.equal(
    bare.headline,
    "The borrower owes the lender 2,100 tUSDM, due before 2026-12-19 14:30 UTC.",
  );
  assert.match(
    section(bare, "protectors").lines[0],
    /the lender's recovery is the collateral alone/,
  );
  assert.match(
    section(bare, "maturity").lines[1],
    /pays them the remaining collateral \(20 ADA\) in kind/,
  );
  assert.match(section(bare, "next").lines[0], /You hold no role/);
});

test("a closed agreement owes nothing and lists no options", () => {
  const x = explainAgreement(loan({ status: "closed", remainingDebt: "0" }), {
    role: "borrower",
    nowMs: MATURITY,
  });
  assert.equal(x.state, "closed");
  assert.equal(
    x.headline,
    "This agreement is closed: nothing more is owed under it.",
  );
  assert.deepEqual(
    x.sections.map((s) => s.id),
    ["owed"],
  );
});

test("huge figures stay exact and every figure in the words is the agreement's own", () => {
  const big = "123456789012345678901";
  const x = explainAgreement(
    loan({
      originalPrincipal: big,
      originalInterest: "99",
      remainingDebt: big,
      remainingCollateralLovelace: "9007199254740993",
    }),
    { role: "lender", nowMs: MATURITY - DAY * 10n, ticker: "tUSDM" },
  );
  const text = all(x);
  assert.match(text, /123,456,789,012,345,678,901 tUSDM/);
  assert.match(text, /123,456,789,012,345,679,000 tUSDM/);
  assert.match(text, /9,007,199,254\.740993 ADA/);
  assert.equal(x.figures.repaid, 99n);
  assert.equal(x.figures.partialMax, BigInt(big) - 1n);
});
