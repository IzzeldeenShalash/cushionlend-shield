/**
 * Refinance saver: what the borrower still owes on an agreement against the
 * cheapest open offer the refinance flow would accept, in exact integers.
 *
 * The comparison follows the refinance cash flows (spec/ECONOMICS.md): the
 * new lender's principal P pays the current remaining debt D to the current
 * lender, the borrower receives P − D, and then owes P + I on the new
 * agreement, plus any premiums the new terms require. So, before network
 * fees:
 *
 *   keepTotal      = D                         (owed here, by the current maturity)
 *   refinanceTotal = (P + I + premiums) − (P − D)
 *   saving         = keepTotal − refinanceTotal
 *
 * The protocol's interest is fixed and already inside D, and refinancing
 * pays D to the current lender in full, so the saving works out to
 * −(I + premiums): refinancing buys time and cash, never a lower total. The
 * saving is still computed from the flows, not assumed, so a card can only
 * claim a saving the flows show.
 */

export type SaverLoan = {
  status: "active" | "closed";
  principalAsset: string;
  remainingDebt: string;
  remainingCollateralLovelace: string;
  maturityMs: string;
};

export type SaverOffer = {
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
  loan: Pick<SaverLoan, "principalAsset" | "remainingDebt">,
  offer: SaverOffer,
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
  loan: SaverLoan,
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
  loan: SaverLoan,
  offer: SaverOffer,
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

export type RefinanceQuote = {
  ref: string;
  /** D: still owed on this agreement, due by its maturity. */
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
  /** newDebt + premiumCap − cashOut. */
  refinanceTotal: bigint;
  /** keepTotal − refinanceTotal; a saving only when positive. */
  saving: bigint;
  /** New collateral − current collateral, in lovelace (negative: released). */
  collateralChange: bigint;
  durationMs: bigint;
  /** About now + duration; the transaction's start fixes it exactly. */
  newMaturityMs: bigint;
};

/** The comparison for one offer, from the refinance cash flows. */
export function quote(
  loan: SaverLoan,
  offer: SaverOffer,
  nowMs: bigint,
): RefinanceQuote {
  const debt = BigInt(loan.remainingDebt);
  const principal = BigInt(offer.principal);
  const interest = BigInt(offer.interest);
  const needsProtection = BigInt(offer.minProtection) > 0n;
  const premiumCap = needsProtection ? BigInt(offer.maxPremium) : 0n;
  const newDebt = principal + interest;
  const cashOut = principal - debt;
  const refinanceTotal = newDebt + premiumCap - cashOut;
  const durationMs = BigInt(offer.durationMs);
  return {
    ref: offer.ref,
    keepTotal: debt,
    newDebt,
    newInterest: interest,
    cashOut,
    premiumCap,
    needsProtection,
    refinanceTotal,
    saving: debt - refinanceTotal,
    collateralChange:
      BigInt(offer.collateralLovelace) -
      BigInt(loan.remainingCollateralLovelace),
    durationMs,
    newMaturityMs: nowMs + durationMs,
  };
}

export type SaverResult =
  | { kind: "unavailable"; reason: string }
  | { kind: "none"; considered: number }
  | {
      kind: "candidate";
      best: RefinanceQuote;
      eligible: number;
      considered: number;
    };

/** Cheapest total first; then the longer term, less collateral, then ref. */
function better(a: RefinanceQuote, b: RefinanceQuote): boolean {
  if (a.refinanceTotal !== b.refinanceTotal)
    return a.refinanceTotal < b.refinanceTotal;
  if (a.durationMs !== b.durationMs) return a.durationMs > b.durationMs;
  if (a.collateralChange !== b.collateralChange)
    return a.collateralChange < b.collateralChange;
  return a.ref < b.ref;
}

/** The cheapest offer the refinance flow would accept for this borrower. */
export function bestRefinance(
  loan: SaverLoan,
  offers: SaverOffer[],
  me: string | null,
  nowMs: bigint,
  rules: RefinanceRules,
): SaverResult {
  const blocked = loanBlocker(loan, nowMs, rules);
  if (blocked) return { kind: "unavailable", reason: blocked };
  let best: RefinanceQuote | null = null;
  let eligible = 0;
  for (const o of offers) {
    if (offerBlocker(loan, o, me, nowMs, rules)) continue;
    eligible++;
    const q = quote(loan, o, nowMs);
    if (!best || better(q, best)) best = q;
  }
  return best
    ? { kind: "candidate", best, eligible, considered: offers.length }
    : { kind: "none", considered: offers.length };
}

/** Whether to show "Refinance and save": only for a strictly positive saving. */
export const saves = (r: SaverResult): boolean =>
  r.kind === "candidate" && r.best.saving > 0n;

/** The refinance screen with this offer chosen. */
export const reviewLink = (loanId: string, ref: string) =>
  `/app/loans/${loanId}/refinance?offer=${encodeURIComponent(ref)}`;
