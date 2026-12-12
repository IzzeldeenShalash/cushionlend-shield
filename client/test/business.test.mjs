import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  activeStreams,
  BASE_CASE,
  BOUNDS,
  clampInput,
  DISCLAIMER,
  MONTHS,
  normalize,
  project,
  STREAMS,
  streamShare,
  usd,
  usdShort,
} from "../dist/features/business/projection.js";
import {
  checkPath,
  STORIES,
  shortHash,
  TX_SOURCE,
} from "../dist/features/business/stories.js";

test("the base case reproduces the README's base-case revenue", () => {
  const p = project(BASE_CASE);
  assert.equal(p.months.length, MONTHS);
  const m1 = p.months[0];
  // 5.4M a month (USD 64.8M a year), 25 bps on principal.
  assert.equal(m1.volumeCents, 540_000_000);
  assert.equal(m1.revenueCents.origination, 1_350_000);
  // 50% protected × 20% reserve = 540,000 of reserves × 20 bps.
  assert.equal(m1.reserveCents, 54_000_000);
  assert.equal(m1.revenueCents.reserveFee, 108_000);
  // Six desks at USD 1,500.
  assert.equal(m1.revenueCents.desk, 900_000);
  // No share of interest or premiums by default.
  assert.equal(m1.revenueCents.interestShare, 0);
  assert.equal(m1.revenueCents.premiumShare, 0);
  assert.equal(m1.totalCents, 2_358_000);
  // Within the README's USD 280K–380K base case.
  assert.equal(p.year.totalCents, 28_296_000);
  assert.ok(p.year.totalCents >= 28_000_000 && p.year.totalCents <= 38_000_000);
  assert.equal(usd(p.year.totalCents), "USD 282,960");
  assert.equal(usdShort(p.year.totalCents), "USD 283K");
  assert.deepEqual(activeStreams(p), ["origination", "reserveFee", "desk"]);
});

test("interest, premiums, loans and active credit follow the formulas", () => {
  const p = project(BASE_CASE);
  const m1 = p.months[0];
  // 5.4M × 12% × 45 ÷ 365.
  assert.equal(
    m1.interestCents,
    Math.round(((5_400_000 * 0.12 * 45) / 365) * 100),
  );
  // 5.4M × 50% × 1.5%.
  assert.equal(m1.premiumCents, 4_050_000);
  assert.equal(m1.loans, 1_080);
  // About 8M outstanding: the README's USD 8.1M active credit at 8 turns.
  assert.equal(
    m1.activeCreditCents,
    Math.round(((5_400_000 * 45) / (365 / 12)) * 100),
  );
  assert.equal(p.year.loans, 12 * 1_080);
  assert.equal(p.year.premiumCents, 12 * 4_050_000);
});

test("the twelve-month totals are exact sums of the months", () => {
  const p = project({
    ...BASE_CASE,
    growth: 5,
    interestShare: 10,
    premiumShare: 5,
  });
  for (const s of STREAMS)
    assert.equal(
      p.year.revenueCents[s],
      p.months.reduce((a, m) => a + m.revenueCents[s], 0),
    );
  assert.equal(
    p.year.totalCents,
    p.months.reduce((a, m) => a + m.totalCents, 0),
  );
  for (const m of p.months) {
    assert.ok(Number.isInteger(m.totalCents));
    assert.equal(
      m.totalCents,
      STREAMS.reduce((a, s) => a + m.revenueCents[s], 0),
    );
  }
  // Shares of the year add up to about 100%.
  const shares = STREAMS.map((s) => streamShare(p, s));
  assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 100) <= 2);
});

test("growth compounds monthly and fee shares apply to their base", () => {
  const p = project({ ...BASE_CASE, growth: 5 });
  assert.equal(
    p.months[11].volumeCents,
    Math.round(5_400_000 * 1.05 ** 11 * 100),
  );
  assert.ok(p.months[11].totalCents > p.months[0].totalCents);
  // Desks do not grow with volume.
  assert.equal(p.months[11].revenueCents.desk, p.months[0].revenueCents.desk);
  const shared = project({ ...BASE_CASE, interestShare: 10, premiumShare: 20 });
  const m = shared.months[0];
  assert.equal(m.revenueCents.interestShare, Math.round(m.interestCents / 10));
  assert.equal(m.revenueCents.premiumShare, 810_000);
  const shrinking = project({ ...BASE_CASE, growth: -10 });
  assert.ok(shrinking.months[11].volumeCents < shrinking.months[0].volumeCents);
});

