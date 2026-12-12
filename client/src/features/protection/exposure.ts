/**
 * A protector's exposure: the reserves it has at risk on active loans,
 * grouped by borrower and by time to maturity, with concentration
 * warnings and the worst case if its largest borrower defaults.
 *
 * Exact integer math on base units (bigint). Shares are basis points,
 * rounded down. Premiums are already paid to the protector and stay with
 * it whatever happens to the loan (spec/ECONOMICS.md); a default costs the
 * remaining reserve. Pure: the caller passes ledger time.
 */

export const DAY_MS = 86_400_000n;
/** A borrower holding more than this share of reserves at risk is flagged. */
export const CONCENTRATION_BPS = 4_000n;

export type ExposureLoan = {
  loanId: string;
  borrower: string;
  /** POSIX milliseconds. */
  maturityMs: string;
  /** False for loans in another asset; those are counted, not summed. */
  native: boolean;
  /** The protector's own remaining reserve on the loan, base units. */
  reserve: bigint;
  /** Premiums the loan paid the protector, base units. */
  premium: bigint;
};

export type WindowId = "matured" | "week" | "month" | "quarter" | "later";

export const WINDOWS: readonly { id: WindowId; label: string }[] = [
  { id: "matured", label: "Past maturity" },
  { id: "week", label: "Within 7 days" },
  { id: "month", label: "8 to 30 days" },
  { id: "quarter", label: "31 to 90 days" },
  { id: "later", label: "After 90 days" },
];

export type BorrowerExposure = {
  borrower: string;
  loans: number;
  reserve: bigint;
  premium: bigint;
  shareBps: bigint;
  concentrated: boolean;
};

export type WindowExposure = {
  id: WindowId;
  label: string;
  loans: number;
  reserve: bigint;
  shareBps: bigint;
};

export type ExposureWarning =
  | {
      kind: "concentration";
      borrower: string;
      shareBps: bigint;
      reserve: bigint;
    }
  | { kind: "matured"; loans: number; reserve: bigint };

export type Exposure = {
  /** Reserves at risk, native asset only. */
  total: bigint;
  premiums: bigint;
  /** Premiums as basis points of reserves at risk; null with nothing at risk. */
  premiumBps: bigint | null;
  loans: number;
  /** Loans in another asset, left out of the sums. */
  otherAsset: number;
  borrowers: BorrowerExposure[];
  windows: WindowExposure[];
  warnings: ExposureWarning[];
  /** If the borrower with the most at risk defaults on every loan. */
  worst: {
    borrower: string;
    loss: bigint;
    premiumsKept: bigint;
    /** Premiums kept minus the reserve lost: negative is a net loss. */
    net: bigint;
    /** Reserves still at risk with the other borrowers. */
    remaining: bigint;
    shareBps: bigint;
  } | null;
};

/** part / whole in basis points, rounded down; 0 for an empty whole. */
export const bps = (part: bigint, whole: bigint) =>
  whole > 0n ? (part * 10_000n) / whole : 0n;

/** Basis points as a percentage with two decimals, e.g. "40.00%". */
export const bpsText = (b: bigint) =>
  `${b / 100n}.${(b % 100n).toString().padStart(2, "0")}%`;

export function windowOf(maturityMs: bigint, nowMs: bigint): WindowId {
  const left = maturityMs - nowMs;
  if (left <= 0n) return "matured";
  if (left <= 7n * DAY_MS) return "week";
  if (left <= 30n * DAY_MS) return "month";
  if (left <= 90n * DAY_MS) return "quarter";
  return "later";
}

export function exposure(
  loans: readonly ExposureLoan[],
  nowMs: bigint,
  thresholdBps = CONCENTRATION_BPS,
): Exposure {
  const native = loans.filter((l) => l.native);
  const total = native.reduce((a, l) => a + l.reserve, 0n);
  const premiums = native.reduce((a, l) => a + l.premium, 0n);

  const by = new Map<
    string,
    { loans: number; reserve: bigint; premium: bigint }
  >();
  for (const l of native) {
    const b = by.get(l.borrower) ?? { loans: 0, reserve: 0n, premium: 0n };
    b.loans++;
    b.reserve += l.reserve;
    b.premium += l.premium;
    by.set(l.borrower, b);
  }
  const borrowers = [...by]
    .map(([borrower, b]) => ({
      borrower,
      ...b,
      shareBps: bps(b.reserve, total),
      // Exact: reserve / total > threshold / 10,000.
      concentrated: total > 0n && b.reserve * 10_000n > total * thresholdBps,
    }))
    .sort((a, b) =>
      a.reserve !== b.reserve
        ? a.reserve > b.reserve
          ? -1
          : 1
        : a.borrower < b.borrower
          ? -1
          : a.borrower > b.borrower
            ? 1
            : 0,
    );

  const windows = WINDOWS.map(({ id, label }) => {
    const inside = native.filter(
      (l) => windowOf(BigInt(l.maturityMs), nowMs) === id,
    );
    const reserve = inside.reduce((a, l) => a + l.reserve, 0n);
    return {
      id,
      label,
      loans: inside.length,
      reserve,
      shareBps: bps(reserve, total),
    };
  });

  const warnings: ExposureWarning[] = borrowers
    .filter((b) => b.concentrated)
    .map((b) => ({
      kind: "concentration" as const,
      borrower: b.borrower,
      shareBps: b.shareBps,
      reserve: b.reserve,
    }));
  const matured = windows[0] as WindowExposure;
  if (matured.loans > 0 && matured.reserve > 0n)
    warnings.push({
      kind: "matured",
      loans: matured.loans,
      reserve: matured.reserve,
    });

  const top = borrowers[0];
  const worst =
    top && top.reserve > 0n
      ? {
          borrower: top.borrower,
          loss: top.reserve,
          premiumsKept: top.premium,
          net: top.premium - top.reserve,
          remaining: total - top.reserve,
          shareBps: top.shareBps,
        }
      : null;

  return {
    total,
    premiums,
    premiumBps: total > 0n ? bps(premiums, total) : null,
    loans: native.length,
    otherAsset: loans.length - native.length,
    borrowers,
    windows,
    warnings,
    worst,
  };
}
