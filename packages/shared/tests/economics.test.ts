import fc from "fast-check";
import { describe, expect, it } from "vitest";
import vectors from "../../../tests/fixtures/economics/vectors.json" with {
  type: "json",
};
import {
  claimDefault,
  fromBaseUnits,
  fullRepay,
  interestComparison,
  LOVELACE,
  type LoanBalance,
  type LoanTerms,
  loanBalance,
  MAX_QUANTITY,
  minAdaTopUp,
  multiplyDivide,
  originate,
  parseQuantity,
  partialRepay,
  type RiskScenario,
  refinance,
  serializeQuantity,
  simulateRisk,
  type Transfer,
  toBaseUnits,
  totalDebt,
} from "../src/index.js";

const { performing, partial, refinance: refinanceVector } = vectors;
const key = (byte: number) => byte.toString(16).padStart(2, "0").repeat(28);
const borrower = key(1);
const lender = key(2);
const asset = `${key(170)}00`;
const units = (value: string) => parseQuantity(value);
const seed = { seed: 6092026, numRuns: 500 };

function terms(
  reserves: string[] = performing.reserves,
  premiums: string[] = performing.premiums,
): LoanTerms {
  return {
    asset,
    borrower,
    lender,
    principal: units(performing.principal),
    collateral: units(performing.collateral),
    interest: units(performing.interest),
    minReserve: 0n,
    maxReserve: units(performing.debt),
    maxPremium: 30000000n,
    protectors: reserves
      .map((reserve, index) => ({
        owner: key(index + 3),
        reserve: units(reserve),
        premium: units(premiums[index] ?? "0"),
      }))
      .reverse(),
  };
}

function paid(
  transfers: readonly Transfer[],
  purpose: Transfer["purpose"],
  owner: string,
) {
  return transfers
    .filter(
      (move) =>
        move.purpose === purpose &&
        move.to.kind === "wallet" &&
        move.to.owner === owner,
    )
    .reduce((sum, move) => sum + move.amount, 0n);
}

function vaultValues(
  transfers: readonly Transfer[],
  kind: "current-vault" | "successor-vault",
  side: "from" | "to",
) {
  const result = new Map([
    [LOVELACE, 0n],
    [asset, 0n],
  ]);
  for (const move of transfers) {
    expect(move.amount).toBeGreaterThan(0n);
    expect(result.has(move.asset)).toBe(true);
    if (move[side].kind === kind) {
      result.set(move.asset, (result.get(move.asset) ?? 0n) + move.amount);
    }
  }
  return result;
}

function assertVaults(
  transfers: readonly Transfer[],
  current: LoanBalance | null,
  successor: LoanBalance | null,
) {
  expect(vaultValues(transfers, "current-vault", "from")).toEqual(
    new Map([
      [LOVELACE, current?.lockedLovelace ?? 0n],
      [asset, current?.totalReserve ?? 0n],
    ]),
  );
  expect(vaultValues(transfers, "successor-vault", "to")).toEqual(
    new Map([
      [LOVELACE, successor?.lockedLovelace ?? 0n],
      [asset, successor?.totalReserve ?? 0n],
    ]),
  );
}

