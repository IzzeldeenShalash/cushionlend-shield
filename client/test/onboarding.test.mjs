import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checklistSteps,
  checklistVisible,
  DEMO_SEEN_KEY,
  MIN_TEST_LOVELACE,
  parsePrefs,
  prefsKey,
  progress,
  STEP_IDS,
  serializePrefs,
} from "../dist/features/onboarding/checklist.js";

/** A first visit: no wallet in the browser, nothing done. */
const fresh = {
  walletFound: false,
  connected: false,
  network: null,
  lovelace: null,
  principal: null,
  demoSeen: false,
  agreements: null,
  openOffers: null,
};
/** A connected, funded Preprod wallet without any agreement yet. */
const funded = {
  ...fresh,
  walletFound: true,
  connected: true,
  network: "ready",
  lovelace: 40_000_000n,
  principal: 5_000n,
  agreements: 0,
  openOffers: 0,
};
const doneIds = (input) =>
  checklistSteps(input)
    .filter((s) => s.done)
    .map((s) => s.id);
const prefs = { dismissed: false, collapsed: false };

test("six steps, in order, none done on a first visit", () => {
  const steps = checklistSteps(fresh);
  assert.deepEqual(
    steps.map((s) => s.id),
    ["wallet", "ada", "tusdm", "connect", "demo", "first"],
  );
  assert.deepEqual(
    STEP_IDS,
    steps.map((s) => s.id),
  );
  assert.deepEqual(progress(steps), { done: 0, total: 6 });
});

test("a wallet in the browser ticks the install step before connecting", () => {
  assert.deepEqual(doneIds({ ...fresh, walletFound: true }), ["wallet"]);
});

test("a wallet on another network does not count as set to Preprod", () => {
  const ids = doneIds({ ...funded, network: "wrong-network" });
  assert.ok(!ids.includes("wallet"));
  assert.ok(ids.includes("connect"));
});

test("connected and funded ticks wallet, test ADA, tUSDM and connect", () => {
  const steps = checklistSteps(funded);
  assert.deepEqual(doneIds(funded), ["wallet", "ada", "tusdm", "connect"]);
  assert.deepEqual(progress(steps), { done: 4, total: 6 });
});

test("test ADA ticks at 10 ADA, not below", () => {
  assert.equal(MIN_TEST_LOVELACE, 10_000_000n);
  const at = (lovelace) => doneIds({ ...funded, lovelace }).includes("ada");
  assert.equal(at(9_999_999n), false);
  assert.equal(at(10_000_000n), true);
  assert.equal(at(null), false);
});

test("tUSDM ticks with any positive balance", () => {
  assert.equal(doneIds({ ...funded, principal: 0n }).includes("tusdm"), false);
  assert.equal(doneIds({ ...funded, principal: 1n }).includes("tusdm"), true);
});

test("balances never tick without a connected wallet", () => {
  const ids = doneIds({ ...fresh, lovelace: 50_000_000n, principal: 9n });
  assert.deepEqual(ids, []);
});

test("the demo and a first offer or agreement tick their steps", () => {
  assert.ok(doneIds({ ...fresh, demoSeen: true }).includes("demo"));
  assert.ok(doneIds({ ...funded, openOffers: 1 }).includes("first"));
  assert.ok(doneIds({ ...funded, agreements: 2 }).includes("first"));
  assert.ok(!doneIds({ ...funded, openOffers: null }).includes("first"));
});

test("visible for a new user, hidden when complete, dismissed, demo, loading or returning", () => {
  const steps = checklistSteps(funded);
  const base = { steps, prefs, demo: false, loading: false, agreements: 0 };
  assert.equal(checklistVisible(base), true);
  assert.equal(
    checklistVisible({ ...base, prefs: { ...prefs, collapsed: true } }),
    true,
    "collapsed still shows the card's header",
  );
  assert.equal(
    checklistVisible({ ...base, prefs: { ...prefs, dismissed: true } }),
    false,
  );
  assert.equal(checklistVisible({ ...base, demo: true }), false);
  assert.equal(checklistVisible({ ...base, loading: true }), false);
  assert.equal(checklistVisible({ ...base, agreements: 3 }), false);
  const all = checklistSteps({ ...funded, demoSeen: true, openOffers: 1 });
  assert.deepEqual(progress(all), { done: 6, total: 6 });
  assert.equal(checklistVisible({ ...base, steps: all }), false);
  // Without a wallet the card invites a first visitor.
  assert.equal(
    checklistVisible({
      ...base,
      steps: checklistSteps(fresh),
      agreements: null,
    }),
    true,
  );
});

test("choices are stored per wallet, with a guest key and a shared demo flag", () => {
  const a = "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer";
  const b = "addr_test1vpu5vlrf4xkxv2qpwngf6cjhtw542ayty80v8dyr49rf5eg";
  assert.equal(prefsKey(a), `shield.onboarding.${a}`);
  assert.notEqual(prefsKey(a), prefsKey(b));
  assert.equal(prefsKey(null), "shield.onboarding.guest");
  // Anything that is not a plain address never shapes the key.
  assert.equal(prefsKey("../x"), "shield.onboarding.guest");
  assert.equal(DEMO_SEEN_KEY, "shield.onboarding.demo");
});

test("stored choices round-trip and anything unexpected reads as none", () => {
  const p = { dismissed: true, collapsed: false };
  assert.deepEqual(parsePrefs(serializePrefs(p)), p);
  assert.deepEqual(parsePrefs(null), prefs);
  assert.deepEqual(parsePrefs("not json"), prefs);
  assert.deepEqual(parsePrefs("[]"), prefs);
  assert.deepEqual(parsePrefs('{"dismissed":"yes","collapsed":1}'), prefs);
  assert.deepEqual(parsePrefs('{"collapsed":true}'), {
    dismissed: false,
    collapsed: true,
  });
});
