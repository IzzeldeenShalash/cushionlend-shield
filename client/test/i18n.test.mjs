import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkCatalog,
  fingerprint,
  format,
  formatParts,
  localizeExact,
  lookup,
  placeholders,
  pluralCategory,
  wholePlural,
} from "../dist/i18n/core.js";
import { en } from "../dist/i18n/en.js";
import {
  CURATED,
  DEVICE_LANGUAGES,
  detectLanguage,
  intlLocale,
  isRtl,
  matchLanguage,
  nativeName,
  shortCode,
} from "../dist/i18n/languages.js";
import { LOADERS } from "../dist/i18n/loaders.js";
import {
  deviceAvailability,
  protect,
  readCached,
  translateCatalog,
  translateMessage,
  translatorApi,
  writeCached,
} from "../dist/i18n/machine.js";

/* ------------------------------------------------------------- lookup */

test("a key falls back to English, then to the key itself", () => {
  const source = { a: "Apple", b: "Banana" };
  assert.equal(lookup("a", { a: "Manzana" }, source), "Manzana");
  assert.equal(lookup("b", { a: "Manzana" }, source), "Banana");
  assert.equal(lookup("b", { b: "" }, source), "Banana");
  assert.equal(lookup("b", null, source), "Banana");
  assert.equal(lookup("missing", null, source), "missing");
});

/* -------------------------------------------------------- interpolation */

test("variables fill in; unknown ones stay visible", () => {
  assert.equal(
    format("Connect {name}", { name: "Lace" }, "en-US"),
    "Connect Lace",
  );
  assert.equal(format("Connect {name}", {}, "en-US"), "Connect {name}");
  assert.equal(format("Plain text", undefined, "en-US"), "Plain text");
  assert.equal(format("{a}{b}", { a: 1, b: 2n }, "en-US"), "12");
});

test("values are inserted once and never read again as a template", () => {
  assert.equal(
    format("Hello {name}", { name: "{evil} <b>x</b>" }, "en-US"),
    "Hello {evil} <b>x</b>",
  );
  assert.equal(
    format(
      "{count, plural, other {# for {who}}}",
      { count: 2, who: "#{x}" },
      "en",
    ),
    "2 for #{x}",
  );
});

test("apostrophes quote braces, a doubled one is literal, a lone one stays", () => {
  assert.equal(
    format("Use '{name}' literally", { name: "x" }, "en"),
    "Use {name} literally",
  );
  assert.equal(format("It''s {n}", { n: 1 }, "en"), "It's 1");
  assert.equal(format("The wallet's {n}", { n: 3 }, "en"), "The wallet's 3");
  assert.equal(format("Hi! I'm here", undefined, "en"), "Hi! I'm here");
});

test("a broken message renders unfilled instead of throwing", () => {
  assert.equal(
    format("Broken {count, plural, one {x}", { count: 1 }, "en"),
    "Broken {count, plural, one {x}",
  );
});

/* ---------------------------------------------------------------- plurals */

test("plurals follow each locale's rules, exact matches first", () => {
  const docs =
    "{count, plural, =0 {no documents} one {# document} other {# documents}}";
  assert.equal(format(docs, { count: 0 }, "en-US"), "no documents");
  assert.equal(format(docs, { count: 1 }, "en-US"), "1 document");
  assert.equal(format(docs, { count: 12 }, "en-US"), "12 documents");
  // Arabic has six categories.
  const ar =
    "{count, plural, zero {z} one {o} two {t} few {f} many {m} other {x}}";
  assert.deepEqual(
    [0, 1, 2, 3, 11, 100].map((count) => format(ar, { count }, "ar")),
    ["z", "o", "t", "f", "m", "x"],
  );
  // A missing category falls back to "other".
  assert.equal(
    format("{count, plural, other {# 件}}", { count: 1 }, "ja"),
    "1 件",
  );
  // Russian: one / few / many.
  assert.deepEqual(
    [1, 3, 5, 21].map((n) => pluralCategory("ru", n)),
    ["one", "few", "many", "one"],
  );
  // Plurals inside running text and with a separate display value.
  assert.equal(
    format(
      "In {loans, plural, one {# loan} other {# loans}} and {c, plural, one {# commitment} other {# commitments}}",
      { loans: 1, c: 3 },
      "en",
    ),
    "In 1 loan and 3 commitments",
  );
  assert.equal(
    format(
      "{count, plural, one {{n} block} other {{n} blocks}}",
      { count: 1200, n: "1,200" },
      "en",
    ),
    "1,200 blocks",
  );
});

