import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../dist/middleware/envelope.js";
import { cachedProvider } from "../dist/provider/cache.js";

const FEES = {
  minFeeA: "44",
  minFeeB: "155381",
  maxTxSize: 16384,
  coinsPerUtxoByte: "4310",
};
const TX = {
  txHash: "a".repeat(64),
  blockHash: "b".repeat(64),
  blockHeight: 9,
  slot: 90,
};
const limited = () =>
  new ApiError(429, "PROVIDER_RATE_LIMIT", "rate limited", true);

function fake() {
  const calls = { tip: 0, fees: 0, tx: 0, utxos: 0, spent: 0, evaluate: 0 };
  const state = { fail: null, tx: null };
  const provider = {
    async tip() {
      calls.tip++;
      if (state.fail) throw state.fail();
      return { height: calls.tip, slot: 1, hash: "c".repeat(64) };
    },
    async addressUtxos() {
      calls.utxos++;
      return [];
    },
    async transaction() {
      calls.tx++;
      if (state.fail) throw state.fail();
      return state.tx;
    },
    async feeParameters() {
      calls.fees++;
      if (state.fail) throw state.fail();
      return FEES;
    },
    async outputExists() {
      calls.spent++;
      return true;
    },
    async evaluate() {
      calls.evaluate++;
      return [];
    },
  };
  return { provider, calls, state };
}

test("fee parameters are read once per ten minutes", async () => {
  let t = 0;
  const { provider, calls } = fake();
  const cached = cachedProvider(provider, {}, () => t);
  assert.deepEqual(await cached.feeParameters(), FEES);
  t += 9 * 60_000;
  await cached.feeParameters();
  assert.equal(calls.fees, 1);
  t += 2 * 60_000;
  await cached.feeParameters();
  assert.equal(calls.fees, 2);
});

test("reads in flight are shared, and the tip refreshes after 5 seconds", async () => {
  let t = 0;
  const { provider, calls } = fake();
  const cached = cachedProvider(provider, {}, () => t);
  const [a, b, c] = await Promise.all([
    cached.tip(),
    cached.tip(),
    cached.tip(),
  ]);
  assert.equal(calls.tip, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(b, c);
  t += 5_001;
  assert.equal((await cached.tip()).height, 2);
});

test("a rate-limited read serves the last good answer for a while, then fails", async () => {
  let t = 0;
  const { provider, state } = fake();
  const cached = cachedProvider(provider, {}, () => t);
  const first = await cached.tip();
  state.fail = limited;
  t += 60_000;
  assert.deepEqual(await cached.tip(), first);
  t += 10 * 60_000;
  await assert.rejects(cached.tip(), { code: "PROVIDER_RATE_LIMIT" });
});

test("without an earlier answer a rate-limited read still fails", async () => {
  const { provider, state } = fake();
  state.fail = limited;
  await assert.rejects(cachedProvider(provider).feeParameters(), {
    code: "PROVIDER_RATE_LIMIT",
  });
});

test("a confirmed transaction is kept; one not yet on chain is asked again", async () => {
  let t = 0;
  const { provider, calls, state } = fake();
  const cached = cachedProvider(provider, {}, () => t);
  assert.equal(await cached.transaction(TX.txHash), null);
  t += 5_001;
  state.tx = TX;
  assert.deepEqual(await cached.transaction(TX.txHash), TX);
  t += 24 * 3_600_000;
  state.fail = limited;
  assert.deepEqual(await cached.transaction(TX.txHash), TX);
  assert.equal(calls.tx, 2);
});

test("spend checks and script evaluation are never cached", async () => {
  const { provider, calls } = fake();
  const cached = cachedProvider(provider);
  await cached.outputExists(`${"a".repeat(64)}#0`);
  await cached.outputExists(`${"a".repeat(64)}#0`);
  await cached.evaluate("84a0");
  await cached.evaluate("84a0");
  assert.equal(calls.spent, 2);
  assert.equal(calls.evaluate, 2);
});
