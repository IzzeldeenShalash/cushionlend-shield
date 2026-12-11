// Features of the learned anomaly check, from the stored transitions of
// real Preprod blocks (derived here without MongoDB) and from synthetic
// rows that pin down the agreement timing and action-type features.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { decodeAbi } from "@cushionlend/shared";
import { deriveBlock } from "../dist/indexer/derive.js";
import { loadDeployment } from "../dist/indexer/lanes.js";
import {
  DIMENSIONS,
  explain,
  FEATURES,
  KINDS,
  kindOf,
  NO_GAP,
  profile,
  transactionFeatures,
} from "../dist/services/analytics/anomaly-features.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fixture = JSON.parse(
  readFileSync(
    new URL("../../tests/indexer/fixtures/preprod-chain.json", import.meta.url),
    "utf8",
  ),
);
const deployment = loadDeployment(root, "deployments/preprod.json");

function derived() {
  const open = new Map();
  const events = [];
  for (const b of fixture.blocks)
    events.push(
      ...deriveBlock(
        deployment.lanes,
        { hash: b.hash, height: b.height, slot: b.slot, txCount: b.txs.length },
        b.txs.map((t) => ({ ...t, blockHash: b.hash })),
        open,
      ).events,
    );
  return events;
}

const hex = (n) => n.toString(16).padStart(64, "0");
const ev = (tx, slot, action, o = {}) => ({
  txHash: hex(tx),
  slot: String(slot),
  blockHeight: tx,
  seq: 0,
  action,
  loanId: null,
  flows: {},
  datumCbor: null,
  value: null,
  ...o,
});

test("every indexed transaction gets one finite row in the declared order", () => {
  const events = derived();
  const rows = transactionFeatures(events);
  assert.equal(rows.length, new Set(events.map((e) => e.txHash)).size);
  assert.equal(DIMENSIONS, FEATURES.length);
  for (const r of rows) {
    assert.equal(r.values.length, DIMENSIONS);
    assert.ok(r.values.every(Number.isFinite), r.txHash);
    // Exactly one action type is set.
    assert.equal(
      r.values.slice(6).reduce((a, b) => a + b, 0),
      1,
    );
    assert.equal(r.values[6 + KINDS.indexOf(r.kind)], 1);
    assert.equal(r.values[2], r.events);
  }
  // Oldest first.
  const slots = rows.map((r) => BigInt(r.slot));
  assert.deepEqual(
    slots,
    [...slots].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  // An opened agreement's amount is its datum's original principal.
  const created = events.filter((e) => e.action === "agreement-created");
  assert.ok(created.length >= 3);
  for (const e of created) {
    const r = rows.find((x) => x.txHash === e.txHash);
    if (r.kind !== "Borrow") continue;
    const d = decodeAbi("datum", e.datumCbor, "ledger");
    assert.equal(r.amount, d.value.original_principal);
    assert.equal(r.values[0], Math.log10(1 + Number(r.amount)));
  }
  // The input order does not matter.
  const shuffled = [...events].reverse();
  assert.deepEqual(transactionFeatures(shuffled), rows);
});

test("agreement timing: gap since the previous transition and the day's count", () => {
  const loan = "aa".repeat(32);
  const rows = transactionFeatures([
    ev(3, 1_000 + 7_200, "agreement-updated", {
      loanId: loan,
      flows: { updateAction: "PartialTag", debtDelta: "-500" },
    }),
    ev(1, 1_000, "agreement-created", { loanId: loan }),
    ev(2, 1_000 + 3_600, "agreement-updated", {
      loanId: loan,
      flows: { updateAction: "unknown", debtDelta: "0" },
    }),
    ev(4, 1_000 + 200_000, "agreement-closed", {
      loanId: loan,
      flows: { closeAction: "DefaultTag", "tokens:Lender": "40" },
    }),
    ev(5, 50, "offer-posted"),
  ]);
  const by = Object.fromEntries(
    rows.map((r) => [Number.parseInt(r.txHash, 16), r]),
  );
  assert.equal(rows[0].txHash, hex(5));
  assert.equal(by[1].gapSeconds, null);
  assert.equal(by[1].values[3], NO_GAP);
  assert.equal(by[1].recent, 0);
  assert.equal(by[2].gapSeconds, 3_600);
  assert.equal(by[2].values[3], Math.log10(3_601));
  assert.equal(by[2].unclassified, true);
  assert.equal(by[2].kind, "Update");
  assert.equal(by[3].gapSeconds, 3_600);
  assert.equal(by[3].recent, 2);
  assert.equal(by[3].kind, "Repay");
  assert.equal(by[3].amount, 500n);
  assert.equal(by[4].recent, 0);
  assert.equal(by[4].kind, "Default");
  assert.equal(by[4].amount, 40n);
  assert.equal(by[5].kind, "Lend");
  // A datum that does not decode gives no amount rather than an error.
  assert.equal(
    transactionFeatures([ev(9, 1, "offer-posted", { datumCbor: "ff" })])[0]
      .amount,
    null,
  );
});

test("the action type mirrors the X-Ray's classification", () => {
  const k = (action, flows = {}) => kindOf({ action, flows });
  assert.equal(k("agreement-created"), "Borrow");
  assert.equal(k("agreement-closed", { closeAction: "RepayTag" }), "Repay");
  assert.equal(
    k("agreement-closed", { closeAction: "RefinanceTag" }),
    "Refinance",
  );
  assert.equal(k("agreement-closed", { closeAction: "unknown" }), "Other");
  assert.equal(
    k("agreement-updated", { updateAction: "AssignLenderTag" }),
    "Transfer",
  );
  assert.equal(k("protection-posted"), "Protect");
  assert.equal(k("offer-spent"), "Withdraw");
  assert.equal(kindOf(undefined), "Other");
});

test("explanations are plain words, at most three, the action type once", () => {
  const rows = transactionFeatures([
    ...Array.from({ length: 20 }, (_, i) =>
      ev(i + 1, i * 10, "agreement-closed", {
        flows: { closeAction: "RepayTag", "tokens:Repayment": "1000" },
      }),
    ),
    ev(99, 500, "agreement-closed", {
      flows: { closeAction: "DefaultTag", "tokens:Lender": "9000000" },
    }),
  ]);
  const p = profile(rows);
  assert.equal(p.size, 21);
  assert.equal(p.kindShare.Repay, 20 / 21);
  const odd = rows.find((r) => r.kind === "Default");
  const weights = new Array(DIMENSIONS).fill(0);
  weights[0] = 3;
  weights[6 + KINDS.indexOf("Default")] = 4;
  weights[6 + KINDS.indexOf("Repay")] = 2.5;
  weights[2] = 0.5;
  const out = explain(odd, weights, p);
  assert.deepEqual(
    out.map((c) => c.feature),
    ["action", "amount"],
  );
  assert.match(
    out[0].detail,
    /^Default transactions are 5% of the 21 training transactions\.$/,
  );
  assert.match(
    out[1].detail,
    /^Amount higher than typical: 9,000,000 against a median of 1,000\.$/,
  );
  assert.equal(explain(odd, new Array(DIMENSIONS).fill(0.9), p).length, 0);
  assert.ok(explain(odd, new Array(DIMENSIONS).fill(5), p).length <= 3);
});