test("placeholders and plural shape are read from a message", () => {
  assert.deepEqual(placeholders("a {x} b {y} {x}"), ["x", "y"]);
  assert.deepEqual(
    placeholders("{count, plural, one {{n} block} other {{n} blocks}}"),
    ["count", "n"],
  );
  assert.equal(wholePlural("{count, plural, other {#}}"), true);
  assert.equal(wholePlural("In {count, plural, other {#}}"), false);
});

test("rich messages keep elements in place", () => {
  const link = { element: "explain" };
  assert.deepEqual(
    formatParts(
      "ADA collateral{explain} by {who}.",
      { explain: link, who: "you" },
      "en",
    ),
    ["ADA collateral", link, " by you."],
  );
  assert.deepEqual(formatParts("No vars", {}, "en"), ["No vars"]);
});

/* ------------------------------------------------------ catalog checks */

test("the catalog check finds missing, extra, empty and changed variables", () => {
  const source = {
    a: "A {x}",
    b: "B",
    c: "{count, plural, one {#} other {#}}",
  };
  const problems = checkCatalog(source, {
    a: "A {y}",
    b: " ",
    d: "extra",
  });
  assert.deepEqual(problems.map((p) => `${p.key}:${p.problem}`).sort(), [
    "a:placeholders",
    "b:empty",
    "c:missing",
    "d:extra",
  ]);
  assert.equal(
    checkCatalog(source, {
      a: "A {x",
      b: "B",
      c: "{count, plural, other {#}}",
    })[0]?.problem,
    "syntax",
  );
  assert.deepEqual(
    checkCatalog(source, {
      a: "{x} A",
      b: "Be",
      c: "{count, plural, other {# x}}",
    }),
    [],
  );
});

test("every English message parses", () => {
  for (const [key, message] of Object.entries(en))
    assert.doesNotThrow(() => placeholders(message), key);
});

test("every curated language has every English key, no extra keys, the same variables", async () => {
  const codes = CURATED.map((l) => l.code).filter((c) => c !== "en");
  assert.deepEqual(Object.keys(LOADERS).sort(), [...codes].sort());
  for (const code of codes) {
    const { default: catalog } = await import(
      `../dist/i18n/locales/${code}.js`
    );
    const problems = checkCatalog(en, catalog);
    assert.deepEqual(
      problems,
      [],
      `${code}: ${JSON.stringify(problems.slice(0, 5))}`,
    );
    // A real translation, not a copy of the English.
    const same = Object.keys(en).filter((k) => catalog[k] === en[k]).length;
    assert.ok(
      same < Object.keys(en).length * 0.25,
      `${code}: ${same} messages identical to English`,
    );
    // Names that must never be translated survive.
    assert.match(catalog["nav.xray"], /X-Ray/, code);
    assert.match(catalog["shell.networkPreprod"], /Preprod/, code);
  }
});

test("the catalog fingerprint changes with any message", () => {
  assert.equal(
    fingerprint({ a: "1", b: "2" }),
    fingerprint({ b: "2", a: "1" }),
  );
  assert.notEqual(fingerprint({ a: "1" }), fingerprint({ a: "2" }));
});

/* ------------------------------------------------------------ languages */

