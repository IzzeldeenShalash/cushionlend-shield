import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_INPUTS,
  runLab,
  toLabInput,
} from "../dist/features/risk/model.js";
import {
  addShock,
  decodeNote,
  decodeScenario,
  encodeScenario,
  parseShock,
  queryOf,
  scenarioParams,
} from "../dist/features/risk/scenario-link.js";

/** Through a real query string, as the browser carries it. */
const viaUrl = (pairs) =>
  decodeScenario(new URLSearchParams(new URLSearchParams(pairs).toString()));

const SCENARIO = {
  principal: "2500.25",
  debt: "2763.5",
  decimals: "2",
  collateralAda: "12000.123456",
  adaPrice: "0.45",
  tokenPrice: "1",
  haircut: "7.5",
  probability: "12.5",
  termDays: "90",
  protectors: [
    { reserve: "400", premium: "15.75", costs: "1.2" },
    { reserve: "200.5", premium: "8", costs: "0" },
    { reserve: "100", premium: "0", costs: "0.01" },
  ],
};

test("a scenario round-trips through its link exactly", () => {
  for (const [inputs, shocks] of [
    [DEFAULT_INPUTS, []],
    [SCENARIO, [-80, 12.5]],
    [{ ...DEFAULT_INPUTS, protectors: [] }, [-99.9]],
  ]) {
    const d = viaUrl(encodeScenario(inputs, shocks));
    assert.equal(d.shared, true);
    assert.deepEqual(d.inputs, inputs);
    assert.deepEqual(d.shocks, shocks);
    assert.deepEqual(d.rejected, []);
    assert.deepEqual(d.clamped, []);
    assert.equal(decodeNote(d), null);
    // The same parameters again: encoding is stable.
    assert.deepEqual(
      encodeScenario(d.inputs, d.shocks),
      encodeScenario(inputs, shocks),
    );
  }
});

test("the reopened scenario gives identical model results", () => {
  const d = viaUrl(encodeScenario(SCENARIO, [-25]));
  const a = toLabInput(SCENARIO);
  const b = toLabInput(d.inputs);
  assert.equal(a.errors, null);
  const ra = runLab(a.input, Number(SCENARIO.termDays));
  const rb = runLab(b.input, Number(d.inputs.termDays));
  assert.equal(ra.error, null);
  assert.equal(
    JSON.stringify(ra, (_, v) => (typeof v === "bigint" ? `${v}n` : v)),
    JSON.stringify(rb, (_, v) => (typeof v === "bigint" ? `${v}n` : v)),
  );
});

test("the link's parameter names", () => {
  const names = encodeScenario(SCENARIO, [-80]).map(([k]) => k);
  assert.deepEqual(names, [
    "principal",
    "debt",
    "decimals",
    "collateral",
    "adaPrice",
    "tokenPrice",
    "haircut",
    "probability",
    "term",
    "protectors",
    "reserve1",
    "premium1",
    "costs1",
    "reserve2",
    "premium2",
    "costs2",
    "reserve3",
    "premium3",
    "costs3",
    "shock",
  ]);
  assert.ok(names.every((n) => scenarioParams().includes(n)));
});

test("without scenario parameters the Lab opens on the example", () => {
  for (const q of ["", "loan=abc", "demo=1&utm=x"]) {
    const d = decodeScenario(new URLSearchParams(q));
    assert.equal(d.shared, false);
    assert.deepEqual(d.inputs, DEFAULT_INPUTS);
    assert.deepEqual(d.shocks, []);
    assert.equal(decodeNote(d), null);
  }
  // The example itself is never changed by decoding.
  const before = JSON.stringify(DEFAULT_INPUTS);
  viaUrl([
    ["reserve1", "1"],
    ["principal", "7"],
  ]);
  assert.equal(JSON.stringify(DEFAULT_INPUTS), before);
});

test("missing parameters keep the example's values", () => {
  const d = viaUrl([["adaPrice", "0.8"]]);
  assert.deepEqual(d.inputs, { ...DEFAULT_INPUTS, adaPrice: "0.8" });
  assert.equal(decodeNote(d), null);
});

