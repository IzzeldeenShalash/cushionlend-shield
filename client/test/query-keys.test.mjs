import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient } from "@tanstack/query-core";
import { chainKeys, networkKey } from "../dist/query-keys.js";

const A = { network: "preprod", deploymentId: "a".repeat(64) };
const B = { network: "preprod", deploymentId: "b".repeat(64) };
const D = { network: "devnet", deploymentId: "a".repeat(64) };

test("every chain key carries the network and deployment identity", () => {
  for (const key of [
    chainKeys.offers(A, { lane: "native" }),
    chainKeys.offer(A, `${"c".repeat(64)}#0`),
    chainKeys.protection(A, `${"c".repeat(64)}#0`),
    chainKeys.loans(A),
    chainKeys.loan(A, "d".repeat(64)),
    chainKeys.positions(A, "addr_test1x"),
    chainKeys.utxos(A, "addr_test1x"),
    chainKeys.tx(A, "e".repeat(64)),
  ])
    assert.deepEqual(key.slice(0, 3), ["chain", "preprod", "a".repeat(64)]);
  assert.notDeepEqual(chainKeys.offers(A), chainKeys.offers(B));
  assert.notDeepEqual(chainKeys.offers(A), chainKeys.offers(D));
  assert.deepEqual(networkKey("devnet"), ["network", "devnet"]);
});

test("filters are order-independent and absent values do not split the cache", () => {
  assert.deepEqual(
    chainKeys.offers(A, { lane: "native", maxInterest: "5", asset: undefined }),
    chainKeys.offers(A, { maxInterest: 5, lane: "native", asset: "" }),
  );
});

test("an invalid scope cannot form a key", () => {
  assert.throws(
    () => chainKeys.all({ network: "mainnet", deploymentId: "a".repeat(64) }),
    /network/,
  );
  assert.throws(
    () => chainKeys.all({ network: "preprod", deploymentId: "xyz" }),
    /deployment/,
  );
});

test("invalidating one scope leaves other networks and deployments untouched", async () => {
  const client = new QueryClient();
  for (const scope of [A, B, D])
    client.setQueryData(chainKeys.offers(scope), [scope.deploymentId]);
  await client.invalidateQueries({ queryKey: chainKeys.all(A) });
  assert.equal(client.getQueryState(chainKeys.offers(A)).isInvalidated, true);
  assert.equal(client.getQueryState(chainKeys.offers(B)).isInvalidated, false);
  assert.equal(client.getQueryState(chainKeys.offers(D)).isInvalidated, false);
  client.clear();
});
