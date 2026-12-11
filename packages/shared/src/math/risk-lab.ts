import { Decimal } from "decimal.js";
import { fromBaseUnits } from "./amounts.js";
import { type RiskScenario, simulateRisk } from "./scenario.js";

/**
 * Risk Lab (MCP F15): deterministic curves over the shared economics scenario model.
 * All values are illustrative model outputs in one quote currency; none is
 * used for settlement. Every function is pure and exact to 50 digits.
 */
const Calc = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_EVEN,
});

export type LabInput = RiskScenario & {
  /** Principal the lender advanced, in the settlement asset's base units. */
  readonly principal: bigint;
};

const text = (d: Decimal) => d.toFixed();

/** The scenario at one point, with lender payoffs and the two price thresholds. */
export function labPoint(input: LabInput) {
  if (input.principal < 0n || input.principal > input.debt)
    throw new RangeError("Principal must be between 0 and the debt.");
  const base = simulateRisk(input);
  const token = new Calc(input.tokenPrice);
  const value = (units: bigint) =>
    new Calc(fromBaseUnits(units, input.assetDecimals)).times(token);
  const debtValue = new Calc(base.debtValue);
  const principalValue = value(input.principal);
  const p = new Calc(input.defaultProbability);
  const collateralAda = new Calc(fromBaseUnits(input.collateralLovelace, 6));
  const keep = new Calc(1).minus(new Calc(input.haircut));
  const reserveValue = value(
    input.protectors.reduce((n, x) => n + x.remainingReserve, 0n),
  );
  const unprotected = new Calc(base.unprotected.recovered);
  const protectedRecovery = new Calc(base.protected.recovered);
  // The lender is repaid the debt, or on default claims collateral and
  // reserves in kind (sold at the haircut); profit is against principal.
  const expected = (onDefault: Decimal) =>
    new Calc(1).minus(p).times(debtValue).plus(p.times(onDefault));
  return {
    ...base,
    principalValue: text(principalValue),
    lender: {
      performing: text(debtValue.minus(principalValue)),
      onDefaultUnprotected: text(unprotected.minus(principalValue)),
      onDefaultProtected: text(protectedRecovery.minus(principalValue)),
      expectedUnprotected: text(expected(unprotected).minus(principalValue)),
      expectedProtected: text(
        expected(protectedRecovery).minus(principalValue),
      ),
    },
    /**
     * ADA price below which the collateral is worth less than the debt at
     * market: a borrower may then rationally walk away (strategic default).
     * Null without collateral.
     */
    strategicDefaultPrice: collateralAda.isZero()
      ? null
      : text(debtValue.div(collateralAda)),
    /**
     * ADA price above which a defaulted lender's claim (collateral after the
     * haircut, plus reserves) exceeds the debt: the lender over-recovers and
     * nothing is returned to the borrower. "0" when the reserves alone cover
     * the debt; null when collateral can never add value.
     */
    overRecoveryPrice: reserveValue.gte(debtValue)
      ? "0"
      : collateralAda.isZero() || keep.isZero()
        ? null
        : text(debtValue.minus(reserveValue).div(collateralAda.times(keep))),
  };
}

/** ADA prices from 0 to twice the current price, in `steps` equal steps. */
export function priceGrid(adaPrice: string, steps = 20): string[] {
  const top = new Calc(adaPrice).times(2);
  return Array.from({ length: steps + 1 }, (_, i) =>
    text(top.times(i).div(steps)),
  );
}

/** Default probabilities 0, 1/steps, ..., 1. */
export function probabilityGrid(steps = 20): string[] {
  return Array.from({ length: steps + 1 }, (_, i) =>
    text(new Calc(i).div(steps)),
  );
}

/** Coverage of the debt on default, unprotected and protected, by ADA price. */
export function recoveryCurve(
  input: LabInput,
  prices = priceGrid(input.adaPrice),
) {
  return prices.map((adaPrice) => {
    const r = simulateRisk({ ...input, adaPrice });
    return {
      adaPrice,
      unprotectedCoverage: r.unprotected.coverage,
      protectedCoverage: r.protected.coverage,
      unprotectedRecovered: r.unprotected.recovered,
      protectedRecovered: r.protected.recovered,
    };
  });
}

/** Expected lender and protector payoffs by default probability. */
export function payoffCurve(
  input: LabInput,
  probabilities = probabilityGrid(),
) {
  return probabilities.map((defaultProbability) => {
    const r = labPoint({ ...input, defaultProbability });
    return {
      defaultProbability,
      lenderUnprotected: r.lender.expectedUnprotected,
      lenderProtected: r.lender.expectedProtected,
      protectors: r.protectors
        .reduce((n, x) => n.plus(x.expected), new Calc(0))
        .toFixed(),
    };
  });
}

/** Round a model decimal for display: half-even to `places` digits. */
export function roundModel(value: string | null, places = 4): string | null {
  return value === null
    ? null
    : new Calc(value)
        .toDecimalPlaces(places, Decimal.ROUND_HALF_EVEN)
        .toFixed(places);
}
