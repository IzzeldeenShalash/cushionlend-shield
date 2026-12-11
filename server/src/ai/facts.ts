import { type LabInput, labPoint, roundModel } from "@cushionlend/shared";
import { Decimal } from "decimal.js";

/**
 * Deterministic scenario facts for the assistant. Every number the user sees
 * comes from here (the shared Risk Lab math), never from model text. The
 * model receives only these public, synthetic values.
 */
export type Fact = {
  id: string;
  label: string;
  /** Display value, rounded half-even; null when not defined. */
  value: string | null;
  unit: "quote" | "ratio" | "ada-price" | "count";
};

const PLACES = 4;

export function scenarioFacts(input: LabInput): Fact[] {
  const p = labPoint(input);
  const r = (v: string | null) => roundModel(v, PLACES);
  const reserves = input.protectors.reduce(
    (n, x) => n + x.remainingReserve,
    0n,
  );
  const facts: Fact[] = [
    {
      id: "ada-price",
      label: "ADA price (model input)",
      value: r(input.adaPrice),
      unit: "ada-price",
    },
    {
      id: "default-probability",
      label: "Probability the borrower defaults (model input)",
      value: r(input.defaultProbability),
      unit: "ratio",
    },
    {
      id: "haircut",
      label:
        "Haircut when the lender sells claimed ADA collateral (model input)",
      value: r(input.haircut),
      unit: "ratio",
    },
    {
      id: "protector-count",
      label: "Protectors",
      value: String(input.protectors.length),
      unit: "count",
    },
    {
      id: "debt-value",
      label: "Debt value the borrower owes (quote units)",
      value: r(p.debtValue),
      unit: "quote",
    },
    {
      id: "principal-value",
      label: "Principal the lender advanced (quote units)",
      value: r(p.principalValue),
      unit: "quote",
    },
    {
      id: "reserve-value",
      label: "Reserves locked by protectors (quote units)",
      value: r(
        new Decimal(reserves.toString())
          .div(new Decimal(10).pow(input.assetDecimals))
          .times(input.tokenPrice)
          .toFixed(),
      ),
      unit: "quote",
    },
    {
      id: "recovery-unprotected",
      label: "Lender recovers on default without protection (quote units)",
      value: r(p.unprotected.recovered),
      unit: "quote",
    },
    {
      id: "coverage-unprotected",
      label:
        "Share of the debt the lender recovers on default without protection (1 = all)",
      value: r(p.unprotected.coverage),
      unit: "ratio",
    },
    {
      id: "recovery-protected",
      label: "Lender recovers on default with protection (quote units)",
      value: r(p.protected.recovered),
      unit: "quote",
    },
    {
      id: "coverage-protected",
      label:
        "Share of the debt the lender recovers on default with protection (1 = all)",
      value: r(p.protected.coverage),
      unit: "ratio",
    },
    {
      id: "shortfall-protected",
      label: "Lender shortfall on default with protection (quote units)",
      value: r(p.protected.shortfall),
      unit: "quote",
    },
    {
      id: "lender-performing",
      label: "Lender profit if the borrower repays (quote units)",
      value: r(p.lender.performing),
      unit: "quote",
    },
    {
      id: "lender-default-unprotected",
      label:
        "Lender profit on default without protection (quote units; negative is a loss)",
      value: r(p.lender.onDefaultUnprotected),
      unit: "quote",
    },
    {
      id: "lender-default-protected",
      label:
        "Lender profit on default with protection (quote units; negative is a loss)",
      value: r(p.lender.onDefaultProtected),
      unit: "quote",
    },
    {
      id: "lender-expected-unprotected",
      label: "Lender expected profit without protection (quote units)",
      value: r(p.lender.expectedUnprotected),
      unit: "quote",
    },
    {
      id: "lender-expected-protected",
      label: "Lender expected profit with protection (quote units)",
      value: r(p.lender.expectedProtected),
      unit: "quote",
    },
    {
      id: "strategic-default-price",
      label:
        "ADA price below which the borrower may rationally walk away (strategic default)",
      value: r(p.strategicDefaultPrice),
      unit: "ada-price",
    },
    {
      id: "over-recovery-price",
      label:
        "ADA price above which the lender recovers more than the debt after a default",
      value: r(p.overRecoveryPrice),
      unit: "ada-price",
    },
  ];
  p.protectors.forEach((x, i) => {
    const n = i + 1;
    facts.push(
      {
        id: `protector-${n}-performing`,
        label: `Protector ${n} payoff if the borrower repays (quote units)`,
        value: r(x.performing),
        unit: "quote",
      },
      {
        id: `protector-${n}-default`,
        label: `Protector ${n} payoff on default (quote units; negative is a loss)`,
        value: r(x.onDefault),
        unit: "quote",
      },
      {
        id: `protector-${n}-expected`,
        label: `Protector ${n} expected payoff (quote units)`,
        value: r(x.expected),
        unit: "quote",
      },
      {
        id: `protector-${n}-break-even`,
        label: `Protector ${n} break-even default probability`,
        value: r(x.breakEvenDefaultProbability),
        unit: "ratio",
      },
    );
  });
  return facts;
}

const NUMBER = /(?<![\w.])-?\d+(?:,\d{3})*(?:\.\d+)?%?/g;

/**
 * Numbers the model may write: the facts (also as percentages for ratios,
 * and negative ones as magnitudes), numbers in the question, and small counts.
 */
function allowed(facts: Fact[], question: string) {
  const values: { v: Decimal; percent: boolean }[] = [];
  for (const f of facts) {
    if (f.value === null) continue;
    values.push({ v: new Decimal(f.value), percent: false });
    // A loss may be written as a magnitude ("loses 37.5" for -37.5).
    if (f.value.startsWith("-"))
      values.push({ v: new Decimal(f.value).abs(), percent: false });
    if (f.unit === "ratio")
      values.push({ v: new Decimal(f.value).times(100), percent: true });
  }
  for (const m of question.match(NUMBER) ?? [])
    values.push({
      v: new Decimal(m.replace(/[,%]/g, "")),
      percent: m.endsWith("%"),
    });
  return values;
}

/**
 * Numeric fact parity: every number in the model's text must equal a fact
 * value at the precision written (or a ratio fact written as a percentage).
 * Returns the numbers that match nothing.
 */
export function unsupportedNumbers(
  text: string,
  facts: Fact[],
  question: string,
): string[] {
  const ok = allowed(facts, question);
  const bad: string[] = [];
  for (const raw of text.match(NUMBER) ?? []) {
    const percent = raw.endsWith("%");
    const n = new Decimal(raw.replace(/[,%]/g, ""));
    // Small whole numbers in prose ("two protectors", "1 ADA") are not facts.
    if (!percent && n.isInteger() && n.abs().lte(10)) continue;
    const places = n.decimalPlaces();
    const match = ok.some(
      ({ v, percent: isPercent }) =>
        (percent ? isPercent : true) &&
        v.toDecimalPlaces(places, Decimal.ROUND_HALF_EVEN).eq(n),
    );
    if (!match) bad.push(raw);
  }
  return bad;
}
