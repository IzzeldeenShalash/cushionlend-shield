/**
 * Extend your loan: what refinancing an agreement into an open offer the
 * refinance flow accepts would give the borrower (more time, cash and a
 * collateral change) and what it costs, in exact integers.
 *
 * The figures follow the refinance cash flows (spec/ECONOMICS.md): the new
 * lender's principal P pays the remaining debt D to the current lender, the
 * borrower receives P − D, and then owes P + I on the new agreement, plus
 * any premiums the new terms require. Before network fees:
 *
 *   keepTotal  = D                               (owed here, by the current maturity)
 *   newTotal   = (P + I + premiums) − (P − D)    (= D + I + premiums)
 *   extraCost  = newTotal − keepTotal            (= I + premiums)
 *   extraTime  = new maturity − current maturity
 *
 * Interest is fixed and already inside D, and refinancing pays D in full,
 * so refinancing never lowers the total: it buys time and cash. The offer
 * shown is the one with the lowest extra cost per extra day of time.
 */
import { decimalText } from "./health.js";

export type ExtendLoan = {
  status: "active" | "closed";
  principalAsset: string;
  remainingDebt: string;
  remainingCollateralLovelace: string;
  maturityMs: string;
};

export type ExtendOffer = {
  ref: string;
  lane: "native" | "programmable";
  status: "open" | "spent";
  lender: string;
  asset: string;
  principal: string;
  interest: string;
  collateralLovelace: string;
  durationMs: string;
  expiryMs: string;
  minProtection: string;
  maxProtection: string;
  maxPremium: string;
  allowedBorrower: string | null;
};

/** Offers and commitments must outlive the signing window by a margin. */
export const EXPIRY_MARGIN_MS = 180_000n;
export const DAY_MS = 86_400_000n;

/** The flow's time rules, passed in from the screens that enforce them. */
export type RefinanceRules = {
  /** Signing headroom: the transaction's validity window. */
  windowMs: bigint;
  /** An offer must outlive the ledger time by at least this much. */
  expiryMarginMs: bigint;
};

const TICKER = "tUSDM";
const units = (value: string | bigint) =>
  `${BigInt(value).toLocaleString("en-US")} ${TICKER}`;

/**
 * Why an offer cannot replace this agreement, or null when it can. The
 * refinance screen lists these against each offer.
 */
export function incompatibility(
  loan: Pick<ExtendLoan, "principalAsset" | "remainingDebt">,
  offer: ExtendOffer,
  me: string | null,
): string | null {
  if (offer.lane !== "native")
    return "Programmable-lane offers are not refinanced here.";
  if (offer.status !== "open") return "This offer is no longer open.";
  if (offer.asset !== loan.principalAsset)
    return "This offer lends a different asset than this agreement.";
  if (BigInt(offer.principal) < BigInt(loan.remainingDebt))
    return `Insufficient funding: its principal ${units(offer.principal)} is below the remaining debt ${units(loan.remainingDebt)}.`;
  if (me && offer.lender === me)
    return "You cannot refinance into your own offer.";
  if (offer.allowedBorrower && offer.allowedBorrower !== me)
    return "This offer is reserved for another borrower.";
  return null;
}

/** Why no offer can replace this agreement now, or null when one may. */
export function loanBlocker(
  loan: ExtendLoan,
  nowMs: bigint,
  rules: RefinanceRules,
): string | null {
  if (loan.status !== "active") return "This agreement is closed.";
  if (nowMs + rules.windowMs > BigInt(loan.maturityMs))
    return "Refinance must complete before the current maturity.";
  return null;
}

/**
 * The flow's acceptance rules for one offer, beyond `incompatibility`: the
 * offer must not expire while the transaction is signed, and its
 * protection limits must be satisfiable for the new debt.
 */
export function offerBlocker(
  loan: ExtendLoan,
  offer: ExtendOffer,
  me: string | null,
  nowMs: bigint,
  rules: RefinanceRules,
): string | null {
  const reason = incompatibility(loan, offer, me);
  if (reason) return reason;
  if (BigInt(offer.expiryMs) <= nowMs + rules.expiryMarginMs)
    return "This offer expires too soon to accept.";
  const min = BigInt(offer.minProtection);
  if (
    min > BigInt(offer.maxProtection) ||
    min > BigInt(offer.principal) + BigInt(offer.interest)
  )
    return "Its protection limits cannot be met.";
  return null;
}

