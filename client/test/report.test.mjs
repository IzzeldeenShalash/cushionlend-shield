import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accountingRows,
  CSV_HEADER,
  csvField,
  decimalText,
  SLOT_ZERO_MS,
  toCsv,
} from "../dist/features/report/accounting.js";
import {
  positionRows,
  reportSummary,
} from "../dist/features/report/summary.js";

const UNIT = `${"a".repeat(56)}74555344`;
const ME = "1".repeat(56);
const OTHER = "2".repeat(56);
const DAY = 86_400_000;
const id = (c) => c.repeat(64).slice(0, 64);
const tx = (c) => c.repeat(64).slice(0, 64);
const ms = (slot) => SLOT_ZERO_MS + slot * 1000;
const name = (unit) => (unit === UNIT ? "tUSDM" : unit);

const hist = (o) => ({
  outcome: "active",
  asset: UNIT,
  principal: "1000",
  interest: "50",
  partialRepayments: 0,
  createdTx: tx("c"),
  createdSlot: "100",
  closedTx: null,
  closedSlot: null,
  ...o,
});
const history = (borrower = [], lender = [], protector = []) => ({
  borrower: { loans: borrower },
  lender: { loans: lender },
  protector: { loans: protector },
});
const detail = (loan, transitions = []) => ({
  loan: {
    status: "closed",
    principalAsset: UNIT,
    remainingDebt: "0",
    remainingCollateralLovelace: "0",
    protectors: [],
    ...loan,
  },
  transitions,
});
const step = (action, txChar, slot, flows = {}) => ({
  action,
  txHash: tx(txChar),
  slot: String(slot),
  flows,
});
const rowsOf = (h, d = new Map()) =>
  accountingRows(h, d, { paymentKeyHash: ME, assetName: name }).map((r) => [
    r.role,
    r.event,
    r.asset,
    r.amount,
    r.txHash.slice(0, 1),
  ]);

/* ------------------------------------------------------------------ CSV */

test("CSV fields are quoted only when RFC 4180 needs it", () => {
  assert.equal(csvField("plain"), "plain");
  assert.equal(csvField("a,b"), '"a,b"');
  assert.equal(csvField('say "hi"'), '"say ""hi"""');
  assert.equal(csvField("two\nlines"), '"two\nlines"');
  assert.equal(csvField("cr\rhere"), '"cr\rhere"');
  assert.equal(csvField(""), "");
});

test("amounts are exact decimals, signed, with ADA in six places", () => {
  assert.equal(decimalText(2763n, 0), "2763");
  assert.equal(decimalText(-2100n, 0), "-2100");
  assert.equal(decimalText(20_000_000n, 6), "20.000000");
  assert.equal(decimalText(-1_500_001n, 6), "-1.500001");
  assert.equal(decimalText(7n, 6), "0.000007");
});

test("the CSV has a header row, CRLF line ends and UTC ISO dates", () => {
  const csv = toCsv([
    {
      atMs: ms(100),
      loanId: id("a"),
      role: "lender",
      event: "default claim",
      asset: "ADA",
      amount: 12_500_000n,
      txHash: tx("d"),
    },
    {
      atMs: ms(200),
      loanId: id("a"),
      role: "lender",
      event: "partial repayment",
      asset: "odd,unit",
      amount: null,
      txHash: tx("e"),
    },
  ]);
  const lines = csv.split("\r\n");
  assert.equal(lines[0], CSV_HEADER.join(","));
  assert.equal(lines[0], "date_utc,loan_id,role,event,asset,amount,tx_hash");
  assert.equal(
    lines[1],
    `${new Date(ms(100)).toISOString()},${id("a")},lender,default claim,ADA,12.500000,${tx("d")}`,
  );
  assert.match(lines[1], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z,/);
  assert.equal(
    lines[2],
    `${new Date(ms(200)).toISOString()},${id("a")},lender,partial repayment,"odd,unit",,${tx("e")}`,
  );
  assert.equal(lines[3], "");
  assert.equal(lines.length, 4);
  assert.ok(!/(^|[^\r])\n/.test(csv), "every line ends in CRLF");
});

/* --------------------------------------------------------------- rows */

