// Analytics, credit passport and explorer reads. Every aggregate
// the API serves is recomputed here independently from the confirmed
// Preprod fixture (raw transaction CBOR, decoded with the shared ABI), then
// compared. Rollback, incomplete coverage and a missing index are labelled
// rather than hidden or filled in.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";
import { decodeAbi } from "@cushionlend/shared";
import { decodeTransaction } from "@cushionlend/shared/xray";
import { bech32 } from "@scure/base";
import { MongoClient } from "mongodb";
import { createApp } from "../../server/dist/app.js";
import { readServerConfig } from "../../server/dist/config.js";
import { Indexer } from "../../server/dist/indexer/indexer.js";
import { loadDeployment } from "../../server/dist/indexer/lanes.js";
import { ensureSchema } from "../../server/dist/models/schema.js";
import { ReadService } from "../../server/dist/services/read.js";
import { ScriptedChain } from "../indexer/scripted-chain.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fixture = JSON.parse(
  readFileSync(
    new URL("../indexer/fixtures/preprod-chain.json", import.meta.url),
    "utf8",
  ),
);
const deployment = loadDeployment(root, "deployments/preprod.json");
const scope = { network: "preprod", deploymentId: deployment.deploymentId };
const config = readServerConfig({
  APP_NETWORK: "preprod",
  PROVIDER: "koios",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  CLIENT_ORIGIN: "http://localhost:5173",
});
const uri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";

const addressFor = (keyHash) =>
  bech32.encode(
    "addr_test",
    bech32.toWords(Uint8Array.from([0x60, ...Buffer.from(keyHash, "hex")])),
    200,
  );

// ── Independent recomputation from the raw fixture ──────────────────────────
const custody = new Map(
  deployment.lanes.map((l) => [l.custodyAddress, l.identity.scriptHash]),
);
const unitOf = (a) =>
  a?.policy_id ? `${a.policy_id}${a.asset_name ?? ""}` : "lovelace";

function recompute(blocks) {
  const live = new Map(); // output ref -> agreement id
  const loans = new Map(); // id -> { value, status, createdTx, createdSlot, close }
  let partial = 0;
  let assigned = 0;
  for (const block of blocks)
    for (const tx of block.txs) {
      const x = decodeTransaction(tx.cbor);
      if (!x.isValid) continue;
      const tags = new Map();
      const created = new Map();
      x.outputs.forEach((out, index) => {
        if (out.datum?.kind !== "inline") return;
        try {
          const tag = decodeAbi("tag", out.datum.cbor, "ledger");
          if (tag.kind === "SettlementTag") {
            const set = tags.get(tag.entity_id) ?? new Set();
            set.add(tag.action.kind);
            tags.set(tag.entity_id, set);
          }
        } catch {}
        const policy = custody.get(out.address);
        if (!policy) return;
        let datum;
        try {
          datum = decodeAbi("datum", out.datum.cbor, "ledger");
        } catch {
          return;
        }
        if (datum.kind !== "Agreement") return;
        // Only an output carrying its own authentication token is an agreement.
        const auth = out.assets.find((a) => a.unit === policy + datum.value.id);
        if (auth?.quantity !== "1") return;
        created.set(datum.value.id, {
          ref: `${tx.txHash}#${index}`,
          value: datum.value,
        });
      });
      const one = (id, allowed) => {
        const hits = [...(tags.get(id) ?? [])].filter((a) =>
          allowed.includes(a),
        );
        return hits.length === 1 ? hits[0] : "unknown";
      };
      for (const input of x.inputs) {
        const key = `${input.txHash}#${input.outputIndex}`;
        const id = live.get(key);
        if (!id) continue;
        live.delete(key);
        if (created.has(id)) {
          const action = one(id, [
            "PartialTag",
            "AssignLenderTag",
            "AssignProtectorTag",
          ]);
          if (action === "PartialTag") partial++;
          else if (action !== "unknown") assigned++;
        } else {
          const loan = loans.get(id);
          loan.status = "closed";
          loan.close = {
            outcome:
              {
                RepayTag: "repaid",
                DefaultTag: "defaulted",
                RefinanceTag: "refinanced",
              }[one(id, ["RepayTag", "DefaultTag", "RefinanceTag"])] ??
              "closed-unclassified",
            txHash: tx.txHash,
          };
        }
      }
      for (const [id, c] of created) {
        live.set(c.ref, id);
        const prior = loans.get(id);
        loans.set(id, {
          value: c.value,
          status: "active",
          createdTx: prior?.createdTx ?? tx.txHash,
          close: null,
        });
      }
    }
  const assets = new Map();
  let collateral = 0n;
  const outcomes = { repaid: 0, defaulted: 0, refinanced: 0, unclassified: 0 };
  for (const loan of loans.values()) {
    const v = loan.value;
    const unit = unitOf(v.principal_asset);
    const a = assets.get(unit) ?? {
      unit,
      originated: 0,
      active: 0,
      originatedPrincipal: 0n,
      outstandingDebt: 0n,
      activeReserves: 0n,
    };
    a.originated++;
    a.originatedPrincipal += v.original_principal;
    if (loan.status === "active") {
      a.active++;
      a.outstandingDebt += v.remaining_debt;
      collateral += v.remaining_collateral_ada;
      for (const p of v.protectors) a.activeReserves += p.remaining_reserve;
    } else if (loan.close.outcome === "closed-unclassified")
      outcomes.unclassified++;
    else outcomes[loan.close.outcome]++;
    assets.set(unit, a);
  }
  return {
    loans,
    agreements: {
      originated: loans.size,
      active: [...loans.values()].filter((l) => l.status === "active").length,
      closed: [...loans.values()].filter((l) => l.status === "closed").length,
      ...outcomes,
      partialRepayments: partial,
      assignments: assigned,
    },
    assets: [...assets.values()]
      .sort((x, y) => (x.unit < y.unit ? -1 : 1))
      .map((a) => ({
        ...a,
        originatedPrincipal: a.originatedPrincipal.toString(),
        outstandingDebt: a.outstandingDebt.toString(),
        activeReserves: a.activeReserves.toString(),
        reserveCoverageBps:
          a.outstandingDebt > 0n
            ? ((a.activeReserves * 10_000n) / a.outstandingDebt).toString()
            : null,
      })),
    activeCollateralLovelace: collateral.toString(),
  };
}

