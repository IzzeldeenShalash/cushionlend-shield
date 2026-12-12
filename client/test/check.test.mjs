import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adaText,
  assetLabel,
  describeTransaction,
  parseTxHash,
  shareLink,
} from "../dist/features/check/reading.js";

const HASH = "3fa54ac0c48a4cd1cfdab9d8a5cbca5f479c70869bde8bc71afd767090ece9b0";
const TUSDM =
  "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c90014df10745553444d";
const AUTH = "6b58647efc38913773d3a7fe88d87e0f1b74bddf92cd976538ec2762";

test("a bare 64-hex hash is accepted in either case and trimmed", () => {
  assert.equal(parseTxHash(HASH), HASH);
  assert.equal(parseTxHash(`  ${HASH.toUpperCase()}\n`), HASH);
  assert.equal(parseTxHash(`tx: ${HASH}`), HASH);
});

test("anything that is not exactly one hash is refused", () => {
  assert.equal(parseTxHash(""), null);
  assert.equal(parseTxHash("not a hash"), null);
  assert.equal(parseTxHash(HASH.slice(1)), null);
  assert.equal(parseTxHash(`${HASH}0`), null);
  assert.equal(parseTxHash(`${HASH.slice(0, 63)}g`), null);
  // Text around a hash is not a link: refused rather than guessed.
  assert.equal(parseTxHash(`see ${HASH}`), null);
});

test("an explorer or share link that ends in the hash is read", () => {
  assert.equal(
    parseTxHash(`https://preprod.cardanoscan.io/transaction/${HASH}`),
    HASH,
  );
  assert.equal(
    parseTxHash(`https://preprod.cardanoscan.io/transaction/${HASH}?tab=utxo`),
    HASH,
  );
  assert.equal(parseTxHash(`http://localhost:5173/check?tx=${HASH}`), HASH);
  // A longer hex run in a link is not a transaction hash.
  assert.equal(parseTxHash(`https://example.org/${HASH}aa`), null);
});

test("the share link opens the public checker on the hash", () => {
  assert.equal(
    shareLink("https://shield.example", HASH),
    `https://shield.example/check?tx=${HASH}`,
  );
  assert.equal(
    shareLink("http://127.0.0.1:4190/", HASH),
    `http://127.0.0.1:4190/check?tx=${HASH}`,
  );
});

test("ADA amounts are exact and drop trailing zeros", () => {
  assert.equal(adaText("672113"), "0.672113 ADA");
  assert.equal(adaText("1000000"), "1 ADA");
  assert.equal(adaText(1_234_500_000n), "1,234.5 ADA");
});

test("tokens are named by unit, by policy, by printable name, else by policy", () => {
  assert.equal(assetLabel(TUSDM, { [TUSDM]: "tUSDM" }), "tUSDM");
  assert.equal(
    assetLabel(`${AUTH}21fe`, { [AUTH]: "CushionLend agreement token" }),
    "CushionLend agreement token",
  );
  assert.equal(assetLabel(TUSDM), "tUSDM (policy e675b46e…f4c9)");
  assert.equal(assetLabel(`${AUTH}00ff`), "token of policy 6b58647e…2762");
});

const output = (o = {}) => ({
  address: "addr_test1qexample",
  lovelace: "2000000",
  assets: [],
  script: false,
  vault: false,
  ...o,
});
const facts = (o = {}) => ({
  valid: true,
  inputs: 1,
  referenceInputs: 0,
  outputs: [output()],
  fee: "184333",
  mint: [],
  withdrawals: 0,
  certificates: 0,
  governanceActions: 0,
  requiredSigners: 0,
  scripts: false,
  metadata: false,
  protocol: null,
  ...o,
});