describe("canonical amounts and interest", () => {
  it("uses exact decimal strings with zero, max and unsafe JavaScript integers", () => {
    expect(parseQuantity("0")).toBe(0n);
    expect(parseQuantity("9007199254740993")).toBe(9007199254740993n);
    expect(serializeQuantity(MAX_QUANTITY)).toBe("18446744073709551615");
    expect(toBaseUnits("18446744073709.551615", 6)).toBe(MAX_QUANTITY);
    expect(fromBaseUnits(MAX_QUANTITY, 6)).toBe("18446744073709.551615");
    expect(fromBaseUnits(1n, 6)).toBe("0.000001");
    expect(fromBaseUnits(1n, 0)).toBe("1");
    expect(fromBaseUnits(0n, 6)).toBe("0");
  });

  it.each([
    0,
    0n,
    null,
    "",
    "00",
    "-0",
    "+1",
    "1e3",
    "1.0",
    " 1",
    "1\n",
    "18446744073709551616",
  ])("rejects malformed or out-of-range quantity %s", (value) => {
    expect(() => parseQuantity(value)).toThrow();
  });

  it("rejects invalid precision, interest and rounding inputs", () => {
    expect(() => toBaseUnits("0.0000001", 6)).toThrow();
    expect(() => toBaseUnits("0.1\n", 6)).toThrow();
    expect(() => toBaseUnits("1", 1.5)).toThrow();
    expect(() => fromBaseUnits(1n, 256)).toThrow();
    expect(() => totalDebt(0n, 1n)).toThrow();
    expect(() => totalDebt(1n, -1n)).toThrow();
    expect(() => totalDebt(MAX_QUANTITY, 1n)).toThrow();
    expect(() => multiplyDivide(1n, 1n, 0n, "ceil")).toThrow();
    expect(totalDebt(1n, 0n)).toBe(1n);
    expect(multiplyDivide(1n, 1n, 2n, "floor")).toBe(0n);
    expect(multiplyDivide(1n, 1n, 2n, "ceil")).toBe(1n);
    expect(
      multiplyDivide(MAX_QUANTITY, MAX_QUANTITY, MAX_QUANTITY, "ceil"),
    ).toBe(MAX_QUANTITY);
    expect(interestComparison(100n, 5n, 31536000000n)).toEqual({
      termRate: "0.05",
      simpleAnnualizedRate: "0.05",
    });
    expect(() => interestComparison(100n, 5n, 0n)).toThrow();
  });

  it("round-trips bounded base units for arbitrary precision", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: MAX_QUANTITY }),
        fc.integer({ min: 0, max: 255 }),
        (amount, decimals) => {
          expect(toBaseUnits(fromBaseUnits(amount, decimals), decimals)).toBe(
            amount,
          );
          expect(parseQuantity(serializeQuantity(amount))).toBe(amount);
        },
      ),
      seed,
    );
  });
});

