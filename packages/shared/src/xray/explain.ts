/**
 * Plain-language summary of a reviewed transaction, written before signing.
 *
 * It is built from the same expectation the X-Ray checks the final bytes
 * against (and, for an existing agreement, from that agreement's decoded
 * datum), so when the check finds no mismatch the summary describes the exact
 * transaction. Every number is formatted here, by code; an optional local
 * model may only reword the labelled facts, never supply figures.
 */
import { type PlainAbi, readAbi } from "./abi.js";
import type { LoanExpectation } from "./loan.js";
import type { MarketExpectation } from "./market.js";

/** One labelled figure or term the summary states. */
export type SummaryFact = { id: string; label: string; value: string };

export type TxSummary = {
  /** Short heading, for example "Post a lending offer". */
  title: string;
  /** Plain sentences, in reading order. */
  lines: string[];
  /** The figures and terms the lines use, for display and for rewording. */
  facts: SummaryFact[];
};

/** How amounts of the lane's principal asset are named. */
export type SummaryUnits = { ticker: string };

type Plain = { readonly [field: string]: PlainAbi };
const isPlain = (v: PlainAbi | Plain | undefined): v is Plain =>
  typeof v === "object" && v !== null && !Array.isArray(v);
function at(
  value: PlainAbi | Plain | undefined,
  path: string,
): PlainAbi | Plain | undefined {
  let cur = value;
  for (const name of path.split(".")) {
    if (!isPlain(cur)) return undefined;
    cur = cur[name];
  }
  return cur;
}
const big = (v: PlainAbi | Plain | undefined) =>
  typeof v === "bigint" ? v : 0n;
const list = (v: PlainAbi | Plain | undefined) =>
  (Array.isArray(v) ? v : []) as readonly PlainAbi[];

function agreement(cbor: string): Plain | null {
  try {
    const datum = readAbi("datum", cbor);
    if (isPlain(datum) && datum.kind === "Agreement" && isPlain(datum.value))
      return datum.value;
  } catch {
    // An unreadable datum leaves the summary to the parts it can state.
  }
  return null;
}

