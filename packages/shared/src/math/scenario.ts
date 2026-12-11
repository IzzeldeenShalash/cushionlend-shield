import { Decimal } from "decimal.js";
import { fromBaseUnits, quantity } from "./amounts.js";
import { MAX_PROTECTORS, totalDebt } from "./loan.js";

const Calculation = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_EVEN,
});
const decimalInput = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?![\s\S])/;

function decimal(value: string, field: string): Decimal {
  if (
    typeof value !== "string" ||
    value.length > 80 ||
    !decimalInput.test(value)
  ) {
    throw new TypeError(`${field} must be a nonnegative plain decimal string.`);
  }
  return new Calculation(value);
}

function probability(value: string, field: string): Decimal {
  const result = decimal(value, field);
  if (result.gt(1)) {
    throw new RangeError(`${field} must be in 0..1.`);
  }
  return result;
}

function recovery(debt: Decimal, recovered: Decimal) {
  const difference = recovered.minus(debt);
  return {
    recovered: recovered.toFixed(),
    shortfall: (difference.lt(0)
      ? difference.negated()
      : new Calculation(0)
    ).toFixed(),
    overRecovery: (difference.gt(0)
      ? difference
      : new Calculation(0)
    ).toFixed(),
    coverage: debt.isZero() ? null : recovered.div(debt).toFixed(),
  };
}

export type RiskScenario = {
  readonly debt: bigint;
  readonly collateralLovelace: bigint;
  readonly assetDecimals: number;
  readonly adaPrice: string;
  readonly tokenPrice: string;
  readonly haircut: string;
  readonly defaultProbability: string;
  readonly protectors: readonly {
    readonly remainingReserve: bigint;
    readonly premium: bigint;
    /** Fees and other costs in the same quote currency as the prices. */
    readonly costs: string;
  }[];
};

/** Simulate in one quote currency. Inputs and returned values are never used for settlement. */
export function simulateRisk(scenario: RiskScenario) {
  const haircut = probability(scenario.haircut, "haircut");
  const p = probability(scenario.defaultProbability, "default probability");
  const adaPrice = decimal(scenario.adaPrice, "ADA price");
  const tokenPrice = decimal(scenario.tokenPrice, "settlement asset price");
  const tokenValue = (units: bigint) =>
    new Calculation(fromBaseUnits(units, scenario.assetDecimals)).times(
      tokenPrice,
    );
  const debtValue = tokenValue(scenario.debt);
  const unprotected = new Calculation(
    fromBaseUnits(scenario.collateralLovelace, 6),
  )
    .times(adaPrice)
    .times(new Calculation(1).minus(haircut));
  const reserveTotal = scenario.protectors.reduce(
    (sum, protector) =>
      sum + quantity(protector.remainingReserve, "remaining reserve"),
    0n,
  );
  if (
    scenario.protectors.length > MAX_PROTECTORS ||
    reserveTotal > scenario.debt
  ) {
    throw new RangeError(
      "Scenario protection exceeds protector or remaining debt bounds.",
    );
  }
  const protectedRecovery = unprotected.plus(tokenValue(reserveTotal));
  const protectors = scenario.protectors.map(
    ({ remainingReserve, premium, costs }) => {
      const expenses = decimal(costs, "protector costs");
      const reserveLoss = tokenValue(remainingReserve);
      const performing = tokenValue(premium).minus(expenses);
      const onDefault = performing.minus(reserveLoss);
      return {
        performing: performing.toFixed(),
        onDefault: onDefault.toFixed(),
        expected: new Calculation(1)
          .minus(p)
          .times(performing)
          .plus(p.times(onDefault))
          .toFixed(),
        breakEvenDefaultProbability:
          remainingReserve === 0n
            ? null
            : new Calculation(quantity(premium).toString())
                .div(remainingReserve.toString())
                .toFixed(),
      };
    },
  );
  return {
    debtValue: debtValue.toFixed(),
    unprotected: recovery(debtValue, unprotected),
    protected: recovery(debtValue, protectedRecovery),
    protectors,
  };
}

/** Fixed interest ratio and simple 365-day annualization, as unitless ratios. */
export function interestComparison(
  principal: bigint,
  interest: bigint,
  durationMs: bigint,
) {
  totalDebt(principal, interest);
  const term = quantity(durationMs, "duration");
  if (term === 0n) {
    throw new RangeError("Duration must be positive.");
  }
  const interestPerPrincipal = new Calculation(interest.toString()).div(
    principal.toString(),
  );
  const annualized = new Calculation(interest.toString())
    .times("31536000000")
    .div(new Calculation(principal.toString()).times(term.toString()));
  return {
    termRate: interestPerPrincipal.toFixed(),
    simpleAnnualizedRate: annualized.toFixed(),
  };
}
