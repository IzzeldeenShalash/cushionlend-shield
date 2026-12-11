import { describe, expect, it } from "vitest";
import golden from "../../../tests/fixtures/abi/v1.json" with { type: "json" };
import { decodeAbi } from "../src/index.js";
import { readAbi } from "../src/xray/abi.js";

type Root = Parameters<typeof readAbi>[0];

describe("browser ABI reader", () => {
  it("decodes every golden vector exactly as the SDK codec does", () => {
    let checked = 0;
    for (const row of golden.vectors) {
      const root = row.root as Root;
      let expected: unknown;
      try {
        expected = decodeAbi(root, row.cbor);
      } catch {
        expect(() => readAbi(root, row.cbor)).toThrow();
        continue;
      }
      expect(readAbi(root, row.cbor)).toEqual(expected);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("rejects malformed, trailing and oversized data", () => {
    const lending = golden.vectors.find(
      (r) => r.root === "datum" && r.name === "lending",
    );
    if (!lending) throw new Error("missing vector");
    expect(() => readAbi("datum", `${lending.cbor}00`)).toThrow();
    expect(() => readAbi("datum", lending.cbor.slice(0, -2))).toThrow();
    expect(() => readAbi("datum", "d87980")).toThrow();
    expect(() => readAbi("datum", "zz")).toThrow();
    expect(() => readAbi("datum", "00".repeat(13_000))).toThrow();
  });
});
