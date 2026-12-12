import assert from "node:assert/strict";
import { test } from "node:test";
import { buildNotifications } from "../dist/features/activity/notifications.js";
import {
  mergeNotifications,
  PROTECTION_MARKET,
  reserveReturned,
  reserveSentence,
  shortId,
} from "../dist/features/activity/reserve-returned.js";

const ME = "a".repeat(56);
const OTHER = "b".repeat(56);
const LOAN = "21fe4fb17025f1634bf800777148e9cd18ab7be70157c6c15edbd65c7356b9a2";
const SLOT0 = 1_655_683_200_000;

let height = 100;
/** An indexed transition; `flows` as the indexer records them. */
const step = (c, action, flows = {}) => ({
  eventId: `${height}-${c}`,
  action,
  txHash: c.repeat(64),
  blockHeight: height++,
  slot: String(1000 + height),
  flows,
});
const created = () => step("1", "agreement-created");
const partial = (c, debtDelta, reserve) =>
  step(c, "agreement-updated", {
    updateAction: "PartialTag",
    debtDelta: String(debtDelta),
    ...(reserve === undefined ? {} : { "tokens:Reserve": String(reserve) }),
  });
const repaid = (c, reserve) =>
  step(c, "agreement-closed", {
    closeAction: "RepayTag",
    ...(reserve === undefined ? {} : { "tokens:Reserve": String(reserve) }),
  });

/** D0 = 3,000 + 180; my reserve 250, another protector's 200. */
const loan = (transitions, o = {}) => ({
  loanId: LOAN,
  status: "active",
  originalPrincipal: "3000",
  originalInterest: "180",
  protectors: [
    { protector: ME, originalReserve: "250", remainingReserve: "250" },
    { protector: OTHER, originalReserve: "200", remainingReserve: "200" },
  ],
  transitions,
  ...o,
});

test("a full repayment returns the remaining reserve, with the exact amount", () => {
  const closing = repaid("3", 175);
  const [n, ...rest] = reserveReturned(ME, [
    loan([created(), closing], {
      status: "closed",
      protectors: [
        { protector: ME, originalReserve: "250", remainingReserve: "100" },
        { protector: OTHER, originalReserve: "200", remainingReserve: "75" },
      ],
    }),
  ]);
  assert.deepEqual(rest, []);
  assert.equal(n.id, `reserve:${closing.txHash}:${LOAN}`);
  assert.equal(n.kind, "reserve");
  assert.equal(n.role, "protector");
  assert.equal(n.amount, "100");
  assert.equal(n.href, PROTECTION_MARKET);
  assert.equal(n.href, "/app/protection");
  assert.equal(n.txHash, closing.txHash);
  assert.equal(n.atMs, SLOT0 + Number(closing.slot) * 1000);
  assert.equal(
    n.body,
    `Your reserve of 100 tUSDM on loan ${shortId(LOAN)} was returned: the borrower repaid.`,
  );
  assert.equal(shortId(LOAN), "21fe4fb1…56b9a2");
});

test("a partial repayment releases R − floor(R0 × D′ ÷ D0) to each protector", () => {
  // 3,180 → 1,590: mine 250 − 125, the other's 200 − 100; tagged 225.
  const half = partial("2", -1590, 225);
  const [n] = reserveReturned(ME, [loan([created(), half])]);
  assert.equal(n.amount, "125");
  assert.equal(n.title, "Reserve partly returned");
  assert.equal(
    n.body,
    `125 tUSDM of your reserve on loan ${shortId(LOAN)} was returned: the borrower repaid part of the loan.`,
  );
  // The other protector reads its own share.
  assert.equal(
    reserveReturned(OTHER, [loan([created(), half])])[0].amount,
    "100",
  );
});

test("releases telescope over several partial payments, then the full repayment", () => {
  // 3,180 → 2,000 → 1,000, then repaid: floor(250×2000/3180) = 157,
  // floor(250×1000/3180) = 78; the other: 125 and 62.
  const p1 = partial("4", -1180, 250 - 157 + (200 - 125));
  const p2 = partial("5", -1000, 157 - 78 + (125 - 62));
  const close = repaid("6", 78 + 62);
  const alerts = reserveReturned(ME, [
    loan([created(), p1, p2, close], {
      status: "closed",
      protectors: [
        { protector: ME, originalReserve: "250", remainingReserve: "78" },
        { protector: OTHER, originalReserve: "200", remainingReserve: "62" },
      ],
    }),
  ]);
  // Newest first; the amounts sum to the original reserve.
  assert.deepEqual(
    alerts.map((n) => [n.txHash, n.amount]),
    [
      [close.txHash, "78"],
      [p2.txHash, "79"],
      [p1.txHash, "93"],
    ],
  );
  assert.equal(
    alerts.reduce((s, n) => s + BigInt(n.amount), 0n),
    250n,
  );
});