describe("loan cash flows", () => {
  it.each(vectors.protectorCases)(
    "originates, repays and defaults with reserves $reserves",
    ({ reserves, premiums, defaultReserve, totalPremium }) => {
      const input = terms(reserves, premiums);
      const offerDeposits = [
        { owner: lender, lovelace: 3200000n },
        ...input.protectors.map(({ owner }) => ({ owner, lovelace: 2100000n })),
      ];
      const origin = originate(input, 2400000n, offerDeposits);
      const current = origin.successor;
      expect(current.protectors.map(({ owner }) => owner)).toEqual(
        reserves.map((_: string, i: number) => key(i + 3)),
      );
      expect(current.totalReserve).toBe(units(defaultReserve));
      expect(current.totalPremium).toBe(units(totalPremium));
      expect(current.debt).toBe(units(performing.debt));
      expect(paid(origin.transfers, "principal", borrower)).toBe(
        input.principal,
      );
      const offerFunds = origin.transfers.filter(
        ({ purpose }) => purpose === "offer-deposit",
      );
      expect(offerFunds).toEqual(
        offerDeposits.map(({ owner, lovelace }) => ({
          from: { kind: "offer", owner },
          to: { kind: "wallet", owner },
          amount: lovelace,
          asset: LOVELACE,
          purpose: "offer-deposit",
        })),
      );
      const repaid = fullRepay(current, key(6));
      const defaulted = claimDefault(current);
      expect(repaid.transfers[0]).toMatchObject({
        from: { kind: "wallet", owner: key(6) },
        to: { kind: "wallet", owner: lender },
        amount: current.debt,
        asset,
        purpose: "repayment",
      });
      expect(paid(repaid.transfers, "collateral", borrower)).toBe(
        input.collateral,
      );
      expect(paid(defaulted.transfers, "collateral", lender)).toBe(
        input.collateral,
      );
      expect(paid(defaulted.transfers, "reserve", lender)).toBe(
        units(defaultReserve),
      );
      expect(paid(defaulted.transfers, "repayment", lender)).toBe(0n);
      expect(paid(defaulted.transfers, "state-deposit", borrower)).toBe(
        2400000n,
      );
      expect(paid(repaid.transfers, "state-deposit", borrower)).toBe(2400000n);
      for (const { owner, premium, reserve } of input.protectors) {
        expect(paid(origin.transfers, "premium", owner)).toBe(premium);
        expect(paid(repaid.transfers, "reserve", owner)).toBe(reserve);
        expect(paid(defaulted.transfers, "reserve", owner)).toBe(0n);
      }
      expect(repaid.successor).toBeNull();
      expect(defaulted.successor).toBeNull();
      assertVaults(origin.transfers, null, current);
      assertVaults(repaid.transfers, current, null);
      assertVaults(defaulted.transfers, current, null);
    },
  );

  it("uses exact two-protector rounding and releases no premiums or deposits during partial repay", () => {
    const current = originate(terms(), 2400000n, []).successor;
    expect(current.totalReserve).toBe(units(performing.totalReserve));
    expect(current.totalPremium).toBe(units(performing.totalPremium));
    const performed = fullRepay(current);
    expect(paid(performed.transfers, "repayment", lender)).toBe(
      units(performing.debt),
    );
    expect(paid(performed.transfers, "collateral", borrower)).toBe(
      units(performing.collateral),
    );
    expect(
      [key(3), key(4)].map((owner) =>
        paid(performed.transfers, "reserve", owner),
      ),
    ).toEqual(performing.reserves.map(units));
    assertVaults(performed.transfers, current, null);
    const payment = units(partial.payment);
    const { transfers, successor } = partialRepay(current, payment, 1n);
    expect(successor.debt).toBe(units(partial.debt));
    expect(successor.collateral).toBe(units(partial.collateral));
    expect(
      successor.protectors.map(({ remainingReserve }) => remainingReserve),
    ).toEqual(partial.reserves.map(units));
    expect(paid(transfers, "repayment", lender)).toBe(payment);
    expect(paid(transfers, "collateral", borrower)).toBe(
      units(partial.releasedCollateral),
    );
    expect(
      [key(3), key(4)].map((owner) => paid(transfers, "reserve", owner)),
    ).toEqual(partial.releasedReserves.map(units));
    expect(successor.deposits).toEqual(current.deposits);
    expect(transfers.some((move) => move.purpose === "premium")).toBe(false);
    let split = current;
    for (const amount of partial.split) {
      split = partialRepay(split, units(amount), 1n).successor;
    }
    expect(split).toEqual(successor);
    assertVaults(transfers, current, successor);
  });

  it("computes refinance top-ups and refunds from remaining collateral and never credits it twice", () => {
    const { oldInitialCollateral, oldDebt, newPrincipal, newCollateral } =
      refinanceVector;
    const current = loanBalance(
      { ...terms(), collateral: units(oldInitialCollateral) },
      units(oldDebt),
      [{ owner: key(7), lovelace: 2000000n }],
    );
    expect(current.collateral).toBe(units(refinanceVector.oldCollateral));
    const termsNext = {
      ...terms(["100000000"], ["4000000"]),
      principal: units(newPrincipal),
      collateral: units(newCollateral),
      maxReserve: units(newPrincipal),
      lender: key(8),
    };
    const { transfers, successor } = refinance(current, termsNext, 3000000n, [
      { owner: key(8), lovelace: 2200000n },
    ]);
    expect(paid(transfers, "repayment", lender)).toBe(units(oldDebt));
    expect(paid(transfers, "principal", borrower)).toBe(
      units(refinanceVector.borrowerSurplus),
    );
    expect(
      transfers.find(
        (move) => move.purpose === "collateral" && move.from.kind === "wallet",
      )?.amount,
    ).toBe(units(refinanceVector.borrowerTopUp));
    expect(paid(transfers, "reserve", key(3))).toBe(100000000n);
    expect(paid(transfers, "reserve", key(4))).toBe(66666666n);
    expect(paid(transfers, "premium", key(3))).toBe(4000000n);
    expect(paid(transfers, "state-deposit", key(7))).toBe(2000000n);
    expect(paid(transfers, "offer-deposit", key(8))).toBe(2200000n);
    expect(successor.deposits).toEqual([
      { owner: borrower, lovelace: 3000000n },
    ]);
    expect(successor.debt).toBe(950000000n);
    assertVaults(transfers, current, successor);
    const lower = refinance(
      current,
      {
        ...termsNext,
        lender,
        collateral: units(refinanceVector.lowerCollateral),
      },
      0n,
      [],
    );
    expect(paid(lower.transfers, "collateral", borrower)).toBe(
      units(refinanceVector.borrowerCollateralRefund),
    );
    expect(lower.transfers[0]).toMatchObject({
      from: { kind: "offer", owner: lender },
      to: { kind: "wallet", owner: lender },
    });
    assertVaults(lower.transfers, current, lower.successor);
    expect(() =>
      refinance(
        current,
        {
          ...termsNext,
          principal: units(refinanceVector.insufficientPrincipal),
          maxReserve: 250000000n,
        },
        0n,
        [],
      ),
    ).toThrow(/sufficient new principal/);
    expect(() =>
      refinance(current, { ...termsNext, asset: key(99) }, 0n, []),
    ).toThrow(/same borrower and asset/);
  });

  it("rejects invalid commitments and omits zero outputs while preserving separate min ADA accounting", () => {
    const input = terms();
    expect(() => loanBalance({ ...input, lender: borrower })).toThrow(
      /distinct/,
    );
    expect(() =>
      loanBalance({
        ...input,
        protectors: [...input.protectors, ...input.protectors],
      }),
    ).toThrow(/three/);
    expect(() =>
      loanBalance({
        ...input,
        protectors: [{ owner: key(3), reserve: 0n, premium: 0n }],
      }),
    ).toThrow(/positive/);
    expect(() => loanBalance({ ...input, minReserve: 250000001n })).toThrow(
      /bounds/,
    );
    expect(() => loanBalance({ ...input, maxReserve: 249999999n })).toThrow(
      /bounds/,
    );
    expect(() => loanBalance({ ...input, maxPremium: 14999999n })).toThrow(
      /bounds/,
    );
    expect(() =>
      loanBalance({ ...input, maxReserve: units(performing.debt) + 1n }),
    ).toThrow(/bounds/);
    expect(() =>
      loanBalance({ ...input, collateral: MAX_QUANTITY }, undefined, [
        { owner: borrower, lovelace: 1n },
      ]),
    ).toThrow(/locked lovelace/);
    expect(() => originate(input, -1n, [])).toThrow();
    expect(() =>
      originate(input, 0n, [{ owner: borrower, lovelace: 1n }]),
    ).toThrow(/offer deposit/i);
    const current = loanBalance({ ...terms(["1"], ["0"]), collateral: 1n });
    for (const payment of [-1n, 0n, 1n, current.debt, current.debt + 1n]) {
      expect(() => partialRepay(current, payment, 2n)).toThrow();
    }
    const next = partialRepay(current, 1n, 1n, key(6));
    expect(
      next.transfers.filter((move) => move.to.kind === "wallet"),
    ).toMatchObject([
      { purpose: "repayment", from: { kind: "wallet", owner: key(6) } },
      { purpose: "reserve", amount: 1n },
    ]);
    expect(next.successor.collateral).toBe(1n);
    expect(minAdaTopUp(0n, 1570000n)).toBe(1570000n);
    expect(minAdaTopUp(1400000n, 1570000n)).toBe(170000n);
    expect(minAdaTopUp(1570001n, 1570000n)).toBe(0n);
    expect(() => minAdaTopUp(0n, -1n)).toThrow();
  });

  it("conserves both assets across arbitrary partitions including large values", () => {
    const bigint = fc.bigInt({ min: 1n, max: MAX_QUANTITY / 2n });
    fc.assert(
      fc.property(
        bigint,
        bigint,
        fc.array(bigint, { minLength: 1, maxLength: 8 }),
        fc.array(bigint, { maxLength: 3 }),
        (principal, collateral, fractions, reserves) => {
          const input: LoanTerms = {
            ...terms(),
            principal: principal + 1n,
            interest: 0n,
            collateral,
            maxReserve: principal + 1n,
            protectors: reserves
              .map((reserve, index) => ({
                owner: key(index + 3),
                reserve: 1n + (reserve % (principal / 3n + 1n)),
                premium: BigInt(index),
              }))
              .slice(0, Number(principal < 3n ? principal : 3n)),
          };
          const origin = originate(input, 3070n, []);
          const before = origin.successor;
          assertVaults(origin.transfers, null, before);
          let current = before;
          let paidTotal = 0n;
          let collateralReleased = 0n;
          const reserveReleases = new Map(
            current.protectors.map(({ owner }) => [owner, 0n]),
          );
          for (const fraction of fractions) {
            const capacity = current.debt - 1n;
            if (capacity === 0n) {
              break;
            }
            const payment = 1n + (fraction % capacity);
            const split = partialRepay(current, payment, 1n);
            assertVaults(split.transfers, current, split.successor);
            expect(paid(split.transfers, "repayment", lender)).toBe(payment);
            for (const [owner, sum] of reserveReleases) {
              reserveReleases.set(
                owner,
                sum + paid(split.transfers, "reserve", owner),
              );
            }
            collateralReleased += paid(split.transfers, "collateral", borrower);
            paidTotal += payment;
            current = split.successor;
            expect(current.totalReserve).toBeLessThanOrEqual(current.debt);
            expect(current.collateral).toBeGreaterThan(0n);
          }
          const single = partialRepay(before, paidTotal, 1n);
          expect(single.successor).toEqual(current);
          expect(paid(single.transfers, "collateral", borrower)).toBe(
            collateralReleased,
          );
          for (const [owner, sum] of reserveReleases) {
            expect(paid(single.transfers, "reserve", owner)).toBe(sum);
          }
          const final = fullRepay(current);
          const defaulted = claimDefault(current);
          assertVaults(final.transfers, current, null);
          assertVaults(defaulted.transfers, current, null);
          expect(paid(final.transfers, "repayment", lender) + paidTotal).toBe(
            before.debt,
          );
          expect(
            paid(final.transfers, "collateral", borrower) + collateralReleased,
          ).toBe(collateral);
          expect(
            paid(defaulted.transfers, "reserve", lender) +
              [...reserveReleases.values()].reduce((a, b) => a + b, 0n),
          ).toBe(before.totalReserve);
        },
      ),
      seed,
    );
  });
});

