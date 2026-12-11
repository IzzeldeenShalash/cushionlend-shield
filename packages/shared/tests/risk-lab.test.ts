// Risk Lab math against golden vectors computed independently in Python's
// decimal module (tests/risk/golden.py), compared at 12 decimal places.
import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import golden from "../../../tests/risk/golden.json" with { type: "json" };
import {
  type LabInput,
  labPoint,
  payoffCurve,
  recoveryCurve,
  roundModel,
} from "../src/index.js";

type Raw = (typeof golden.scenarios)[number]["input"];
const input = (s: Raw): LabInput => ({
  ...s,
  principal: BigInt(s.principal),
  debt: BigInt(s.debt),
  collateralLovelace: BigInt(s.collateralLovelace),
  protectors: s.protectors.map((p) => ({
    remainingReserve: BigInt(p.remainingReserve),
    premium: BigInt(p.premium),
    costs: p.costs,
  })),
});
/** Every decimal string at 12 places (half-even); null and nesting kept. */
function fixed(value: unknown): unknown {
  if (value === null) return null;
  if (typeof value === "string" && /^-?[\d.]+(E-?\d+)?$/i.test(value))
    return new Decimal(value).toFixed(12, Decimal.ROUND_HALF_EVEN);
  if (Array.isArray(value)) return value.map(fixed);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, fixed(v)]),
    );
  return value;
}

describe("Risk Lab golden vectors", () => {
  it.each(golden.scenarios)("$name: point, recovery and payoff curves", (s) => {
    const x = input(s.input);
    const point = labPoint(x);
    const { principalValue: _p, ...compared } = point;
    expect(fixed(compared)).toEqual(fixed(s.point));
    expect(
      fixed(
        recoveryCurve(x).map(
          ({ adaPrice, unprotectedCoverage, protectedCoverage }) => ({
            adaPrice,
            unprotectedCoverage,
            protectedCoverage,
          }),
        ),
      ),
    ).toEqual(fixed(s.recovery));
    expect(fixed(payoffCurve(x))).toEqual(fixed(s.payoff));
  });

  it("refuses reserves above the debt, four providers and principal above debt", () => {
    const base = input(golden.scenarios[0]!.input);
    expect(() =>
      labPoint({
        ...base,
        protectors: [{ remainingReserve: 106n, premium: 1n, costs: "0" }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      labPoint({
        ...base,
        protectors: Array.from({ length: 4 }, () => ({
          remainingReserve: 1n,
          premium: 0n,
          costs: "0",
        })),
      }),
    ).toThrow(RangeError);
    expect(() => labPoint({ ...base, principal: 106n })).toThrow(RangeError);
    expect(() => labPoint({ ...base, adaPrice: "-1" })).toThrow(TypeError);
    expect(() => labPoint({ ...base, haircut: "1.01" })).toThrow(RangeError);
  });

  it("rounds for display half-even without floating point", () => {
    expect(roundModel("0.123450000000000000001")).toBe("0.1235");
    expect(roundModel("0.12345")).toBe("0.1234");
    expect(roundModel("2.5", 0)).toBe("2");
    expect(roundModel(null)).toBeNull();
  });
});