test("right-to-left languages are recognised", () => {
  for (const tag of [
    "ar",
    "ar-EG",
    "he",
    "iw",
    "fa",
    "ur",
    "ur-PK",
    "ps",
    "pa-Arab",
  ])
    assert.equal(isRtl(tag), true, tag);
  for (const tag of ["en", "es", "zh-CN", "hi", "sw", "pa"])
    assert.equal(isRtl(tag), false, tag);
});

test("a browser tag maps to a curated catalog or on-device translation", () => {
  const m = (tag) => {
    const c = matchLanguage(tag);
    return c && `${c.code}/${c.kind}`;
  };
  assert.equal(m("pt-PT"), "pt-BR/curated");
  assert.equal(m("pt"), "pt-BR/curated");
  assert.equal(m("es-MX"), "es/curated");
  assert.equal(m("en-GB"), "en/curated");
  assert.equal(m("fr_CA"), "fr/curated");
  assert.equal(m("zh"), "zh-CN/curated");
  assert.equal(m("zh-Hans-SG"), "zh-CN/curated");
  assert.equal(m("zh-TW"), "zh-Hant/device");
  assert.equal(m("zh-Hant-HK"), "zh-Hant/device");
  assert.equal(m("iw"), "he/curated");
  assert.equal(m("in"), "id/curated");
  assert.equal(m("nl-BE"), "nl/device");
  assert.equal(m("no"), "nb/device");
  assert.equal(m("not a tag!"), null);
});

test("a stored choice wins, then the first curated preference, then on-device", () => {
  const d = (preferred, stored) => {
    const c = detectLanguage(preferred, stored);
    return `${c.code}/${c.kind}`;
  };
  assert.equal(d(["fr-FR", "en"], "ja"), "ja/curated");
  assert.equal(d(["fr-FR", "en"], "nl"), "nl/device");
  assert.equal(d(["fr-FR", "en"], "???"), "fr/curated");
  assert.equal(d(["nl", "de"], null), "de/curated");
  assert.equal(d(["nl"], null), "nl/device");
  assert.equal(d(["en-US", "ar"], null), "en/curated");
  assert.equal(d([], null), "en/curated");
});

test("names, short codes and Intl locales", () => {
  assert.equal(CURATED.length, 20);
  assert.equal(CURATED[0]?.code, "en");
  assert.equal(nativeName("ar"), "العربية");
  assert.equal(nativeName("ja"), "日本語");
  assert.equal(nativeName("nl"), "Nederlands");
  assert.equal(shortCode("pt-BR"), "PT");
  assert.equal(intlLocale("en"), "en-US");
  assert.equal(intlLocale("de"), "de");
  // The on-device list never repeats a curated language.
  const curatedBases = new Set(CURATED.map((l) => l.code.split("-")[0]));
  for (const tag of DEVICE_LANGUAGES)
    if (tag !== "zh-Hant") assert.equal(curatedBases.has(tag), false, tag);
});

test("exact amounts change separators only, never digits", () => {
  assert.equal(localizeExact("12,345.678900", "en-US"), "12,345.678900");
  assert.equal(localizeExact("12,345.678900", "de"), "12.345,678900");
  assert.equal(
    localizeExact("1,234,567.000001 ADA", "es"),
    "1.234.567,000001 ADA",
  );
  const fr = localizeExact("12,345.5", "fr");
  assert.equal(fr.replace(/\D/g, ""), "123455");
  assert.match(fr, /,5$/);
  assert.equal(localizeExact("-5.25 tUSDM", "de"), "-5,25 tUSDM");
  assert.equal(localizeExact("not a number", "de"), "not a number");
  // Arabic keeps Western digits.
  assert.equal(localizeExact("1,000.5", "ar").replace(/[^\d]/g, ""), "10005");
});

/* -------------------------------------------------- on-device translation */

const fake = (fn) => ({ translate: async (text) => fn(text) });