test("a borrower's loan: received, premiums, partial and full repayment", () => {
  const h = history([
    hist({
      loanId: id("b"),
      outcome: "repaid",
      partialRepayments: 1,
      closedTx: tx("r"),
      closedSlot: "300",
    }),
  ]);
  const d = new Map([
    [
      id("b"),
      detail(
        {
          remainingDebt: "550",
          protectors: [
            {
              protector: OTHER,
              originalReserve: "300",
              remainingReserve: "160",
              premiumPaid: "12",
            },
          ],
        },
        [
          step("agreement-created", "c", 100),
          step("agreement-updated", "p", 200, {
            updateAction: "PartialTag",
            debtDelta: "-500",
            "tokens:Repayment": "500",
          }),
          step("agreement-closed", "r", 300, {
            closeAction: "RepayTag",
            "tokens:Repayment": "550",
          }),
        ],
      ),
    ],
  ]);
  assert.deepEqual(rowsOf(h, d), [
    ["borrower", "origination", "tUSDM", 1000n, "c"],
    ["borrower", "premium paid", "tUSDM", -12n, "c"],
    ["borrower", "partial repayment", "tUSDM", -500n, "p"],
    ["borrower", "full repayment", "tUSDM", -550n, "r"],
  ]);
});

test("from history alone: repayment owed in full, interest, no guessed partials", () => {
  const h = history(
    [],
    [
      hist({
        loanId: id("1"),
        outcome: "repaid",
        closedTx: tx("r"),
        closedSlot: "300",
      }),
      // A partial repayment happened, but neither its transaction nor the
      // final amount is in the history: neither is invented.
      hist({
        loanId: id("2"),
        outcome: "repaid",
        partialRepayments: 1,
        createdSlot: "400",
        closedTx: tx("s"),
        closedSlot: "500",
      }),
    ],
  );
  assert.deepEqual(rowsOf(h), [
    ["lender", "origination", "tUSDM", -1000n, "c"],
    ["lender", "full repayment", "tUSDM", 1050n, "r"],
    ["lender", "interest earned", "tUSDM", 50n, "r"],
    ["lender", "origination", "tUSDM", -1000n, "c"],
    ["lender", "full repayment", "tUSDM", null, "s"],
    ["lender", "interest earned", "tUSDM", 50n, "s"],
  ]);
});

test("a lender position bought on the secondary market starts at the sale", () => {
  const h = history(
    [],
    [
      hist({
        loanId: id("3"),
        outcome: "refinanced",
        closedTx: tx("f"),
        closedSlot: "400",
      }),
    ],
  );
  const d = new Map([
    [
      id("3"),
      detail({ remainingDebt: "600" }, [
        step("agreement-created", "c", 100),
        step("agreement-updated", "p", 150, {
          updateAction: "PartialTag",
          debtDelta: "-450",
        }),
        step("agreement-updated", "a", 200, {
          updateAction: "AssignLenderTag",
          "tokens:Purchase": "580",
        }),
        step("agreement-closed", "f", 400, {
          closeAction: "RefinanceTag",
          "tokens:Repayment": "600",
        }),
      ]),
    ],
  ]);
  // No origination, no partial before the purchase, no interest claimed.
  assert.deepEqual(rowsOf(h, d), [
    ["lender", "position sale", "tUSDM", -580n, "a"],
    ["lender", "refinance", "tUSDM", 600n, "f"],
  ]);
});

test("a default claim: the lender's collateral and reserves, the borrower's loss", () => {
  const loan = hist({
    loanId: id("4"),
    outcome: "defaulted",
    closedTx: tx("x"),
    closedSlot: "900",
  });
  const flows = {
    closeAction: "DefaultTag",
    "lovelace:DefaultProceeds": "4800000000",
    "tokens:DefaultProceeds": "300",
  };
  const d = new Map([
    [
      id("4"),
      detail(
        {
          remainingDebt: "1050",
          remainingCollateralLovelace: "4800000000",
          protectors: [
            {
              protector: ME,
              originalReserve: "300",
              remainingReserve: "300",
              premiumPaid: "15",
            },
          ],
        },
        [
          step("agreement-created", "c", 100),
          step("agreement-closed", "x", 900, flows),
        ],
      ),
    ],
  ]);
  assert.deepEqual(rowsOf(history([loan], [loan], [loan]), d), [
    ["borrower", "origination", "tUSDM", 1000n, "c"],
    ["borrower", "premium paid", "tUSDM", -15n, "c"],
    ["lender", "origination", "tUSDM", -1000n, "c"],
    ["protector", "origination", "tUSDM", -300n, "c"],
    ["protector", "premium received", "tUSDM", 15n, "c"],
    ["borrower", "default claim", "ADA", -4_800_000_000n, "x"],
    ["lender", "default claim", "ADA", 4_800_000_000n, "x"],
    ["lender", "default claim", "tUSDM", 300n, "x"],
    ["protector", "default claim", "tUSDM", -300n, "x"],
  ]);
});

