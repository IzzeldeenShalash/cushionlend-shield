import assert from "node:assert/strict";
import { test } from "node:test";
import {
  actionCommands,
  commandScore,
  EXTRA_SCREENS,
  fuzzyScore,
  MAX_RESULTS,
  moveActive,
  normalize,
  paletteResults,
  readReference,
  screenCommands,
  shortHex,
} from "../dist/features/palette/palette.js";

const SCREENS = [
  { path: "/", title: "CushionLend Shield", summary: "Protocol overview." },
  { path: "/app", title: "Overview", summary: "Your positions." },
  {
    path: "/app/market",
    title: "Lending market",
    summary: "Browse valid lending offers.",
  },
  {
    path: "/app/market/new",
    title: "Create a lending offer",
    summary: "Set principal, interest and term.",
  },
  { path: "/app/borrow/:offerRef", title: "Borrow", summary: "Accept." },
  { path: "/app/loans/:id", title: "Agreement", summary: "Terms." },
  { path: "/app/risk", title: "Risk Lab", summary: "Scenario analysis." },
  {
    path: "/app/protection",
    title: "Protection market",
    summary: "Commit a reserve.",
  },
  { path: "/app/settings", title: "Settings", summary: "Preferences." },
  { path: "*", title: "Page not found", summary: "Recovery." },
];
const HASH = "21fe4fb17025f1634bf800777148e9cd18ab7be70157c6c15edbd65c7356b9a2";
const commands = () => [
  ...actionCommands({ connected: false, demo: false }),
  ...screenCommands(SCREENS),
];
const labels = (list) => list.map((c) => c.label);

test("normalize: case, accents and spaces", () => {
  assert.equal(normalize("  Rïsk   LAB "), "risk lab");
});

test("fuzzy: substrings beat scattered letters, starts beat middles, misses are null", () => {
  assert.equal(fuzzyScore("", "Risk Lab"), 0);
  assert.equal(fuzzyScore("xyz", "Risk Lab"), null);
  assert.equal(fuzzyScore("bal", "Risk Lab"), null);
  const prefix = fuzzyScore("risk", "Risk Lab");
  const word = fuzzyScore("lab", "Risk Lab");
  const middle = fuzzyScore("isk", "Risk Lab");
  const scattered = fuzzyScore("rlb", "Risk Lab");
  assert.ok(prefix > word, "start of text beats start of a word");
  assert.ok(word > middle, "start of a word beats the middle");
  assert.ok(middle > scattered, "a substring beats letters in order");
  assert.ok(scattered > 0);
  // Word starts count: "lm" finds Lending Market before Ballroom.
  assert.ok(fuzzyScore("lm", "Lending market") > fuzzyScore("lm", "Ballroom"));
});

test("screens: no parameters, no catch-all, extras added once, Home for /", () => {
  const list = screenCommands([...SCREENS, EXTRA_SCREENS[0]]);
  const paths = list.map((c) => c.run.path);
  assert.ok(!paths.some((p) => p.includes(":") || p === "*"));
  assert.equal(new Set(paths).size, paths.length);
  assert.equal(list[0].label, "Home");
  for (const extra of EXTRA_SCREENS) assert.ok(paths.includes(extra.path));
  assert.ok(paths.includes("/check"));
});

test("actions follow the wallet and demo state", () => {
  assert.deepEqual(labels(actionCommands({ connected: false, demo: false })), [
    "Connect wallet",
    "Turn demo mode on",
    "Open the Shield Assistant",
  ]);
  assert.deepEqual(labels(actionCommands({ connected: true, demo: true })), [
    "Open wallet",
    "Turn demo mode off",
    "Open the Shield Assistant",
  ]);
});

test("empty query lists actions then screens", () => {
  const list = paletteResults("", commands());
  assert.equal(list[0].label, "Connect wallet");
  assert.ok(list.length <= MAX_RESULTS);
  assert.ok(labels(list).includes("Risk Lab"));
});

