import {
  blake2b,
  CborReader,
  ConstrPlutusData,
  HexBlob,
  hexToBytes,
  PlutusData,
  PlutusList,
  utf8ToHex,
} from "@meshsdk/core-cst";
import { quantity } from "../math/amounts.js";
import { abiRoots, abiSchemas } from "./schema.generated.js";

type SchemaName = keyof typeof abiSchemas;
type Root = keyof typeof abiRoots;
type Fields = Readonly<Record<string, SchemaName>>;
type Variant = { kind: string; index: number; fields: Fields };
type Schema =
  | "integer"
  | "bytes"
  | { items: SchemaName }
  | { variants: readonly Variant[] };
type VariantValue<T> = T extends {
  kind: infer K;
  fields: infer F extends Fields;
}
  ? { readonly kind: K } & { readonly [P in keyof F]: AbiValue<F[P]> }
  : never;

export type AbiValue<Name extends SchemaName> =
  (typeof abiSchemas)[Name] extends infer S
    ? S extends "integer"
      ? bigint
      : S extends "bytes"
        ? string
        : S extends { items: infer Item extends SchemaName }
          ? readonly AbiValue<Item>[]
          : S extends { variants: readonly (infer V)[] }
            ? VariantValue<V>
            : never
    : never;

export type AbiRoot<Name extends Root> = AbiValue<(typeof abiRoots)[Name]>;
export type OutputRef = AbiValue<"cardano/transaction/OutputReference">;
export type OfferDatum = AbiValue<"shield/types/OfferDatum">;
export const PROTOCOL_VERSION = 1n;
export const MAX_ABI_BYTES = 12288;

function plainHex(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length % 2 === 0 &&
    !/[^a-f0-9]/.test(value)
  );
}

function plutusList(items: readonly PlutusData[]): PlutusList {
  const list = new PlutusList();
  for (const item of items) list.add(item);
  return list;
}

function encode(schemaName: SchemaName, value: unknown): PlutusData {
  const schema: Schema = abiSchemas[schemaName];
  if (schema === "integer") return PlutusData.newInteger(quantity(value));
  if (schema === "bytes") {
    if (!plainHex(value) || value.length > 64) {
      throw new TypeError("Expected at most 32 bytes of lowercase hex.");
    }
    return PlutusData.newBytes(hexToBytes(value));
  }
  if ("items" in schema) {
    if (!Array.isArray(value) || value.length > 18)
      throw new TypeError("Invalid ABI list.");
    return PlutusData.newList(
      plutusList(value.map((item) => encode(schema.items, item))),
    );
  }
  if (typeof value !== "object" || value === null || !("kind" in value)) {
    throw new TypeError(`Expected ${schemaName} constructor.`);
  }
  const variant = schema.variants.find(({ kind }) => kind === value.kind);
  if (
    !variant ||
    Object.keys(value).length !== Object.keys(variant.fields).length + 1
  ) {
    throw new TypeError(`Invalid ${schemaName} constructor or field count.`);
  }
  const record = value as Record<string, unknown>;
  const fields = Object.entries(variant.fields).map(([name, type]) => {
    if (!Object.hasOwn(record, name)) throw new TypeError(`Missing ${name}.`);
    return encode(type, record[name]);
  });
  return PlutusData.newConstrPlutusData(
    new ConstrPlutusData(BigInt(variant.index), plutusList(fields)),
  );
}

function itemAt(list: PlutusList, index: number): PlutusData {
  const item = list.get(index);
  if (!item) throw new TypeError("Missing Plutus data field.");
  return item;
}

