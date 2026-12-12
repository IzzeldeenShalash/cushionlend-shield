/**
 * "Explain my loan": one agreement in plain words, built only from its own
 * on-chain fields. Every figure is exact integer maths (bigint) on those
 * fields; no model writes any part of it, so it reads the same with the
 * local AI off. The rules it describes are the protocol's
 * (spec/PROTOCOL_SPEC.md, spec/ECONOMICS.md, spec/PRODUCT_SPEC.md):
 *
 * - full and partial repayment and refinancing must be confirmed entirely
 *   before maturity, and only the borrower may do them;
 * - a partial payment is at least one base unit and strictly below the
 *   debt; collateral left is ceil(C0 × D′ ÷ D0), each reserve
 *   floor(R0 × D′ ÷ D0); the deadline and terms do not change;
 * - from maturity on only the lender's claim remains: one output pays the
 *   lender the remaining collateral and the remaining reserves in kind, and
 *   deposits go back to their owners; there is no oracle and no
 *   price-triggered liquidation;
 * - the borrower pays the protectors' premiums at the start and they keep
 *   them; repayment or refinancing returns each reserve to its protector.
 *
 * Self-contained (no app imports) so the unit tests run the compiled file.
 */

export type ExplainAgreement = {
  loanId: string;
  status: "active" | "closed";
  protectors: {
    protector: string;
    originalReserve: string;
    remainingReserve: string;
    premiumPaid: string;
  }[];
  originalPrincipal: string;
  originalInterest: string;
  remainingDebt: string;
  remainingCollateralLovelace: string;
  maturityMs: string;
};

export type ExplainRole = "borrower" | "lender" | "protector" | null;

export type ExplainState = "closed" | "unknown" | "running" | "matured";

export type ExplainSection = {
  id: "owed" | "maturity" | "partial" | "refinance" | "protectors" | "next";
  title: string;
  lines: string[];
};

export type Explanation = {
  state: ExplainState;
  headline: string;
  sections: ExplainSection[];
  /** The exact figures the words were built from. */
  figures: {
    remainingDebt: bigint;
    originalDebt: bigint;
    repaid: bigint;
    collateralLovelace: bigint;
    reserveTotal: bigint;
    premiumTotal: bigint;
    /** Largest partial payment allowed now (D − 1), or null if none is. */
    partialMax: bigint | null;
    /** Ledger time to maturity (negative once matured), or null. */
    msLeft: bigint | null;
  };
  note: string;
};

