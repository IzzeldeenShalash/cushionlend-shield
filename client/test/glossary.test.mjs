import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  docHref,
  GLOSSARY,
  GLOSSARY_IDS,
  glossaryEntry,
  termInSentence,
} from "../dist/features/glossary/glossary.js";

const ROOT = new URL("../../", import.meta.url);

/** The terms the "Explain this" tips cover. */
const REQUIRED = [
  "Collateral",
  "Principal",
  "Interest",
  "Maturity",
  "Protector",
  "Reserve",
  "Premium",
  "Default",
  "Partial repayment",
  "Refinance",
  "Position sale",
  "Break-even",
  "Credit passport",
  "Transaction X-Ray",
  "Preprod",
];

test("every required term has exactly one entry", () => {
  assert.deepEqual(
    GLOSSARY.map((e) => e.term),
    REQUIRED,
  );
  assert.deepEqual(
    GLOSSARY.map((e) => e.id),
    [...GLOSSARY_IDS],
  );
  for (const id of GLOSSARY_IDS) assert.equal(glossaryEntry(id).id, id);
});

test("no id, term or definition repeats", () => {
  for (const key of ["id", "term", "definition"]) {
    const values = GLOSSARY.map((e) => e[key].toLowerCase());
    assert.equal(new Set(values).size, values.length, key);
  }
});

test("each definition is one or two plain sentences", () => {
  for (const e of GLOSSARY) {
    const sentences = e.definition.split(/(?<=[.!?])\s+(?=[A-Z])/);
    assert.ok(
      sentences.length >= 1 && sentences.length <= 2,
      `${e.term}: ${sentences.length} sentences`,
    );
    assert.match(e.definition, /^[A-Z].*\.$/, e.term);
    assert.ok(e.definition.length <= 240, `${e.term} is too long`);
    // A definition explains; it never repeats its own term as the answer.
    assert.ok(
      !e.definition.toLowerCase().startsWith(e.term.toLowerCase()),
      e.term,
    );
  }
});

test("terms read naturally mid-sentence", () => {
  assert.equal(termInSentence(glossaryEntry("collateral")), "collateral");
  assert.equal(
    termInSentence(glossaryEntry("partial-repayment")),
    "partial repayment",
  );
  assert.equal(termInSentence(glossaryEntry("xray")), "Transaction X-Ray");
  assert.equal(termInSentence(glossaryEntry("preprod")), "Preprod");
});

/** The Docs page's heading id (client/src/features/docs/markdown.tsx). */
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[`*_[\]()]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

/** The Docs page's id of each specification file. */
function specFiles() {
  const out = new Map();
  for (const name of readdirSync(new URL("spec/", ROOT)))
    if (name.endsWith(".md"))
      out.set(`spec/${name.replace(/\.md$/, "").toLowerCase()}`, name);
  return out;
}

test("every source names a heading of a published specification", () => {
  const files = specFiles();
  for (const e of GLOSSARY) {
    const name = files.get(e.source.doc);
    assert.ok(name, `${e.term}: no document ${e.source.doc}`);
    const headings = readFileSync(new URL(`spec/${name}`, ROOT), "utf8")
      .split(/\r?\n/)
      .filter((l) => /^#{1,6}\s/.test(l))
      .map((l) => slug(l.replace(/^#+\s+/, "")));
    assert.ok(
      headings.includes(e.source.anchor),
      `${e.term}: no heading #${e.source.anchor} in ${name}`,
    );
    assert.ok(e.source.title.length > 0);
  }
});

test("a source opens on the Docs page at its section", () => {
  assert.equal(
    docHref(glossaryEntry("premium").source),
    "/docs?doc=spec%2Fproduct_spec#terms-and-boundaries",
  );
  assert.equal(
    docHref(glossaryEntry("break-even").source),
    "/docs?doc=spec%2Feconomics#cash-flow-examples-and-limits",
  );
});

test("the docs client publishes every source document", () => {
  const index = readFileSync(
    new URL("client/build/docs-index.mjs", ROOT),
    "utf8",
  );
  for (const doc of new Set(GLOSSARY.map((e) => e.source.doc))) {
    const file = specFiles().get(doc);
    assert.ok(index.includes(`"spec/${file}"`), `${doc} is not published`);
  }
});
