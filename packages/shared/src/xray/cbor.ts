/**
 * Minimal CBOR reader for transaction inspection (RFC 8949). It is
 * independent of the transaction builder's serializer so that X-Ray can
 * cross-check what the builder produced. Every decoded item keeps its exact
 * source span so hashes are computed over the original bytes.
 */
export type CborValue =
  | { kind: "uint"; value: bigint }
  | { kind: "nint"; value: bigint }
  | { kind: "bytes"; value: Uint8Array }
  | { kind: "text"; value: string }
  | { kind: "array"; items: CborItem[] }
  | { kind: "map"; entries: [CborItem, CborItem][] }
  | { kind: "tag"; tag: bigint; item: CborItem }
  | { kind: "simple"; value: boolean | null | undefined }
  | { kind: "float"; value: number };

export type CborItem = CborValue & { start: number; end: number };

export class CborError extends Error {}

const MAX_DEPTH = 64;
const MAX_ITEMS = 1 << 16;

export function decodeCbor(bytes: Uint8Array): CborItem {
  let at = 0;
  const need = (n: number) => {
    if (at + n > bytes.length) throw new CborError("Truncated CBOR.");
  };
  const argument = (info: number): bigint | null => {
    if (info < 24) return BigInt(info);
    if (info === 31) return null;
    const size =
      info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : 0;
    if (!size) throw new CborError("Reserved CBOR length.");
    need(size);
    let value = 0n;
    for (let i = 0; i < size; i++)
      value = (value << 8n) | BigInt(bytes[at++] as number);
    return value;
  };
  const count = (value: bigint) => {
    if (value > BigInt(MAX_ITEMS))
      throw new CborError("CBOR collection too large.");
    return Number(value);
  };
  const isBreak = () => bytes[at] === 0xff;

  function item(depth: number): CborItem {
    if (depth > MAX_DEPTH) throw new CborError("CBOR nesting too deep.");
    need(1);
    const start = at;
    const initial = bytes[at++] as number;
    const major = initial >> 5;
    const info = initial & 31;
    const done = (value: CborValue): CborItem => ({ ...value, start, end: at });
    if (major === 7) {
      if (info === 20) return done({ kind: "simple", value: false });
      if (info === 21) return done({ kind: "simple", value: true });
      if (info === 22) return done({ kind: "simple", value: null });
      if (info === 23) return done({ kind: "simple", value: undefined });
      if (info === 25 || info === 26 || info === 27) {
        const size = info === 25 ? 2 : info === 26 ? 4 : 8;
        need(size);
        const view = new DataView(bytes.buffer, bytes.byteOffset + at, size);
        at += size;
        const value =
          size === 2
            ? halfFloat(view.getUint16(0))
            : size === 4
              ? view.getFloat32(0)
              : view.getFloat64(0);
        return done({ kind: "float", value });
      }
      throw new CborError("Unsupported CBOR simple value.");
    }
    const arg = argument(info);
    switch (major) {
      case 0:
        if (arg === null) throw new CborError("Indefinite integer.");
        return done({ kind: "uint", value: arg });
      case 1:
        if (arg === null) throw new CborError("Indefinite integer.");
        return done({ kind: "nint", value: -1n - arg });
      case 2:
      case 3: {
        const chunks: Uint8Array[] = [];
        if (arg === null) {
          while (!isBreak()) {
            const chunk = item(depth + 1);
            if (chunk.kind !== (major === 2 ? "bytes" : "text"))
              throw new CborError("Mixed indefinite string chunks.");
            chunks.push(
              chunk.kind === "bytes"
                ? chunk.value
                : new TextEncoder().encode(
                    chunk.kind === "text" ? chunk.value : "",
                  ),
            );
          }
          at++;
        } else {
          const size = count(arg);
          need(size);
          chunks.push(bytes.subarray(at, at + size));
          at += size;
        }
        const joined = concat(chunks);
        return done(
          major === 2
            ? { kind: "bytes", value: joined }
            : {
                kind: "text",
                value: new TextDecoder("utf-8", { fatal: true }).decode(joined),
              },
        );
      }
      case 4: {
        const items: CborItem[] = [];
        if (arg === null) {
          while (!isBreak()) items.push(item(depth + 1));
          at++;
        } else for (let i = count(arg); i > 0; i--) items.push(item(depth + 1));
        return done({ kind: "array", items });
      }
      case 5: {
        const entries: [CborItem, CborItem][] = [];
        if (arg === null) {
          while (!isBreak()) entries.push([item(depth + 1), item(depth + 1)]);
          at++;
        } else
          for (let i = count(arg); i > 0; i--)
            entries.push([item(depth + 1), item(depth + 1)]);
        return done({ kind: "map", entries });
      }
      case 6:
        if (arg === null) throw new CborError("Indefinite tag.");
        return done({ kind: "tag", tag: arg, item: item(depth + 1) });
      default:
        throw new CborError("Unknown CBOR major type.");
    }
  }

  const root = item(0);
  if (at !== bytes.length) throw new CborError("Trailing CBOR data.");
  return root;
}

function halfFloat(half: number) {
  const exp = (half >> 10) & 0x1f;
  const mant = half & 0x3ff;
  const sign = half & 0x8000 ? -1 : 1;
  if (exp === 0) return sign * 2 ** -14 * (mant / 1024);
  if (exp === 31) return mant ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  return sign * 2 ** (exp - 15) * (1 + mant / 1024);
}

function concat(chunks: Uint8Array[]) {
  if (chunks.length === 1) return chunks[0] as Uint8Array;
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 || /[^0-9a-f]/i.test(hex))
    throw new CborError("Invalid hex.");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}
