import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanLabel,
  exportLabels,
  IMPORT_MAX,
  importLabels,
  importSummary,
  LABEL_MAX,
  LABELS_FORMAT,
  LABELS_MAX,
  labelOf,
  labelsFileName,
  labelsKey,
  normalizeSubject,
  parseBook,
  removeLabel,
  serializeBook,
  setLabel,
  shortSubject,
} from "../dist/features/labels/labels.js";

const KEY = "2".repeat(56);
const OTHER = "ab".repeat(28);
const ADDR =
  "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae";

test("subjects: key hashes and bech32 addresses, lower-cased", () => {
  assert.equal(normalizeSubject(KEY), KEY);
  assert.equal(normalizeSubject(` ${OTHER.toUpperCase()} `), OTHER);
  assert.equal(normalizeSubject(ADDR), ADDR);
  assert.equal(normalizeSubject("2".repeat(55)), null);
  assert.equal(normalizeSubject(`${KEY}0`), null);
  assert.equal(normalizeSubject("addr_test1<script>"), null);
  // "b", "i", "o" and "1" are not bech32 data characters.
  assert.equal(normalizeSubject(`addr_test1${"b".repeat(40)}`), null);
  assert.equal(normalizeSubject("__proto__"), null);
});

test("short form: 8 and 6 of a key hash, 12 and 6 of an address", () => {
  assert.equal(shortSubject(KEY), "22222222…222222");
  assert.equal(shortSubject(ADDR), "addr_test1qz…68faae");
  assert.equal(shortSubject("short"), "short");
});

test("labels: one line, trimmed, bounded, plain text", () => {
  assert.deepEqual(cleanLabel("  Ali –   lender \n"), {
    ok: true,
    label: "Ali – lender",
  });
  assert.deepEqual(cleanLabel("   "), { ok: false, error: "Enter a label." });
  assert.deepEqual(cleanLabel("<b>Ali</b>"), {
    ok: false,
    error: "Labels cannot contain < or >.",
  });
  assert.equal(cleanLabel("Ali\u0000").ok, false);
  assert.equal(cleanLabel("Ali‮rednel").ok, false);
  assert.equal(cleanLabel("Ali⁦x").ok, false);
  assert.equal(cleanLabel("x".repeat(LABEL_MAX)).ok, true);
  assert.deepEqual(cleanLabel("x".repeat(LABEL_MAX + 1)), {
    ok: false,
    error: `Keep labels to ${LABEL_MAX} characters.`,
  });
  // Characters, not UTF-16 units: 40 emoji fit.
  assert.equal(cleanLabel("🛡".repeat(LABEL_MAX)).ok, true);
  // Quotes and ampersands are fine: labels render as text.
  assert.deepEqual(cleanLabel(`"Bob" & Co's`), {
    ok: true,
    label: `"Bob" & Co's`,
  });
  // Canonical composition: e + combining acute is one character.
  assert.equal(cleanLabel("Amélie").label, "Amélie");
});

test("set, read, replace and delete", () => {
  let book = parseBook(null);
  const first = setLabel(book, KEY, "Ali – lender");
  assert.equal(first.ok, true);
  book = first.book;
  assert.equal(labelOf(book, KEY), "Ali – lender");
  assert.equal(labelOf(book, KEY.toUpperCase()), "Ali – lender");
  assert.equal(labelOf(book, OTHER), null);
  book = setLabel(book, KEY, "Ali").book;
  assert.equal(book.size, 1);
  assert.equal(labelOf(book, KEY), "Ali");
  assert.deepEqual(setLabel(book, "nope", "x"), {
    ok: false,
    error: "This is not an address or key hash.",
  });
  assert.equal(setLabel(book, OTHER, "<i>").ok, false);
  const removed = removeLabel(book, KEY);
  assert.equal(removed.size, 0);
  assert.equal(book.size, 1, "the original book is unchanged");
  assert.equal(removeLabel(removed, KEY), removed);
});

