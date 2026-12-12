import assert from "node:assert/strict";
import { test } from "node:test";
import {
  announcement,
  clampStep,
  DOCK_BELOW,
  nextStep,
  parseStep,
  pickLoan,
  pickOffer,
  placeCard,
  prevStep,
  resolveRoute,
  routeMatches,
  spotlight,
  stepCounter,
  TOUR_START,
  TOUR_STEPS,
} from "../dist/features/demo/tour-steps.js";

const total = TOUR_STEPS.length;

test("the tour tells the story in six to eight steps, in order", () => {
  assert.ok(total >= 6 && total <= 8, `${total} steps`);
  assert.deepEqual(
    TOUR_STEPS.map((s) => s.id),
    [
      "market",
      "offer",
      "borrow",
      "xray",
      "protection",
      "repay",
      "positions",
      "credit",
    ],
  );
  assert.equal(TOUR_STEPS[0].route, TOUR_START);
  for (const s of TOUR_STEPS) {
    assert.ok(s.title.length > 0 && s.title.length <= 40, s.id);
    assert.ok(s.body.length > 0 && s.body.length <= 220, s.id);
    assert.ok(s.targets.length > 0, s.id);
    assert.ok(s.route.startsWith("/app"), s.id);
    assert.ok(!/:\w/.test(s.fallbackRoute), `${s.id} fallback needs no refs`);
  }
  assert.equal(new Set(TOUR_STEPS.map((s) => s.id)).size, total);
});

test("the copy is honest: testnet, made-up data, nothing signed", () => {
  const all = TOUR_STEPS.map((s) => s.body).join(" ");
  assert.match(all, /Preprod testnet/);
  assert.match(all, /made up/);
  assert.match(all, /nothing is built, signed or sent/);
  assert.ok(TOUR_STEPS.at(-1).body.includes("Share passport"));
});

test("steps clamp, advance and go back within the tour", () => {
  assert.equal(clampStep(-3), 0);
  assert.equal(clampStep(99), total - 1);
  assert.equal(clampStep(2.7), 2);
  assert.equal(clampStep(Number.NaN), 0);
  assert.equal(clampStep(5, 0), 0);
  assert.equal(nextStep(0), 1);
  assert.equal(nextStep(total - 2), total - 1);
  assert.equal(nextStep(total - 1), null);
  assert.equal(nextStep(500), null);
  assert.equal(prevStep(0), 0);
  assert.equal(prevStep(3), 2);
  assert.equal(prevStep(500), total - 2);
});

test("a stored step is read back, and junk is ignored", () => {
  assert.equal(parseStep("0"), 0);
  assert.equal(parseStep("4"), 4);
  assert.equal(parseStep("40"), total - 1);
  assert.equal(parseStep(null), null);
  assert.equal(parseStep(undefined), null);
  assert.equal(parseStep(""), null);
  assert.equal(parseStep("-1"), null);
  assert.equal(parseStep("two"), null);
  assert.equal(parseStep("1e3"), null);
});

test("the counter and the announcement name the step", () => {
  assert.equal(stepCounter(0), `1 of ${total}`);
  assert.equal(stepCounter(total + 4), `${total} of ${total}`);
  assert.equal(
    announcement(1),
    `Tour step 2 of ${total}: ${TOUR_STEPS[1].title}.`,
  );
});

test("routes fill in the demo records, or fall back without them", () => {
  const refs = {
    offerRef: `${"ab".repeat(32)}#0`,
    loanId: "cd".repeat(32),
    address: "addr_test1vq",
  };
  const by = (id) => TOUR_STEPS.find((s) => s.id === id);
  assert.equal(
    resolveRoute(by("offer"), refs),
    `/app/market?offer=${"ab".repeat(32)}%230`,
  );
  assert.equal(
    resolveRoute(by("borrow"), refs),
    `/app/borrow/${"ab".repeat(32)}%230`,
  );
  assert.equal(
    resolveRoute(by("repay"), refs),
    `/app/loans/${"cd".repeat(32)}/repay`,
  );
  assert.equal(resolveRoute(by("credit"), refs), "/app/credit/addr_test1vq");
  assert.equal(resolveRoute(by("market"), {}), "/app/market");
  assert.equal(resolveRoute(by("borrow"), { offerRef: null }), TOUR_START);
  assert.equal(resolveRoute(by("repay"), {}), "/app/portfolio");
  assert.equal(resolveRoute(by("credit"), { address: "" }), "/app/portfolio");
});

