import { Address } from "@meshsdk/core-cst";
import { ProviderError } from "./http.js";

export const isHex = (value: unknown, bytes: number): value is string =>
  typeof value === "string" &&
  value.length === 2 * bytes &&
  !/[^a-f0-9]/.test(value);

export function suppliedHash(value: string, bytes: 28 | 32): string {
  if (!isHex(value, bytes)) throw new TypeError("Invalid identifier.");
  return value;
}

export function testAddress(value: string): string {
  let address: Address | null;
  try {
    address = value.startsWith("addr_test1") ? Address.fromBech32(value) : null;
  } catch {
    address = null;
  }
  if (address?.getNetworkId() !== 0 || address.toBech32() !== value) {
    throw new TypeError("Expected a canonical Cardano test payment address.");
  }
  return value;
}

export function record(data: unknown, op: string): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new ProviderError("invalid-response", op);
  return data as Record<string, unknown>;
}

export function rows(data: unknown, op: string): readonly unknown[] {
  if (!Array.isArray(data)) throw new ProviderError("invalid-response", op);
  return data;
}

export function integer(data: unknown, op: string): number {
  const number =
    typeof data === "string" && /^(?:0|[1-9][0-9]*)(?![\s\S])/.test(data)
      ? Number(data)
      : data;
  if (
    typeof number !== "number" ||
    !Number.isSafeInteger(number) ||
    number < 0
  ) {
    throw new ProviderError("invalid-response", op);
  }
  return number;
}

export function exactQuantity(data: unknown, op: string): string {
  const value =
    typeof data === "number" && Number.isSafeInteger(data)
      ? String(data)
      : data;
  if (
    typeof value !== "string" ||
    !/^(?:0|[1-9][0-9]*)(?![\s\S])/.test(value) ||
    value.length > 20 ||
    BigInt(value) > 18_446_744_073_709_551_615n
  ) {
    throw new ProviderError("invalid-response", op);
  }
  return value;
}

export function responseHash(
  data: unknown,
  bytes: 28 | 32,
  op: string,
): string {
  if (!isHex(data, bytes)) throw new ProviderError("invalid-response", op);
  return data;
}

export function responseCbor(data: unknown, op: string): string {
  if (typeof data !== "string" || !validCborHex(data))
    throw new ProviderError("invalid-response", op);
  return data;
}

export function validCborHex(value: string): boolean {
  return value.length > 0 && value.length % 2 === 0 && !/[^a-f0-9]/.test(value);
}
