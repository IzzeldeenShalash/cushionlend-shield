/**
 * The Treasury Desk report's figures, from the wallet's live agreements as
 * the chain index returns them. Totals follow the Portfolio page: debt
 * owed to or by the wallet and its own reserves, in the settlement asset of
 * the native lane only; other assets are listed but not added in.
 *
 * Self-contained (no imports), so it compiles on its own for unit tests.
 */

export type ReportLoan = {
  loanId: string;
  status: string;
  principalAsset: string;
  originalPrincipal: string;
  originalInterest: string;
  remainingDebt: string;
  remainingCollateralLovelace: string;
  maturityMs: string;
  protectors: {
    protector: string;
    remainingReserve: string;
    premiumPaid: string;
  }[];
};

export type ReportPositions = {
  paymentKeyHash: string;
  lending: ReportLoan[];
  borrowing: ReportLoan[];
  protecting: ReportLoan[];
};

export type ReportRole = "lender" | "borrower" | "protector";

export type PositionRow = {
  role: ReportRole;
  loanId: string;
  native: boolean;
  principal: bigint;
  interest: bigint;
  /** Debt still owed on the agreement. */
  debt: bigint;
  collateralLovelace: bigint;
  /** Reserves protecting the agreement, all protectors together. */
  protection: bigint;
  /** The wallet's own reserve, for a protector. */
  ownReserve: bigint;
  /** The wallet's own premium, for a protector. */
  ownPremium: bigint;
  maturityMs: number;
  status: "active" | "matured";
};

export type ReportSummary = {
  /** Debt owed to the wallet as a lender. */
  lent: bigint;
  /** Debt the wallet owes as a borrower. */
  borrowed: bigint;
  /** The wallet's own reserves committed as protection. */
  protected: bigint;
  /** Active positions in any role (one agreement may count in two roles). */
  active: number;
  /** Active positions maturing within the window, soonest first. */
  upcoming: PositionRow[];
  /** Active positions past maturity and not yet settled. */
  matured: number;
};

const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);

/** The wallet's active positions, soonest maturity first. */
export function positionRows(
  p: ReportPositions,
  nowMs: number | null,
  nativeUnit: string,
): PositionRow[] {
  const sets: [ReportRole, ReportLoan[]][] = [
    ["lender", p.lending],
    ["borrower", p.borrowing],
    ["protector", p.protecting],
  ];
  return sets
    .flatMap(([role, loans]) =>
      loans
        .filter((l) => l.status === "active")
        .map((l) => {
          const own = l.protectors.filter(
            (x) => x.protector === p.paymentKeyHash,
          );
          const maturityMs = Number(l.maturityMs);
          return {
            role,
            loanId: l.loanId,
            native: l.principalAsset === nativeUnit,
            principal: BigInt(l.originalPrincipal),
            interest: BigInt(l.originalInterest),
            debt: BigInt(l.remainingDebt),
            collateralLovelace: BigInt(l.remainingCollateralLovelace),
            protection: sum(
              l.protectors.map((x) => BigInt(x.remainingReserve)),
            ),
            ownReserve: sum(own.map((x) => BigInt(x.remainingReserve))),
            ownPremium: sum(own.map((x) => BigInt(x.premiumPaid))),
            maturityMs,
            status:
              nowMs !== null && nowMs >= maturityMs
                ? ("matured" as const)
                : ("active" as const),
          };
        }),
    )
    .sort(
      (a, b) =>
        a.maturityMs - b.maturityMs ||
        a.role.localeCompare(b.role) ||
        a.loanId.localeCompare(b.loanId),
    );
}

/** Totals, counts and the maturities due within `windowDays` of `nowMs`. */
export function reportSummary(
  rows: PositionRow[],
  nowMs: number | null,
  windowDays = 30,
): ReportSummary {
  const native = rows.filter((r) => r.native);
  const of = (role: ReportRole) => native.filter((r) => r.role === role);
  const horizon = nowMs === null ? null : nowMs + windowDays * 86_400_000;
  return {
    lent: sum(of("lender").map((r) => r.debt)),
    borrowed: sum(of("borrower").map((r) => r.debt)),
    protected: sum(of("protector").map((r) => r.ownReserve)),
    active: rows.length,
    upcoming:
      nowMs === null || horizon === null
        ? []
        : rows.filter((r) => r.maturityMs > nowMs && r.maturityMs <= horizon),
    matured: rows.filter((r) => r.status === "matured").length,
  };
}
