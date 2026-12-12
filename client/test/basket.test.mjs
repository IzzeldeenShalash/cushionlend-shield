import assert from "node:assert/strict";
import { test } from "node:test";
import {
  suggestBasket,
  termBucket,
} from "../dist/features/protection/basket.js";

const NOW = 1_800_000_000_000n;
const DAY = 86_400_000;
const ME = "f".repeat(56);

let n = 0;
const offer = (over = {}) => {
  n++;
  return {
    ref: `${n.toString(16).padStart(64, "a")}#0`,
    lender: "1".repeat(56),
    allowedBorrower: null,
    durationMs: String(30 * DAY),
    expiryMs: String(NOW + BigInt(2 * DAY)),
    principal: "2000",
    minProtection: "0",
    maxProtection: "1000",
    maxPremium: "40",
    ...over,
  };
};

const sumOf = (b) => b.items.reduce((s, x) => s + x.reserve, 0n);

/** Every suggestion fits its offer's own limits and the totals add up. */
function checkLimits(basket, input) {
  for (const x of basket.items) {
    const o = x.offer;
    const taken = input.committed?.get(o.ref) ?? 0n;
    assert.ok(x.reserve >= 1n);
    assert.ok(x.reserve >= BigInt(o.minProtection), "at least the minimum");
    assert.ok(x.reserve <= BigInt(o.maxProtection) - taken, "within room");
    if (input.perLoanCap) assert.ok(x.reserve <= input.perLoanCap, "cap");
    assert.ok(x.premium <= BigInt(o.maxPremium), "premium cap");
    assert.equal(
      x.premium,
      (x.reserve * BigInt(o.maxPremium)) / BigInt(o.maxProtection),
    );
  }
  assert.ok(basket.totalReserve <= input.budget, "never over budget");
  assert.equal(basket.totalReserve, sumOf(basket));
  assert.equal(basket.unspent, input.budget - basket.totalReserve);
  assert.equal(basket.worstCaseLoss, basket.totalReserve);
  assert.equal(basket.worstCaseNet, basket.totalPremium - basket.totalReserve);
}

const market = () => [
  offer({ lender: "2".repeat(56), durationMs: String(30 * DAY) }),
  offer({
    lender: "3".repeat(56),
    durationMs: String(60 * DAY),
    maxProtection: "800",
    maxPremium: "48",
  }),
  offer({
    lender: "4".repeat(56),
    durationMs: String(7 * DAY),
    minProtection: "300",
    maxProtection: "600",
    maxPremium: "18",
    allowedBorrower: "9".repeat(56),
  }),
  offer({
    lender: "5".repeat(56),
    durationMs: String(120 * DAY),
    maxProtection: "2000",
    maxPremium: "100",
  }),
];

test("the budget is spread and never exceeded, within every offer's limits", () => {
  for (const budget of [1n, 17n, 299n, 300n, 999n, 1500n, 2401n, 10_000n]) {
    for (const perLoanCap of [null, 1n, 250n, 700n]) {
      const input = { offers: market(), budget, perLoanCap, nowMs: NOW };
      const basket = suggestBasket(input);
      checkLimits(basket, input);
    }
  }
});

test("a basket prefers different borrowers, terms and lenders", () => {
  const twin = "8".repeat(56);
  const offers = [
    // Same named borrower and term twice, at the best rate.
    offer({ lender: "2".repeat(56), allowedBorrower: twin, maxPremium: "90" }),
    offer({ lender: "3".repeat(56), allowedBorrower: twin, maxPremium: "90" }),
    // A different term at a lower rate.
    offer({
      lender: "4".repeat(56),
      allowedBorrower: "7".repeat(56),
      durationMs: String(90 * DAY),
      maxPremium: "20",
    }),
  ];
  const basket = suggestBasket({
    offers,
    budget: 1000n,
    nowMs: NOW,
    maxItems: 2,
  });
  // Two picks: the best-rate offer, then the other borrower rather than
  // the twin, even though the twin pays more.
  assert.equal(basket.items.length, 2);
  assert.deepEqual(
    basket.items.map((x) => x.offer.ref),
    [offers[0].ref, offers[2].ref],
  );
  assert.equal(basket.namedBorrowers, 2);
  assert.equal(basket.distinctTerms, 2);
  // Even split of the budget.
  assert.deepEqual(
    basket.items.map((x) => x.reserve),
    [500n, 500n],
  );
});

