import {
  interestComparison,
  type LabInput,
  labPoint,
  payoffCurve,
  recoveryCurve,
  roundModel,
  toBaseUnits,
} from "@cushionlend/shared/math";
import { Decimal } from "decimal.js";

/** Model inputs as typed by the user, in display units (never base units). */
export type ProtectorInput = {
  reserve: string;
  premium: string;
  costs: string;
};
export type Inputs = {
  principal: string;
  debt: string;
  decimals: string;
  collateralAda: string;
  adaPrice: string;
  tokenPrice: string;
  /** Percent, 0–100. */
  haircut: string;
  /** Percent, 0–100. */
  probability: string;
  termDays: string;
  protectors: ProtectorInput[];
};

export const DEFAULT_INPUTS: Inputs = {
  principal: "100",
  debt: "105",
  decimals: "0",
  collateralAda: "10",
  adaPrice: "1",
  tokenPrice: "0.1",
  haircut: "5",
  probability: "5",
  termDays: "30",
  protectors: [{ reserve: "40", premium: "2", costs: "0" }],
};

export const NEW_PROTECTOR: ProtectorInput = {
  reserve: "0",
  premium: "0",
  costs: "0",
};

const PLAIN = /^(?:0|[1-9]\d{0,17})(?:\.\d{1,18})?$/;
const percent = (value: string) => new Decimal(value).div(100).toFixed();

export type FieldErrors = Partial<Record<string, string>>;

/** Display inputs → exact model input, or the fields that are invalid. */
export function toLabInput(
  i: Inputs,
): { input: LabInput; errors: null } | { input: null; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const decimals = Number(i.decimals);
  if (!/^\d{1,2}$/.test(i.decimals) || decimals > 19)
    errors.decimals = "Use a whole number of decimals from 0 to 19.";
  const units = (field: string, value: string, places: number) => {
    if (!PLAIN.test(value)) {
      errors[field] = "Enter a nonnegative number.";
      return 0n;
    }
    try {
      return toBaseUnits(value, places);
    } catch {
      errors[field] = `At most ${places} decimal places.`;
      return 0n;
    }
  };
  const plain = (field: string, value: string, max?: number) => {
    if (!PLAIN.test(value)) errors[field] = "Enter a nonnegative number.";
    else if (max !== undefined && new Decimal(value).gt(max))
      errors[field] = `At most ${max}.`;
    return value;
  };
  const places = errors.decimals ? 0 : decimals;
  const input: LabInput = {
    principal: units("principal", i.principal, places),
    debt: units("debt", i.debt, places),
    assetDecimals: places,
    collateralLovelace: units("collateralAda", i.collateralAda, 6),
    adaPrice: plain("adaPrice", i.adaPrice),
    tokenPrice: plain("tokenPrice", i.tokenPrice),
    haircut: PLAIN.test(plain("haircut", i.haircut, 100))
      ? percent(i.haircut)
      : "0",
    defaultProbability: PLAIN.test(plain("probability", i.probability, 100))
      ? percent(i.probability)
      : "0",
    protectors: i.protectors.map((p, n) => ({
      remainingReserve: units(`reserve-${n}`, p.reserve, places),
      premium: units(`premium-${n}`, p.premium, places),
      costs: plain(`costs-${n}`, p.costs),
    })),
  };
  if (!/^[1-9]\d{0,4}$/.test(i.termDays))
    errors.termDays = "Use a whole number of days from 1 to 99999.";
  return Object.keys(errors).length
    ? { input: null, errors }
    : { input, errors: null };
}

export type LabResult = {
  point: ReturnType<typeof labPoint>;
  recovery: ReturnType<typeof recoveryCurve>;
  payoff: ReturnType<typeof payoffCurve>;
  rates: ReturnType<typeof interestComparison> | null;
  premiumReturns: (ReturnType<typeof interestComparison> | null)[];
};

/** The whole lab at once; a bound violation is reported, never clamped. */
export function runLab(
  input: LabInput,
  termDays: number,
): { result: LabResult; error: null } | { result: null; error: string } {
  try {
    const term = BigInt(termDays) * 86_400_000n;
    return {
      error: null,
      result: {
        point: labPoint(input),
        recovery: recoveryCurve(input),
        payoff: payoffCurve(input),
        rates:
          input.principal > 0n
            ? interestComparison(
                input.principal,
                input.debt - input.principal,
                term,
              )
            : null,
        premiumReturns: input.protectors.map((p) =>
          p.remainingReserve > 0n
            ? interestComparison(p.remainingReserve, p.premium, term)
            : null,
        ),
      },
    };
  } catch (error) {
    return {
      result: null,
      error:
        error instanceof Error
          ? error.message
          : "This scenario is outside the model bounds.",
    };
  }
}

/** Display text: half-even to `places`; exact value stays in data-value. */
export function shown(value: string | null, places = 4): string {
  return value === null ? "n/a" : (roundModel(value, places) ?? "n/a");
}
export function asPercent(ratio: string | null, places = 2): string {
  return ratio === null
    ? "n/a"
    : `${new Decimal(ratio).times(100).toDecimalPlaces(places, Decimal.ROUND_HALF_EVEN).toFixed(places)}%`;
}
export const less = (a: string | null, b: string | null) =>
  a !== null && b !== null && new Decimal(a).lt(b);
export const positive = (a: string | null) =>
  a !== null && new Decimal(a).gt(0);
export const negative = (a: string | null) =>
  a !== null && new Decimal(a).lt(0);
