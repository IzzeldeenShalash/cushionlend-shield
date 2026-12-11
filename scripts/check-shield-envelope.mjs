import { readFileSync } from "node:fs";
import {
  Address,
  AssetId,
  Datum,
  HexBlob,
  PlutusData,
  TransactionOutput,
  Value,
} from "@meshsdk/core-cst";
import {
  encodeAbi,
  MAX_DATUM_BYTES,
  vaultAddress,
} from "../packages/shared/dist/index.js";
import {
  agreement,
  asset,
  bytes,
  config,
  offer,
  protection,
} from "../tests/fixtures/abi/samples.mjs";

const parameters = JSON.parse(
  readFileSync(
    new URL("../tests/fixtures/preprod-parameters.json", import.meta.url),
    "utf8",
  ),
);
const policy = bytes(193);
const address = Address.fromBech32(
  vaultAddress({ scriptHash: policy, config }),
);
const principal = AssetId(asset.policy_id + asset.asset_name);
const auth = AssetId(policy + agreement.id);

const shapes = [
  [
    "lenderOffer",
    { kind: "LendingOffer", value: offer },
    offer.deposit_lovelace,
    new Map([[principal, offer.principal]]),
  ],
  [
    "protectionOffer",
    { kind: "ProtectionOffer", value: protection },
    protection.deposit_lovelace,
    new Map([[principal, protection.reserve]]),
  ],
  [
    "fullAgreement",
    { kind: "Agreement", value: agreement },
    agreement.deposits.reduce(
      (sum, deposit) => sum + deposit.lovelace,
      agreement.remaining_collateral_ada,
    ),
    new Map([
      [principal, protection.reserve * 3n],
      [auth, 1n],
    ]),
  ],
];

for (const [shape, datum, lovelace, tokens] of shapes) {
  const encoded = encodeAbi("datum", datum);
  const value = new Value(lovelace, tokens);
  const output = new TransactionOutput(address, value);
  output.setDatum(Datum.newInlineData(PlutusData.fromCbor(HexBlob(encoded))));
  const datumBytes = encoded.length / 2;
  const valueBytes = value.toCbor().length / 2;
  const outputBytes = output.toCbor().length / 2;
  const minLovelace =
    (BigInt(outputBytes) + 160n) * BigInt(parameters.coins_per_utxo_size);
  if (
    datumBytes > MAX_DATUM_BYTES ||
    valueBytes > parameters.max_val_size ||
    outputBytes >= parameters.max_tx_size ||
    lovelace < minLovelace
  ) {
    throw new Error(`Preprod size/minimum ADA envelope failed for ${shape}.`);
  }
  console.log(
    `${shape}: datum ${datumBytes} B, value ${valueBytes} B, serialized output ${outputBytes} B, minimum ${minLovelace} lovelace.`,
  );
}
