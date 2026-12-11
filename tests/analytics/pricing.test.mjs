// Pricing history: interest and premium rates of indexed agreements with the
// same principal asset and term bucket, split by outcome. Percentiles,
// buckets, the minimum sample, the outcome split and query validation are
// checked against values computed here by hand; the endpoint is exercised
// against a throwaway MongoDB database.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test as nodeTest, test } from "node:test";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import * as S from "../../server/dist/api/schemas.js";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import {
  bucketFor,
  MIN_SAMPLE,
  pricingHistory,
  quartile,
  rangeOf,
  TERM_BUCKETS,
  termMsOf,
} from "../../server/dist/services/analytics/pricing.js";
import { ReadService } from "../../server/dist/services/read.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  CLIENT_ORIGIN: "http://localhost:5173",
});
const DAY = 86_400_000n;
const UNIT =
  "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c90014df10745553444d";
const OTHER = `${"ab".repeat(28)}4f54484552`;
const r = (num, den) => ({ num: BigInt(num), den: BigInt(den) });

// ── Pure computation ────────────────────────────────────────────────────────
test("quartiles interpolate between ranks exactly and round half to even", () => {
  // Rates 1%, 2%, 3%, 4%: positions 0.75, 1.5 and 2.25.
  const four = [r(1, 100), r(2, 100), r(3, 100), r(4, 100)];
  assert.equal(quartile(four, 1), "1.75");
  assert.equal(quartile(four, 2), "2.50");
  assert.equal(quartile(four, 3), "3.25");
  // Odd count: the median is the middle value.
  const five = [r(5, 100), r(1, 10), r(1, 8), r(3, 20), r(1, 5)];
  assert.equal(quartile(five, 2), "12.50");
  assert.equal(quartile(five, 1), "10.00");
  assert.equal(quartile(five, 3), "15.00");
  // Ties to even at the second decimal: 0.005% -> 0.00, 0.015% -> 0.02.
  assert.equal(quartile([r(1, 20_000)], 2), "0.00");
  assert.equal(quartile([r(3, 20_000)], 2), "0.02");
  // Exact fractions: 1/3 is 33.33%, 2/3 is 66.67%.
  assert.equal(quartile([r(1, 3), r(1, 3), r(2, 3)], 3), "50.00");
  assert.equal(quartile([r(2, 3)], 2), "66.67");
});

test("a group under the minimum sample reports n but no range", () => {
  assert.equal(MIN_SAMPLE, 3);
  assert.deepEqual(rangeOf("repaid", [r(1, 10), r(2, 10)]), {
    outcome: "repaid",
    n: 2,
    p25: null,
    median: null,
    p75: null,
  });
  assert.deepEqual(rangeOf("open", []), {
    outcome: "open",
    n: 0,
    p25: null,
    median: null,
    p75: null,
  });
  // Input order never matters.
  assert.deepEqual(
    rangeOf("repaid", [r(3, 10), r(1, 10), r(2, 10)]),
    rangeOf("repaid", [r(1, 10), r(2, 10), r(3, 10)]),
  );
  assert.equal(
    rangeOf("repaid", [r(3, 10), r(1, 10), r(2, 10)]).median,
    "20.00",
  );
});

test("terms fall into fixed buckets at inclusive upper bounds", () => {
  const id = (ms) => bucketFor(ms)?.id ?? null;
  assert.equal(id(0n), null);
  assert.equal(id(-1n), null);
  assert.equal(id(300_000n), "day");
  assert.equal(id(DAY), "day");
  assert.equal(id(DAY + 1n), "week");
  assert.equal(id(7n * DAY), "week");
  assert.equal(id(7n * DAY + 1n), "month");
  assert.equal(id(30n * DAY), "month");
  assert.equal(id(90n * DAY), "quarter");
  assert.equal(id(90n * DAY + 1n), "long");
  assert.equal(id(365n * DAY), "long");
  assert.deepEqual(
    TERM_BUCKETS.map((b) => b.id),
    ["day", "week", "month", "quarter", "long"],
  );
  assert.equal(termMsOf("7"), 7n * DAY);
  assert.equal(termMsOf("0.5"), DAY / 2n);
  assert.equal(termMsOf("0.003472"), 299_980n);
  assert.equal(termMsOf("365"), 365n * DAY);
});

/** Close tag per agreement ("" while open), as the transitions record it. */
const CLOSE_OF = new Map();

