export type AppNetwork = "devnet" | "preprod";

export function readAppNetwork(
  value: unknown,
  field = "APP_NETWORK",
): AppNetwork {
  if (value === "devnet" || value === "preprod") {
    return value;
  }
  throw new Error(`${field} must be devnet or preprod.`);
}