test("no alert when nothing is released, for other roles, or for other closes", () => {
  // On a small reserve the second one-unit payment releases nothing
  // (floor(3 × 3,179 ÷ 3,180) = floor(3 × 3,178 ÷ 3,180) = 2): one alert.
  const first = partial("7", -1, 1);
  const tiny = loan([created(), first, partial("8", -1, 0)], {
    protectors: [
      { protector: ME, originalReserve: "3", remainingReserve: "2" },
    ],
  });
  assert.deepEqual(
    reserveReturned(ME, [tiny]).map((n) => [n.txHash, n.amount]),
    [[first.txHash, "1"]],
  );
  // Not a protector of this agreement.
  assert.deepEqual(
    reserveReturned("c".repeat(56), [
      loan([created(), partial("9", -1590, 225)]),
    ]),
    [],
  );
  // Default and refinance closes, assignments and openings return nothing
  // to the protector as "the borrower repaid".
  const other = loan(
    [
      created(),
      step("9", "agreement-updated", {
        updateAction: "AssignProtectorTag",
        debtDelta: "0",
      }),
      step("a", "agreement-closed", { closeAction: "DefaultTag" }),
      step("b", "agreement-closed", { closeAction: "RefinanceTag" }),
    ],
    { status: "closed" },
  );
  assert.deepEqual(reserveReturned(ME, [other]), []);
  // A full repayment of a reserve already fully released says nothing.
  assert.deepEqual(
    reserveReturned(ME, [
      loan([created(), repaid("c", 0)], {
        status: "closed",
        protectors: [
          { protector: ME, originalReserve: "250", remainingReserve: "0" },
        ],
      }),
    ]),
    [],
  );
});

test("amounts come from indexed data only: a mismatch or a gap names none", () => {
  // The tagged payouts disagree with the recorded reserves: no amount for
  // the full repayment, and no partial alert at all.
  const closeMismatch = reserveReturned(ME, [
    loan([created(), repaid("d", 999)], { status: "closed" }),
  ]);
  assert.equal(closeMismatch[0].amount, null);
  assert.equal(
    closeMismatch[0].body,
    `Your reserve on loan ${shortId(LOAN)} was returned: the borrower repaid.`,
  );
  assert.deepEqual(
    reserveReturned(ME, [loan([created(), partial("e", -1590, 999)])]),
    [],
  );
  // The debt change is missing: with another protector there is no exact
  // share, so no alert; as the sole protector the tagged payout is its own.
  const gap = step("f", "agreement-updated", {
    updateAction: "PartialTag",
    "tokens:Reserve": "40",
  });
  assert.deepEqual(reserveReturned(ME, [loan([created(), gap])]), []);
  const sole = reserveReturned(ME, [
    loan([created(), gap], {
      protectors: [
        { protector: ME, originalReserve: "250", remainingReserve: "210" },
      ],
    }),
  ]);
  assert.equal(sole[0].amount, "40");
  assert.equal(reserveSentence(LOAN, null, true).startsWith("Part of"), true);
});

test("one alert per event, however often it is read; rollbacks are flagged", () => {
  const close = repaid("3", 450);
  const closed = loan([created(), close], { status: "closed" });
  // The same agreement read twice (two queries, two polls), and the same
  // close seen again at a later block after a rollback.
  const again = { ...close, eventId: "x", blockHeight: close.blockHeight + 5 };
  const alerts = reserveReturned(
    ME,
    [closed, closed, loan([created(), again], { status: "closed" })],
    { toHeight: close.blockHeight - 1 },
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].blockHeight, again.blockHeight);
  assert.equal(alerts[0].rolledBack, true);
  assert.equal(alerts[0].amount, "250");
});

test("reserve alerts join the inbox as their own kind, newest first", () => {
  const close = repaid("3", 450);
  const closed = loan([created(), close], { status: "closed" });
  const base = buildNotifications(
    [
      {
        loanId: LOAN,
        role: "protector",
        status: "closed",
        maturityMs: "0",
        transitions: closed.transitions.map((t) => ({
          ...t,
          newVersion: null,
          detail: t.flows.closeAction ?? null,
        })),
      },
    ],
    null,
    null,
  );
  const reserve = reserveReturned(ME, [closed]);
  const all = mergeNotifications(base, reserve);
  assert.deepEqual(all.map((n) => n.kind).sort(), [
    "confirmed",
    "confirmed",
    "reserve",
  ]);
  assert.equal(all.filter((n) => n.kind === "reserve").length, 1);
  // The repayment's own confirmation stays; the reserve alert is separate.
  assert.ok(all.some((n) => n.id === `tx:${close.txHash}:agreement-closed`));
  assert.ok(all.some((n) => n.id === `reserve:${close.txHash}:${LOAN}`));
  // Merging twice keeps each ID once.
  assert.equal(mergeNotifications(all, reserve).length, all.length);
  for (let i = 1; i < all.length; i++)
    assert.ok((all[i - 1].atMs ?? 0) >= (all[i].atMs ?? 0));
});