test("an unknown transaction is described, never judged safe", () => {
  const r = describeTransaction(
    facts({
      outputs: [
        output({ lovelace: "4000000", script: true }),
        output({ lovelace: "98628720" }),
      ],
    }),
  );
  assert.equal(r.protocol, false);
  assert.match(r.headline, /has no record of this transaction/);
  assert.match(r.headline, /This is what the transaction does\.$/);
  assert.deepEqual(r.lines, [
    "It spends 1 input.",
    "It creates 2 outputs: 1 to a wallet address and 1 to a script address.",
    "Together the outputs hold 102.62872 ADA.",
    "It carries no script data, so no Plutus smart-contract script ran.",
    "It mints and burns no tokens.",
    "It paid a network fee of 0.184333 ADA.",
  ]);
  assert.match(r.caveat, /^This is what the transaction does/);
  assert.match(r.caveat, /not a verdict/);
  // The reading itself makes no safety claim; only the caveat mentions it.
  const reading = [r.headline, ...r.lines].join(" ");
  assert.doesNotMatch(reading, /\bsafe\b|\btrusted\b|\bverified\b|\blegit/i);
  assert.match(r.caveat, /It is not a verdict that the transaction/);
});

test("a protocol transaction names its action and reads mints, scripts and signers", () => {
  const r = describeTransaction(
    facts({
      inputs: 3,
      referenceInputs: 1,
      outputs: [
        output({
          lovelace: "12500000",
          script: true,
          vault: true,
          assets: [
            { unit: `${AUTH}21fe`, quantity: "1" },
            { unit: TUSDM, quantity: "10000" },
          ],
        }),
        output({
          lovelace: "1409370",
          assets: [{ unit: TUSDM, quantity: "65000" }],
        }),
      ],
      fee: "672113",
      mint: [{ unit: `${AUTH}21fe`, quantity: "1" }],
      requiredSigners: 1,
      scripts: true,
      protocol: { kind: "Borrow", events: 3 },
    }),
    { [TUSDM]: "tUSDM", [AUTH]: "CushionLend agreement token" },
  );
  assert.equal(r.protocol, true);
  assert.equal(
    r.headline,
    "This is a CushionLend Shield loan opening transaction, recorded by the protocol's index.",
  );
  assert.deepEqual(r.lines, [
    "It spends 3 inputs and reads 1 reference input without spending it.",
    "It creates 2 outputs: 1 to a wallet address and 1 to a script address.",
    "Together the outputs hold 13.90937 ADA and 1 CushionLend agreement token, 75,000 tUSDM.",
    "One output is at this protocol's vault, where only the protocol's validator can release it.",
    "It carries script data, so at least one Plutus smart-contract script had to approve it.",
    "It mints 1 CushionLend agreement token.",
    "It names 1 key that had to sign it.",
    "It paid a network fee of 0.672113 ADA.",
  ]);
});

test("burns, staking, governance and metadata are each stated", () => {
  const r = describeTransaction(
    facts({
      outputs: [],
      mint: [{ unit: TUSDM, quantity: "-2" }],
      withdrawals: 1,
      certificates: 2,
      governanceActions: 1,
      metadata: true,
    }),
    { [TUSDM]: "tUSDM" },
  );
  assert.ok(r.lines.includes("It creates no outputs."));
  assert.ok(r.lines.includes("It burns 2 tUSDM."));
  assert.ok(r.lines.includes("It withdraws staking rewards from 1 account."));
  assert.ok(
    r.lines.includes(
      "It carries 2 certificates (stake registration, delegation or similar).",
    ),
  );
  assert.ok(r.lines.includes("It carries 1 governance vote or proposal."));
  assert.ok(r.lines.includes("It carries metadata."));
});

test("a transaction that failed its scripts says nothing moved but collateral", () => {
  const r = describeTransaction(
    facts({ valid: false, totalCollateral: "820566", scripts: true }),
  );
  assert.equal(
    r.lines[0],
    "The ledger failed its scripts, so its inputs were not spent and its outputs were not created; 0.820566 ADA of collateral was taken instead.",
  );
  assert.equal(r.lines[1], "It would have spent 1 input.");
  assert.equal(r.lines.at(-1), "Its stated network fee was 0.184333 ADA.");
});

test("a transaction with an output of one kind only reads naturally", () => {
  const r = describeTransaction(facts());
  assert.equal(r.lines[1], "It creates 1 output, to a wallet address.");
  const two = describeTransaction(facts({ outputs: [output(), output()] }));
  assert.equal(two.lines[1], "It creates 2 outputs: 2 to wallet addresses.");
});