/** Thousands separators on an exact integer, without locale data. */
export function grouped(value: bigint): string {
  const sign = value < 0n ? "-" : "";
  const digits = (value < 0n ? -value : value).toString();
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "2,100 tUSDM": base units of the principal asset. */
export function tokens(value: bigint, ticker: string): string {
  return `${grouped(value)} ${ticker}`;
}

/** Exact ADA from lovelace with trailing zero decimals dropped: "20.5 ADA". */
export function adaText(lovelace: bigint): string {
  const whole = lovelace / 1_000_000n;
  const frac = (lovelace % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${grouped(whole)}${frac ? `.${frac}` : ""} ADA`;
}

/** "2026-12-19 14:30 UTC" (seconds only when they are not zero). */
export function utcText(ms: bigint): string {
  const iso = new Date(Number(ms)).toISOString().slice(0, 19).replace("T", " ");
  return `${iso.endsWith(":00") ? iso.slice(0, 16) : iso} UTC`;
}

const MINUTE = 60_000n;
const HOUR = 60n * MINUTE;
const DAY = 24n * HOUR;

/** A span of ledger time, rounded down: "24 days", "20 hours", "1 minute". */
export function spanText(ms: bigint): string {
  const abs = ms < 0n ? -ms : ms;
  const unit = (n: bigint, word: string) =>
    `${grouped(n)} ${word}${n === 1n ? "" : "s"}`;
  if (abs >= 2n * DAY) return unit(abs / DAY, "day");
  if (abs >= HOUR) return unit(abs / HOUR, "hour");
  if (abs >= MINUTE) return unit(abs / MINUTE, "minute");
  return "under a minute";
}

export function explainState(
  loan: Pick<ExplainAgreement, "status" | "maturityMs">,
  nowMs: bigint | null,
): ExplainState {
  if (loan.status !== "active") return "closed";
  if (nowMs === null) return "unknown";
  return nowMs >= BigInt(loan.maturityMs) ? "matured" : "running";
}

/** The plain-words explanation of one agreement for the given role. */
export function explainAgreement(
  loan: ExplainAgreement,
  options: {
    role: ExplainRole;
    /** Ledger time now, POSIX milliseconds; null while it is unknown. */
    nowMs: bigint | null;
    /** The viewer's payment key, to show a protector their own share. */
    me?: string | null;
    ticker?: string;
  },
): Explanation {
  const { role, nowMs, me = null, ticker = "tUSDM" } = options;
  const t = (v: bigint) => tokens(v, ticker);
  const debt = BigInt(loan.remainingDebt);
  const principal = BigInt(loan.originalPrincipal);
  const interest = BigInt(loan.originalInterest);
  const originalDebt = principal + interest;
  const repaid = originalDebt > debt ? originalDebt - debt : 0n;
  const collateral = BigInt(loan.remainingCollateralLovelace);
  const maturity = BigInt(loan.maturityMs);
  const reserveTotal = loan.protectors.reduce(
    (n, p) => n + BigInt(p.remainingReserve),
    0n,
  );
  const premiumTotal = loan.protectors.reduce(
    (n, p) => n + BigInt(p.premiumPaid),
    0n,
  );
  const state = explainState(loan, nowMs);
  const msLeft = nowMs === null ? null : maturity - nowMs;
  const open = state === "running" || state === "unknown";
  const partialMax = open && debt > 1n ? debt - 1n : null;
  const due = utcText(maturity);
  const inAbout =
    state === "running" && msLeft !== null
      ? `, in about ${spanText(msLeft)}`
      : "";
  const ago =
    state === "matured" && msLeft !== null ? ` (${spanText(msLeft)} ago)` : "";
  const count = loan.protectors.length;
  const share =
    role === "protector" && me
      ? (loan.protectors.find((p) => p.protector === me) ?? null)
      : null;
  const protectorsWord = `${count} ${count === 1 ? "protector" : "protectors"}`;
  const claimable =
    reserveTotal > 0n
      ? `the remaining collateral (${adaText(collateral)}) and the protectors' remaining reserves (${t(reserveTotal)})`
      : `the remaining collateral (${adaText(collateral)})`;

  const headline = (() => {
    if (state === "closed")
      return "This agreement is closed: nothing more is owed under it.";
    if (state === "matured")
      return role === "borrower"
        ? `This loan matured on ${due}${ago} with ${t(debt)} unpaid. It can no longer be repaid; the lender may claim ${claimable}.`
        : role === "lender"
          ? `The borrower did not repay ${t(debt)} by maturity on ${due}. You may now claim ${claimable}.`
          : `This loan matured on ${due} with ${t(debt)} unpaid. The lender may claim ${claimable}.`;
    if (role === "borrower")
      return `You owe ${t(debt)}. Repay it before ${due}${inAbout}.`;
    if (role === "lender")
      return `You are owed ${t(debt)}, due before ${due}${inAbout}.`;
    if (role === "protector")
      return `${share ? `Your reserve of ${t(BigInt(share.remainingReserve))}` : "Your reserve"} backs this loan until it is repaid or claimed. The borrower owes ${t(debt)}, due before ${due}${inAbout}.`;
    return `The borrower owes the lender ${t(debt)}, due before ${due}${inAbout}.`;
  })();

  const sections: ExplainSection[] = [];
  if (state === "closed") {
    sections.push({
      id: "owed",
      title: "What happened",
      lines: [
        "It was settled on chain: repaid in full, refinanced into a new agreement or claimed by the lender. Its history below shows which.",
        "Nothing stays locked under a closed agreement; every payout went out in its closing transaction.",
      ],
    });
  } else {
    const owed = [
      `Remaining debt: ${t(debt)}. At the start it was ${t(originalDebt)}: ${t(principal)} principal plus ${t(interest)} interest.`,
    ];
    if (repaid > 0n)
      owed.push(`Already repaid by partial payments: ${t(repaid)}.`);
    owed.push(
      state === "matured"
        ? `Deadline: ${due} by ledger time${ago}. It has passed.`
        : `Deadline: the repayment must be confirmed on chain before ${due} by ledger time${inAbout}.`,
    );
    owed.push(
      `Collateral locked: ${adaText(collateral)}, held by the protocol's validator. It goes back to the borrower when the debt is repaid in full.`,
    );
    sections.push({
      id: "owed",
      title: "What is owed and by when",
      lines: owed,
    });

    sections.push({
      id: "maturity",
      title:
        state === "matured"
          ? "Now that it has matured"
          : "If it is not repaid by maturity",
      lines: [
        "There is no price oracle and no liquidation: ADA's price never triggers anything, before or after maturity. Nothing happens on its own.",
        `From maturity on the borrower can no longer repay. The lender may claim: one transaction, signed by the lender, pays them ${claimable} in kind, as they are, without converting them.`,
        "The refundable deposits go back to whoever paid them, and the agreement closes.",
        `What the claim is worth depends on ADA's price at the time, so it can be less or more than the ${t(debt)} owed.`,
      ],
    });

    if (open) {
      sections.push({
        id: "partial",
        title: "Paying part of it",
        lines: [
          partialMax !== null
            ? `Before maturity the borrower may repay any part from ${t(1n)} up to ${t(partialMax)} (less than the whole debt). Each part goes straight to the lender.`
            : `Only ${t(debt)} is left, the smallest amount there is, so only full repayment remains.`,
          "Collateral is released in proportion: what stays locked is the original collateral times the remaining debt divided by the original debt, rounded up. Protector reserves shrink the same way, rounded down.",
          "The maturity date and the original terms do not change: whatever is left is still due before maturity.",
        ],
      });
      sections.push({
        id: "refinance",
        title: "Refinancing",
        lines: [
          `Before maturity the borrower can replace this loan with a fresh offer in one transaction. The new principal must cover the ${t(debt)} still owed: the lender is paid in full and any surplus goes to the borrower.`,
          count > 0
            ? "The current reserves go back to their protectors, and the existing collateral moves into the new loan; the borrower adds any shortfall or gets the excess back."
            : "The existing collateral moves into the new loan; the borrower adds any shortfall or gets the excess back.",
        ],
      });
    }

    sections.push({
      id: "protectors",
      title: "The protectors' role",
      lines:
        count > 0
          ? [
              `${protectorsWord} back this loan with ${t(reserveTotal)} of reserve in total. The borrower paid them ${t(premiumTotal)} in premiums at the start, and they keep it.`,
              ...(share
                ? [
                    `Your share: a reserve of ${t(BigInt(share.remainingReserve))} (${t(BigInt(share.originalReserve))} at the start) and a premium of ${t(BigInt(share.premiumPaid))}, already paid to you.`,
                  ]
                : []),
              "If the loan is repaid in full or refinanced, each reserve goes back to its protector.",
              "If it is not repaid by maturity, the lender may claim the reserves along with the collateral: that is the cover the lender gets.",
            ]
          : [
              "No protectors back this loan. If it is not repaid by maturity, the lender's recovery is the collateral alone.",
            ],
    });

    const next =
      role === "borrower"
        ? state === "matured"
          ? "Nothing: only the lender's claim remains."
          : `Repay in full, repay part or refinance from the Actions panel, before ${due}.`
        : role === "lender"
          ? state === "matured"
            ? "Claim the collateral and reserves from the Actions panel."
            : `Wait for repayment. Your claim opens at maturity, ${due}, only if the debt is still unpaid.`
          : role === "protector"
            ? "Nothing: your reserve comes back on repayment or refinancing, or goes to the lender on a claim."
            : "You hold no role in this agreement: only its borrower and lender can act on it.";
    sections.push({ id: "next", title: "What you can do now", lines: [next] });
  }

  return {
    state,
    headline,
    sections,
    figures: {
      remainingDebt: debt,
      originalDebt,
      repaid,
      collateralLovelace: collateral,
      reserveTotal,
      premiumTotal,
      partialMax,
      msLeft,
    },
    note: "Built from this agreement's on-chain state as last indexed, with exact figures. An explanation of the rules, not financial advice.",
  };
}
