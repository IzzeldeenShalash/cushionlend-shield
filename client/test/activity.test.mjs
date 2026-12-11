import assert from "node:assert/strict";
import { test } from "node:test";
import { buildNotifications } from "../dist/features/activity/notifications.js";

const SLOT_ZERO_MS = 1_655_683_200_000;
const HOUR = 3_600_000;
const id = (c) => c.repeat(64);

function t(txChar, height, action = "agreement-updated", detail = null) {
  return {
    eventId: `${height}-${id("b").slice(0, 8)}-${txChar}`,
    action,
    txHash: id(txChar),
    blockHeight: height,
    slot: String(100_000_000 + height),
    newVersion: "1",
    detail,
  };
}

const loan = (over = {}) => ({
  loanId: id("a"),
  role: "borrower",
  status: "active",
  maturityMs: String(SLOT_ZERO_MS + 200_000_000_000),
  transitions: [
    t("1", 10, "agreement-created"),
    t("2", 20, "agreement-updated", "PartialTag"),
  ],
  ...over,
});

test("each confirmed transaction appears once, newest first, with its meaning", () => {
  const out = buildNotifications([loan()], null, null);
  assert.equal(out.length, 2);
  assert.equal(out[0].title, "Partial repayment confirmed");
  assert.equal(out[1].title, "Agreement opened");
  assert.equal(out[0].id, `tx:${id("2")}:agreement-updated`);
  assert.ok(out.every((n) => n.kind === "confirmed" && !n.rolledBack));
});

test("the same confirmation from the index and the live stream is deduplicated", () => {
  const live = [
    t("2", 20, "agreement-updated", "PartialTag"),
    t("3", 30, "agreement-closed", "RepayTag"),
  ];
  const liveLoan = Object.fromEntries(live.map((x) => [x.eventId, id("a")]));
  const out = buildNotifications([loan()], null, null, live, liveLoan);
  assert.equal(out.length, 3);
  assert.equal(new Set(out.map((n) => n.id)).size, 3);
  assert.equal(out[0].title, "Repaid in full");
});

test("a transaction re-confirmed in another block after a rollback appears once, at the new block", () => {
  const moved = {
    ...t("2", 22, "agreement-updated", "PartialTag"),
    eventId: "22-other-2",
  };
  const out = buildNotifications([loan()], null, null, [moved], {
    [moved.eventId]: id("a"),
  });
  const partial = out.filter((n) => n.txHash === id("2"));
  assert.equal(partial.length, 1);
  assert.equal(partial[0].blockHeight, 22);
});

test("transitions above a rollback point are flagged until the index catches up", () => {
  const out = buildNotifications([loan()], null, { toHeight: 15 });
  const byTx = Object.fromEntries(out.map((n) => [n.txHash, n.rolledBack]));
  assert.equal(byTx[id("2")], true);
  assert.equal(byTx[id("1")], false);
});

test("live notices for agreements the user does not follow are ignored", () => {
  const stranger = t("9", 40, "agreement-created");
  const out = buildNotifications([loan()], null, null, [stranger], {
    [stranger.eventId]: id("f"),
  });
  assert.ok(out.every((n) => n.loanId === id("a")));
});

test("maturity reminders follow ledger time, one step per agreement, and can be turned off", () => {
  const maturity = SLOT_ZERO_MS + 200_000_000_000;
  const at = (left) =>
    buildNotifications([loan()], maturity - left, null).filter(
      (n) => n.kind === "maturity",
    );
  assert.deepEqual(at(48 * HOUR), []);
  assert.equal(at(20 * HOUR)[0].id, `maturity:${id("a")}:24h`);
  assert.match(at(20 * HOUR)[0].body, /Repay before maturity/);
  assert.equal(at(HOUR / 2)[0].id, `maturity:${id("a")}:1h`);
  assert.equal(at(-1)[0].id, `maturity:${id("a")}:matured`);
  assert.equal(at(-1).length, 1);
  const lender = buildNotifications(
    [loan({ role: "lender" })],
    maturity + 1,
    null,
  ).find((n) => n.kind === "maturity");
  assert.match(lender.body, /claim the collateral/);
  assert.deepEqual(
    buildNotifications(
      [loan()],
      maturity - HOUR / 2,
      null,
      [],
      {},
      false,
    ).filter((n) => n.kind === "maturity"),
    [],
  );
});

test("closed agreements get no reminders", () => {
  const maturity = SLOT_ZERO_MS + 200_000_000_000;
  const out = buildNotifications(
    [loan({ status: "closed" })],
    maturity - HOUR / 2,
    null,
  );
  assert.ok(out.every((n) => n.kind === "confirmed"));
});
