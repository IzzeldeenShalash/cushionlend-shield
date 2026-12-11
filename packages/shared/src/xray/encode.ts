/** Canonical (RFC 8949 §4.2.1 preferred) CBOR encoder for transaction building. */
export type Encodable =
  | { u: bigint | number }
  | { b: Uint8Array }
  | { a: Encodable[] }
  | { m: [Encodable, Encodable][] }
  | { raw: Uint8Array }
  | { t: true | null }
  /** A negative integer (CBOR major type 1), e.g. COSE algorithm -8. */
  | { n: bigint | number }
  /** A UTF-8 text string (CBOR major type 3). */
  | { s: string };

function head(major: number, value: bigint): number[] {
  const m = major << 5;
  if (value < 24n) return [m | Number(value)];
  const size =
    value < 0x100n ? 1 : value < 0x10000n ? 2 : value < 0x100000000n ? 4 : 8;
  const out = [m | (size === 1 ? 24 : size === 2 ? 25 : size === 4 ? 26 : 27)];
  for (let i = size - 1; i >= 0; i--)
    out.push(Number((value >> BigInt(8 * i)) & 0xffn));
  return out;
}

export function encodeCbor(value: Encodable): Uint8Array {
  const parts: number[] = [];
  const walk = (v: Encodable) => {
    if ("u" in v) {
      const n = BigInt(v.u);
      if (n < 0n || n >= 1n << 64n)
        throw new RangeError("Unsigned integer out of range.");
      parts.push(...head(0, n));
    } else if ("b" in v) {
      parts.push(...head(2, BigInt(v.b.length)));
      for (const byte of v.b) parts.push(byte);
    } else if ("a" in v) {
      parts.push(...head(4, BigInt(v.a.length)));
      for (const item of v.a) walk(item);
    } else if ("m" in v) {
      parts.push(...head(5, BigInt(v.m.length)));
      for (const [k, item] of v.m) {
        walk(k);
        walk(item);
      }
    } else if ("n" in v) {
      const n = BigInt(v.n);
      if (n >= 0n || n < -(1n << 64n))
        throw new RangeError("Negative integer out of range.");
      parts.push(...head(1, -1n - n));
    } else if ("s" in v) {
      const text = new TextEncoder().encode(v.s);
      parts.push(...head(3, BigInt(text.length)));
      for (const byte of text) parts.push(byte);
    } else if ("raw" in v) for (const byte of v.raw) parts.push(byte);
    else parts.push(v.t === true ? 0xf5 : 0xf6);
  };
  walk(value);
  return Uint8Array.from(parts);
}
