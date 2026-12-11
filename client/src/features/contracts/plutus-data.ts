/**
 * Plutus data for the Shield ABI, encoded the way the shared codec
 * (packages/shared/src/domain/codec.ts) and the ledger read it: constructors
 * as tags 121–127 / 1280+ / 102, non-empty lists indefinite. The same limits
 * apply: integers from 0 to 2^64 − 1, at most 32 bytes of lowercase hex per
 * byte string and 18 items per list. Values use the codec's JSON
 * shape: `{ kind, ...fields }`, integers as numbers or decimal strings.
 */

export type Schema =
  | "integer"
  | "bytes"
  | { items: string }
  | {
      variants: {
        kind: string;
        index: number;
        fields: [string, string][];
      }[];
    };
export type Schemas = Record<string, Schema>;
export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

export class EncodeError extends Error {}

const MAX_LIST = 18;

function head(major: number, n: bigint): number[] {
  const m = major << 5;
  if (n < 24n) return [m | Number(n)];
  const bytes = n < 0x100n ? 1 : n < 0x10000n ? 2 : n < 0x100000000n ? 4 : 8;
  const out = [m | { 1: 24, 2: 25, 4: 26, 8: 27 }[bytes]];
  for (let i = bytes - 1; i >= 0; i--)
    out.push(Number((n >> BigInt(8 * i)) & 0xffn));
  return out;
}

const U64 = 0xffffffffffffffffn;

function bytes(b: number[]): number[] {
  if (b.length <= 64) return [...head(2, BigInt(b.length)), ...b];
  const out = [0x5f];
  for (let i = 0; i < b.length; i += 64) out.push(...bytes(b.slice(i, i + 64)));
  return [...out, 0xff];
}

function list(items: number[][]): number[] {
  if (!items.length) return [0x80];
  return [0x9f, ...items.flat(), 0xff];
}

function constr(index: number, fields: number[][]): number[] {
  const body = list(fields);
  if (index < 7) return [...head(6, BigInt(121 + index)), ...body];
  if (index < 128) return [...head(6, BigInt(1280 + index - 7)), ...body];
  return [...head(6, 102n), 0x82, ...head(0, BigInt(index)), ...body];
}

function toInt(value: Json, path: string): bigint {
  const n =
    typeof value === "number" && Number.isSafeInteger(value)
      ? BigInt(value)
      : typeof value === "string" && /^\d{1,20}$/.test(value)
        ? BigInt(value)
        : -1n;
  if (n < 0n || n > U64)
    throw new EncodeError(`${path}: expected a whole number from 0 to ${U64}.`);
  return n;
}

function encodeAt(
  schemas: Schemas,
  name: string,
  value: Json,
  path: string,
): number[] {
  const schema = schemas[name];
  if (!schema) throw new EncodeError(`${path}: unknown type ${name}.`);
  if (schema === "integer") return head(0, toInt(value, path));
  if (schema === "bytes") {
    if (
      typeof value !== "string" ||
      value.length % 2 ||
      value.length > 64 ||
      /[^a-f0-9]/.test(value)
    )
      throw new EncodeError(
        `${path}: expected at most 32 bytes of lowercase hex.`,
      );
    const out: number[] = [];
    for (let i = 0; i < value.length; i += 2)
      out.push(Number.parseInt(value.slice(i, i + 2), 16));
    return bytes(out);
  }
  if ("items" in schema) {
    if (!Array.isArray(value))
      throw new EncodeError(`${path}: expected a list.`);
    if (value.length > MAX_LIST)
      throw new EncodeError(`${path}: at most ${MAX_LIST} items.`);
    return list(
      value.map((item, i) =>
        encodeAt(schemas, schema.items, item, `${path}[${i}]`),
      ),
    );
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new EncodeError(`${path}: expected an object with a "kind".`);
  const variant = schema.variants.find((v) => v.kind === value.kind);
  if (!variant)
    throw new EncodeError(
      `${path}: "kind" must be one of ${schema.variants.map((v) => v.kind).join(", ")}.`,
    );
  const extra = Object.keys(value).filter(
    (k) => k !== "kind" && !variant.fields.some(([f]) => f === k),
  );
  if (extra.length)
    throw new EncodeError(`${path}: unexpected field ${extra[0]}.`);
  return constr(
    variant.index,
    variant.fields.map(([field, type]) => {
      if (!Object.hasOwn(value, field))
        throw new EncodeError(`${path}: missing ${field}.`);
      return encodeAt(schemas, type, value[field] as Json, `${path}.${field}`);
    }),
  );
}

/** CBOR hex of `value` as the named ABI type; throws EncodeError when invalid. */
export function encodeData(
  schemas: Schemas,
  name: string,
  value: Json,
): string {
  return encodeAt(schemas, name, value, "$")
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** A minimal valid value of the type: first constructors, zeros, empty lists. */
export function sample(schemas: Schemas, name: string, kind?: string): Json {
  const schema = schemas[name];
  if (!schema || schema === "integer") return 0;
  if (schema === "bytes") return "";
  if ("items" in schema) return [];
  const variant =
    schema.variants.find((v) => v.kind === kind) ?? schema.variants[0];
  if (!variant) return null;
  const out: { [key: string]: Json } = { kind: variant.kind };
  for (const [field, type] of variant.fields)
    out[field] = sample(schemas, type);
  return out;
}
