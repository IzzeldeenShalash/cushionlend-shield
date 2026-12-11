/**
 * Schema-driven Plutus data reader for the browser. It decodes inline
 * datums with the X-Ray's own CBOR reader and the generated Aiken ABI, so the
 * market review can read what a builder put in an output without trusting
 * the builder's summary or loading the transaction SDK.
 */
import { abiRoots, abiSchemas } from "../domain/schema.generated.js";
import {
  bytesToHex,
  CborError,
  type CborItem,
  decodeCbor,
  hexToBytes,
} from "./cbor.js";

type SchemaName = keyof typeof abiSchemas;
type Variant = {
  kind: string;
  index: number;
  fields: Readonly<Record<string, SchemaName>>;
};
type Schema =
  | "integer"
  | "bytes"
  | { items: SchemaName }
  | { variants: readonly Variant[] };

/** Decoded ABI value: integers are bigint, bytes lowercase hex. */
export type PlainAbi =
  | bigint
  | string
  | readonly PlainAbi[]
  | { readonly kind: string; readonly [field: string]: PlainAbi };

const MAX_DATUM_HEX = 2 * 12_288;
const MAX_LIST = 18;

/** Constructor index of a Plutus data tag (CIP-0005 compact and general forms). */
function constr(item: CborItem): { index: number; fields: CborItem[] } {
  if (item.kind !== "tag") throw new CborError("Expected a constructor.");
  const tag = Number(item.tag);
  let index: number;
  let body = item.item;
  if (tag >= 121 && tag <= 127) index = tag - 121;
  else if (tag >= 1280 && tag <= 1400) index = tag - 1280 + 7;
  else if (tag === 102) {
    if (body.kind !== "array" || body.items.length !== 2)
      throw new CborError("Invalid general constructor.");
    const [alt, inner] = body.items as [CborItem, CborItem];
    if (alt.kind !== "uint" || alt.value > 1_000n)
      throw new CborError("Invalid constructor index.");
    index = Number(alt.value);
    body = inner;
  } else throw new CborError("Unknown constructor tag.");
  if (body.kind !== "array")
    throw new CborError("Constructor fields must be a list.");
  return { index, fields: body.items };
}

function integer(item: CborItem): bigint {
  if (item.kind === "uint") return item.value;
  if (item.kind === "nint") return item.value;
  if (
    item.kind === "tag" &&
    (item.tag === 2n || item.tag === 3n) &&
    item.item.kind === "bytes"
  ) {
    let value = 0n;
    for (const byte of item.item.value) value = (value << 8n) | BigInt(byte);
    return item.tag === 2n ? value : -1n - value;
  }
  throw new CborError("Expected an integer.");
}

function read(name: SchemaName, item: CborItem): PlainAbi {
  const schema = abiSchemas[name] as Schema;
  if (schema === "integer") return integer(item);
  if (schema === "bytes") {
    if (item.kind !== "bytes" || item.value.length > 32)
      throw new CborError("Expected at most 32 bytes.");
    return bytesToHex(item.value);
  }
  if ("items" in schema) {
    if (item.kind !== "array" || item.items.length > MAX_LIST)
      throw new CborError("Invalid ABI list.");
    return item.items.map((entry) => read(schema.items, entry));
  }
  const { index, fields } = constr(item);
  const variant = schema.variants.find((v) => v.index === index);
  const names = variant ? Object.entries(variant.fields) : [];
  if (!variant || names.length !== fields.length)
    throw new CborError(`Invalid ${name} constructor or field count.`);
  return {
    kind: variant.kind,
    ...Object.fromEntries(
      names.map(([field, type], i) => [
        field,
        read(type, fields[i] as CborItem),
      ]),
    ),
  };
}

/** Decode one ABI root (for example "datum") from inline datum CBOR. */
export function readAbi(
  root: keyof typeof abiRoots,
  cborHex: string,
): PlainAbi {
  if (!/^(?:[0-9a-f]{2})+$/.test(cborHex) || cborHex.length > MAX_DATUM_HEX)
    throw new CborError("Invalid or oversized datum.");
  return read(abiRoots[root], decodeCbor(hexToBytes(cborHex)));
}
