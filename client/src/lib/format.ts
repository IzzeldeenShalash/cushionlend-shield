/** Lovelace as an exact ADA string (no floating point). */
export function ada(lovelace: string): string {
  const value = BigInt(lovelace);
  const whole = value / 1_000_000n;
  const frac = (value % 1_000_000n).toString().padStart(6, "0");
  return `${whole.toLocaleString("en-US")}.${frac} ADA`;
}
