import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adaText,
  amountText,
  grouped,
  itemLinks,
  knownUnits,
  scriptLinks,
  shortRef,
  unitName,
  valueEntries,
} from "../dist/features/reserves/model.js";

const USD =
  "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c90014df10745553444d";
const CIP113 =
  "e51bef2058a35c415abd4db0425091ecf6acc5197ed16e9767783279534849454c442d434950313133";
const AUTH = "6b58647efc38913773d3a7fe88d87e0f1b74bddf92cd976538ec2762";
const TX = "ab".repeat(32);

test("amounts are exact, grouped and never rounded", () => {
  assert.equal(grouped("0"), "0");
  assert.equal(grouped("1234567"), "1,234,567");
  // Beyond Number precision.
  assert.equal(grouped("9007199254740993"), "9,007,199,254,740,993");
  assert.equal(adaText("0"), "0.000000 ADA");
  assert.equal(adaText("1"), "0.000001 ADA");
  assert.equal(adaText("1234567890123"), "1,234,567.890123 ADA");
  assert.equal(adaText(9_007_199_254_740_993n), "9,007,199,254.740993 ADA");
});

test("units get readable names from the deployment, not guesses", () => {
  const known = { [USD]: "tUSDM" };
  assert.equal(unitName("lovelace"), "ADA");
  assert.equal(unitName(USD, known), "tUSDM");
  // A CIP-67 label prefix is dropped from a printable asset name.
  assert.equal(unitName(USD), "tUSDM");
  assert.equal(unitName(CIP113), "SHIELD-CIP113");
  assert.equal(unitName(AUTH, {}, [AUTH]), "Agreement tokens");
  assert.equal(
    unitName(`${AUTH}${"00".repeat(32)}`, {}, [AUTH]),
    "Agreement tokens",
  );
  // Unprintable names fall back to the policy.
  assert.equal(unitName(`${"9".repeat(56)}00ff`), "99999999…");
  assert.equal(amountText(USD, "2500", known), "2,500 tUSDM");
  assert.equal(amountText("lovelace", "3000000"), "3.000000 ADA");
  assert.equal(amountText(AUTH, "4", {}, [AUTH]), "4 Agreement tokens");
});

test("known tickers come from the scripts' settlement assets", () => {
  const scripts = [
    {
      lane: "native",
      vaultAddress: "a",
      paymentScriptHash: null,
      stakeCredential: null,
      loanAuthPolicy: AUTH,
      principalUnit: USD,
    },
    {
      lane: "programmable",
      vaultAddress: "b",
      paymentScriptHash: null,
      stakeCredential: null,
      loanAuthPolicy: AUTH,
      principalUnit: CIP113,
    },
  ];
  assert.deepEqual(knownUnits(scripts, { unit: USD, ticker: "tUSDM" }), {
    [USD]: "tUSDM",
    [CIP113]: "SHIELD-CIP113",
  });
  const links = scriptLinks(scripts[0], "preprod");
  assert.equal(links.address, "https://preprod.cardanoscan.io/address/a");
  assert.equal(
    links.policy,
    `https://preprod.cardanoscan.io/tokenPolicy/${AUTH}`,
  );
  assert.deepEqual(scriptLinks(scripts[0], "devnet"), {
    address: null,
    policy: null,
  });
});

test("values list ADA first, then units in order", () => {
  assert.deepEqual(
    valueEntries({ [USD]: "5", lovelace: "2", [`${AUTH}01`]: "1" }).map(
      ([u]) => u,
    ),
    ["lovelace", `${AUTH}01`, USD],
  );
});

test("each output links to Cardanoscan, the X-Ray and its agreement", () => {
  const links = itemLinks(
    { ref: `${TX}#3`, loanId: "c".repeat(64), address: "addr_test1wvault" },
    "preprod",
  );
  assert.deepEqual(links, {
    txHash: TX,
    outputIndex: 3,
    explorer: `https://preprod.cardanoscan.io/transaction/${TX}?tab=utxo`,
    address: "https://preprod.cardanoscan.io/address/addr_test1wvault",
    xray: `/app/xray?tx=${TX}`,
    agreement: `/app/loans/${"c".repeat(64)}`,
  });
  // A devnet has no public explorer; an offer has no agreement.
  const dev = itemLinks(
    { ref: `${TX}#0`, loanId: null, address: null },
    "devnet",
  );
  assert.deepEqual(
    [dev.explorer, dev.address, dev.agreement],
    [null, null, null],
  );
  assert.equal(shortRef(`${TX}#12`), "abababab…ababab#12");
});