/** An agreement document as the indexer stores it (only the read fields). */
function agreement(loanId, opts) {
  CLOSE_OF.set(loanId, opts.close ?? "");
  const start = 1_700_000_000_000n;
  return {
    loanId,
    status: opts.status ?? "closed",
    datumSnapshot: {
      principal_asset: opts.asset ?? {
        policy_id: UNIT.slice(0, 56),
        asset_name: UNIT.slice(56),
      },
      original_principal: String(opts.principal ?? 1000),
      original_interest: String(opts.interest),
      started_at_ms: String(start),
      maturity_ms: String(start + (opts.termMs ?? 7n * DAY)),
      protectors: (opts.shares ?? []).map(([reserve, premium]) => ({
        original_reserve: String(reserve),
        remaining_reserve: String(reserve),
        premium_paid: String(premium),
      })),
    },
  };
}

/** Synthetic history: rates in whole percent of a 1000 principal. */
const id = (n) => n.toString(16).padStart(64, "0");
const HISTORY = [
  // repaid, week: 5, 6, 7, 8 %
  ...[50, 60, 70, 80].map((interest, i) =>
    agreement(id(i + 1), {
      interest,
      close: "RepayTag",
      shares: [[400, 4 * (i + 1)]],
    }),
  ),
  // defaulted, week: two only
  agreement(id(10), {
    interest: 120,
    close: "DefaultTag",
    shares: [[500, 25]],
  }),
  agreement(id(11), { interest: 150, close: "DefaultTag" }),
  // refinanced, week: 3 %, 4 %, 4 %
  ...[30, 40, 40].map((interest, i) =>
    agreement(id(20 + i), {
      interest,
      close: "RefinanceTag",
      shares: [[100, 1 + i]],
    }),
  ),
  // open, week
  agreement(id(30), { interest: 90, status: "active", shares: [[200, 10]] }),
  // closed but untagged: counted as unclassified, not in any group
  agreement(id(31), { interest: 999, close: "unknown", shares: [[300, 30]] }),
  // other bucket and other asset: excluded
  agreement(id(40), { interest: 10, close: "RepayTag", termMs: 30n * DAY }),
  agreement(id(41), {
    interest: 10,
    close: "RepayTag",
    asset: { policy_id: OTHER.slice(0, 56), asset_name: OTHER.slice(56) },
  }),
];
const CLOSES = new Map(HISTORY.map((d) => [d.loanId, CLOSE_OF.get(d.loanId)]));
const SAME_ASSET = HISTORY.filter(
  (d) => d.datumSnapshot.principal_asset.policy_id === UNIT.slice(0, 56),
);

test("rates split by outcome, with the unclassified kept out of every group", () => {
  const week = TERM_BUCKETS.find((b) => b.id === "week");
  const h = pricingHistory(SAME_ASSET, CLOSES, week);
  assert.equal(h.agreements, 11);
  const by = (g) => Object.fromEntries(g.map((x) => [x.outcome, x]));
  const interest = by(h.interest.groups);
  assert.deepEqual(interest.repaid, {
    outcome: "repaid",
    n: 4,
    p25: "5.75",
    median: "6.50",
    p75: "7.25",
  });
  assert.deepEqual(interest.defaulted, {
    outcome: "defaulted",
    n: 2,
    p25: null,
    median: null,
    p75: null,
  });
  assert.deepEqual(interest.refinanced, {
    outcome: "refinanced",
    n: 3,
    p25: "3.50",
    median: "4.00",
    p75: "4.00",
  });
  assert.equal(interest.open.n, 1);
  assert.equal(interest.open.median, null);
  assert.equal(h.interest.unclassified, 1);
  // Premium per protector share: 1 %, 2 %, 3 %, 4 % of a 400 reserve.
  const premium = by(h.premium.groups);
  assert.deepEqual(premium.repaid, {
    outcome: "repaid",
    n: 4,
    p25: "1.75",
    median: "2.50",
    p75: "3.25",
  });
  assert.equal(premium.defaulted.n, 1);
  assert.deepEqual(
    [premium.refinanced.p25, premium.refinanced.median, premium.refinanced.p75],
    ["1.50", "2.00", "2.50"],
  );
  assert.equal(premium.open.n, 1);
  assert.equal(h.premium.unclassified, 1);
  // The month bucket holds only the one 30-day agreement.
  const month = pricingHistory(
    SAME_ASSET,
    CLOSES,
    TERM_BUCKETS.find((b) => b.id === "month"),
  );
  assert.equal(month.agreements, 1);
  assert.equal(month.interest.groups[0].n, 1);
});

// ── Endpoint ────────────────────────────────────────────────────────────────
async function withApp(read, fn) {
  const server = createServer(
    createApp(config, { root, provider: null, read, builder: null }),
  );
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise((done) => server.close(done));
  }
}
const get = async (url) => {
  const response = await fetch(url);
  return { status: response.status, body: await response.json() };
};

