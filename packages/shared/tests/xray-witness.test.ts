// Wallet key witnesses are merged into a script-spending body's own
// witnesses without changing a byte of the body or of those witnesses.
import { describe, expect, it } from "vitest";
import { bytesToHex, decodeCbor, hexToBytes } from "../src/xray/cbor.js";
import { encodeCbor } from "../src/xray/encode.js";
import { attachWitnesses } from "../src/xray/payment.js";

const bytes = (n: number, fill: number) => new Uint8Array(n).fill(fill);
const body = { m: [[{ u: 2 }, { u: 200_000 }]] } as const;
const redeemers = {
  a: [{ a: [{ u: 0 }, { u: 0 }, { u: 121 }, { a: [{ u: 1 }, { u: 2 }] }] }],
};
const plutusData = { a: [{ b: bytes(8, 7) }] };

function tx(witnesses: object) {
  return bytesToHex(
    encodeCbor({ a: [body, witnesses, { t: true }, { t: null }] } as never),
  );
}
const vkeys = { a: [{ a: [{ b: bytes(32, 1) }, { b: bytes(64, 2) }] }] };
const wallet = bytesToHex(encodeCbor({ m: [[{ u: 0 }, vkeys]] } as never));

function span(
  hex: string,
  path: (root: ReturnType<typeof decodeCbor>) => { start: number; end: number },
) {
  const raw = hexToBytes(hex);
  const item = path(decodeCbor(raw));
  return bytesToHex(raw.subarray(item.start, item.end));
}
const item = (i: number) => (r: ReturnType<typeof decodeCbor>) =>
  (r as { items: { start: number; end: number }[] }).items[i]!;

describe("attachWitnesses", () => {
  it("adds key witnesses to an empty witness set", () => {
    const signed = attachWitnesses(tx({ m: [] }), wallet);
    expect(span(signed, item(1))).toBe(wallet);
    expect(span(signed, item(0))).toBe(span(tx({ m: [] }), item(0)));
  });

  it("keeps a script spend's redeemers and datums byte for byte", () => {
    const unsigned = tx({
      m: [
        [{ u: 4 }, plutusData],
        [{ u: 5 }, redeemers],
      ],
    });
    const signed = attachWitnesses(unsigned, wallet);
    const root = decodeCbor(hexToBytes(signed));
    if (root.kind !== "array") throw new Error("not a transaction");
    const set = root.items[1]!;
    if (set.kind !== "map") throw new Error("not a witness set");
    expect(
      set.entries.map(([k]) => (k.kind === "uint" ? Number(k.value) : -1)),
    ).toEqual([0, 4, 5]);
    const raw = hexToBytes(signed);
    const original = hexToBytes(unsigned);
    const before = decodeCbor(original) as {
      items: {
        kind: string;
        entries: [
          { start: number; end: number },
          { start: number; end: number },
        ][];
      }[];
    };
    const at = (from: Uint8Array, s: { start: number; end: number }) =>
      bytesToHex(from.subarray(s.start, s.end));
    expect(at(raw, set.entries[1]![1])).toBe(
      at(original, before.items[1]!.entries[0]![1]),
    );
    expect(at(raw, set.entries[2]![1])).toBe(
      at(original, before.items[1]!.entries[1]![1]),
    );
    expect(span(signed, item(0))).toBe(span(unsigned, item(0)));
    expect(span(signed, item(2))).toBe(span(unsigned, item(2)));
  });

  it("refuses a body that already carries key witnesses", () => {
    expect(() =>
      attachWitnesses(tx({ m: [[{ u: 0 }, vkeys]] }), wallet),
    ).toThrow(/unsigned/);
  });

  it("refuses wallet answers that carry anything but key witnesses", () => {
    const extra = bytesToHex(
      encodeCbor({
        m: [
          [{ u: 0 }, vkeys],
          [{ u: 5 }, redeemers],
        ],
      } as never),
    );
    expect(() => attachWitnesses(tx({ m: [] }), extra)).toThrow(
      /key witnesses/,
    );
    const scriptOnly = bytesToHex(
      encodeCbor({ m: [[{ u: 5 }, redeemers]] } as never),
    );
    expect(() => attachWitnesses(tx({ m: [] }), scriptOnly)).toThrow(
      /key witnesses/,
    );
  });
});
