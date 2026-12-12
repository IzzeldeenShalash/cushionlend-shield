import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bestExtension,
  better,
  EXPIRY_MARGIN_MS,
  incompatibility,
  loanBlocker,
  offerBlocker,
  perDayText,
  quote,
  reviewLink,
} from "../dist/features/loans/extend.js";

const UNIT = `${"ab".repeat(28)}74555344`;
const ME = "9".repeat(56);
const NOW = 1_765_000_000_000n;
const DAY = 86_400_000n;
const RULES = { windowMs: 120_000n, expiryMarginMs: EXPIRY_MARGIN_MS };

// 1,050 owed on 20 ADA, maturing in 10 days.
const loan = (o = {}) => ({
  status: "active",
  principalAsset: UNIT,
  remainingDebt: "1050",
  remainingCollateralLovelace: "20000000",
  maturityMs: String(NOW + 10n * DAY),
  ...o,
});

let n = 0;
const offer = (o = {}) => ({
  ref: `${(++n).toString(16).padStart(64, "a")}#0`,
  lane: "native",
  status: "open",
  lender: "1".repeat(56),
  asset: UNIT,
  principal: "1200",
  interest: "60",
  collateralLovelace: "25000000",
  durationMs: String(30n * DAY),
  expiryMs: String(NOW + DAY),
  minProtection: "0",
  maxProtection: "600",
  maxPremium: "30",
  allowedBorrower: null,
  ...o,
});

test("no open offers: no card", () => {
  assert.deepEqual(bestExtension(loan(), [], ME, NOW, RULES), {
    kind: "none",
    considered: 0,
    compatible: 0,
  });
});

test("the figures follow the refinance cash flows", () => {
  const q = quote(loan(), offer(), NOW);
  assert.equal(q.keepTotal, 1050n);
  assert.equal(q.newDebt, 1260n);
  assert.equal(q.newInterest, 60n);
  assert.equal(q.cashOut, 150n);
  assert.equal(q.premiumCap, 0n);
  assert.equal(q.needsProtection, false);
  // (P + I + premiums) − (P − D) = D + I + premiums.
  assert.equal(q.newTotal, 1110n);
  assert.equal(q.extraCost, 60n);
  assert.equal(q.collateralChange, 5_000_000n);
  assert.equal(q.durationMs, 30n * DAY);
  assert.equal(q.currentMaturityMs, NOW + 10n * DAY);
  assert.equal(q.newMaturityMs, NOW + 30n * DAY);
  assert.equal(q.extraTimeMs, 20n * DAY);
  assert.equal(perDayText(q), "3");
});

test("an offer that requires protection counts its premium cap", () => {
  const q = quote(
    loan(),
    offer({ minProtection: "200", maxPremium: "25" }),
    NOW,
  );
  assert.equal(q.needsProtection, true);
  assert.equal(q.premiumCap, 25n);
  assert.equal(q.newTotal, 1050n + 60n + 25n);
  assert.equal(q.extraCost, 85n);
});

test("collateral can be released or added", () => {
  assert.equal(
    quote(loan(), offer({ collateralLovelace: "15000000" }), NOW)
      .collateralChange,
    -5_000_000n,
  );
  assert.equal(
    quote(loan(), offer({ collateralLovelace: "20000000" }), NOW)
      .collateralChange,
    0n,
  );
});

test("fixed interest means extending never lowers the total", () => {
  let seed = 7;
  const rand = (m) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % m;
  };
  for (let i = 0; i < 500; i++) {
    const debt = 1 + rand(1_000_000);
    const o = offer({
      principal: String(debt + 100 + rand(500_000)),
      interest: String(rand(50_000)),
      minProtection: String(rand(2) ? 0 : 1 + rand(100)),
      maxProtection: "1000000",
      maxPremium: String(rand(5_000)),
    });
    const q = quote(loan({ remainingDebt: String(debt) }), o, NOW);
    assert.ok(q.newTotal >= q.keepTotal);
    assert.equal(q.extraCost, BigInt(o.interest) + q.premiumCap);
  }
});

test("the rule: lowest extra cost per extra day of time", () => {
  // 10 days left. 30-day terms add 20 days; 60-day terms add 50.
  const dear = offer({ interest: "90" }); // 4.5 a day
  const long = offer({ interest: "150", durationMs: String(60n * DAY) }); // 3 a day
  const cheapest = offer({ interest: "100", durationMs: String(60n * DAY) }); // 2 a day
  const tooSmall = offer({ principal: "1000", interest: "1" });
  const r = bestExtension(
    loan(),
    [dear, long, tooSmall, cheapest],
    ME,
    NOW,
    RULES,
  );
  assert.equal(r.kind, "candidate");
  assert.equal(r.best.ref, cheapest.ref);
  assert.equal(r.eligible, 3);
  assert.equal(r.considered, 4);
  assert.equal(perDayText(r.best), "2");
  // A lower total is not enough: per extra day decides.
  const shortCheap = offer({
    interest: "20",
    durationMs: String(11n * DAY),
  }); // 20 for 1 extra day
  assert.equal(
    bestExtension(loan(), [shortCheap, cheapest], ME, NOW, RULES).best.ref,
    cheapest.ref,
  );
});

test("ties go to the longer term, then less collateral, then ref", () => {
  // Both 2 per extra day.
  const a = offer({ interest: "40", durationMs: String(30n * DAY) });
  const b = offer({ interest: "100", durationMs: String(60n * DAY) });
  assert.equal(better(quote(loan(), b, NOW), quote(loan(), a, NOW)), true);
  const c = offer({ collateralLovelace: "18000000" });
  const d = offer({ collateralLovelace: "22000000" });
  assert.equal(better(quote(loan(), c, NOW), quote(loan(), d, NOW)), true);
  const e = offer({ ref: `${"b".repeat(64)}#0` });
  const f = offer({ ref: `${"c".repeat(64)}#0` });
  assert.equal(better(quote(loan(), e, NOW), quote(loan(), f, NOW)), true);
});

