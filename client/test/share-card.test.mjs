import assert from "node:assert/strict";
import { test } from "node:test";
import {
  passportLink,
  passportShare,
  shortAddress,
} from "../dist/features/credit/share-card.js";

const role = (over = {}) => ({
  agreements: 0,
  active: 0,
  repaid: 0,
  defaulted: 0,
  refinanced: 0,
  unclassified: 0,
  firstSlot: null,
  lastSlot: null,
  loans: [],
  ...over,
});
const credit = (borrower, lender = role(), protector = role()) => ({
  address: "addr_test1qpg2pnexampleexampleexampleexample7k3d9",
  paymentKeyHash: "ab".repeat(28),
  coverage: {},
  truncated: false,
  borrower: role(borrower),
  lender,
  protector,
  limitations: [],
});

test("a clean record reads as repaid with no defaults and its grade", () => {
  const s = passportShare(
    credit({ agreements: 9, active: 1, repaid: 8 }, role({ agreements: 4 })),
  );
  assert.equal(s.grade, "A+");
  assert.equal(s.headline, "8 loans repaid, 0 defaults");
  assert.deepEqual(
    s.stats.map((x) => [x.label, x.value]),
    [
      ["Repaid as borrower", "8 / 8"],
      ["Defaults", "0"],
      ["Active loans", "1"],
      ["Loans funded", "4"],
      ["Loans protected", "0"],
    ],
  );
  assert.match(s.text, /not a credit rating/);
  assert.match(s.file, /^credit-passport-.{8}\.png$/);
});

test("defaults are stated, never hidden", () => {
  const s = passportShare(credit({ repaid: 3, defaulted: 1 }));
  assert.equal(s.headline, "3 of 4 closed loans repaid");
  assert.equal(s.grade, "C");
  assert.equal(s.stats[1].value, "1");
});

test("a new record says so, and one repaid loan is singular", () => {
  assert.equal(passportShare(credit({})).headline, "No closed loans yet");
  assert.equal(passportShare(credit({})).grade, "New");
  assert.equal(
    passportShare(credit({ repaid: 1 })).headline,
    "1 loan repaid, 0 defaults",
  );
});

test("the link is the passport page and the address is shortened for display", () => {
  assert.equal(
    passportLink("https://shield.example", "addr_test1qxyz"),
    "https://shield.example/app/credit/addr_test1qxyz",
  );
  assert.equal(shortAddress("addr_test1qpg2pnexampleexample7k3d9").length, 19);
  assert.equal(shortAddress("short"), "short");
});
