import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adaText,
  grouped,
  presenterTiles,
  repaidShareBps,
  tickerItems,
} from "../dist/features/analytics/presenter.js";

const UNIT = `${"c".repeat(56)}0014df10745553444d`;
const OTHER = `${"d".repeat(56)}abcd`;

const analytics = (over = {}) => ({
  truncated: false,
  agreements: {
    originated: 41,
    active: 9,
    closed: 32,
    repaid: 27,
    defaulted: 3,
    refinanced: 2,
  },
  assets: [
    {
      unit: OTHER,
      originated: 1,
      active: 1,
      originatedPrincipal: "999999",
      outstandingDebt: "5",
      activeReserves: "7",
      reserveCoverageBps: null,
    },
    {
      unit: UNIT,
      originated: 41,
      active: 12,
      originatedPrincipal: "2480500",
      outstandingDebt: "31250",
      activeReserves: "9800",
      reserveCoverageBps: "3136",
    },
  ],
  activeCollateralLovelace: "128430000000",
  transactions: {
    days: 30,
    current: { total: 128, flagged: 2, highRisk: 1, verified: 126 },
  },
  openOffers: 4,
  openProtection: 3,
  recent: [],
  ...over,
});

const byId = (tiles) => Object.fromEntries(tiles.map((t) => [t.id, t]));

test("numbers are grouped and ADA rounded down without trailing zeros", () => {
  assert.equal(grouped(0), "0");
  assert.equal(grouped(999), "999");
  assert.equal(grouped(1000), "1,000");
  assert.equal(grouped(1234567n), "1,234,567");
  assert.equal(grouped(12345678901234567890n), "12,345,678,901,234,567,890");
  assert.equal(adaText("128430000000"), "128,430");
  assert.equal(adaText("1500000"), "1.5");
  assert.equal(adaText("1999999"), "1.99");
  assert.equal(adaText("10000"), "0.01");
  assert.equal(adaText("9999"), "0");
});

test("every tile reads the analytics answer, in reading order", () => {
  const tiles = presenterTiles(analytics(), UNIT, "tUSDM");
  assert.deepEqual(
    tiles.map((t) => t.id),
    [
      "loans",
      "lent",
      "protected",
      "outcomes",
      "active",
      "collateral",
      "protection",
      "offers",
      "transactions",
    ],
  );
  const t = byId(tiles);
  assert.equal(t.loans.value, "41");
  assert.equal(t.loans.sub, "32 closed");
  // Only the native lane's asset counts; the other asset is not added in.
  assert.equal(t.lent.value, "2,480,500");
  assert.equal(t.lent.unit, "tUSDM");
  assert.equal(t.lent.sub, "Principal of 41 loans");
  assert.equal(t.protected.value, "9,800");
  assert.equal(
    t.protected.sub,
    "Protector reserves: 31.36% of outstanding debt",
  );
  assert.equal(t.outcomes.value, "27 / 3");
  // 27 / 30 = 90.00%.
  assert.equal(
    t.outcomes.sub,
    "90.00% of repaid or defaulted loans were repaid",
  );
  assert.equal(t.active.value, "9");
  assert.equal(t.active.sub, "31,250 tUSDM outstanding");
  assert.equal(t.collateral.value, "128,430");
  assert.equal(t.collateral.unit, "ADA");
  assert.equal(t.protection.value, "3");
  assert.equal(t.offers.value, "4");
  assert.equal(t.transactions.label, "Transactions, last 30 days");
  assert.equal(t.transactions.value, "128");
  assert.equal(t.transactions.sub, "126 verified against the protocol rules");
});

test("a figure the answer lacks leaves its tile out, never a zero", () => {
  const t = byId(
    presenterTiles(
      analytics({
        assets: [],
        transactions: null,
        activeCollateralLovelace: undefined,
      }),
      UNIT,
      "tUSDM",
    ),
  );
  assert.equal(t.lent, undefined);
  assert.equal(t.protected, undefined);
  assert.equal(t.transactions, undefined);
  assert.equal(t.collateral, undefined);
  // Without the asset, active agreements keep their count and drop the debt.
  assert.equal(t.active.value, "9");
  assert.equal(t.active.sub, undefined);

  // An older server without transaction windows, or malformed counts.
  const older = byId(
    presenterTiles(
      {
        agreements: { originated: 2, repaid: -1, defaulted: 0 },
        openOffers: 1.5,
      },
      UNIT,
      "tUSDM",
    ),
  );
  assert.deepEqual(Object.keys(older), ["loans"]);
  assert.equal(older.loans.sub, undefined);
  assert.deepEqual(presenterTiles({}, UNIT, "tUSDM"), []);
});

test("no debt outstanding and no settled loans are said, not computed", () => {
  const t = byId(
    presenterTiles(
      analytics({
        agreements: { originated: 1, active: 1, repaid: 0, defaulted: 0 },
        assets: [
          {
            unit: UNIT,
            originated: 1,
            active: 1,
            originatedPrincipal: "1000",
            outstandingDebt: "0",
            activeReserves: "0",
            reserveCoverageBps: null,
          },
        ],
      }),
      UNIT,
      "tUSDM",
    ),
  );
  assert.equal(t.outcomes.value, "0 / 0");
  assert.equal(t.outcomes.sub, "No loan has been repaid or defaulted yet");
  assert.equal(t.protected.sub, "Protector reserves on active loans");
  assert.equal(t.lent.sub, "Principal of 1 loan");
  assert.equal(repaidShareBps(0, 0), null);
  assert.equal(repaidShareBps(2, 1), 6666n);
});

test("the ticker lists the newest transactions first, each once", () => {
  const r = (txHash, blockHeight, action = "agreement-created") => ({
    txHash,
    action,
    detail: null,
    loanId: null,
    blockHeight,
    slot: "100",
  });
  const items = tickerItems([
    r("a", 10),
    r("b", 30),
    r("a", 10),
    r("c", 20),
    r("c", 20, "offer-spent"),
  ]);
  assert.deepEqual(
    items.map((x) => `${x.txHash}:${x.action}`),
    [
      "b:agreement-created",
      "c:agreement-created",
      "c:offer-spent",
      "a:agreement-created",
    ],
  );
  assert.equal(tickerItems(undefined).length, 0);
  assert.equal(
    tickerItems(
      Array.from({ length: 20 }, (_, i) => r(`t${i}`, i)),
      6,
    ).length,
    6,
  );
});