test("zero interest: free extra time wins and costs nothing", () => {
  const free = offer({ principal: "1050", interest: "0" });
  const r = bestExtension(loan(), [offer(), free], ME, NOW, RULES);
  assert.equal(r.best.ref, free.ref);
  assert.equal(r.best.extraCost, 0n);
  assert.equal(r.best.newTotal, r.best.keepTotal);
  assert.equal(r.best.cashOut, 0n);
  assert.equal(perDayText(r.best), "0");
});

test("offers that do not move the maturity later are not shown", () => {
  const short = offer({ durationMs: String(10n * DAY) }); // same maturity
  const shorter = offer({ durationMs: String(5n * DAY) });
  assert.deepEqual(bestExtension(loan(), [short, shorter], ME, NOW, RULES), {
    kind: "none",
    considered: 2,
    compatible: 2,
  });
  const r = bestExtension(
    loan(),
    [short, offer({ durationMs: String(10n * DAY + 60_000n) })],
    ME,
    NOW,
    RULES,
  );
  assert.equal(r.kind, "candidate");
  assert.equal(r.eligible, 1);
  assert.equal(r.best.extraTimeMs, 60_000n);
  // 60 for one minute is 86,400 a day.
  assert.equal(perDayText(r.best), "86,400");
});

test("an offer too small for the remaining debt is refused", () => {
  const small = offer({ principal: "1049" });
  assert.equal(
    incompatibility(loan(), small, ME),
    "Insufficient funding: its principal 1,049 tUSDM is below the remaining debt 1,050 tUSDM.",
  );
  assert.deepEqual(bestExtension(loan(), [small], ME, NOW, RULES), {
    kind: "none",
    considered: 1,
    compatible: 0,
  });
});

test("partial repayments lower the debt the new principal must cover", () => {
  const small = offer({ principal: "700", interest: "20" });
  assert.equal(bestExtension(loan(), [small], ME, NOW, RULES).kind, "none");
  const after = loan({
    remainingDebt: "700",
    remainingCollateralLovelace: "13333334",
  });
  const r = bestExtension(after, [small], ME, NOW, RULES);
  assert.equal(r.kind, "candidate");
  assert.equal(r.best.keepTotal, 700n);
  assert.equal(r.best.cashOut, 0n);
  assert.equal(r.best.newTotal, 720n);
  assert.equal(r.best.extraCost, 20n);
  assert.equal(r.best.collateralChange, 25_000_000n - 13_333_334n);
});

test("the flow's acceptance rules exclude offers it would refuse", () => {
  const cases = [
    [
      offer({ lane: "programmable" }),
      "Programmable-lane offers are not refinanced here.",
    ],
    [offer({ status: "spent" }), "This offer is no longer open."],
    [
      offer({ asset: `${"cd".repeat(28)}74555344` }),
      "This offer lends a different asset than this agreement.",
    ],
    [offer({ lender: ME }), "You cannot refinance into your own offer."],
    [
      offer({ allowedBorrower: "8".repeat(56) }),
      "This offer is reserved for another borrower.",
    ],
    [
      offer({ expiryMs: String(NOW + EXPIRY_MARGIN_MS) }),
      "This offer expires too soon to accept.",
    ],
    [
      offer({ minProtection: "700", maxProtection: "600" }),
      "Its protection limits cannot be met.",
    ],
    [
      offer({ minProtection: "1300", maxProtection: "2000" }),
      "Its protection limits cannot be met.",
    ],
  ];
  for (const [o, reason] of cases) {
    assert.equal(offerBlocker(loan(), o, ME, NOW, RULES), reason);
    assert.equal(bestExtension(loan(), [o], ME, NOW, RULES).kind, "none");
  }
  const mine = offer({
    allowedBorrower: ME,
    expiryMs: String(NOW + EXPIRY_MARGIN_MS + 1n),
  });
  assert.equal(offerBlocker(loan(), mine, ME, NOW, RULES), null);
  assert.equal(incompatibility(loan(), offer(), null), null);
});

test("a closed or nearly matured agreement shows no card", () => {
  assert.deepEqual(
    bestExtension(loan({ status: "closed" }), [offer()], ME, NOW, RULES),
    { kind: "unavailable", reason: "This agreement is closed." },
  );
  const late = loan({ maturityMs: String(NOW + 119_999n) });
  assert.equal(
    loanBlocker(late, NOW, RULES),
    "Refinance must complete before the current maturity.",
  );
  assert.equal(
    bestExtension(late, [offer()], ME, NOW, RULES).kind,
    "unavailable",
  );
  assert.equal(
    loanBlocker(loan({ maturityMs: String(NOW + 120_000n) }), NOW, RULES),
    null,
  );
});

test("exact above the float range", () => {
  const big = 2n ** 63n;
  const q = quote(
    loan({ remainingDebt: (big - 5n).toString() }),
    offer({ principal: big.toString(), interest: "3" }),
    NOW,
  );
  assert.equal(q.cashOut, 5n);
  assert.equal(q.newTotal, big - 2n);
  assert.equal(q.extraCost, 3n);
});

test("the review link opens the refinance screen with the offer chosen", () => {
  const id = "ab".repeat(32);
  assert.equal(
    reviewLink(id, `${"a".repeat(64)}#2`),
    `/app/loans/${id}/refinance?offer=${"a".repeat(64)}%232`,
  );
});