test("a protocol with no fee and no desks earns nothing", () => {
  const p = project({
    ...BASE_CASE,
    originationBps: 0,
    reserveBps: 0,
    desks: 0,
  });
  assert.equal(p.year.totalCents, 0);
  assert.deepEqual(activeStreams(p), []);
  assert.equal(streamShare(p, "origination"), 0);
  // Lenders and protectors are still paid.
  assert.ok(p.year.interestCents > 0);
  assert.ok(p.year.premiumCents > 0);
});

test("inputs are clamped to their bounds; invalid ones fall back", () => {
  assert.equal(clampInput("termDays", 900), 365);
  assert.equal(clampInput("termDays", 0), 1);
  assert.equal(clampInput("termDays", 44.6), 45);
  assert.equal(clampInput("desks", 2.4), 2);
  assert.equal(clampInput("uptake", -5), 0);
  assert.equal(clampInput("growth", 99), BOUNDS.growth.max);
  assert.equal(
    clampInput("monthlyVolume", Number.NaN),
    BASE_CASE.monthlyVolume,
  );
  assert.equal(clampInput("averageLoan", 0), BOUNDS.averageLoan.min);
  const n = normalize({ uptake: 150, interestApr: Number.POSITIVE_INFINITY });
  assert.equal(n.uptake, 100);
  assert.equal(n.interestApr, BASE_CASE.interestApr);
  assert.equal(n.monthlyVolume, BASE_CASE.monthlyVolume);
  assert.equal(project({ monthlyVolume: 0 }).year.volumeCents, 0);
});

test("the projection says it is hypothetical and that no fee is charged today", () => {
  assert.equal(
    DISCLAIMER,
    "Hypothetical illustration — not a forecast; the protocol charges no fee today.",
  );
});

test("money is formatted in whole or exact dollars", () => {
  assert.equal(usd(123_456_789), "USD 1,234,568");
  assert.equal(usd(123_456_789, true), "USD 1,234,567.89");
  assert.equal(usdShort(250_000_000_00), "USD 250M");
  assert.equal(usdShort(1_500_000_000_00), "USD 1.5B");
  assert.equal(usdShort(95_000_00), "USD 95K");
  assert.equal(usdShort(9_500_00), "USD 9,500");
});

/* ------------------------------------------------------------- stories */

const record = JSON.parse(
  readFileSync(new URL(`../../${TX_SOURCE}`, import.meta.url), "utf8"),
).evidence.transactions;

test("every story transaction is a real recorded Preprod transaction", () => {
  assert.equal(STORIES.length, 3);
  const seen = new Set();
  for (const story of STORIES) {
    assert.ok(story.steps.length >= 3, story.id);
    for (const step of story.steps) {
      const entry = record[step.tx.record];
      assert.ok(entry, `${story.id}: ${step.tx.record} is recorded`);
      assert.equal(entry.txHash, step.tx.hash, `${story.id}: ${step.kind}`);
      assert.match(step.tx.hash, /^[0-9a-f]{64}$/);
      assert.equal(Boolean(step.tx.cliExit), Boolean(entry.cliExit));
      assert.ok(!seen.has(step.tx.hash), "each transaction is used once");
      seen.add(step.tx.hash);
    }
  }
});

test("each story walks borrow, protection where it applies, and an ending", () => {
  const kinds = Object.fromEntries(
    STORIES.map((s) => [s.id, s.steps.map((t) => t.kind)]),
  );
  assert.deepEqual(kinds.freelancer, ["offer", "borrow", "partial", "repay"]);
  assert.deepEqual(kinds.shop, ["offer", "protect", "borrow", "repay"]);
  assert.deepEqual(kinds.dao, ["offer", "protect", "borrow", "default"]);
  // The step kinds match the recorded transaction names.
  const expect = {
    offer: /lender offer$/,
    protect: /protection$/,
    borrow: /^accept /,
    partial: /^partially repay/,
    repay: /^repay /,
    default: /^claim matured/,
  };
  for (const s of STORIES)
    for (const t of s.steps) assert.match(t.tx.record, expect[t.kind]);
  // Protection appears exactly where the story protects the loan.
  for (const s of STORIES) {
    const protectedLoan = s.steps.some((t) => t.kind === "protect");
    assert.equal(
      s.steps
        .find((t) => t.kind === "borrow")
        .tx.record.includes("unprotected"),
      !protectedLoan,
    );
  }
});

test("transactions open in the check page", () => {
  const hash = STORIES[0].steps[0].tx.hash;
  assert.equal(checkPath(hash), `/check?tx=${hash}`);
  assert.equal(shortHash(hash), `9956d86d…${hash.slice(-6)}`);
});