test("invalid values fall back to the example's, each named in the note", () => {
  const d = viaUrl([
    ["principal", "250"],
    ["haircut", "150"],
    ["adaPrice", "abc"],
    ["probability", "-1"],
    ["term", "0"],
    ["collateral", "1.1234567"],
    ["reserve1", "1e3"],
    ["shock", "-100"],
    ["shock", "-30"],
  ]);
  assert.equal(d.inputs.principal, "250");
  assert.equal(d.inputs.haircut, DEFAULT_INPUTS.haircut);
  assert.equal(d.inputs.adaPrice, DEFAULT_INPUTS.adaPrice);
  assert.equal(d.inputs.probability, DEFAULT_INPUTS.probability);
  assert.equal(d.inputs.termDays, DEFAULT_INPUTS.termDays);
  assert.equal(d.inputs.collateralAda, DEFAULT_INPUTS.collateralAda);
  assert.equal(
    d.inputs.protectors[0].reserve,
    DEFAULT_INPUTS.protectors[0].reserve,
  );
  assert.deepEqual(d.shocks, [-30]);
  assert.deepEqual(d.rejected.map((r) => r.param).sort(), [
    "adaPrice",
    "collateral",
    "haircut",
    "probability",
    "reserve1",
    "shock",
    "term",
  ]);
  const note = decodeNote(d);
  assert.match(note, /Sale haircut \("150"\)/);
  assert.match(note, /Protector 1 reserve \("1e3"\)/);
  assert.match(note, /Price shock \("-100"\)/);
  // Whatever the link held, the reopened inputs pass the Lab's checks.
  assert.equal(toLabInput(d.inputs).errors, null);
});

test("amounts follow the decimals the link gives, or the example's", () => {
  const ok = viaUrl([
    ["decimals", "2"],
    ["principal", "1.25"],
  ]);
  assert.equal(ok.inputs.principal, "1.25");
  assert.deepEqual(ok.rejected, []);
  // Bad decimals fall back to 0, so a fractional amount falls back too.
  const bad = viaUrl([
    ["decimals", "x"],
    ["principal", "1.25"],
  ]);
  assert.equal(bad.inputs.decimals, "0");
  assert.equal(bad.inputs.principal, DEFAULT_INPUTS.principal);
  assert.deepEqual(bad.rejected.map((r) => r.param).sort(), [
    "decimals",
    "principal",
  ]);
  assert.equal(toLabInput(bad.inputs).errors, null);
});

test("protector count and shocks are clamped to the Lab's limits", () => {
  const d = viaUrl([
    ["protectors", "7"],
    ["reserve1", "10"],
    ["reserve3", "5"],
    ["premium4", "9"],
    ["shock", "-10"],
    ["shock", "-20"],
    ["shock", "-40"],
  ]);
  assert.equal(d.inputs.protectors.length, 3);
  assert.equal(d.inputs.protectors[0].reserve, "10");
  assert.deepEqual(d.inputs.protectors[1], {
    reserve: "0",
    premium: "0",
    costs: "0",
  });
  assert.equal(d.inputs.protectors[2].reserve, "5");
  assert.deepEqual(d.shocks, [-20, -40]);
  assert.equal(d.clamped.length, 2);
  assert.match(decodeNote(d), /Kept within the Lab's limits/);

  const none = viaUrl([
    ["protectors", "0"],
    ["reserve1", "10"],
  ]);
  assert.deepEqual(none.inputs.protectors, []);
  const odd = viaUrl([["protectors", "two"]]);
  assert.deepEqual(odd.inputs.protectors, DEFAULT_INPUTS.protectors);
  assert.equal(odd.rejected[0].param, "protectors");
});

test("overlong values are rejected, not parsed", () => {
  const long = "1".repeat(60);
  const d = viaUrl([["debt", long]]);
  assert.equal(d.inputs.debt, DEFAULT_INPUTS.debt);
  assert.equal(d.rejected[0].value.length, 24);
});

test("the stress test's shock rule and its last-two list", () => {
  for (const ok of ["-50", "99", "-99.9", " 5 ", "0", "-05"])
    assert.notEqual(parseShock(ok), null, ok);
  for (const bad of ["-100", "100", "1.25", "abc", "", "1e1", "-"])
    assert.equal(parseShock(bad), null, bad);
  assert.deepEqual(addShock([], -10), [-10]);
  assert.deepEqual(addShock([-10, -20], -30), [-20, -30]);
  assert.deepEqual(addShock([-10, -20], -10), [-20, -10]);
});

test("decoding reads any query with has, get and getAll", () => {
  const pairs = encodeScenario(SCENARIO, [-5]);
  assert.deepEqual(decodeScenario(queryOf(pairs)).inputs, SCENARIO);
});
