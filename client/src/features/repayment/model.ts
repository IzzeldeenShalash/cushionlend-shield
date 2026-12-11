import { partialStep, readAbi } from "@cushionlend/shared/xray";
import type { LoanView } from "../loans/model";

export type Mode = "full" | "partial" | "claim";

/** Signing headroom: the validity window is the tip plus 120 slots. */
export const WINDOW_MS = 120_000n;

export type Release = {
  to: "lender" | "borrower" | "protector";
  key: string;
  tokens: bigint;
  lovelace: bigint;
  note: string;
};

type Plain = { [k: string]: unknown };

/**
 * The exact payouts an action makes, computed from the live datum by the
 * validator's own formulas. The X-Ray then demands these same amounts.
 */
export function releases(
  loan: LoanView,
  mode: Mode,
  payment = 0n,
): { items: Release[]; next?: { debt: bigint; collateral: bigint } } {
  const debt = BigInt(loan.remainingDebt);
  const collateral = BigInt(loan.remainingCollateralLovelace);
  const datum = readAbi("datum", loan.datumCbor) as unknown as {
    value: Plain;
  };
  const deposits = ((datum.value.deposits as Plain[]) ?? []).map((d) => ({
    key: (d.owner as Plain).payment_key_hash as string,
    lovelace: d.lovelace as bigint,
  }));
  const refunds: Release[] = deposits.map((d) => ({
    to: d.key === loan.borrower ? "borrower" : "lender",
    key: d.key,
    tokens: 0n,
    lovelace: d.lovelace,
    note: "state deposit refund",
  }));
  if (mode === "full")
    return {
      items: [
        {
          to: "lender",
          key: loan.lender,
          tokens: debt,
          lovelace: 0n,
          note: "repayment",
        },
        {
          to: "borrower",
          key: loan.borrower,
          tokens: 0n,
          lovelace: collateral,
          note: "collateral returned",
        },
        ...loan.protectors
          .filter((p) => BigInt(p.remainingReserve) > 0n)
          .map((p) => ({
            to: "protector" as const,
            key: p.protector,
            tokens: BigInt(p.remainingReserve),
            lovelace: 0n,
            note: "reserve returned",
          })),
        ...refunds,
      ],
    };
  if (mode === "claim") {
    const reserve = loan.protectors.reduce(
      (n, p) => n + BigInt(p.remainingReserve),
      0n,
    );
    return {
      items: [
        {
          to: "lender",
          key: loan.lender,
          tokens: reserve,
          lovelace: collateral,
          note: "collateral and remaining reserves",
        },
        ...refunds,
      ],
    };
  }
  const step = partialStep(datum.value as never, payment);
  return {
    items: [
      {
        to: "lender",
        key: loan.lender,
        tokens: payment,
        lovelace: 0n,
        note: "partial repayment",
      },
      ...(collateral - step.collateral > 0n
        ? [
            {
              to: "borrower" as const,
              key: loan.borrower,
              tokens: 0n,
              lovelace: collateral - step.collateral,
              note: "collateral released",
            },
          ]
        : []),
      ...loan.protectors
        .map((p, i) => ({
          to: "protector" as const,
          key: p.protector,
          tokens: BigInt(p.remainingReserve) - (step.reserves[i] ?? 0n),
          lovelace: 0n,
          note: "reserve released",
        }))
        .filter((r) => r.tokens > 0n),
    ],
    next: { debt: step.debt, collateral: step.collateral },
  };
}

/** Why an action is closed now, or null when it may be built. */
export function blocked(
  loan: LoanView,
  mode: Mode,
  role: "borrower" | "lender" | "protector" | null,
  nowMs: bigint | null,
): string | null {
  if (loan.status !== "active") return "This agreement is closed.";
  if (nowMs === null) return "Waiting for ledger time.";
  const maturity = BigInt(loan.maturityMs);
  if (mode === "claim") {
    if (role !== "lender") return "Only the lender can claim.";
    if (nowMs < maturity)
      return "Claims open at maturity; the ledger rejects an earlier claim.";
    return null;
  }
  if (role !== "borrower") return "Only the borrower can repay.";
  if (nowMs + WINDOW_MS > maturity)
    return nowMs >= maturity
      ? "The agreement has matured; repayment is no longer accepted."
      : "Too close to maturity to repay safely; the transaction would expire at the boundary.";
  return null;
}