test("at most LABELS_MAX labels; replacing one is still allowed", () => {
  const full = new Map(
    Array.from({ length: LABELS_MAX }, (_, i) => [
      i.toString(16).padStart(56, "0"),
      `n${i}`,
    ]),
  );
  const refused = setLabel(full, OTHER, "one more");
  assert.equal(refused.ok, false);
  assert.match(refused.error, /500 labels/);
  assert.equal(setLabel(full, "0".repeat(56), "renamed").ok, true);
});

test("storage: round trip, sorted, tolerant of bad data", () => {
  const book = setLabel(
    setLabel(new Map(), OTHER, "Bea").book,
    KEY,
    "Ali",
  ).book;
  const raw = serializeBook(book);
  assert.deepEqual(JSON.parse(raw), {
    v: 1,
    labels: [
      { subject: KEY, label: "Ali" },
      { subject: OTHER, label: "Bea" },
    ],
  });
  assert.deepEqual([...parseBook(raw)], [...book].sort());
  assert.equal(parseBook("not json").size, 0);
  assert.equal(parseBook('{"labels": 5}').size, 0);
  const mixed = JSON.stringify({
    labels: [
      { subject: KEY, label: "Ali" },
      { subject: "bad", label: "x" },
      { subject: OTHER, label: "<script>" },
      { subject: KEY, label: "duplicate" },
      null,
    ],
  });
  assert.deepEqual([...parseBook(mixed)], [[KEY, "Ali"]]);
  assert.equal(
    labelsKey("preprod", "addr_test1xyz"),
    "shield.labels.v1.preprod.addr_test1xyz",
  );
});

test("export: the format, network and labels", () => {
  const book = setLabel(new Map(), KEY, "Ali – lender").book;
  const text = exportLabels(book, "preprod");
  assert.ok(text.endsWith("\n"));
  assert.deepEqual(JSON.parse(text), {
    format: LABELS_FORMAT,
    version: 1,
    network: "preprod",
    labels: [{ subject: KEY, label: "Ali – lender" }],
  });
  assert.equal(labelsFileName("preprod"), "cushionlend-labels-preprod.json");
});

test("import: merge, count, skip invalid, refuse other files", () => {
  const book = setLabel(
    setLabel(new Map(), KEY, "Ali").book,
    OTHER,
    "Bea",
  ).book;
  const file = (labels, extra = {}) =>
    JSON.stringify({
      format: LABELS_FORMAT,
      version: 1,
      network: "preprod",
      labels,
      ...extra,
    });
  const r = importLabels(
    book,
    file([
      { subject: KEY, label: "Ali – lender" },
      { subject: OTHER, label: "Bea" },
      { subject: ADDR, label: "Cem" },
      { subject: "1".repeat(56), label: "<img src=x onerror=alert(1)>" },
      { subject: "nope", label: "x" },
    ]),
    "preprod",
  );
  assert.equal(r.ok, true);
  assert.equal(r.added, 1);
  assert.equal(r.updated, 1);
  assert.equal(r.unchanged, 1);
  assert.equal(r.skipped, 2);
  assert.equal(labelOf(r.book, KEY), "Ali – lender");
  assert.equal(labelOf(r.book, ADDR), "Cem");
  assert.equal(labelOf(r.book, "1".repeat(56)), null);
  assert.equal(
    importSummary(r),
    "1 label added, 1 label updated, 1 already the same, 2 skipped (invalid or over the limit).",
  );

  assert.deepEqual(importLabels(book, "{", "preprod"), {
    ok: false,
    error: "This file is not JSON.",
  });
  assert.deepEqual(importLabels(book, '{"labels":[]}', "preprod"), {
    ok: false,
    error: "This is not a CushionLend Shield labels file.",
  });
  assert.deepEqual(
    importLabels(book, file([], { network: "mainnet" }), "preprod"),
    {
      ok: false,
      error: "These labels are for mainnet; this app is on preprod.",
    },
  );
  assert.equal(
    importLabels(book, " ".repeat(IMPORT_MAX + 1), "preprod").ok,
    false,
  );
  // An exported book imports back unchanged.
  const again = importLabels(book, exportLabels(book, "preprod"), "preprod");
  assert.equal(again.ok, true);
  assert.equal(again.unchanged, 2);
  assert.equal(again.added + again.updated + again.skipped, 0);
});
