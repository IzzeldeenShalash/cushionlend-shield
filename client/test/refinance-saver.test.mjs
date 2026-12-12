import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bestRefinance,
  EXPIRY_MARGIN_MS,
  incompatibility,
  loanBlocker,
  offerBlocker,
  quote,
  reviewLink,
  saves,
} from "../dist/features/loans/refinance-saver.js";

const UNIT = `${"ab".repeat(28)}74555344`;
const ME = "9".repeat(56);
const NOW = 1_765_000_000_000n;
const DAY = 86_400_000n;
const RULES = { windowMs: 120_000n, expiryMarginMs: EXPIRY_MARGIN_MS };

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

test("no open offers: nothing to compare", () => {
  assert.deepEqual(bestRefinance(loan(), [], ME, NOW, RULES), {
    kind: "none",
    considered: 0,
  });
});

test("the comparison follows the refinance cash flows", () => {
  const q = quote(loan(), offer(), NOW);
  assert.equal(q.keepTotal, 1050n);
  assert.equal(q.newDebt, 1260n);
  assert.equal(q.newInterest, 60n);
  assert.equal(q.cashOut, 150n);
  assert.equal(q.premiumCap, 0n);
  assert.equal(q.needsProtection, false);
  // (P + I + premiums) − (P − D) = D + I + premiums.
  assert.equal(q.refinanceTotal, 1110n);
  assert.equal(q.saving, -60n);
  assert.equal(q.collateralChange, 5_000_000n);
  assert.equal(q.durationMs, 30n * DAY);
  assert.equal(q.newMaturityMs, NOW + 30n * DAY);
});

test("an offer that requires protection counts its premium cap", () => {
  const q = quote(
    loan(),
    offer({ minProtection: "200", maxPremium: "25" }),
    NOW,
  );
  assert.equal(q.needsProtection, true);
  assert.equal(q.premiumCap, 25n);
  assert.equal(q.refinanceTotal, 1050n + 60n + 25n);
  assert.equal(q.saving, -85n);
});

test("equal cost is not a saving: zero interest and exactly the debt", () => {
  const r = bestRefinance(
    loan(),
    [offer({ principal: "1050", interest: "0" })],
    ME,
    NOW,
    RULES,
  );
  assert.equal(r.kind, "candidate");
  assert.equal(r.best.saving, 0n);
  assert.equal(r.best.refinanceTotal, r.best.keepTotal);
  assert.equal(saves(r), false);
});

test("fixed interest means refinancing never lowers the total", () => {
  // Every compatible offer, whatever its size, costs its interest plus any
  // required premiums on top of the debt that is paid in full.
  let seed = 7;
  const rand = (m) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % m;
  };
  for (let i = 0; i < 500; i++) {
    const debt = 1 + rand(1_000_000);
    const l = loan({ remainingDebt: String(debt) });
    const o = offer({
      principal: String(debt + 100 + rand(500_000)),
      interest: String(rand(50_000)),
      minProtection: String(rand(2) ? 0 : 1 + rand(100)),
      maxProtection: "1000000",
      maxPremium: String(rand(5_000)),
    });
    const r = bestRefinance(l, [o], ME, NOW, RULES);
    assert.equal(r.kind, "candidate");
    assert.ok(r.best.saving <= 0n);
    assert.equal(r.best.saving, -(BigInt(o.interest) + r.best.premiumCap));
    assert.equal(saves(r), false);
  }
});

test("the cheapest compatible offer wins; ties go to the longer term", () => {
  const dear = offer({ interest: "90" });
  const cheapShort = offer({ interest: "40", durationMs: String(14n * DAY) });
  const cheapLong = offer({ interest: "40", durationMs: String(60n * DAY) });
  const tooSmall = offer({ principal: "1000", interest: "1" });
  const r = bestRefinance(
    loan(),
    [dear, cheapShort, tooSmall, cheapLong],
    ME,
    NOW,
    RULES,
  );
  assert.equal(r.kind, "candidate");
  assert.equal(r.best.ref, cheapLong.ref);
  assert.equal(r.eligible, 3);
  assert.equal(r.considered, 4);
  assert.equal(r.best.saving, -40n);
});

test("an offer too small for the remaining debt is refused", () => {
  const small = offer({ principal: "1049" });
  assert.equal(
    incompatibility(loan(), small, ME),
    "Insufficient funding: its principal 1,049 tUSDM is below the remaining debt 1,050 tUSDM.",
  );
  assert.deepEqual(bestRefinance(loan(), [small], ME, NOW, RULES), {
    kind: "none",
    considered: 1,
  });
});

test("partial repayments lower the debt the new principal must cover", () => {
  const small = offer({ principal: "700", interest: "20" });
  assert.equal(bestRefinance(loan(), [small], ME, NOW, RULES).kind, "none");
  const after = loan({
    remainingDebt: "700",
    remainingCollateralLovelace: "13333334",
  });
  const r = bestRefinance(after, [small], ME, NOW, RULES);
  assert.equal(r.kind, "candidate");
  assert.equal(r.best.keepTotal, 700n);
  assert.equal(r.best.cashOut, 0n);
  assert.equal(r.best.refinanceTotal, 720n);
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
    assert.equal(bestRefinance(loan(), [o], ME, NOW, RULES).kind, "none");
  }
  // Reserved for this borrower, and expiring just after the margin: fine.
  const mine = offer({
    allowedBorrower: ME,
    expiryMs: String(NOW + EXPIRY_MARGIN_MS + 1n),
  });
  assert.equal(offerBlocker(loan(), mine, ME, NOW, RULES), null);
  // Without a connected key an open offer is still judged on its terms.
  assert.equal(incompatibility(loan(), offer(), null), null);
});

test("a closed or nearly matured agreement cannot be refinanced", () => {
  assert.deepEqual(
    bestRefinance(loan({ status: "closed" }), [offer()], ME, NOW, RULES),
    { kind: "unavailable", reason: "This agreement is closed." },
  );
  const late = loan({ maturityMs: String(NOW + 119_999n) });
  assert.equal(
    loanBlocker(late, NOW, RULES),
    "Refinance must complete before the current maturity.",
  );
  assert.equal(
    bestRefinance(late, [offer()], ME, NOW, RULES).kind,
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
  assert.equal(q.refinanceTotal, big - 2n);
  assert.equal(q.saving, -3n);
});

test("the review link opens the refinance screen with the offer chosen", () => {
  const id = "ab".repeat(32);
  assert.equal(
    reviewLink(id, `${"a".repeat(64)}#2`),
    `/app/loans/${id}/refinance?offer=${"a".repeat(64)}%232`,
  );
});