function decode(
  schemaName: SchemaName,
  data: PlutusData,
  recovery = false,
): unknown {
  const schema: Schema = abiSchemas[schemaName];
  if (schema === "integer") {
    const value = data.asInteger();
    if (recovery && typeof value === "bigint") return value;
    return quantity(value);
  }
  if (schema === "bytes") {
    const bytes = data.asBoundedBytes();
    if (!bytes || (!recovery && bytes.length > 32))
      throw new TypeError("Invalid ABI byte string.");
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  }
  if ("items" in schema) {
    const list = data.asList();
    if (!list || list.getLength() > 18)
      throw new TypeError("Invalid ABI list.");
    return Array.from({ length: list.getLength() }, (_, index) =>
      decode(schema.items, itemAt(list, index), recovery),
    );
  }
  const constr = data.asConstrPlutusData();
  const variant = schema.variants.find(
    ({ index }) => BigInt(index) === constr?.getAlternative(),
  );
  const fields = constr?.getData();
  if (
    !variant ||
    !fields ||
    fields.getLength() !== Object.keys(variant.fields).length
  ) {
    throw new TypeError(`Invalid ${schemaName} constructor or field count.`);
  }
  return {
    kind: variant.kind,
    ...Object.fromEntries(
      Object.entries(variant.fields).map(([name, type], index) => [
        name,
        decode(type, itemAt(fields, index), recovery),
      ]),
    ),
  };
}

/** Read a structurally recognizable offer datum for refund only. */
export function decodeOfferForRecovery(cbor: string) {
  if (!plainHex(cbor) || !cbor || cbor.length > 2 * MAX_ABI_BYTES)
    throw new TypeError("Invalid or oversized offer datum.");
  const bytes = HexBlob(cbor);
  const reader = new CborReader(bytes);
  reader.readEncodedValue();
  if (reader.getBytesRemaining() !== 0)
    throw new TypeError("Extra bytes after offer datum.");
  const datum = decode(
    abiRoots.datum,
    PlutusData.fromCbor(bytes),
    true,
  ) as AbiRoot<"datum">;
  if (datum.kind !== "LendingOffer" && datum.kind !== "ProtectionOffer")
    throw new TypeError("Datum is outside the offer roles.");
  return datum;
}

export function decodeLenderForRecovery(cbor: string): OfferDatum {
  const datum = decodeOfferForRecovery(cbor);
  if (datum.kind !== "LendingOffer")
    throw new TypeError("Datum is outside the lender offer role.");
  return datum.value;
}

export function encodeAbi<Name extends Root>(
  name: Name,
  value: AbiRoot<Name>,
): string {
  const cbor = encode(abiRoots[name], value).toCbor();
  if (cbor.length > 2 * MAX_ABI_BYTES)
    throw new RangeError("ABI data exceeds byte limit.");
  return cbor;
}

export function decodeAbi<Name extends Root>(
  name: Name,
  cbor: string,
  encoding: "canonical" | "ledger" = "canonical",
): AbiRoot<Name> {
  if (!plainHex(cbor) || cbor.length === 0 || cbor.length > 2 * MAX_ABI_BYTES) {
    throw new TypeError("Invalid or oversized ABI CBOR.");
  }
  const schema = abiRoots[name];
  const reader = new CborReader(HexBlob(cbor));
  reader.readEncodedValue();
  if (reader.getBytesRemaining() !== 0)
    throw new TypeError("Extra bytes after ABI datum.");
  const value = decode(schema, PlutusData.fromCbor(HexBlob(cbor)));
  if (encoding === "canonical" && encode(schema, value).toCbor() !== cbor) {
    throw new TypeError("Noncanonical ABI CBOR.");
  }
  // The runtime recursion above consumes the same generated schema as AbiValue.
  return value as AbiRoot<Name>;
}

export function encodeOutputRef(ref: OutputRef): string {
  if (
    !plainHex(ref.transaction_id) ||
    ref.transaction_id.length !== 64 ||
    ref.output_index < 0n ||
    ref.output_index > 65535n
  ) {
    throw new RangeError("Invalid transaction output reference.");
  }
  return encode("cardano/transaction/OutputReference", ref).toCbor();
}

export function agreementId(ref: OutputRef): string {
  return blake2b.hash(HexBlob(encodeOutputRef(ref)), 32);
}

export function termsHash(offer: OfferDatum): string {
  const cbor = encodeAbi("terms", {
    kind: "TermsPreimage",
    domain: utf8ToHex("CushionLendShield/OfferTerms"),
    version: PROTOCOL_VERSION,
    offer,
  });
  return blake2b.hash(HexBlob(cbor), 32);
}
