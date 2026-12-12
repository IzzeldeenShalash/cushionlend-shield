import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alertNotification,
  describeWatch,
  emptyState,
  findNewMatches,
  MAX_ALERTS,
  matchesWatch,
  parseState,
  rateFraction,
  rateWithin,
  recordMatches,
  storageKey,
  validateWatch,
  watchInput,
} from "../dist/features/market/offer-watch.js";

const UNIT = `${"ab".repeat(28)}74555344`;
const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const ME = "d".repeat(56);
const ctx = { viewer: ME, nowMs: NOW };

let n = 0;
const offer = (over = {}) => {
  n++;
  return {
    ref: `${n.toString(16).padStart(64, "0")}#0`,
    lender: "1".repeat(56),
    asset: UNIT,
    principal: "1000",
    interest: "50",
    durationMs: String(30 * DAY),
    expiryMs: String(NOW + DAY),
    maxProtection: "0",
    allowedBorrower: null,
    status: "open",
    ...over,
  };
};

const watch = (over = {}) => ({
  id: "w1",
  asset: UNIT,
  minPrincipal: "500",
  maxRatePct: "5",
  maxTermDays: "30",
  minProtection: null,
  createdAt: 0,
  ...over,
});

test("the rate is compared as an exact fraction of the principal", () => {
  assert.deepEqual(rateFraction("5"), { num: 5n, den: 100n });
  assert.deepEqual(rateFraction("4.25"), { num: 425n, den: 10_000n });
  // 50 / 1000 = 5% exactly: within 5%, outside 4.9999%.
  assert.equal(rateWithin("50", "1000", "5"), true);
  assert.equal(rateWithin("50", "1000", "4.9999"), false);
  // One unit above the bound on a large principal is still caught.
  assert.equal(rateWithin("500000000001", "10000000000000", "5"), false);
  assert.equal(rateWithin("500000000000", "10000000000000", "5"), true);
  // A rate that floats cannot hold exactly: 1/3 against 33.3333%.
  assert.equal(rateWithin("1", "3", "33.3333"), false);
  assert.equal(rateWithin("1", "3", "33.3334"), true);
  assert.equal(rateWithin("0", "0", "5"), false);
  assert.throws(() => rateFraction("5%"));
});

test("an offer matches only when every criterion holds", () => {
  const w = watch();
  assert.equal(matchesWatch(offer(), w, ctx), true);
  assert.equal(
    matchesWatch(offer({ principal: "499", interest: "1" }), w, ctx),
    false,
  );
  assert.equal(
    matchesWatch(offer({ principal: "500", interest: "25" }), w, ctx),
    true,
  );
  assert.equal(matchesWatch(offer({ interest: "51" }), w, ctx), false);
  assert.equal(
    matchesWatch(offer({ durationMs: String(30 * DAY + 1) }), w, ctx),
    false,
  );
  assert.equal(matchesWatch(offer({ asset: "lovelace" }), w, ctx), false);
  assert.equal(matchesWatch(offer({ status: "spent" }), w, ctx), false);
  assert.equal(matchesWatch(offer({ expiryMs: String(NOW) }), w, ctx), false);
  // Never the viewer's own offer, nor one private to somebody else.
  assert.equal(matchesWatch(offer({ lender: ME }), w, ctx), false);
  assert.equal(
    matchesWatch(offer({ allowedBorrower: "9".repeat(56) }), w, ctx),
    false,
  );
  assert.equal(matchesWatch(offer({ allowedBorrower: ME }), w, ctx), true);
  // Minimum protection: the offer must allow at least that much.
  const p = watch({ minProtection: "300" });
  assert.equal(matchesWatch(offer({ maxProtection: "299" }), p, ctx), false);
  assert.equal(matchesWatch(offer({ maxProtection: "300" }), p, ctx), true);
  // Malformed numbers are never a match.
  assert.equal(matchesWatch(offer({ principal: "1e3" }), w, ctx), false);
});