test("a route matches the location by path and query", () => {
  const ref = `${"ab".repeat(32)}#0`;
  const route = `/app/market?offer=${encodeURIComponent(ref)}`;
  assert.ok(
    routeMatches(route, {
      pathname: "/app/market",
      search: `?offer=${encodeURIComponent(ref)}`,
    }),
  );
  assert.ok(
    routeMatches(route, {
      pathname: "/app/market/",
      search: `?offer=${ref.replace("#", "%23")}`,
    }),
  );
  assert.ok(
    !routeMatches(route, {
      pathname: "/app/market",
      search: `?x=1&offer=${encodeURIComponent(ref)}`,
    }),
  );
  assert.ok(!routeMatches(route, { pathname: "/app/market", search: "" }));
  assert.ok(
    !routeMatches(route, { pathname: "/app/market", search: "?offer=other" }),
  );
  assert.ok(
    routeMatches("/app/market", { pathname: "/app/market", search: "" }),
  );
  assert.ok(
    !routeMatches("/app/market", {
      pathname: "/app/market",
      search: "?offer=x",
    }),
  );
  assert.ok(
    !routeMatches("/app/market", { pathname: "/app/protection", search: "" }),
  );
  assert.ok(
    routeMatches(`/app/borrow/${encodeURIComponent(ref)}`, {
      pathname: `/app/borrow/${"ab".repeat(32)}%230`,
      search: "",
    }),
  );
  assert.ok(routeMatches("/", { pathname: "/", search: "" }));
});

test("the walked-through offer is open to the account and well protected", () => {
  const own = "a".repeat(56);
  const o = (ref, extra = {}) => ({
    ref,
    lane: "native",
    lender: "b".repeat(56),
    minProtection: "0",
    maxProtection: "500",
    allowedBorrower: null,
    ...extra,
  });
  const offers = [
    o("mine", { lender: own }),
    o("programmable", { lane: "programmable" }),
    o("unprotectable", { maxProtection: "0" }),
    o("private", { allowedBorrower: "c".repeat(56) }),
    o("one"),
    o("two"),
    o("required", { minProtection: "100" }),
  ];
  const counts = {
    mine: 9,
    programmable: 9,
    unprotectable: 9,
    private: 9,
    one: 1,
    two: 2,
    required: 1,
  };
  assert.equal(pickOffer(offers, counts, own), "two");
  assert.equal(pickOffer(offers, { ...counts, two: 1 }, own), "required");
  assert.equal(pickOffer(offers.slice(0, 4), counts, own), null);
  assert.equal(pickOffer([], {}, own), null);
  assert.equal(
    pickOffer([o("for-me", { allowedBorrower: own })], {}, own),
    "for-me",
  );
});

test("the walked-through loan is the first active native one", () => {
  assert.equal(
    pickLoan([
      { loanId: "x", status: "closed", lane: "native" },
      { loanId: "y", status: "active", lane: "programmable" },
      { loanId: "z", status: "active", lane: "native" },
      { loanId: "w", status: "active", lane: "native" },
    ]),
    "z",
  );
  assert.equal(pickLoan([]), null);
});

test("the highlight is padded and kept on screen", () => {
  const view = { width: 1000, height: 800 };
  assert.deepEqual(
    spotlight({ top: 100, left: 100, width: 200, height: 50 }, view),
    {
      top: 92,
      left: 92,
      width: 216,
      height: 66,
    },
  );
  assert.deepEqual(
    spotlight({ top: -50, left: 900, width: 300, height: 100 }, view),
    {
      top: 0,
      left: 892,
      width: 108,
      height: 58,
    },
  );
  assert.equal(
    spotlight({ top: 900, left: 0, width: 100, height: 100 }, view),
    null,
  );
});

test("the card docks on phones, centers alone, and keeps clear of the highlight", () => {
  const card = { width: 380, height: 260 };
  const phone = { width: DOCK_BELOW - 1, height: 800 };
  assert.deepEqual(
    placeCard({ top: 0, left: 0, width: 10, height: 10 }, phone, card),
    { mode: "docked" },
  );
  assert.deepEqual(placeCard(null, phone, card), { mode: "docked" });

  const view = { width: 1600, height: 900 };
  assert.deepEqual(placeCard(null, view, card), {
    mode: "center",
    top: 320,
    left: 610,
  });

  const overlaps = (p, t) =>
    p.left < t.left + t.width &&
    p.left + card.width > t.left &&
    p.top < t.top + t.height &&
    p.top + card.height > t.top;
  const inside = (p) =>
    p.top >= 16 &&
    p.left >= 16 &&
    p.top + card.height <= view.height - 16 &&
    p.left + card.width <= view.width - 16;

  // Room below: the card sits under the highlight.
  const small = { top: 100, left: 300, width: 400, height: 120 };
  const below = placeCard(small, view, card);
  assert.equal(below.mode, "anchored");
  assert.equal(below.top, 100 + 120 + 14);
  assert.equal(below.left, 300);
  // Near the bottom: above it.
  const low = { top: 600, left: 300, width: 400, height: 200 };
  const above = placeCard(low, view, card);
  assert.equal(above.top, 600 - 14 - 260);
  // Tall and wide: beside it, else the corner it covers least.
  for (const t of [
    { top: 20, left: 200, width: 700, height: 860 },
    { top: 20, left: 20, width: 1560, height: 860 },
    { top: 0, left: 900, width: 700, height: 900 },
  ]) {
    const p = placeCard(t, view, card);
    assert.equal(p.mode, "anchored");
    assert.ok(inside(p), JSON.stringify(p));
    if (t.width < 1500) assert.ok(!overlaps(p, t), JSON.stringify({ p, t }));
  }
});
