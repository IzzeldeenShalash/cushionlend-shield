import assert from "node:assert/strict";
import { test } from "node:test";
import {
  milestoneDate,
  milestoneShare,
  milestones,
  PROTECTED_STEPS,
  REPAID_STEPS,
  SLOT_ZERO_MS,
} from "../dist/features/credit/milestones.js";

const id = (c) => c.repeat(64).slice(0, 64);
const loan = (c, outcome, created, closed = null) => ({
  loanId: id(c),
  outcome,
  createdSlot: created === null ? null : String(created),
  closedSlot: closed === null ? null : String(closed),
});
const ms = (slot) => SLOT_ZERO_MS + slot * 1000;
const history = (borrower = [], lender = [], protector = []) => ({
  borrower: { loans: borrower },
  lender: { loans: lender },
  protector: { loans: protector },
});
const row = (c, role, event, slot, amount, asset = "tUSDM") => ({
  atMs: ms(slot),
  loanId: id(c),
  role,
  event,
  asset,
  amount,
  txHash: "f".repeat(64),
});

test("nothing in the record, no milestones", () => {
  assert.deepEqual(milestones(history(), null, "tUSDM"), []);
  assert.deepEqual(milestones(history(), [], "tUSDM"), []);
  assert.deepEqual([...REPAID_STEPS], [1, 3, 5, 10, 25, 50, 100]);
  assert.deepEqual([...PROTECTED_STEPS], [1000n, 10000n]);
});

test("loans repaid: the steps reached, in closing order, latest first", () => {
  const repaid = Array.from({ length: 8 }, (_, i) =>
    loan(String(i + 1), "repaid", 100 + i, 1000 - i * 10),
  );
  const list = milestones(
    history([
      ...repaid,
      loan("a", "defaulted", 50, 60),
      loan("b", "active", 70),
      loan("c", "refinanced", 80, 90),
    ]),
    null,
    "tUSDM",
  );
  assert.deepEqual(
    list.map((m) => [m.id, m.title, m.badge]),
    [
      ["repaid-5", "5 loans repaid", "5"],
      ["repaid-3", "3 loans repaid", "3"],
      ["repaid-1", "First loan repaid", "1"],
    ],
  );
  // Closing order, not opening order: loan "8" closed first (slot 930).
  assert.equal(list[2].loanId, id("8"));
  assert.equal(list[2].atMs, ms(930));
  assert.equal(list[0].loanId, id("4"));
  assert.equal(list[0].atMs, ms(970));
  assert.equal(list[0].kind, "repaid");
});

test("first protected and first funded from history without rows", () => {
  const list = milestones(
    history(
      [],
      [loan("l", "active", 300), loan("m", "repaid", 200, 250)],
      [loan("p", "active", 500)],
    ),
    null,
    "tUSDM",
  );
  assert.deepEqual(
    list.map((m) => [m.id, m.loanId, m.atMs]),
    [
      ["first-protected", id("p"), ms(500)],
      ["first-funded", id("m"), ms(200)],
    ],
  );
  // No rows, no protected total: the amounts are not in the history.
  assert.equal(
    list.some((m) => m.kind === "protected-total"),
    false,
  );
});

test("with rows: bought positions do not count as opened", () => {
  // The lender history holds a bought position (no origination row).
  const h = history([], [loan("q", "active", 100), loan("r", "active", 400)]);
  const rows = [
    row("q", "lender", "position sale", 150, -900n),
    row("r", "lender", "origination", 400, -2500n),
  ];
  const list = milestones(h, rows, "tUSDM");
  assert.deepEqual(
    list.map((m) => [m.id, m.loanId]),
    [["first-funded", id("r")]],
  );
  // Rows with no lender origination: no milestone, even with history.
  assert.deepEqual(
    milestones(h, [rows[0]], "tUSDM").map((m) => m.id),
    [],
  );
});

test("protected total: crossing 1,000 and 10,000 at the committing row", () => {
  const h = history([], [], [loan("1", "repaid", 10, 20)]);
  const rows = [
    row("1", "protector", "origination", 100, -600n),
    row("1", "protector", "premium received", 100, 30n),
    row("2", "protector", "origination", 200, null),
    row("3", "protector", "origination", 300, -399n),
    row("4", "protector", "origination", 400, -1n),
    row("5", "protector", "origination", 500, -5000n, "ADA"),
    row("6", "protector", "origination", 600, -9000n),
    row("7", "protector", "full repayment", 700, 9000n),
  ];
  const list = milestones(h, rows, "tUSDM");
  assert.deepEqual(
    list.map((m) => [m.id, m.title, m.badge, m.loanId, m.atMs]),
    [
      ["protected-10000", "10,000 tUSDM protected", "10K", id("6"), ms(600)],
      ["protected-1000", "1,000 tUSDM protected", "1K", id("4"), ms(400)],
      ["first-protected", "First loan protected", "1st", id("1"), ms(100)],
    ],
  );
  // 999 is not 1,000.
  assert.deepEqual(
    milestones(h, rows.slice(0, 3), "tUSDM").map((m) => m.id),
    ["first-protected"],
  );
  // A big jump crosses both steps at once; the bigger shows first.
  const jump = milestones(
    h,
    [row("9", "protector", "origination", 900, -20000n)],
    "tUSDM",
  );
  assert.deepEqual(
    jump.map((m) => m.id),
    ["protected-10000", "protected-1000", "first-protected"],
  );
  // Base units: with 6 decimals, 1,000 tokens is 1e9 units.
  assert.deepEqual(
    milestones(
      h,
      [row("9", "protector", "origination", 900, -999_999_999n)],
      "tUSDM",
      1_000_000n,
    ).map((m) => m.id),
    ["first-protected"],
  );
});

test("unknown times sort last", () => {
  const list = milestones(
    history([loan("1", "repaid", 10, null)], [loan("2", "active", 50)]),
    null,
    "tUSDM",
  );
  assert.deepEqual(
    list.map((m) => [m.id, m.atMs]),
    [
      ["first-funded", ms(50)],
      ["repaid-1", null],
    ],
  );
  assert.equal(milestoneDate(null), "Date not recorded");
});

test("dates in UTC, and the share text and file", () => {
  assert.equal(milestoneDate(Date.UTC(2026, 11, 12, 23, 59)), "Dec 12, 2026");
  const [m] = milestones(history([loan("1", "repaid", 1, 2)]), null, "tUSDM");
  assert.deepEqual(milestoneShare(m, "addr_test1qexample12345678"), {
    file: "cushionlend-milestone-repaid-1-12345678.png",
    text: "CushionLend Shield milestone: First loan repaid. Read from confirmed chain events on Cardano's Preprod testnet.",
  });
});