// ── Harness ─────────────────────────────────────────────────────────────────
let client = new MongoClient(uri, { serverSelectionTimeoutMS: 3_000 });
try {
  await client.connect();
  await client.db("admin").command({ replSetGetStatus: 1 });
} catch (error) {
  if (process.env.REQUIRE_MONGODB === "1") throw error;
  await client.close().catch(() => undefined);
  client = null;
}
const test = (name, fn) =>
  nodeTest(name, { skip: !client && "MongoDB replica set unavailable" }, fn);
const databases = [];

async function indexed(tag, chain) {
  const name = `shield_t32_${tag}_${process.pid}`;
  databases.push(name);
  const db = client.db(name);
  await db.dropDatabase();
  await ensureSchema(db);
  const ix = new Indexer(client, db, chain, {
    ...scope,
    lanes: deployment.lanes,
    source: "scripted",
    coverageStart: chain.start,
    batch: 40,
  });
  for (let i = 0; i < 500 && !(await ix.step()).atTip; i++);
  return { db, ix };
}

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

let full;
let expected;
before(async () => {
  if (!client) return;
  full = await indexed("full", new ScriptedChain(fixture.blocks));
  expected = recompute(fixture.blocks);
});
after(async () => {
  if (!client) return;
  for (const name of databases) await client.db(name).dropDatabase();
  await client.close();
});

test("the fixture exercises every outcome the aggregates count", () => {
  const a = expected.agreements;
  assert.ok(a.originated >= 3, JSON.stringify(a));
  assert.ok(a.repaid >= 1 && a.defaulted >= 1, JSON.stringify(a));
  assert.equal(a.unclassified, 0);
});

