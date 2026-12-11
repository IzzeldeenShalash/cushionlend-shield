import { quantity } from "@cushionlend/shared";
import {
  Address,
  AssetId,
  bytesToHex,
  CborReader,
  Datum,
  Hash32ByteBase16,
  HexBlob,
  PlutusData,
  Script,
  TransactionOutput,
  Value,
} from "@meshsdk/core-cst";

export type Units = readonly {
  readonly unit: string;
  readonly quantity: bigint;
}[];
export type OutputDatum =
  | { readonly kind: "inline"; readonly cbor: string }
  | { readonly kind: "hash"; readonly hash: string };
export type OutputSpec = {
  readonly address: string;
  readonly value: Units;
  readonly datum?: OutputDatum;
  readonly referenceScript?: string;
  /** Additional wallet ADA authorized for this output. */
  readonly maxTopUp?: bigint;
};

export function hex(value: string, size?: number): string {
  if (
    !value ||
    value.length % 2 ||
    /[^a-f0-9]/.test(value) ||
    (size !== undefined && value.length !== size * 2)
  )
    throw new TypeError("Invalid canonical hex.");
  return value;
}

export function cborItem(value: string): string {
  const reader = new CborReader(HexBlob(hex(value)));
  const item = bytesToHex(reader.readEncodedValue());
  if (reader.getBytesRemaining() !== 0)
    throw new TypeError("Trailing CBOR data.");
  return item;
}

export function paymentAddress(value: string): Address {
  const addr = Address.fromBech32(value);
  if (
    !addr ||
    !value.startsWith("addr_test1") ||
    addr.getNetworkId() !== 0 ||
    addr.toBech32() !== value ||
    (!addr.asBase() && !addr.asEnterprise())
  )
    throw new TypeError("Unsupported test payment address.");
  return addr;
}

export function balances(entries: Units, mint = false): Map<string, bigint> {
  const result = new Map<string, bigint>();
  for (const { unit, quantity: amount } of entries) {
    if (unit !== "lovelace") {
      hex(unit);
      if (unit.length < 56 || unit.length > 120)
        throw new TypeError("Invalid asset unit.");
    }
    if (result.has(unit) || (mint && unit === "lovelace"))
      throw new TypeError("Duplicate or invalid asset.");
    quantity(mint && amount < 0n ? -amount : amount);
    if (
      mint
        ? amount === 0n || amount < -(1n << 63n) || amount >= 1n << 63n
        : amount === 0n
    ) {
      throw new RangeError("Asset quantity outside ledger range.");
    }
    result.set(unit, amount);
  }
  return result;
}

export function addValue(
  result: Map<string, bigint>,
  entries: ReadonlyMap<string, bigint>,
  sign = 1n,
): void {
  for (const [unit, amount] of entries) {
    const next = (result.get(unit) ?? 0n) + amount * sign;
    if (next === 0n) result.delete(unit);
    else result.set(unit, next);
  }
}

export function units(value: ReadonlyMap<string, bigint>): Units {
  return [...value]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([unit, quantity]) => ({ unit, quantity }));
}

export function sdkOutput(spec: OutputSpec): TransactionOutput {
  const amounts = balances(spec.value);
  const tokens = new Map(
    [...amounts]
      .filter(([unit]) => unit !== "lovelace")
      .map(([unit, amount]) => [AssetId(unit), amount]),
  );
  const output = new TransactionOutput(
    paymentAddress(spec.address),
    new Value(amounts.get("lovelace") ?? 0n, tokens.size ? tokens : undefined),
  );
  if (spec.datum) {
    output.setDatum(
      spec.datum.kind === "inline"
        ? Datum.newInlineData(
            PlutusData.fromCbor(HexBlob(cborItem(spec.datum.cbor))),
          )
        : Datum.newDataHash(Hash32ByteBase16(hex(spec.datum.hash, 32))),
    );
  }
  if (spec.referenceScript)
    output.setScriptRef(
      Script.fromCbor(HexBlob(cborItem(spec.referenceScript))),
    );
  return output;
}

export function minimumAda(
  output: TransactionOutput,
  coinsPerByte: bigint,
): bigint {
  return (160n + BigInt(output.toCbor().length / 2)) * coinsPerByte;
}

export function outputsWithMinAda(
  spec: OutputSpec,
  coinsPerByte: bigint,
  maxValSize: number,
): OutputSpec {
  const amounts = balances(spec.value);
  const starting = amounts.get("lovelace") ?? 0n;
  const ceiling = quantity(spec.maxTopUp ?? 0n);
  let coin = starting;
  for (;;) {
    if (coin > 0n) amounts.set("lovelace", coin);
    const completed = { ...spec, value: units(amounts) };
    const output = sdkOutput(completed);
    if (output.amount().toCbor().length / 2 > maxValSize)
      throw new RangeError("Output value exceeds the ledger limit.");
    const minimum = minimumAda(output, coinsPerByte);
    if (coin >= minimum) return completed;
    if (minimum - starting > ceiling)
      throw new RangeError(
        "Output minimum ADA exceeds authorized wallet funding.",
      );
    coin = minimum;
  }
}