test("variables become tokens the translator keeps, then come back", () => {
  const masked = protect("Pay {amount} to {name}");
  assert.equal(masked.text, "Pay [0] to [1]");
  assert.equal(masked.restore("Zahle [0] an [1]"), "Zahle {amount} an {name}");
  assert.equal(
    masked.restore("Zahle ［０］ an [ 1 ]"),
    "Zahle {amount} an {name}",
  );
  // A lost token refuses the translation rather than drop a figure.
  assert.equal(masked.restore("Zahle an [1]"), null);
});

test("messages translate on the device with their variables and plurals intact", async () => {
  const upper = fake((t) => `NL:${t}`);
  assert.equal(
    await translateMessage(upper, "Connect {name}"),
    "NL:Connect {name}",
  );
  assert.equal(
    await translateMessage(
      upper,
      "{count, plural, one {# loan} other {# loans}}",
    ),
    "{count, plural, one {NL:# loan} other {NL:# loans}}",
  );
  // Quotes and braces the translator adds are escaped, not parsed.
  const quoting = fake((t) => `l'offre {x} ${t}`);
  const result = await translateMessage(quoting, "Open {name}");
  assert.equal(format(result, { name: "A" }, "fr"), "l'offre {x} Open A");
  // Dropping a variable keeps the English.
  assert.equal(
    await translateMessage(
      fake(() => "gone"),
      "Hi {name}",
    ),
    null,
  );
  // Plurals inside running text stay English.
  assert.equal(
    await translateMessage(upper, "In {n, plural, other {#}} loans"),
    null,
  );
});

test("a whole catalog translates, leaving unsafe messages to English", async () => {
  const progress = [];
  const out = await translateCatalog(
    fake((t) => (t.includes("[0]") ? "lost" : `X ${t}`)),
    { a: "Hello", b: "Hi {name}", c: "Bye" },
    (done, total) => progress.push(`${done}/${total}`),
    2,
  );
  assert.deepEqual(out, { a: "X Hello", c: "X Bye" });
  assert.deepEqual(progress.at(-1), "3/3");
});

test("the Translator API is detected defensively", async () => {
  assert.equal(translatorApi({}), null);
  assert.equal(translatorApi({ Translator: { create() {} } }), null);
  assert.equal(translatorApi(undefined), null);
  const api = {
    availability: async ({ targetLanguage }) =>
      ({ nl: "available", pl: "downloadable", sv: "after-download", fi: "no" })[
        targetLanguage
      ],
    create: async () => fake((t) => t),
  };
  assert.equal(translatorApi({ Translator: api }), api);
  assert.equal(await deviceAvailability(api, "nl"), "available");
  assert.equal(await deviceAvailability(api, "pl"), "downloadable");
  assert.equal(await deviceAvailability(api, "sv"), "downloadable");
  assert.equal(await deviceAvailability(api, "fi"), "unavailable");
  assert.equal(await deviceAvailability(null, "nl"), "unavailable");
  const throwing = {
    ...api,
    availability: async () => {
      throw new Error("x");
    },
  };
  assert.equal(await deviceAvailability(throwing, "nl"), "unavailable");
});

test("on-device catalogs are cached per language and per English version", () => {
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  writeCached(storage, "nl", "v1", { a: "Hallo" });
  assert.deepEqual(readCached(storage, "nl", "v1"), { a: "Hallo" });
  assert.equal(readCached(storage, "nl", "v2"), null);
  assert.equal(readCached(storage, "sv", "v1"), null);
  store.set("cushionlend.i18n.device.nl", "{broken");
  assert.equal(readCached(storage, "nl", "v1"), null);
  assert.equal(readCached(undefined, "nl", "v1"), null);
  // A full or blocked store does not throw.
  writeCached(
    {
      setItem() {
        throw new Error("full");
      },
    },
    "nl",
    "v1",
    {},
  );
});
