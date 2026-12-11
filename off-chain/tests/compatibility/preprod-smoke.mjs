import assert from "node:assert/strict";
import { SLOT_CONFIG_NETWORK, slotToBeginUnixTime } from "@meshsdk/common";

const api = "https://preprod.koios.rest/api/v1";
const testAsset = {
  policy: "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9",
  name: "0014df10745553444d",
};

// These POST routes are read queries in the Koios API. This harness has no
// submit route, credentials or wallet.
async function read(path, query) {
  const result = await fetch(`${api}/${path}`, {
    method: query ? "POST" : "GET",
    headers: query ? { "content-type": "application/json" } : undefined,
    body: query ? JSON.stringify(query) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  if (!result.ok) {
    throw new Error(
      `Koios ${path.split("?")[0]} returned HTTP ${result.status}.`,
    );
  }
  const rows = await result.json();
  assert.ok(
    Array.isArray(rows) && rows.length > 0,
    `Missing rows for ${path}.`,
  );
  return { rows, contentRange: result.headers.get("content-range") };
}

const [genesisResult, tipResult, assetResult] = await Promise.all([
  read("genesis"),
  read("tip"),
  read("asset_info", { _asset_list: [[testAsset.policy, testAsset.name]] }),
]);
const [genesis] = genesisResult.rows;
const [tip] = tipResult.rows;
const [asset] = assetResult.rows;
assert.equal(String(genesis.networkmagic), "1");
assert.equal(genesis.networkid, "Testnet");
assert.equal(Number(genesis.slotlength), 1);
assert.ok(Number.isSafeInteger(tip.epoch_no) && tip.epoch_no >= 0);
assert.ok(Number.isSafeInteger(tip.abs_slot) && tip.abs_slot >= 0);
assert.match(tip.hash, /^[a-f0-9]{64}$/);
const clock = SLOT_CONFIG_NETWORK.preprod;
assert.equal(slotToBeginUnixTime(tip.abs_slot, clock), tip.block_time * 1000);

assert.equal(asset.policy_id, testAsset.policy);
assert.equal(asset.asset_name, testAsset.name);
assert.match(asset.total_supply, /^\d+$/);
assert.ok(BigInt(asset.total_supply) > 0n);
assert.match(asset.minting_tx_hash, /^[a-f0-9]{64}$/);

const [paramsResult, issuanceResult] = await Promise.all([
  read(`epoch_params?_epoch_no=${tip.epoch_no}`),
  read("tx_utxos", { _tx_hashes: [asset.minting_tx_hash] }),
]);
const [params] = paramsResult.rows;
const [issuance] = issuanceResult.rows;
assert.equal(params.epoch_no, tip.epoch_no);
const plutusV3 = params.cost_models?.PlutusV3;
assert.ok(Array.isArray(plutusV3) && plutusV3.length > 0);
assert.ok(plutusV3.every(Number.isSafeInteger));
assert.equal(issuance.tx_hash, asset.minting_tx_hash);
assert.ok(
  issuance.outputs.some((output) =>
    output.asset_list?.some(
      (entry) =>
        entry.policy_id === testAsset.policy &&
        entry.asset_name === testAsset.name &&
        /^\d+$/.test(entry.quantity) &&
        BigInt(entry.quantity) > 0n,
    ),
  ),
);

for (const field of [
  "coins_per_utxo_size",
  "max_tx_size",
  "max_tx_ex_mem",
  "max_tx_ex_steps",
  "collateral_percent",
  "max_collateral_inputs",
]) {
  assert.ok(
    Number.isSafeInteger(Number(params[field])) && Number(params[field]) > 0,
    field,
  );
}

console.log(
  JSON.stringify(
    {
      provider: api,
      networkMagic: genesis.networkmagic,
      genesisStartUnix: genesis.systemstart,
      clock,
      tip: {
        epoch: tip.epoch_no,
        slot: tip.abs_slot,
        block: tip.hash,
        timeUnix: tip.block_time,
      },
      page: tipResult.contentRange,
      protocol: {
        major: params.protocol_major,
        minor: params.protocol_minor,
        coinsPerUtxoByte: params.coins_per_utxo_size,
        maxTxSize: params.max_tx_size,
        maxTxMemory: params.max_tx_ex_mem,
        maxTxSteps: params.max_tx_ex_steps,
        collateralPercent: params.collateral_percent,
        maxCollateralInputs: params.max_collateral_inputs,
        plutusV3CostEntries: plutusV3.length,
      },
      nativeAsset: {
        ...testAsset,
        supply: asset.total_supply,
        issuance: issuance.tx_hash,
        fingerprint: asset.fingerprint,
      },
    },
    null,
    2,
  ),
);
