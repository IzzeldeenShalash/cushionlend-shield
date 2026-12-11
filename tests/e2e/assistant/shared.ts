import { expect, type Page } from "@playwright/test";
import { Decimal } from "decimal.js";

/** Assistant fact id → the Risk Lab output that shows the same quantity. */
export function outputFor(id: string): string | null {
  const fixed: Record<string, string> = {
    "debt-value": "debtValue",
    "recovery-unprotected": "unprotected.recovered",
    "coverage-unprotected": "unprotected.coverage",
    "recovery-protected": "protected.recovered",
    "coverage-protected": "protected.coverage",
    "shortfall-protected": "protected.shortfall",
    "lender-performing": "lender.performing",
    "lender-default-unprotected": "lender.onDefaultUnprotected",
    "lender-default-protected": "lender.onDefaultProtected",
    "lender-expected-unprotected": "lender.expectedUnprotected",
    "lender-expected-protected": "lender.expectedProtected",
    "strategic-default-price": "strategicDefaultPrice",
    "over-recovery-price": "overRecoveryPrice",
  };
  if (fixed[id]) return fixed[id];
  const m = id.match(
    /^protector-(\d)-(performing|default|expected|break-even)$/,
  );
  if (!m) return null;
  const key = {
    performing: "performing",
    default: "onDefault",
    expected: "expected",
    "break-even": "breakEvenDefaultProbability",
  }[m[2] as "performing"];
  return `protectors.${Number(m[1]) - 1}.${key}`;
}

/**
 * Numeric fact parity on screen: each fact the answer cites equals the Risk
 * Lab's own output for that quantity (both from the shared math), rounded
 * half-even to the 4 places the assistant uses. Returns the facts checked.
 */
export async function expectFactParity(page: Page) {
  const rows = await page
    .getByTestId("assistant-facts")
    .locator("tbody tr")
    .evaluateAll((trs) =>
      trs.map((tr) => ({
        id: tr.getAttribute("data-fact") ?? "",
        value: tr.querySelector("td")?.getAttribute("data-value") ?? "",
      })),
    );
  const checked: { id: string; fact: string; output: string }[] = [];
  for (const { id, value } of rows) {
    const out = outputFor(id);
    if (!out) continue;
    const raw = await page
      .locator(`[data-out="${out}"]`)
      .getAttribute("data-value");
    expect(raw, id).not.toBeNull();
    const rounded =
      raw === "null"
        ? ""
        : new Decimal(raw as string)
            .toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN)
            .toFixed(4);
    expect(value, id).toBe(rounded);
    checked.push({ id, fact: value, output: raw as string });
  }
  return checked;
}