/** Exact ADA from lovelace, without trailing zeros: "8 ADA", "1.25 ADA". */
export function adaText(lovelace: bigint): string {
  const sign = lovelace < 0n ? "-" : "";
  const abs = lovelace < 0n ? -lovelace : lovelace;
  const whole = (abs / 1_000_000n).toLocaleString("en-US");
  const frac = (abs % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${sign}${whole}${frac ? `.${frac}` : ""} ADA`;
}

/** A whole-unit amount of the principal asset: "65,000 tUSDM". */
export function tokenText(amount: bigint, units: SummaryUnits): string {
  return `${amount.toLocaleString("en-US")} ${units.ticker}`;
}

/** A duration in the largest whole unit that fits: "30 days", "2 hours". */
export function durationText(ms: bigint): string {
  const minutes = ms / 60_000n;
  const plural = (n: bigint, unit: string) =>
    `${n.toLocaleString("en-US")} ${unit}${n === 1n ? "" : "s"}`;
  if (minutes < 120n) return plural(minutes, "minute");
  const hours = minutes / 60n;
  if (minutes % 60n === 0n && hours < 48n) return plural(hours, "hour");
  if (hours < 48n) return plural(minutes, "minute");
  const days = hours / 24n;
  return hours % 24n === 0n ? plural(days, "day") : plural(hours, "hour");
}

/** A POSIX-millisecond instant in UTC: "12 Dec 2026, 14:30 UTC". */
export function instantText(ms: bigint): string {
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return "an unreadable time";
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

class Builder {
  readonly facts: SummaryFact[] = [];
  readonly lines: string[] = [];
  /** Record a fact once and return its text, for use inside a sentence. */
  fact(id: string, label: string, value: string): string {
    if (!this.facts.some((f) => f.id === id))
      this.facts.push({ id, label, value });
    return value;
  }
  line(text: string) {
    this.lines.push(text);
  }
  done(title: string): TxSummary {
    return { title, lines: this.lines, facts: this.facts };
  }
}

/** Summary of a marketplace transaction: post or cancel an offer or a commitment. */
export function explainMarket(
  want: MarketExpectation,
  units: SummaryUnits,
): TxSummary {
  const b = new Builder();
  const tokens = (n: bigint) => tokenText(n, units);
  switch (want.action) {
    case "post-offer": {
      const t = want.terms;
      const principal = b.fact("principal", "Principal", tokens(t.principal));
      const term = b.fact("term", "Term", durationText(t.durationMs));
      const debt = b.fact(
        "debt",
        "Total repayment",
        tokens(t.principal + t.interest),
      );
      const interest = b.fact("interest", "Interest", tokens(t.interest));
      const collateral = b.fact(
        "collateral",
        "Borrower collateral",
        adaText(t.collateralAda),
      );
      b.line(`You offer to lend ${principal} for ${term}.`);
      b.line(
        `A borrower who accepts owes ${debt} in total (${interest} interest) and locks ${collateral} as collateral.`,
      );
      if (t.maxProtection === 0n) {
        b.line("The loan is taken without protection.");
      } else {
        const max = b.fact(
          "max-protection",
          "Most protection",
          tokens(t.maxProtection),
        );
        const premium = b.fact(
          "max-premium",
          "Most premium in total",
          tokens(t.maxPremium),
        );
        if (t.minProtection > 0n) {
          const min = b.fact(
            "min-protection",
            "Least protection",
            tokens(t.minProtection),
          );
          b.line(
            `The borrower must add protection reserves of ${min} to ${max} in total, paying protectors at most ${premium} in premiums.`,
          );
        } else {
          b.line(
            `The borrower may add protection reserves of up to ${max} in total, paying protectors at most ${premium} in premiums.`,
          );
        }
      }
      b.line(
        "If the loan is not repaid by maturity, you can claim the remaining collateral and any protection reserves.",
      );
      const expiry = b.fact(
        "offer-expiry",
        "Offer open until",
        instantText(t.expiryMs),
      );
      const deposit = b.fact(
        "deposit",
        "Offer deposit",
        adaText(t.depositLovelace),
      );
      b.line(
        `The offer can be accepted until ${expiry}, and you can cancel it at any time before it is taken. ${deposit} is held with it and returned to you.`,
      );
      if (t.allowedBorrower)
        b.line("Only the one borrower named in the offer can accept it.");
      return b.done("Post a lending offer");
    }
    case "post-protection": {
      const p = want.protection;
      const reserve = b.fact(
        "reserve",
        "Protection reserve",
        tokens(p.reserve),
      );
      const premium = b.fact("premium", "Premium", tokens(p.premium));
      b.line(
        `You commit a ${reserve} protection reserve to one lending offer, for a ${premium} premium the borrower pays when the loan starts.`,
      );
      b.line(
        "If the borrower repays, the reserve is released back to you as the debt is paid. If the borrower defaults, the lender claims your remaining reserve.",
      );
      const expiry = b.fact(
        "commitment-expiry",
        "Commitment open until",
        instantText(p.expiryMs),
      );
      const deposit = b.fact(
        "deposit",
        "Commitment deposit",
        adaText(p.depositLovelace),
      );
      b.line(
        `The commitment can be used until ${expiry}, and you can cancel it at any time before it is taken. ${deposit} is held with it and returned to you.`,
      );
      return b.done("Commit protection");
    }
    case "cancel-offer":
    case "cancel-protection": {
      const what =
        want.action === "cancel-offer"
          ? "lending offer"
          : "protection commitment";
      const ada = b.fact(
        "refund-ada",
        "ADA returned",
        adaText(want.locked.lovelace),
      );
      const parts = [ada];
      if (want.locked.principal > 0n)
        parts.unshift(
          b.fact(
            "refund-tokens",
            "Tokens returned",
            tokens(want.locked.principal),
          ),
        );
      b.line(
        `You cancel your ${what} and get back what it holds: ${parts.join(" and ")}.`,
      );
      b.line(
        "Nothing else in your wallet is spent apart from the network fee.",
      );
      return b.done(
        want.action === "cancel-offer"
          ? "Cancel a lending offer"
          : "Cancel a protection commitment",
      );
    }
  }
}

/** Summary of an agreement transaction: accept, refinance, repay, claim, partial or assign. */
export function explainLoan(
  want: LoanExpectation,
  units: SummaryUnits,
): TxSummary {
  const b = new Builder();
  const tokens = (n: bigint) => tokenText(n, units);
  switch (want.action) {
    case "accept":
    case "refinance": {
      const o = want.offer;
      const principal = b.fact("principal", "Principal", tokens(o.principal));
      const term = b.fact("term", "Term", durationText(o.durationMs));
      const debt = b.fact(
        "debt",
        "Total repayment",
        tokens(o.principal + o.interest),
      );
      const interest = b.fact("interest", "Interest", tokens(o.interest));
      const collateral = b.fact(
        "collateral",
        "Collateral",
        adaText(o.collateralAda),
      );
      const deposit = b.fact(
        "state-deposit",
        "State deposit",
        adaText(want.stateDeposit),
      );
      if (want.action === "refinance") {
        const old = agreement(want.old.cbor);
        if (old) {
          const remaining = b.fact(
            "old-debt",
            "Current debt paid off",
            tokens(big(at(old, "remaining_debt"))),
          );
          b.line(
            `You replace your current loan: ${remaining} of it is paid off from a new lender's ${principal}, and anything left over comes to you.`,
          );
        } else {
          b.line(
            `You replace your current loan with a new lender's ${principal}; the old debt is paid off from it and anything left over comes to you.`,
          );
        }
      } else {
        b.line(`You borrow ${principal} for ${term}.`);
      }
      b.line(
        `You owe ${debt} in total (${interest} interest), due ${term} after the loan starts.`,
      );
      b.line(
        want.action === "refinance"
          ? `The new loan holds ${collateral} of collateral and a ${deposit} state deposit: your current collateral carries over and you add any difference.`
          : `You lock ${collateral} as collateral and a ${deposit} state deposit, which comes back to you when the loan closes.`,
      );
      if (want.protections.length) {
        const reserves = b.fact(
          "reserves",
          "Protection reserves",
          tokens(want.protections.reduce((n, p) => n + p.reserve, 0n)),
        );
        const premiums = b.fact(
          "premiums",
          "Premiums you pay",
          tokens(want.protections.reduce((n, p) => n + p.premium, 0n)),
        );
        const count = b.fact(
          "protectors",
          "Protectors",
          String(want.protections.length),
        );
        b.line(
          `${count === "1" ? "One protector commits" : `${count} protectors commit`} ${reserves} of reserves in total. You pay ${premiums} in premiums now; premiums are not refunded, even if you repay early.`,
        );
      } else {
        b.line("The loan has no protection.");
      }
      b.line(
        "If you do not repay by maturity, the lender can claim your collateral and any protection reserves.",
      );
      return b.done(
        want.action === "refinance" ? "Refinance a loan" : "Take a loan",
      );
    }
    case "repay":
    case "partial":
    case "claim": {
      const loan = agreement(want.loan.cbor);
      if (!loan) {
        // Without the agreement's figures, state only what is certain.
        b.line(
          want.action === "claim"
            ? "You claim a loan that passed maturity unpaid: its remaining collateral and protection reserves come to you."
            : want.action === "partial"
              ? `You pay ${b.fact("payment", "Payment", tokens(want.payment))} towards your loan.`
              : "You repay the loan's remaining debt to the lender and get back your remaining collateral.",
        );
        b.line(
          "The agreement's current figures could not be read here; the X-Ray below still checks every output.",
        );
        return b.done(
          want.action === "claim"
            ? "Claim a defaulted loan"
            : want.action === "partial"
              ? "Repay part of a loan"
              : "Repay a loan",
        );
      }
      const debtNow = big(at(loan, "remaining_debt"));
      const collateralNow = big(at(loan, "remaining_collateral_ada"));
      const reservesNow = list(at(loan, "protectors")).reduce(
        (n: bigint, p) => n + big(at(p, "remaining_reserve")),
        0n,
      );
      if (want.action === "claim") {
        const ada = b.fact(
          "claim-ada",
          "Collateral claimed",
          adaText(collateralNow),
        );
        const reserves =
          reservesNow > 0n
            ? ` and ${b.fact("claim-reserves", "Reserves claimed", tokens(reservesNow))} of protection reserves`
            : "";
        b.line(
          `The loan passed maturity unpaid. As the lender, you claim the remaining collateral of ${ada}${reserves}.`,
        );
        b.line(
          "The agreement then closes and its deposits go back to their owners.",
        );
        return b.done("Claim a defaulted loan");
      }
      if (want.action === "partial") {
        const paid = b.fact("payment", "Payment", tokens(want.payment));
        const left = b.fact(
          "debt-after",
          "Debt after this payment",
          tokens(debtNow - want.payment),
        );
        b.line(
          `You pay ${paid} towards your loan, leaving ${left} to repay by maturity.`,
        );
        b.line(
          "Part of your collateral is released to you, and part of each protector's reserve is released to them, in proportion to the debt paid.",
        );
        return b.done("Repay part of a loan");
      }
      const debt = b.fact("debt", "Debt repaid", tokens(debtNow));
      const ada = b.fact(
        "collateral",
        "Collateral returned",
        adaText(collateralNow),
      );
      b.line(
        `You repay the remaining ${debt} to the lender and get back your ${ada} collateral.`,
      );
      b.line(
        "Protectors get their reserves back, the agreement closes and its deposits go back to their owners.",
      );
      return b.done("Repay a loan");
    }
    case "assign": {
      const price = b.fact("purchase", "Purchase price", tokens(want.purchase));
      const role =
        want.position.kind === "lender"
          ? "lender position"
          : "protector position";
      b.line(
        want.funder
          ? `You buy the ${role} in an existing loan for ${price}; from then on its repayments or claims are yours.`
          : `You consent to selling the ${role} in an existing loan for ${price}; the buyer pays and takes over its repayments or claims.`,
      );
      b.line("The loan's terms, debt and maturity do not change.");
      return b.done("Transfer a loan position");
    }
  }
}