test("aggregates equal the independent recomputation from confirmed fixtures", async () => {
  await withApp(new ReadService(full.db, scope), async (url) => {
    const r = await get(`${url}/api/v1/analytics`);
    assert.equal(r.status, 200);
    assert.equal(r.body.meta.network, "preprod");
    const data = r.body.data;
    // SHIELD_RECONCILIATION=<file> writes both sides for the evidence.
    if (process.env.SHIELD_RECONCILIATION)
      writeFileSync(
        process.env.SHIELD_RECONCILIATION,
        `${JSON.stringify(
          {
            source: fixture.source,
            blocks: fixture.blocks.length,
            transactions: fixture.blocks.reduce((n, b) => n + b.txs.length, 0),
            recomputed: {
              agreements: expected.agreements,
              assets: expected.assets,
              activeCollateralLovelace: expected.activeCollateralLovelace,
            },
            api: {
              agreements: data.agreements,
              assets: data.assets,
              activeCollateralLovelace: data.activeCollateralLovelace,
              coverage: data.coverage,
            },
          },
          null,
          2,
        )}\n`,
      );
    assert.deepEqual(data.agreements, expected.agreements);
    assert.deepEqual(data.assets, expected.assets);
    assert.equal(
      data.activeCollateralLovelace,
      expected.activeCollateralLovelace,
    );
    assert.equal(data.truncated, false);
    assert.equal(data.coverage.complete, true);
    assert.equal(data.coverage.rollbacks, 0);
    assert.match(
      data.coverage.label,
      /^Complete for this deployment over blocks/,
    );
    // Recent confirmations are real indexed transitions, newest first.
    const hashes = new Set(
      fixture.blocks.flatMap((b) => b.txs.map((t) => t.txHash)),
    );
    assert.ok(data.recent.length > 0);
    assert.ok(data.recent.every((t) => hashes.has(t.txHash)));
    // The 30-day windows count real indexed transactions, each once.
    const indexed = new Set(
      (
        await full.db
          .collection("transitions")
          .find(scope, { projection: { txHash: 1 } })
          .toArray()
      ).map((t) => t.txHash),
    );
    const { days, current, previous } = data.transactions;
    assert.equal(days, 30);
    for (const w of [current, previous]) {
      assert.equal(w.verified + w.flagged, w.total);
      assert.ok(w.highRisk <= w.total);
    }
    assert.ok(current.total > 0);
    // The daily series covers a year and counts the same transactions.
    const { daily, hourly } = data.transactions;
    assert.equal(daily.length, 365);
    const lastThirty = daily.slice(-30).reduce((n, d) => n + d.total, 0);
    assert.ok(
      lastThirty >= current.total - 1 && lastThirty <= current.total + 1,
    );
    // The hourly series is the last day by hour: it adds up to that day.
    assert.equal(hourly.length, 24);
    const lastDay = hourly.reduce((n, h) => n + h.total, 0);
    assert.equal(lastDay, daily.at(-1).total);
    for (const h of hourly) assert.ok(h.flagged <= h.total);
    assert.ok(current.total + previous.total <= indexed.size);
    const heights = data.recent.map((t) => t.blockHeight);
    assert.deepEqual(
      heights,
      [...heights].sort((x, y) => y - x),
    );
  });
});

test("a credit passport counts one credential's agreements by role and outcome", async () => {
  // Every borrower and lender in the fixture, checked against the recomputation.
  const keys = new Set();
  for (const l of expected.loans.values()) {
    keys.add(l.value.borrower.payment_key_hash);
    keys.add(l.value.lender.payment_key_hash);
  }
  await withApp(new ReadService(full.db, scope), async (url) => {
    for (const key of keys) {
      const r = await get(`${url}/api/v1/credit/${addressFor(key)}`);
      assert.equal(r.status, 200);
      const d = r.body.data;
      for (const role of ["borrower", "lender"]) {
        const mine = [...expected.loans.entries()].filter(
          ([, l]) => l.value[role].payment_key_hash === key,
        );
        const count = (o) =>
          mine.filter(([, l]) =>
            o === "active" ? l.status === "active" : l.close?.outcome === o,
          ).length;
        assert.equal(d[role].agreements, mine.length, `${role} ${key}`);
        assert.equal(d[role].active, count("active"));
        assert.equal(d[role].repaid, count("repaid"));
        assert.equal(d[role].defaulted, count("defaulted"));
        assert.equal(d[role].refinanced, count("refinanced"));
        for (const loan of d[role].loans) {
          const truth = expected.loans.get(loan.loanId);
          assert.equal(loan.createdTx, truth.createdTx);
          assert.equal(loan.closedTx, truth.close?.txHash ?? null);
          assert.equal(
            loan.principal,
            truth.value.original_principal.toString(),
          );
        }
      }
      // The summary counts the same record, over every agreement.
      const s = d.summary;
      assert.equal(s.borrowed, d.borrower.agreements);
      assert.equal(s.repaid, d.borrower.repaid);
      assert.equal(s.defaulted, d.borrower.defaulted);
      assert.equal(s.refinanced, d.borrower.refinanced);
      assert.equal(s.open, d.borrower.active);
      assert.equal(s.unclassified, d.borrower.unclassified);
      assert.equal(s.lent, d.lender.agreements);
      assert.equal(s.protected, d.protector.agreements);
      assert.equal(
        s.partialRepayments,
        d.borrower.loans.reduce((n, l) => n + l.partialRepayments, 0),
      );
      assert.equal(
        s.principal.reduce((n, p) => n + p.loans, 0),
        d.borrower.agreements,
      );
      const principals = d.borrower.loans.map((l) => BigInt(l.principal));
      const largest = (xs) =>
        [...xs].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)).at(-1);
      if (principals.length)
        assert.equal(
          largest(s.principal.map((p) => BigInt(p.largest))),
          largest(principals),
        );
      const ids = ["borrower", "lender", "protector"].flatMap((r) =>
        d[r].loans.map((l) => l.loanId),
      );
      const heights = (
        await full.db
          .collection("transitions")
          .find({ ...scope, loanId: { $in: ids } })
          .toArray()
      ).map((t) => t.blockHeight);
      assert.equal(s.firstBlock, Math.min(...heights));
      assert.equal(s.lastBlock, Math.max(...heights));
      assert.ok(d.limitations.some((l) => /not an identity/.test(l)));
      assert.ok(d.limitations.some((l) => /not a credit score/.test(l)));
    }
    // A key with no history gets zeros, not a guess.
    const empty = await get(
      `${url}/api/v1/credit/${addressFor("ee".repeat(28))}`,
    );
    assert.equal(empty.body.data.borrower.agreements, 0);
    assert.equal(empty.body.data.borrower.firstSlot, null);
    assert.equal(empty.body.data.summary.borrowed, 0);
    assert.equal(empty.body.data.summary.firstBlock, null);
    assert.deepEqual(empty.body.data.summary.principal, []);
    // Script addresses and other networks are refused.
    assert.equal(
      (await get(`${url}/api/v1/credit/${deployment.lanes[0].custodyAddress}`))
        .status,
      400,
    );
  });
});