test("the per-loan cap is respected and the rest stays unspent", () => {
  const basket = suggestBasket({
    offers: market(),
    budget: 10_000n,
    perLoanCap: 250n,
    nowMs: NOW,
  });
  assert.ok(basket.items.every((x) => x.reserve <= 250n));
  // The 300 minimum of the 7-day offer is above the cap: left out.
  assert.equal(basket.items.length, 3);
  assert.equal(basket.totalReserve, 750n);
  assert.equal(basket.unspent, 9250n);
  assert.ok(
    basket.skipped.some((s) => /above your per-loan cap/.test(s.reason)),
  );
});

test("own offers, own borrowing, committed offers and expiring offers are left out", () => {
  const offers = [
    offer({ lender: ME }),
    offer({ allowedBorrower: ME }),
    offer({ expiryMs: String(NOW + 60_000n) }),
    offer({ maxProtection: "0", maxPremium: "0" }),
    offer({ lender: "6".repeat(56) }),
    offer({ lender: "7".repeat(56) }),
  ];
  const exclude = new Map([
    [offers[5].ref, "You already have a commitment on it."],
  ]);
  const basket = suggestBasket({
    offers,
    budget: 5000n,
    me: ME,
    exclude,
    nowMs: NOW,
  });
  assert.deepEqual(
    basket.items.map((x) => x.offer.ref),
    [offers[4].ref],
  );
  assert.equal(basket.skipped.length, 5);
});

test("reserve already committed by others shrinks an offer's room", () => {
  const [a, b] = [offer(), offer({ lender: "2".repeat(56) })];
  const committed = new Map([
    [a.ref, 900n],
    [b.ref, 1000n],
  ]);
  const input = { offers: [a, b], budget: 5000n, committed, nowMs: NOW };
  const basket = suggestBasket(input);
  checkLimits(basket, input);
  assert.deepEqual(
    basket.items.map((x) => [x.offer.ref, x.reserve, x.room]),
    [[a.ref, 100n, 100n]],
  );
});

test("a minimum the budget cannot reach drops that offer and keeps the rest", () => {
  const big = offer({ minProtection: "900", maxPremium: "100" });
  const small = offer({ lender: "2".repeat(56), durationMs: String(60 * DAY) });
  const input = { offers: [big, small], budget: 600n, nowMs: NOW };
  const basket = suggestBasket(input);
  checkLimits(basket, input);
  assert.deepEqual(
    basket.items.map((x) => [x.offer.ref, x.reserve]),
    [[small.ref, 600n]],
  );
});

test("the same offers in any order give the same basket", () => {
  const offers = market();
  const input = { budget: 1777n, perLoanCap: 700n, nowMs: NOW };
  const first = suggestBasket({ ...input, offers });
  const again = suggestBasket({ ...input, offers: [...offers].reverse() });
  const shuffled = suggestBasket({
    ...input,
    offers: [offers[2], offers[0], offers[3], offers[1]],
  });
  const view = (b) =>
    JSON.stringify(b, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  assert.equal(view(again), view(first));
  assert.equal(view(shuffled), view(first));
});

test("the totals: premium share, borrowers and the worst case", () => {
  const input = { offers: market(), budget: 2400n, nowMs: NOW };
  const basket = suggestBasket(input);
  checkLimits(basket, input);
  assert.equal(basket.items.length, 4);
  assert.equal(basket.totalReserve, 2400n);
  assert.equal(
    basket.premiumBps,
    (basket.totalPremium * 10_000n) / basket.totalReserve,
  );
  assert.equal(basket.namedBorrowers, 1);
  assert.equal(basket.openBorrowers, 3);
  assert.equal(basket.distinctTerms, 4);
  assert.ok(basket.worstCaseNet < 0n);
});

test("nothing fits: an empty basket, never a negative or zero commitment", () => {
  const zero = suggestBasket({ offers: market(), budget: 0n, nowMs: NOW });
  assert.equal(zero.items.length, 0);
  assert.equal(zero.totalReserve, 0n);
  assert.equal(zero.premiumBps, null);
  const none = suggestBasket({ offers: [], budget: 100n, nowMs: NOW });
  assert.equal(none.items.length, 0);
  assert.equal(none.unspent, 100n);
});

test("terms are grouped by length for diversification", () => {
  assert.equal(termBucket(String(7 * DAY)), "week");
  assert.equal(termBucket(String(7 * DAY + 1)), "month");
  assert.equal(termBucket(String(90 * DAY)), "quarter");
  assert.equal(termBucket(String(91 * DAY)), "longer");
});