test("typing ranks the best match first and ends with explorer and assistant", () => {
  const list = paletteResults("risk", commands());
  assert.equal(list[0].label, "Risk Lab");
  assert.deepEqual(list[0].run, { type: "navigate", path: "/app/risk" });
  const tail = list.slice(-2);
  assert.equal(tail[0].label, "Find “risk” in the explorer");
  assert.deepEqual(tail[0].run, {
    type: "navigate",
    path: "/app/explorer?q=risk",
  });
  assert.deepEqual(tail[1].run, { type: "ask", question: "risk" });
  // Scattered letters still find a screen.
  assert.equal(paletteResults("lndmkt", commands())[0].label, "Lending market");
  // Words in the summary count too, below the labels.
  assert.ok(
    labels(paletteResults("scenario", commands())).includes("Risk Lab"),
  );
  assert.equal(paletteResults("connect", commands())[0].run.type, "wallet");
  assert.equal(paletteResults("demo", commands())[0].run.type, "demo");
});

test("free text becomes a question for the assistant, filled in, never sent", () => {
  const q = "what happens if my borrower defaults?";
  const list = paletteResults(q, commands());
  const ask = list.at(-1);
  assert.equal(ask.group, "Ask");
  assert.equal(ask.label, `Ask the Shield Assistant: “${q}”`);
  assert.deepEqual(ask.run, { type: "ask", question: q });
  // One or two letters: no explorer search or question yet.
  assert.ok(!paletteResults("r", commands()).some((c) => c.group === "Ask"));
  assert.ok(!paletteResults("ri", commands()).some((c) => c.group === "Ask"));
});

test("references: offer outputs, agreement ids or tx hashes, explorer links", () => {
  assert.deepEqual(readReference(`${HASH.toUpperCase()}#3`), {
    kind: "output",
    txHash: HASH,
    index: 3,
    ref: `${HASH}#3`,
  });
  assert.deepEqual(readReference(` ${HASH} `), { kind: "hash", hash: HASH });
  assert.deepEqual(
    readReference(`https://preprod.cardanoscan.io/transaction/${HASH}`),
    { kind: "hash", hash: HASH },
  );
  assert.equal(readReference(HASH.slice(1)), null);
  assert.equal(readReference(`${HASH}#`), null);
  assert.equal(readReference(`risk ${HASH}`), null);
  assert.equal(readReference(`https://x.example/${HASH}/${HASH}`), null);
  assert.equal(shortHex(HASH), "21fe4fb1…56b9a2");
  assert.equal(shortHex("abc"), "abc");
});

test("a pasted reference opens it first: offer to borrow, hash to agreement or /check", () => {
  const offer = paletteResults(`${HASH}#0`, commands());
  assert.deepEqual(offer[0].run, {
    type: "navigate",
    path: `/app/borrow/${HASH}%230`,
  });
  assert.equal(offer[0].label, "Open offer 21fe4fb1…56b9a2#0");
  assert.deepEqual(offer[1].run, {
    type: "navigate",
    path: `/check?tx=${HASH}`,
  });
  const hash = paletteResults(HASH, commands());
  assert.deepEqual(
    hash.slice(0, 2).map((c) => c.run),
    [
      { type: "navigate", path: `/app/loans/${HASH}` },
      { type: "navigate", path: `/check?tx=${HASH}` },
    ],
  );
  assert.equal(hash[0].label, "Open agreement 21fe4fb1…56b9a2");
  // No explorer text search for a reference.
  assert.ok(!hash.some((c) => c.key === "search"));
});

test("commandScore reads hints and keywords below labels", () => {
  const [risk] = screenCommands([SCREENS[6]]);
  assert.ok(commandScore("risk", risk) > commandScore("scenario", risk));
  assert.equal(commandScore("zzz", risk), null);
});

test("moveActive wraps with arrows and jumps with Home, End and pages", () => {
  assert.equal(moveActive(-1, 5, "ArrowDown"), 0);
  assert.equal(moveActive(4, 5, "ArrowDown"), 0);
  assert.equal(moveActive(0, 5, "ArrowUp"), 4);
  assert.equal(moveActive(2, 5, "ArrowUp"), 1);
  assert.equal(moveActive(3, 5, "Home"), 0);
  assert.equal(moveActive(0, 5, "End"), 4);
  assert.equal(moveActive(1, 12, "PageDown"), 6);
  assert.equal(moveActive(10, 12, "PageDown"), 11);
  assert.equal(moveActive(3, 12, "PageUp"), 0);
  assert.equal(moveActive(0, 0, "ArrowDown"), -1);
});
