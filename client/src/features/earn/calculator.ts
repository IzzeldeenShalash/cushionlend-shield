/**
 * "Earn with protection": what a lender earns if a loan is repaid and what
 * it recovers if the borrower defaults, from exact integers (spec/ECONOMICS.md).
 *
 * - Debt D0 = P + I, with I = floor(P × rate) for the term (whole tUSDM).
 * - Total protector reserve R may not exceed D0; a larger entry is capped.
 * - At default the lender receives the collateral C and the reserves in kind.
 *   Their value is C × the visitor's assumed ADA price + R (tUSDM at par).
 *   The protocol uses no price oracle: the price is only an assumption here.
 *
 * Money is carried in micro-tUSDM (10^-6) so the collateral value at a
 * six-decimal ADA price is exact before display.
 */

/** The visitor's entries, as typed (plain decimal strings). */
export type EarnInput = {
  /** Amount lent, whole tUSDM. */
  principal: string;
  /** Interest for the whole term, percent of principal (up to 2 decimals). */
  rate: string;
  /** Term in days. */
  days: string;
  /** Total protector reserve, whole tUSDM ("" or "0" for none). */
  protection: string;
  /** Collateral, ADA (up to 6 decimals). */
  collateral: string;
  /** Assumed ADA price in tUSDM (up to 6 decimals). */
  adaPrice: string;
};

export type EarnResult = {
  principal: bigint;
  /** Fixed interest for the term, whole tUSDM (rounded down). */
  interest: bigint;
  /** D0 = principal + interest. */
  debt: bigint;
  /** Interest as a share of principal, basis points (rounded down). */
  termRateBp: bigint;
  /** Simple 365-day comparison of interest to principal, basis points. */
  annualRateBp: bigint;
  days: bigint;
  /** Reserve counted: the entry, capped at D0. */
  reserve: bigint;
  /** True when the entered reserve was above D0 and was capped. */
  reserveCapped: boolean;
  collateralLovelace: bigint;
  /** Collateral value at the assumed price, micro-tUSDM (rounded down). */
  collateralValue: bigint;
  /** Collateral value + reserve, micro-tUSDM. */
  recovered: bigint;
  /** D0 in micro-tUSDM. */
  debtMicro: bigint;
  /** Shortfall at default with this protection, micro-tUSDM. */
  loss: bigint;
  /** In-kind value above the debt at this price, micro-tUSDM. */
  surplus: bigint;
  /** Shortfall at default with no protection, micro-tUSDM. */
  unprotectedLoss: bigint;
  /** Loss the reserve absorbs: unprotectedLoss − loss, micro-tUSDM. */
  absorbed: bigint;
  /** Recovered value as a share of the debt, basis points (rounded down). */
  coverageBp: bigint;
};

export type EarnOutcome =
  | { ok: true; result: EarnResult }
  | { ok: false; errors: Partial<Record<keyof EarnInput, string>> };

const U64 = (1n << 64n) - 1n;
const MICRO = 1_000_000n;
const MAX_DAYS = 3650n;

/** A plain fixed-point decimal string to an integer at `scale` decimals. */
export function toScaled(text: string, scale: number): bigint | null {
  const t = text.trim();
  const m = /^(\d+)(?:\.(\d*))?$/.exec(t);
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > scale) return null;
  const v = BigInt(m[1] + frac.padEnd(scale, "0"));
  return v > U64 ? null : v;
}

/** Validate the entries and compute the illustration. */
export function earn(input: EarnInput): EarnOutcome {
  const errors: Partial<Record<keyof EarnInput, string>> = {};
  const principal = toScaled(input.principal, 0);
  if (principal === null || principal === 0n)
    errors.principal = "Enter a whole amount of tUSDM above zero.";
  const rateBp = toScaled(input.rate, 2);
  if (rateBp === null) errors.rate = "Enter a percentage, up to 2 decimals.";
  else if (rateBp > 100_000n) errors.rate = "Enter at most 1000%.";
  const days = toScaled(input.days, 0);
  if (days === null || days === 0n || days > MAX_DAYS)
    errors.days = "Enter a whole number of days from 1 to 3650.";
  const protection =
    input.protection.trim() === "" ? 0n : toScaled(input.protection, 0);
  if (protection === null)
    errors.protection = "Enter a whole amount of tUSDM, or 0 for none.";
  const lovelace = toScaled(input.collateral, 6);
  if (lovelace === null || lovelace === 0n)
    errors.collateral = "Enter the collateral in ADA, up to 6 decimals.";
  const price = toScaled(input.adaPrice, 6);
  if (price === null)
    errors.adaPrice = "Enter an ADA price in tUSDM, up to 6 decimals.";
  if (Object.keys(errors).length) return { ok: false, errors };

  const p = principal as bigint;
  const d = days as bigint;
  const interest = (p * (rateBp as bigint)) / 10_000n;
  const debt = p + interest;
  const entered = protection as bigint;
  const reserve = entered > debt ? debt : entered;
  // lovelace × micro-price / 10^6 = micro-tUSDM.
  const collateralValue = ((lovelace as bigint) * (price as bigint)) / MICRO;
  const debtMicro = debt * MICRO;
  const recovered = collateralValue + reserve * MICRO;
  const short = (v: bigint) => (debtMicro > v ? debtMicro - v : 0n);
  const loss = short(recovered);
  const unprotectedLoss = short(collateralValue);
  return {
    ok: true,
    result: {
      principal: p,
      interest,
      debt,
      termRateBp: (interest * 10_000n) / p,
      annualRateBp: (interest * 365n * 10_000n) / (p * d),
      days: d,
      reserve,
      reserveCapped: entered > debt,
      collateralLovelace: lovelace as bigint,
      collateralValue,
      recovered,
      debtMicro,
      loss,
      surplus: recovered > debtMicro ? recovered - debtMicro : 0n,
      unprotectedLoss,
      absorbed: unprotectedLoss - loss,
      coverageBp: (recovered * 10_000n) / debtMicro,
    },
  };
}

/** Basis points as a percentage with two decimals ("40.55%"). */
export function percent(bp: bigint): string {
  return `${(bp / 100n).toLocaleString("en-US")}.${(bp % 100n)
    .toString()
    .padStart(2, "0")}%`;
}

/** Micro-tUSDM as tUSDM with two decimals, rounded half up ("1,234.57"). */
export function money(micro: bigint): string {
  const cents = (micro + 5_000n) / 10_000n;
  return `${(cents / 100n).toLocaleString("en-US")}.${(cents % 100n)
    .toString()
    .padStart(2, "0")}`;
}

/** Lovelace as ADA, separators and only the decimals it has ("12,500.5"). */
export function ada(lovelace: bigint): string {
  const frac = (lovelace % 1_000_000n).toString().padStart(6, "0");
  const trimmed = frac.replace(/0+$/, "");
  return `${(lovelace / 1_000_000n).toLocaleString("en-US")}${trimmed ? `.${trimmed}` : ""}`;
}

/** Whole tUSDM with thousands separators. */
export const whole = (v: bigint) => v.toLocaleString("en-US");

/**
 * Example entries, in the range of the demo market's offers: 5,000 tUSDM for
 * 45 days at 5%, a 1,000 tUSDM reserve and 12,500 ADA of collateral.
 */
export const EARN_EXAMPLE: EarnInput = {
  principal: "5000",
  rate: "5",
  days: "45",
  protection: "1000",
  collateral: "12500",
  adaPrice: "0.35",
};
