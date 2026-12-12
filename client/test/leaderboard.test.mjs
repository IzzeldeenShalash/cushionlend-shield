import assert from "node:assert/strict";
import { test } from "node:test";
import { grade } from "../dist/features/credit/grade.js";
import {
  DEMO_BOARD,
  gradeOf,
  isExpectedMessage,
  leaderboardMessage,
  passportPath,
  recordText,
  shortAddress,
  tokens,
} from "../dist/features/leaderboard/board.js";

const NONCE = "0f".repeat(32);
const ADDRESS =
  "addr_test1vpx6p6lly9v3f0wkk6kfyq3kqamxxmkdlg0lnf7wd3fnazq4wsq7f";

test("the wallet signs exactly the opt-in or opt-out message", () => {
  assert.equal(
    leaderboardMessage("opt-in", NONCE),
    `Show my CushionLend record on the public leaderboard: ${NONCE}`,
  );
  assert.equal(
    leaderboardMessage("opt-out", NONCE),
    `Remove my CushionLend record from the public leaderboard: ${NONCE}`,
  );
});

test("any other text from the server is refused before signing", () => {
  const ok = leaderboardMessage("opt-in", NONCE);
  assert.equal(isExpectedMessage("opt-in", NONCE, ok), true);
  for (const [action, nonce, message] of [
    ["opt-out", NONCE, ok], // the other action
    ["opt-in", "ab".repeat(32), ok], // another nonce
    ["opt-in", NONCE, `${ok}\nAnd transfer everything`],
    [
      "opt-in",
      NONCE.toUpperCase(),
      leaderboardMessage("opt-in", NONCE.toUpperCase()),
    ],
    ["opt-in", "12", leaderboardMessage("opt-in", "12")],
  ])
    assert.equal(isExpectedMessage(action, nonce, message), false, message);
});

test("addresses are shortened and link to their credit passport", () => {
  assert.equal(shortAddress(ADDRESS), "addr_test1vpx6…4wsq7f");
  assert.equal(
    shortAddress(ADDRESS),
    `${ADDRESS.slice(0, 14)}…${ADDRESS.slice(-6)}`,
  );
  assert.equal(shortAddress("addr_test1short"), "addr_test1short");
  assert.equal(passportPath(ADDRESS), `/app/credit/${ADDRESS}`);
});

test("the record and grade follow the credit passport's rule", () => {
  assert.equal(recordText({ repaid: 5, defaulted: 0 }), "5 of 5 repaid");
  assert.equal(recordText({ repaid: 0, defaulted: 0 }), "No closed loans yet");
  assert.equal(
    recordText({ repaid: 1200, defaulted: 3 }),
    "1,200 of 1,203 repaid",
  );
  for (const [r, d] of [
    [5, 0],
    [4, 0],
    [19, 1],
    [17, 3],
    [0, 0],
    [1, 1],
  ])
    assert.equal(gradeOf({ repaid: r, defaulted: d }), grade(r, d));
  assert.equal(tokens("1240"), "1,240");
  assert.equal(tokens("x"), "—");
});

test("the demo board is labelled demo and ranked consistently", () => {
  assert.equal(DEMO_BOARD.demo, true);
  assert.match(DEMO_BOARD.limitations[0], /^Demo data/);
  const order = ["A+", "A", "B", "C", "D", "F", "New"];
  DEMO_BOARD.borrowers.forEach((b, i) => {
    assert.equal(b.rank, i + 1);
    assert.equal(b.grade, grade(b.repaid, b.defaulted));
    assert.match(b.address, /^addr_test1[02-9ac-hj-np-z]{50,}$/);
    const next = DEMO_BOARD.borrowers[i + 1];
    if (next)
      assert.ok(
        order.indexOf(b.grade) < order.indexOf(next.grade) ||
          (b.grade === next.grade && b.repaid >= next.repaid),
      );
  });
  DEMO_BOARD.protectors.forEach((p, i) => {
    assert.equal(p.rank, i + 1);
    const next = DEMO_BOARD.protectors[i + 1];
    if (next)
      assert.ok(BigInt(p.premiumsEarned) >= BigInt(next.premiumsEarned));
    assert.equal(p.active + p.repaid + p.defaulted, p.loansProtected);
  });
});