test("the explorer lists the indexed events of one transaction", async () => {
  const [first] = expected.loans.values();
  await withApp(new ReadService(full.db, scope), async (url) => {
    const r = await get(`${url}/api/v1/explorer/tx/${first.createdTx}`);
    assert.equal(r.status, 200);
    assert.ok(
      r.body.data.events.some(
        (e) => e.action === "agreement-created" && e.kind === "Agreement",
      ),
    );
    const none = await get(`${url}/api/v1/explorer/tx/${"0".repeat(64)}`);
    assert.deepEqual(none.body.data.events, []);
    assert.equal((await get(`${url}/api/v1/explorer/tx/xyz`)).status, 400);
  });
});

test("after a rollback the aggregates match the fork and say a rollback happened", async () => {
  // Fork away the last eight fixture blocks (closes included).
  const cut = fixture.blocks.length - 8;
  const chain = new ScriptedChain(fixture.blocks);
  const forkAt = chain.chain.find(
    (b) => b.hash === fixture.blocks[cut - 1].hash,
  ).height;
  const { db, ix } = await indexed("rollback", chain);
  chain.fork(forkAt + 1);
  for (let i = 0; i < 50 && !(await ix.step()).atTip; i++);
  const truth = recompute(fixture.blocks.slice(0, cut));
  await withApp(new ReadService(db, scope), async (url) => {
    const data = (await get(`${url}/api/v1/analytics`)).body.data;
    assert.deepEqual(data.agreements, truth.agreements);
    assert.deepEqual(data.assets, truth.assets);
    assert.ok(data.coverage.rollbacks >= 1);
    assert.ok(data.coverage.lastRollback.rejoinHeight <= forkAt + 1);
    assert.notDeepEqual(data.agreements, expected.agreements);
  });
});

test("incomplete coverage is labelled and a missing index serves no figures", async () => {
  const { db } = await indexed("stale", new ScriptedChain(fixture.blocks));
  await db.collection("indexerCheckpoints").updateOne(scope, {
    $set: { stale: true, staleReason: "The chain source is unreachable." },
  });
  await withApp(new ReadService(db, scope), async (url) => {
    const r = await get(`${url}/api/v1/analytics`);
    assert.equal(r.body.meta.stale, true);
    assert.equal(r.body.data.coverage.complete, false);
    assert.match(
      r.body.data.coverage.label,
      /^Incomplete: The chain source is unreachable\. Figures cover blocks/,
    );
  });
  await withApp(null, async (url) => {
    for (const path of [
      "/api/v1/analytics",
      `/api/v1/credit/${addressFor("ab".repeat(28))}`,
      `/api/v1/explorer/tx/${"ab".repeat(32)}`,
    ]) {
      const r = await get(url + path);
      assert.equal(r.status, 503);
      assert.equal(r.body.error.code, "STALE_INDEX");
      assert.equal(r.body.data, undefined);
    }
  });
});
