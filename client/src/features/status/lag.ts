/**
 * How current the app's data is: the block the chain index has read up to,
 * how long ago that block was made, and whether the index lags the chain
 * enough to warn about it. Pure, so the badge and the status page agree and
 * the rule is tested on its own.
 */

/** Preprod slot zero in POSIX milliseconds; one slot per second. */
export const SLOT_ZERO_MS = 1_655_683_200_000;

/** Blocks behind the provider's tip before the index counts as lagging. */
export const LAG_BLOCKS = 10;
/** Age of the indexed block before the index counts as lagging (10 min). */
export const LAG_MS = 10 * 60_000;

export type LagState = "current" | "lagging" | "stale" | "unavailable";

export type LagInput = {
  indexedHeight: number | null;
  tipHeight: number | null;
  /** The server's own verdict (checkpoint marked stale or not advancing). */
  stale: boolean;
  staleReason: string | null;
  /** Slot of the indexed block, when the server names it. */
  indexedSlot?: string | null;
};

export type Lag = {
  state: LagState;
  /** True for every state but "current": the badge shows its warning. */
  warning: boolean;
  height: number | null;
  blocksBehind: number | null;
  /** Milliseconds since the indexed block was made; null if unknown. */
  ageMs: number | null;
  /** Short words for the badge, e.g. "Index 14 blocks behind". */
  label: string;
  /** One sentence on why, for the status page and the badge's title. */
  reason: string;
};

/** Ledger time of a Preprod slot, in POSIX milliseconds. */
export function slotToMs(slot: string | number): number {
  return SLOT_ZERO_MS + Number(slot) * 1000;
}

const n = (x: number) => x.toLocaleString("en-US");

/** "just now", "40 s ago", "3 min ago", "2 h ago", "5 days ago". */
export function timeAgo(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const s = Math.floor(ms / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${n(d)} days ago`;
}

/**
 * Classify the index against the chain tip and the clock: "unavailable"
 * without an indexed block, "stale" when the server says so, "lagging" when
 * it is more than LAG_BLOCKS behind the tip or its block is older than
 * LAG_MS, and "current" otherwise.
 */
export function classifyLag(input: LagInput, nowMs: number): Lag {
  const height = input.indexedHeight;
  const blocksBehind =
    height !== null && input.tipHeight !== null
      ? Math.max(0, input.tipHeight - height)
      : null;
  const ageMs =
    input.indexedSlot != null && /^\d+$/.test(input.indexedSlot)
      ? Math.max(0, nowMs - slotToMs(input.indexedSlot))
      : null;
  const base = { height, blocksBehind, ageMs };
  if (height === null)
    return {
      ...base,
      state: "unavailable",
      warning: true,
      label: "Index unavailable",
      reason: input.staleReason ?? "The chain index has not been built.",
    };
  if (input.stale)
    return {
      ...base,
      state: "stale",
      warning: true,
      label: "Index stale",
      reason: input.staleReason ?? "The index is not following the chain.",
    };
  if (blocksBehind !== null && blocksBehind > LAG_BLOCKS)
    return {
      ...base,
      state: "lagging",
      warning: true,
      label: `Index ${n(blocksBehind)} blocks behind`,
      reason: `The index is ${n(blocksBehind)} blocks behind the chain tip (more than ${LAG_BLOCKS}).`,
    };
  if (ageMs !== null && ageMs > LAG_MS)
    return {
      ...base,
      state: "lagging",
      warning: true,
      label: "Index behind",
      reason: `The newest indexed block was made ${timeAgo(ageMs)} (more than ${LAG_MS / 60_000} minutes).`,
    };
  return {
    ...base,
    state: "current",
    warning: false,
    label: "Index current",
    reason:
      blocksBehind === null
        ? "The index is following the chain."
        : blocksBehind === 0
          ? "The index is at the chain tip."
          : `The index is ${blocksBehind} ${blocksBehind === 1 ? "block" : "blocks"} behind the chain tip.`,
  };
}

/** "Data as of block 5,510,000 · 40 s ago" (the time only when known). */
export function asOfText(lag: Lag): string {
  if (lag.height === null) return "No indexed data";
  const ago = lag.ageMs === null ? "" : ` · ${timeAgo(lag.ageMs)}`;
  return `Data as of block ${n(lag.height)}${ago}`;
}