test("the query is validated before anything is read", async () => {
  await withApp(null, async (url) => {
    for (const q of [
      "",
      `unit=${UNIT}`,
      "termDays=7",
      `unit=${UNIT}&termDays=0`,
      `unit=${UNIT}&termDays=366`,
      `unit=${UNIT}&termDays=-1`,
      `unit=${UNIT}&termDays=7.1234567`,
      `unit=${UNIT}&termDays=1e2`,
      `unit=${UNIT}&termDays=007`,
      "unit=ABC&termDays=7",
      `unit=${UNIT.toUpperCase()}&termDays=7`,
      `unit=${UNIT}&termDays=7&extra=1`,
      `unit=${UNIT}&termDays=7&termDays=8`,
      `unit[$ne]=x&termDays=7`,
    ]) {
      const r = await get(`${url}/api/v1/analytics/pricing?${q}`);
      assert.equal(r.status, 400, q);
      assert.equal(r.body.error.code, "INVALID_INPUT", q);
    }
    // A valid query without the index serves no figures.
    const r = await get(
      `${url}/api/v1/analytics/pricing?unit=${UNIT}&termDays=7`,
    );
    assert.equal(r.status, 503);
    assert.equal(r.body.error.code, "STALE_INDEX");
    assert.equal(r.body.data, undefined);
  });
});

const uri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";
let client = new MongoClient(uri, { serverSelectionTimeoutMS: 3_000 });
try {
  await client.connect();
  await client.db("admin").command({ ping: 1 });
} catch (error) {
  if (process.env.REQUIRE_MONGODB === "1") throw error;
  await client.close().catch(() => undefined);
  client = null;
}
const dbName = `shield_pricing_${process.pid}`;
after(async () => {
  if (!client) return;
  await client.db(dbName).dropDatabase();
  await client.close();
});

nodeTest(
  "the endpoint serves the history of indexed agreements with coverage",
  { skip: !client && "MongoDB unavailable" },
  async () => {
    const scope = { network: "preprod", deploymentId: "d".repeat(64) };
    const db = client.db(dbName);
    await db.dropDatabase();
    await db.collection("agreements").insertMany(
      HISTORY.map((d, i) => ({
        ...scope,
        ...d,
        position: `${String(i).padStart(12, "0")}:00000:00000`,
      })),
    );
    // Closes as the indexer records them; one belongs to another deployment.
    await db.collection("transitions").insertMany([
      ...[...CLOSES.entries()]
        .filter(([, tag]) => tag)
        .map(([loanId, tag], i) => ({
          ...scope,
          eventId: `close-${i}`,
          action: "agreement-closed",
          loanId,
          flows: { closeAction: tag },
        })),
      {
        network: "preprod",
        deploymentId: "e".repeat(64),
        eventId: "foreign",
        action: "agreement-closed",
        loanId: id(30),
        flows: { closeAction: "DefaultTag" },
      },
    ]);
    await db.collection("indexerCheckpoints").insertOne({
      ...scope,
      source: "scripted",
      cursor: 120,
      tipHeight: 121,
      coverageStart: 99,
      lastSuccess: new Date(),
      stale: false,
      orphaned: [],
    });
    await withApp(new ReadService(db, scope), async (url) => {
      const r = await get(
        `${url}/api/v1/analytics/pricing?unit=${UNIT}&termDays=7`,
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.meta.network, "preprod");
      const parsed = S.PricingView.safeParse(r.body.data);
      assert.ok(parsed.success, JSON.stringify(parsed.error?.issues?.[0]));
      const d = r.body.data;
      assert.equal(d.bucket.id, "week");
      assert.equal(d.minSample, 3);
      assert.equal(d.agreements, 11);
      assert.equal(d.truncated, false);
      assert.equal(d.coverage.complete, true);
      assert.deepEqual(
        d.interest,
        pricingHistory(SAME_ASSET, CLOSES, TERM_BUCKETS[1]).interest,
      );
      assert.deepEqual(
        d.premium,
        pricingHistory(SAME_ASSET, CLOSES, TERM_BUCKETS[1]).premium,
      );
      // History, never advice.
      assert.doesNotMatch(JSON.stringify(d), /\byou should\b|\bsuggest/i);
      // The other asset and an empty bucket.
      const other = await get(
        `${url}/api/v1/analytics/pricing?unit=${OTHER}&termDays=6.5`,
      );
      assert.equal(other.body.data.agreements, 1);
      assert.equal(other.body.data.interest.groups[0].n, 1);
      assert.equal(other.body.data.interest.groups[0].median, null);
      const none = await get(
        `${url}/api/v1/analytics/pricing?unit=lovelace&termDays=200`,
      );
      assert.equal(none.status, 200);
      assert.equal(none.body.data.bucket.id, "long");
      assert.equal(none.body.data.agreements, 0);
      assert.ok(
        none.body.data.interest.groups.every(
          (g) => g.n === 0 && g.median === null,
        ),
      );
    });
  },
);
