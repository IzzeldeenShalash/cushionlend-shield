import assert from "node:assert/strict";
import { test } from "node:test";
import {
  asOfText,
  classifyLag,
  LAG_BLOCKS,
  LAG_MS,
  SLOT_ZERO_MS,
  slotToMs,
  timeAgo,
} from "../dist/features/status/lag.js";

// Slot 112,000,000 on Preprod, and "now" 40 s after it.
const SLOT = "112000000";
const AT = SLOT_ZERO_MS + 112_000_000 * 1000;
const fresh = (over = {}) => ({
  indexedHeight: 5_510_000,
  tipHeight: 5_510_002,
  stale: false,
  staleReason: null,
  indexedSlot: SLOT,
  ...over,
});

test("Preprod slots map to ledger time, one slot per second", () => {
  assert.equal(slotToMs(SLOT), AT);
  assert.equal(slotToMs(0), SLOT_ZERO_MS);
  assert.equal(
    new Date(slotToMs(86_400)).toISOString(),
    "2022-06-21T00:00:00.000Z",
  );
});

test("time ago reads naturally at every scale", () => {
  assert.equal(timeAgo(0), "just now");
  assert.equal(timeAgo(9_999), "just now");
  assert.equal(timeAgo(40_000), "40 s ago");
  assert.equal(timeAgo(3 * 60_000 + 5_000), "3 min ago");
  assert.equal(timeAgo(2 * 3_600_000), "2 h ago");
  assert.equal(timeAgo(47 * 3_600_000), "47 h ago");
  assert.equal(timeAgo(5 * 86_400_000), "5 days ago");
  assert.equal(timeAgo(-5), "just now");
  assert.equal(timeAgo(Number.NaN), "just now");
});

test("a current index: near the tip with a recent block", () => {
  const lag = classifyLag(fresh(), AT + 40_000);
  assert.deepEqual(
    [lag.state, lag.warning, lag.blocksBehind, lag.ageMs, lag.height],
    ["current", false, 2, 40_000, 5_510_000],
  );
  assert.equal(asOfText(lag), "Data as of block 5,510,000 · 40 s ago");
  assert.equal(lag.reason, "The index is 2 blocks behind the chain tip.");
  // At the tip, and one block behind.
  assert.equal(
    classifyLag(fresh({ tipHeight: 5_510_000 }), AT).reason,
    "The index is at the chain tip.",
  );
  assert.equal(
    classifyLag(fresh({ tipHeight: 5_510_001 }), AT).reason,
    "The index is 1 block behind the chain tip.",
  );
});

test("the block threshold: exactly LAG_BLOCKS is current, one more lags", () => {
  const at = (behind) =>
    classifyLag(fresh({ tipHeight: 5_510_000 + behind }), AT + 1_000);
  assert.equal(at(LAG_BLOCKS).state, "current");
  const lagging = at(LAG_BLOCKS + 4);
  assert.deepEqual(
    [lagging.state, lagging.warning, lagging.label],
    ["lagging", true, "Index 14 blocks behind"],
  );
  assert.match(
    lagging.reason,
    /14 blocks behind the chain tip \(more than 10\)/,
  );
  // The tip below the index (a provider behind it) is never negative.
  assert.equal(at(-3).blocksBehind, 0);
});

test("the age threshold: an old indexed block lags even at the tip", () => {
  const atTip = fresh({ tipHeight: 5_510_000 });
  assert.equal(classifyLag(atTip, AT + LAG_MS).state, "current");
  const old = classifyLag(atTip, AT + LAG_MS + 1_000);
  assert.deepEqual([old.state, old.label], ["lagging", "Index behind"]);
  assert.match(old.reason, /made 10 min ago \(more than 10 minutes\)/);
  assert.equal(asOfText(old), "Data as of block 5,510,000 · 10 min ago");
});

test("the server's stale verdict wins over a close tip", () => {
  const lag = classifyLag(
    fresh({
      stale: true,
      staleReason: "The indexer has not advanced recently.",
    }),
    AT,
  );
  assert.deepEqual(
    [lag.state, lag.warning, lag.label, lag.reason],
    ["stale", true, "Index stale", "The indexer has not advanced recently."],
  );
  assert.equal(
    classifyLag(fresh({ stale: true }), AT).reason,
    "The index is not following the chain.",
  );
});

test("no indexed block, unknown tip or slot", () => {
  const none = classifyLag(
    { indexedHeight: null, tipHeight: null, stale: true, staleReason: null },
    AT,
  );
  assert.deepEqual(
    [none.state, none.warning, none.label, asOfText(none)],
    ["unavailable", true, "Index unavailable", "No indexed data"],
  );
  assert.equal(none.reason, "The chain index has not been built.");
  // Older servers name no slot: the badge shows the block alone.
  const noSlot = classifyLag(fresh({ indexedSlot: undefined }), AT);
  assert.deepEqual([noSlot.state, noSlot.ageMs], ["current", null]);
  assert.equal(asOfText(noSlot), "Data as of block 5,510,000");
  const noTip = classifyLag(fresh({ tipHeight: null }), AT);
  assert.deepEqual(
    [noTip.blocksBehind, noTip.reason],
    [null, "The index is following the chain."],
  );
  // A malformed slot is ignored, never parsed loosely.
  assert.equal(classifyLag(fresh({ indexedSlot: "12x" }), AT).ageMs, null);
});