test("new matches notify once per offer, never twice", () => {
  const a = offer();
  const b = offer({ interest: "80" });
  const c = offer({ interest: "20" });
  const watches = [watch(), watch({ id: "w2", maxRatePct: "10" })];
  let state = { ...emptyState(), watches };
  const first = findNewMatches([a, b, c], watches, state.seen, ctx);
  assert.deepEqual(
    first.map((f) => [f.offer.ref, f.watchId]),
    [
      [a.ref, "w1"],
      [b.ref, "w2"],
      [c.ref, "w1"],
    ],
  );
  state = recordMatches(state, first, NOW);
  assert.equal(state.alerts.length, 3);
  // The next refresh sees the same offers again plus one new one.
  const d = offer({ principal: "2000", interest: "40" });
  const second = findNewMatches([a, b, c, d], watches, state.seen, ctx);
  assert.deepEqual(
    second.map((f) => f.offer.ref),
    [d.ref],
  );
  state = recordMatches(state, second, NOW + 1);
  assert.equal(state.alerts[0].ref, d.ref);
  assert.equal(
    findNewMatches([a, b, c, d], watches, state.seen, ctx).length,
    0,
  );
  // The same offer listed twice in one refresh notifies once.
  const e = offer();
  assert.equal(findNewMatches([e, e], watches, [], ctx).length, 1);
  // Nothing found leaves the state as it was.
  assert.equal(recordMatches(state, [], NOW), state);
});

test("alerts are bounded, newest first", () => {
  let state = emptyState();
  for (let i = 0; i < MAX_ALERTS + 5; i++)
    state = recordMatches(state, [{ offer: offer(), watchId: "w1" }], i);
  assert.equal(state.alerts.length, MAX_ALERTS);
  assert.equal(state.alerts[0].atMs, MAX_ALERTS + 4);
  assert.equal(state.seen.length, MAX_ALERTS + 5);
});

test("the watch form is validated into exact criteria", () => {
  const ok = validateWatch({
    asset: UNIT,
    minPrincipal: " 01000 ",
    maxRatePct: "4.5",
    maxTermDays: "30",
    minProtection: "",
  });
  assert.deepEqual(ok.errors, {});
  assert.deepEqual(ok.criteria, {
    asset: UNIT,
    minPrincipal: "1000",
    maxRatePct: "4.5",
    maxTermDays: "30",
    minProtection: null,
  });
  const bad = validateWatch({
    asset: "",
    minPrincipal: "-1",
    maxRatePct: "1001",
    maxTermDays: "0",
    minProtection: "x",
  });
  assert.deepEqual(Object.keys(bad.errors).sort(), [
    "asset",
    "maxRatePct",
    "maxTermDays",
    "minPrincipal",
    "minProtection",
  ]);
  assert.equal(bad.criteria, undefined);
  assert.ok(
    validateWatch({ ...watchInput(watch()), maxRatePct: "1000" }).criteria,
  );
  assert.equal(
    validateWatch({ ...watchInput(watch()), minProtection: "0" }).criteria
      .minProtection,
    null,
  );
});

test("a match becomes a notification that links to the borrow page", () => {
  const o = offer({
    principal: "2500",
    interest: "100",
    durationMs: String(14 * DAY),
  });
  const [found] = findNewMatches([o], [watch({ minPrincipal: "0" })], [], ctx);
  const state = recordMatches(emptyState(), [found], NOW);
  const note = alertNotification(state.alerts[0], "tUSDM");
  assert.equal(note.id, `offer:${o.ref}`);
  assert.equal(note.kind, "offer");
  assert.equal(note.href, `/app/borrow/${encodeURIComponent(o.ref)}`);
  assert.equal(
    note.body,
    "A new offer of 2,500 tUSDM at 4.00% for 14 days matches your offer watch.",
  );
  assert.equal(note.atMs, NOW);
  assert.equal(
    describeWatch(watch({ minProtection: "300" }), "tUSDM"),
    "At least 500 tUSDM · up to 5% for the term · up to 30 days · protection of 300 tUSDM allowed",
  );
});

test("stored state is read back field by field", () => {
  const good = recordMatches(
    { ...emptyState(), watches: [watch()] },
    [{ offer: offer(), watchId: "w1" }],
    NOW,
  );
  assert.deepEqual(parseState(JSON.parse(JSON.stringify(good))), good);
  assert.deepEqual(parseState(null), emptyState());
  assert.deepEqual(parseState("x"), emptyState());
  const mixed = parseState({
    watches: [watch(), { id: "bad id!" }, watch({ maxRatePct: "abc" })],
    seen: ["nope", good.seen[0], good.seen[0]],
    alerts: [{ ref: "x" }, good.alerts[0]],
  });
  assert.equal(mixed.watches.length, 1);
  assert.deepEqual(mixed.seen, [good.seen[0]]);
  assert.deepEqual(mixed.alerts, [good.alerts[0]]);
  assert.equal(
    storageKey("preprod", "addr_test1xyz"),
    "shield.offer-watch.v1:preprod:addr_test1xyz",
  );
});
