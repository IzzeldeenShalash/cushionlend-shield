import assert from "node:assert/strict";
import { test } from "node:test";
import {
  closedOffers,
  historyKey,
  lifetimeHours,
  MAX_HISTORY,
  parseHistory,
  readRepeat,
  rememberOffers,
  repeatDraft,
  repeatPath,
  repeatQuery,
  SLOT_ZERO_MS,
  shortRef,
  termOf,
} from "../dist/features/market/repeat-offer.js";

const UNIT = `${"ab".repeat(28)}74555344`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SLOT = 112_000_000;
const CREATED = Number(SLOT_ZERO_MS) + SLOT * 1000;
const REF = `${"c4".repeat(32)}#1`;

const offer = (over = {}) => ({
  ref: REF,
  lane: "native",
  asset: UNIT,
  principal: "2500",
  interest: "125",
  collateralLovelace: "6000000000",
  depositLovelace: "3000000",
  durationMs: String(30 * DAY),
  expiryMs: String(CREATED + 48 * HOUR),
  minProtection: "250",
  maxProtection: "1000",
  maxPremium: "40",
  allowedBorrower: null,
  createdSlot: String(SLOT),
  ...over,
});

test("an offer's terms become the form's values", () => {
  const d = repeatDraft(offer(), UNIT);
  assert.deepEqual(d, {
    ref: REF,
    fields: {
      principal: "2500",
      interest: "125",
      collateralAda: "6000",
      term: "30",
      termUnit: "days",
      expiryHours: "48",
      minProtection: "250",
      maxProtection: "1000",
      maxPremium: "40",
      depositAda: "3",
    },
    borrower: null,
  });
  // The borrower restriction is kept.
  const key = "e".repeat(56);
  assert.equal(
    repeatDraft(offer({ allowedBorrower: key }), UNIT).borrower,
    key,
  );
  // Another lane or asset cannot be posted from this form.
  assert.equal(repeatDraft(offer({ lane: "programmable" }), UNIT), null);
  assert.equal(repeatDraft(offer({ asset: "lovelace" }), UNIT), null);
});

test("the expiry is a lifetime from now, never the old timestamp", () => {
  const d = repeatDraft(offer(), UNIT);
  assert.ok(!JSON.stringify(d).includes(offer().expiryMs));
  // Rounded up to whole hours and kept within 1 to 720.
  assert.equal(
    lifetimeHours(offer({ expiryMs: String(CREATED + 90 * 60_000) })),
    2n,
  );
  assert.equal(
    lifetimeHours(offer({ expiryMs: String(CREATED + 60 * DAY) })),
    720n,
  );
  assert.equal(lifetimeHours(offer({ expiryMs: String(CREATED + 1000) })), 1n);
  // Unknown or impossible creation times fall back to a day.
  assert.equal(lifetimeHours(offer({ expiryMs: String(CREATED - 1) })), 24n);
  assert.equal(lifetimeHours(offer({ createdSlot: "x" })), 24n);
});

test("terms pick the largest exact unit; ADA rounds up", () => {
  assert.deepEqual(termOf(String(7 * DAY)), { term: "7", unit: "days" });
  assert.deepEqual(termOf(String(36 * HOUR)), { term: "36", unit: "hours" });
  assert.deepEqual(termOf(String(90 * 60_000)), {
    term: "90",
    unit: "minutes",
  });
  assert.deepEqual(termOf("90001"), { term: "2", unit: "minutes" });
  const d = repeatDraft(
    offer({ collateralLovelace: "2500000", depositLovelace: "500000000" }),
    UNIT,
  );
  assert.equal(d.fields.collateralAda, "3");
  // Locked ADA stays within the form's 3 to 100.
  assert.equal(d.fields.depositAda, "100");
  assert.equal(
    repeatDraft(offer({ depositLovelace: "1000000" }), UNIT).fields.depositAda,
    "3",
  );
});

test("the draft round-trips through the page address", () => {
  const key = "e".repeat(56);
  const d = repeatDraft(offer({ allowedBorrower: key }), UNIT);
  const q = repeatQuery(d);
  assert.equal(
    q,
    `repeat=${encodeURIComponent(REF)}&principal=2500&interest=125&collateral=6000&term=30&unit=days&lifetime=48&minProtection=250&maxProtection=1000&maxPremium=40&deposit=3&borrower=${key}`,
  );
  assert.deepEqual(readRepeat(new URLSearchParams(q)), d);
  assert.equal(repeatPath(d), `/app/market/new?${q}`);
  const open = repeatDraft(offer(), UNIT);
  assert.deepEqual(readRepeat(new URLSearchParams(repeatQuery(open))), open);
});

test("a malformed address prefills nothing", () => {
  const q = new URLSearchParams(repeatQuery(repeatDraft(offer(), UNIT)));
  const without = (k) => {
    const c = new URLSearchParams(q);
    c.delete(k);
    return c;
  };
  const with_ = (k, v) => {
    const c = new URLSearchParams(q);
    c.set(k, v);
    return c;
  };
  assert.equal(readRepeat(new URLSearchParams("principal=1")), null);
  assert.equal(readRepeat(without("lifetime")), null);
  assert.equal(readRepeat(with_("repeat", "abc#0")), null);
  assert.equal(readRepeat(with_("principal", "1.5")), null);
  assert.equal(readRepeat(with_("unit", "weeks")), null);
  assert.equal(readRepeat(with_("borrower", "zz")), null);
});

test("references are shortened for people", () => {
  assert.equal(shortRef(REF), "c4c4c4c4…c4c4#1");
  assert.equal(shortRef("abc#0"), "abc#0");
});

test("the wallet's offers are remembered so closed ones can be repeated", () => {
  const ref = (c) => `${c.repeat(64)}#0`;
  const a = {
    ...offer({ ref: ref("a"), createdSlot: "100" }),
    status: "open",
    lender: "1".repeat(56),
  };
  const b = offer({ ref: ref("b"), createdSlot: "200" });
  const c = offer({ ref: ref("c"), createdSlot: "300" });
  let history = rememberOffers([], [a, b]);
  assert.deepEqual(
    history.map((o) => o.ref),
    [b.ref, a.ref],
  );
  // Only the public terms are kept.
  assert.equal("status" in history[1], false);
  assert.equal("lender" in history[1], false);
  // a was accepted or cancelled; c is new.
  history = rememberOffers(history, [b, c]);
  assert.deepEqual(
    history.map((o) => o.ref),
    [c.ref, b.ref, a.ref],
  );
  assert.deepEqual(
    closedOffers(history, [b, c]).map((o) => o.ref),
    [a.ref],
  );
  // Bounded, newest kept.
  const many = Array.from({ length: MAX_HISTORY + 5 }, (_, i) =>
    offer({
      ref: `${i.toString(16).padStart(64, "0")}#0`,
      createdSlot: String(i),
    }),
  );
  const kept = rememberOffers([], many);
  assert.equal(kept.length, MAX_HISTORY);
  assert.equal(kept[0].createdSlot, String(MAX_HISTORY + 4));
  // Stored history is read back, malformed entries dropped.
  assert.deepEqual(parseHistory(JSON.parse(JSON.stringify(history))), history);
  assert.deepEqual(parseHistory([{ ref: "x" }, history[0], null]), [
    history[0],
  ]);
  assert.deepEqual(parseHistory("nope"), []);
  assert.equal(
    historyKey("preprod", "addr_test1xyz"),
    "shield.own-offers.v1:preprod:addr_test1xyz",
  );
});