test("a protector's release on repayment, and blanks where a share is unknown", () => {
  const repaid = hist({
    loanId: id("5"),
    outcome: "repaid",
    closedTx: tx("r"),
    closedSlot: "300",
  });
  const unread = hist({
    loanId: id("6"),
    outcome: "defaulted",
    createdTx: tx("e"),
    createdSlot: "400",
    closedTx: tx("x"),
    closedSlot: "500",
  });
  const d = new Map([
    [
      id("5"),
      detail(
        {
          protectors: [
            {
              protector: ME,
              originalReserve: "250",
              remainingReserve: "250",
              premiumPaid: "15",
            },
            {
              protector: OTHER,
              originalReserve: "200",
              remainingReserve: "200",
              premiumPaid: "12",
            },
          ],
        },
        [step("agreement-closed", "r", 300, { closeAction: "RepayTag" })],
      ),
    ],
    [id("6"), null],
  ]);
  assert.deepEqual(rowsOf(history([], [], [repaid, unread]), d), [
    ["protector", "origination", "tUSDM", -250n, "c"],
    ["protector", "premium received", "tUSDM", 15n, "c"],
    ["protector", "full repayment", "tUSDM", 250n, "r"],
    ["protector", "origination", "tUSDM", null, "e"],
    ["protector", "default claim", "tUSDM", null, "x"],
  ]);
});

test("rows run oldest first with UTC times from the slot", () => {
  const h = history(
    [hist({ loanId: id("7"), createdTx: tx("b"), createdSlot: "500" })],
    [hist({ loanId: id("8"), createdTx: tx("a"), createdSlot: "200" })],
  );
  const rows = accountingRows(h, new Map(), {
    paymentKeyHash: ME,
    assetName: name,
  });
  assert.deepEqual(
    rows.map((r) => [r.atMs, r.loanId]),
    [
      [ms(200), id("8")],
      [ms(500), id("7")],
    ],
  );
});

/* ------------------------------------------------------------ summary */

const view = (o) => ({
  loanId: id("0"),
  status: "active",
  principalAsset: UNIT,
  originalPrincipal: "1000",
  originalInterest: "50",
  remainingDebt: "1050",
  remainingCollateralLovelace: "20000000",
  maturityMs: String(10 * DAY),
  protectors: [],
  ...o,
});

test("report figures: owed to and by the wallet, its own reserves, maturities", () => {
  const now = 0;
  const p = {
    paymentKeyHash: ME,
    lending: [
      view({
        loanId: id("3482"),
        remainingDebt: "2763",
        maturityMs: String(20 * DAY),
      }),
      view({
        loanId: id("51a9"),
        remainingDebt: "1840",
        maturityMs: String(20 * 3_600_000),
      }),
    ],
    borrowing: [
      view({
        loanId: id("7710"),
        remainingDebt: "2100",
        maturityMs: String(24 * DAY),
      }),
    ],
    protecting: [
      view({
        loanId: id("9051"),
        maturityMs: String(45 * DAY),
        protectors: [
          { protector: ME, remainingReserve: "250", premiumPaid: "15" },
          { protector: OTHER, remainingReserve: "200", premiumPaid: "12" },
        ],
      }),
      // Another asset is listed but not added into the tUSDM totals.
      view({
        loanId: id("cccc"),
        principalAsset: "b".repeat(60),
        maturityMs: String(-DAY),
        protectors: [
          { protector: ME, remainingReserve: "999", premiumPaid: "1" },
        ],
      }),
    ],
  };
  const rows = positionRows(p, now, UNIT);
  assert.deepEqual(
    rows.map((r) => [r.role, r.loanId.slice(0, 4), r.status]),
    [
      ["protector", "cccc", "matured"],
      ["lender", "51a9", "active"],
      ["lender", "3482", "active"],
      ["borrower", "7710", "active"],
      ["protector", "9051", "active"],
    ],
  );
  const protector = rows.find((r) => r.loanId === id("9051"));
  assert.equal(protector.ownReserve, 250n);
  assert.equal(protector.ownPremium, 15n);
  assert.equal(protector.protection, 450n);

  const s = reportSummary(rows, now, 30);
  assert.equal(s.lent, 4603n);
  assert.equal(s.borrowed, 2100n);
  assert.equal(s.protected, 250n);
  assert.equal(s.active, 5);
  assert.equal(s.matured, 1);
  assert.deepEqual(
    s.upcoming.map((r) => r.loanId.slice(0, 4)),
    ["51a9", "3482", "7710"],
  );
});

test("closed agreements are not positions, and unknown time lists no maturities", () => {
  const p = {
    paymentKeyHash: ME,
    lending: [view({ status: "closed" })],
    borrowing: [view({})],
    protecting: [],
  };
  const rows = positionRows(p, null, UNIT);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "active");
  const s = reportSummary(rows, null);
  assert.equal(s.borrowed, 1050n);
  assert.equal(s.lent, 0n);
  assert.deepEqual(s.upcoming, []);
});
