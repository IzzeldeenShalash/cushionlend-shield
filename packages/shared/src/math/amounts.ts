export const MAX_QUANTITY = (1n << 64n) - 1n;
const canonicalInteger = /^(?:0|[1-9][0-9]*)(?![\s\S])/;
const fixedPoint = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?(?![\s\S])/;

export function quantity(value: unknown, field = "quantity"): bigint {
  if (typeof value !== "bigint" || value < 0n || value > MAX_QUANTITY) {
    throw new RangeError(`${field} must be a bigint in 0..${MAX_QUANTITY}.`);
  }
  return value;
}

export function parseQuantity(value: unknown, field = "quantity"): bigint {
  if (
    typeof value !== "string" ||
    value.length > 20 ||
    !canonicalInteger.test(value)
  ) {
    throw new TypeError(
      `${field} must be a canonical unsigned decimal string.`,
    );
  }
  return quantity(BigInt(value), field);
}

export function serializeQuantity(value: bigint): string {
  return quantity(value).toString();
}

function scale(decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new RangeError("Asset precision must be an integer in 0..255.");
  }
  return 10n ** BigInt(decimals);
}

export function toBaseUnits(display: string, decimals: number): bigint {
  const factor = scale(decimals);
  const match =
    typeof display === "string" && display.length <= 21 + decimals
      ? fixedPoint.exec(display)
      : null;
  const whole = match?.[1];
  const fraction = match?.[2] ?? "";
  if (whole === undefined || fraction.length > decimals) {
    throw new TypeError("Expected a decimal amount within asset precision.");
  }
  return quantity(
    BigInt(whole) * factor + BigInt(fraction.padEnd(decimals, "0") || "0"),
  );
}

export function fromBaseUnits(value: bigint, decimals: number): string {
  const factor = scale(decimals);
  const units = quantity(value);
  const whole = (units / factor).toString();
  const fraction = (units % factor)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export function multiplyDivide(
  value: bigint,
  numerator: bigint,
  denominator: bigint,
  rounding: "floor" | "ceil",
): bigint {
  const divisor = quantity(denominator, "denominator");
  if (divisor === 0n || (rounding !== "floor" && rounding !== "ceil")) {
    throw new RangeError("Use a positive denominator and floor or ceil.");
  }
  const product = quantity(value) * quantity(numerator);
  const adjustment = rounding === "ceil" ? divisor - 1n : 0n;
  return quantity((product + adjustment) / divisor);
}