describe("illustrative recovery and protector payoff", () => {
  function scenario(adaPrice = "0.07"): RiskScenario {
    return {
      debt: units(performing.debt),
      collateralLovelace: units(performing.collateral),
      assetDecimals: vectors.unit.settlementDecimals,
      adaPrice,
      tokenPrice: "1",
      haircut: "0",
      defaultProbability: "0.04",
      protectors: terms().protectors.map((protector) => ({
        remainingReserve: protector.reserve,
        premium: protector.premium,
        costs: "1",
      })),
    };
  }

  it.each(vectors.risk)(
    "calculates the MCP cash flows at ADA price $adaPrice",
    (vector) => {
      const result = simulateRisk(scenario(vector.adaPrice));
      expect(result.debtValue).toBe("1050");
      expect(result.unprotected.recovered).toBe(vector.unprotectedRecovery);
      expect(result.protected).toMatchObject({
        recovered: vector.protectedRecovery,
        shortfall: vector.protectedShortfall,
        overRecovery: vector.protectedOverRecovery,
      });
      expect(result.protectors).toEqual([
        {
          performing: "5",
          onDefault: "-95",
          expected: "1",
          breakEvenDefaultProbability: "0.06",
        },
        {
          performing: "8",
          onDefault: "-142",
          expected: "2",
          breakEvenDefaultProbability: "0.06",
        },
      ]);
    },
  );

  it("handles haircuts, non-unit prices, zero debt or reserve and invalid assumptions", () => {
    const input = { ...scenario(), haircut: "0.2", tokenPrice: "2.5" };
    const result = simulateRisk(input);
    expect(result.debtValue).toBe("2625");
    expect(result.unprotected.recovered).toBe("560");
    expect(result.protected.recovered).toBe("1185");
    expect(
      simulateRisk({ ...input, debt: 0n, protectors: [] }).protected.coverage,
    ).toBeNull();
    expect(
      simulateRisk({
        ...input,
        protectors: [{ remainingReserve: 0n, premium: 1n, costs: "0" }],
      }).protectors[0]?.breakEvenDefaultProbability,
    ).toBeNull();
    expect(
      simulateRisk({ ...input, tokenPrice: "0" }).protected.coverage,
    ).toBeNull();
    expect(() =>
      simulateRisk({ ...input, defaultProbability: "1.001" }),
    ).toThrow();
    expect(() => simulateRisk({ ...input, haircut: "-0.2" })).toThrow();
    expect(() => simulateRisk({ ...input, adaPrice: "1e3" })).toThrow();
    expect(() => simulateRisk({ ...input, debt: 1n })).toThrow(/bounds/);
  });
});
