// Builds the indexer replay fixture from confirmed Preprod transactions:
// node tests/indexer/build-fixture.mjs <gateway> <hashes.txt>
import { readFileSync, writeFileSync } from "node:fs";

const [gateway, list] = process.argv.slice(2);
const hashes = readFileSync(list, "utf8").trim().split(/\r?\n/);
const post = async (path, body) =>
  (
    await fetch(new URL(path, gateway), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  ).json();
const blocks = new Map();
for (const hash of hashes) {
  const [info] = await post("tx_info", { _tx_hashes: [hash] });
  const [raw] = await post("tx_cbor", { _tx_hashes: [hash] });
  if (!info || !raw) continue;
  const block = blocks.get(info.block_hash) ?? {
    hash: info.block_hash,
    height: info.block_height,
    slot: info.absolute_slot,
    txs: [],
  };
  block.txs.push({ txHash: hash, cbor: raw.cbor });
  blocks.set(info.block_hash, block);
}
const ordered = [...blocks.values()].sort((a, b) => a.height - b.height);
writeFileSync(
  new URL("./fixtures/preprod-chain.json", import.meta.url),
  `${JSON.stringify({ network: "preprod", source: "Confirmed Preprod transactions from the deployment lifecycle runs, read from the self-hosted relay", blocks: ordered }, null, 1)}\n`,
);
console.log(
  `${ordered.length} blocks, ${ordered.reduce((n, b) => n + b.txs.length, 0)} transactions`,
);