export type ExtendQuote = {
  ref: string;
  /** D: owed on this agreement, due by its maturity. */
  keepTotal: bigint;
  /** P + I: owed on the new agreement by its maturity. */
  newDebt: bigint;
  newInterest: bigint;
  /** P − D: paid to the borrower when the refinance confirms. */
  cashOut: bigint;
  /**
   * Premiums the new terms may require: the offer's cap when it requires
   * protection, nothing when protection is optional. An upper bound.
   */
  premiumCap: bigint;
  needsProtection: boolean;
  /** newDebt + premiumCap − cashOut: the net total if you extend. */
  newTotal: bigint;
  /** newTotal − keepTotal = interest + premiumCap; never negative. */
  extraCost: bigint;
  /** New collateral − current collateral, in lovelace (negative: released). */
  collateralChange: bigint;
  durationMs: bigint;
  currentMaturityMs: bigint;
  /** About now + duration; the transaction's start fixes it exactly. */
  newMaturityMs: bigint;
  /** newMaturityMs − currentMaturityMs; positive for a candidate. */
  extraTimeMs: bigint;
};

/** The figures for one offer, from the refinance cash flows. */
export function quote(
  loan: ExtendLoan,
  offer: ExtendOffer,
  nowMs: bigint,
): ExtendQuote {
  const debt = BigInt(loan.remainingDebt);
  const principal = BigInt(offer.principal);
  const interest = BigInt(offer.interest);
  const needsProtection = BigInt(offer.minProtection) > 0n;
  const premiumCap = needsProtection ? BigInt(offer.maxPremium) : 0n;
  const newDebt = principal + interest;
  const cashOut = principal - debt;
  const newTotal = newDebt + premiumCap - cashOut;
  const durationMs = BigInt(offer.durationMs);
  const currentMaturityMs = BigInt(loan.maturityMs);
  const newMaturityMs = nowMs + durationMs;
  return {
    ref: offer.ref,
    keepTotal: debt,
    newDebt,
    newInterest: interest,
    cashOut,
    premiumCap,
    needsProtection,
    newTotal,
    extraCost: newTotal - debt,
    collateralChange:
      BigInt(offer.collateralLovelace) -
      BigInt(loan.remainingCollateralLovelace),
    durationMs,
    currentMaturityMs,
    newMaturityMs,
    extraTimeMs: newMaturityMs - currentMaturityMs,
  };
}

export type ExtendResult =
  | { kind: "unavailable"; reason: string }
  | { kind: "none"; considered: number; compatible: number }
  | {
      kind: "candidate";
      best: ExtendQuote;
      /** Compatible offers that move the maturity later. */
      eligible: number;
      considered: number;
    };

/**
 * The stated rule: lowest extra cost per extra day of time (compared
 * exactly by cross-multiplying); ties go to the longer term, then less
 * collateral, then the offer reference.
 */
export function better(a: ExtendQuote, b: ExtendQuote): boolean {
  const l = a.extraCost * b.extraTimeMs;
  const r = b.extraCost * a.extraTimeMs;
  if (l !== r) return l < r;
  if (a.durationMs !== b.durationMs) return a.durationMs > b.durationMs;
  if (a.collateralChange !== b.collateralChange)
    return a.collateralChange < b.collateralChange;
  return a.ref < b.ref;
}

/**
 * The offer to extend into: among the offers the refinance flow accepts
 * that move the maturity later, the best by `better`.
 */
export function bestExtension(
  loan: ExtendLoan,
  offers: ExtendOffer[],
  me: string | null,
  nowMs: bigint,
  rules: RefinanceRules,
): ExtendResult {
  const blocked = loanBlocker(loan, nowMs, rules);
  if (blocked) return { kind: "unavailable", reason: blocked };
  let best: ExtendQuote | null = null;
  let compatible = 0;
  let eligible = 0;
  for (const o of offers) {
    if (offerBlocker(loan, o, me, nowMs, rules)) continue;
    compatible++;
    const q = quote(loan, o, nowMs);
    if (q.extraTimeMs <= 0n) continue;
    eligible++;
    if (!best || better(q, best)) best = q;
  }
  return best
    ? { kind: "candidate", best, eligible, considered: offers.length }
    : { kind: "none", considered: offers.length, compatible };
}

/** Extra cost per extra day, in tUSDM, rounded up to two places. */
export const perDayText = (q: ExtendQuote) =>
  decimalText(
    { num: q.extraCost * DAY_MS, den: q.extraTimeMs > 0n ? q.extraTimeMs : 1n },
    2,
    "up",
  );

/** The refinance screen with this offer chosen. */
export const reviewLink = (loanId: string, ref: string) =>
  `/app/loans/${loanId}/refinance?offer=${encodeURIComponent(ref)}`;
