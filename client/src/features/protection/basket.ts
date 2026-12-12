/**
 * "Protect a basket": spread a protector's budget across open lender offers
 * that accept protection. Pure and deterministic: the same offers and inputs
 * give the same suggestion, whatever order the offers arrive in.
 *
 * Each suggestion is one ordinary commitment the protector still reviews and
 * signs on its own; nothing here builds or signs anything. A commitment only
 * earns its premium if the borrower accepts the offer with it (premiums are
 * paid upfront at origination); until then the reserve stays locked and can
 * be cancelled.
 *
 * Limits respected for every offer (spec/ECONOMICS.md, borrow selection):
 * - the reserve is at least max(1, minProtection), so the commitment alone
 *   can meet the lender's minimum;
 * - the reserve is at most the offer's open room: maxProtection minus the
 *   reserves other protectors already committed to it (the lender accepts at
 *   most maxProtection in total), and at most the per-loan cap;
 * - the premium asked is the offer's disclosed rate, floor(reserve ×
 *   maxPremium ÷ maxProtection), so it never exceeds maxPremium and
 *   commitments at that rate together stay within the lender's premium cap;
 * - the protector's own offers, offers restricted to the protector as
 *   borrower, offers it already committed to (one commitment per provider),
 *   and offers about to expire are left out.
 * The total reserve never exceeds the budget.
 */

export type BasketOffer = {
  ref: string;
  lender: string;
  allowedBorrower: string | null;
  durationMs: string;
  expiryMs: string;
  principal: string;
  minProtection: string;
  maxProtection: string;
  maxPremium: string;
};

export type BasketInput = {
  offers: readonly BasketOffer[];
  /** Total reserve the protector is willing to lock, in principal units. */
  budget: bigint;
  /** Optional most reserve for any one loan. */
  perLoanCap?: bigint | null;
  /** Reserve other protectors already committed, by offer ref. */
  committed?: ReadonlyMap<string, bigint>;
  /** Offers to leave out, with the reason shown to the user. */
  exclude?: ReadonlyMap<string, string>;
  /** The protector's payment key hash. */
  me?: string | null;
  /** Ledger time now. */
  nowMs: bigint;
  /** An offer must stay open at least this long to be suggested. */
  minLifeMs?: bigint;
  /** Most commitments to suggest (each is reviewed and signed separately). */
  maxItems?: number;
};

export type TermBucket = "week" | "month" | "quarter" | "longer";

export type BasketItem = {
  offer: BasketOffer;
  reserve: bigint;
  premium: bigint;
  /** The named borrower, or null when any borrower may accept the offer. */
  borrower: string | null;
  term: TermBucket;
  /** The reserve still open on the offer before this commitment. */
  room: bigint;
};

export type Basket = {
  items: BasketItem[];
  totalReserve: bigint;
  /** Premium income if every commitment is accepted, paid upfront. */
  totalPremium: bigint;
  /** totalPremium ÷ totalReserve in basis points, rounded down. */
  premiumBps: bigint | null;
  /** Distinct borrowers the offers name. */
  namedBorrowers: number;
  /** Commitments on offers any borrower may accept (borrower not yet known). */
  openBorrowers: number;
  distinctLenders: number;
  distinctTerms: number;
  /** All chosen borrowers default: every reserve is lost. */
  worstCaseLoss: bigint;
  /** Premiums kept minus reserves lost, in that worst case. */
  worstCaseNet: bigint;
  /** Budget left unallocated. */
  unspent: bigint;
  /** Offers considered and left out, with why. */
  skipped: { ref: string; reason: string }[];
};

export const DEFAULT_MIN_LIFE_MS = 3_600_000n;
export const DEFAULT_MAX_ITEMS = 6;
const DAY = 86_400_000n;

export function termBucket(durationMs: string): TermBucket {
  const d = BigInt(durationMs);
  if (d <= 7n * DAY) return "week";
  if (d <= 30n * DAY) return "month";
  if (d <= 90n * DAY) return "quarter";
  return "longer";
}

export const TERM_LABEL: Record<TermBucket, string> = {
  week: "up to 7 days",
  month: "8 to 30 days",
  quarter: "31 to 90 days",
  longer: "over 90 days",
};

type Candidate = {
  offer: BasketOffer;
  lo: bigint;
  hi: bigint;
  room: bigint;
  term: TermBucket;
};

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);

/** Best premium rate first, then the earlier-expiring offer, then by ref. */
function byRate(a: Candidate, b: Candidate): number {
  const x = BigInt(a.offer.maxPremium) * BigInt(b.offer.maxProtection);
  const y = BigInt(b.offer.maxPremium) * BigInt(a.offer.maxProtection);
  if (x !== y) return x > y ? -1 : 1;
  const ea = BigInt(a.offer.expiryMs);
  const eb = BigInt(b.offer.expiryMs);
  if (ea !== eb) return ea < eb ? -1 : 1;
  return a.offer.ref < b.offer.ref ? -1 : a.offer.ref > b.offer.ref ? 1 : 0;
}

export function suggestBasket(input: BasketInput): Basket {
  const budget = input.budget > 0n ? input.budget : 0n;
  const cap =
    input.perLoanCap === undefined || input.perLoanCap === null
      ? null
      : input.perLoanCap;
  const minLife = input.minLifeMs ?? DEFAULT_MIN_LIFE_MS;
  const maxItems = Math.max(0, input.maxItems ?? DEFAULT_MAX_ITEMS);
  const skipped: Basket["skipped"] = [];

  // Each offer once, in ref order, so the input order never matters.
  const seen = new Set<string>();
  const offers = [...input.offers]
    .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0))
    .filter((o) => !seen.has(o.ref) && Boolean(seen.add(o.ref)));

  const candidates: Candidate[] = [];
  for (const offer of offers) {
    const maxP = BigInt(offer.maxProtection);
    const skip = (reason: string) => skipped.push({ ref: offer.ref, reason });
    if (maxP <= 0n) {
      skip("Takes no protection.");
      continue;
    }
    if (input.me && offer.lender === input.me) {
      skip("Your own offer.");
      continue;
    }
    if (input.me && offer.allowedBorrower === input.me) {
      skip("You are its borrower.");
      continue;
    }
    const excluded = input.exclude?.get(offer.ref);
    if (excluded) {
      skip(excluded);
      continue;
    }
    if (BigInt(offer.expiryMs) <= input.nowMs + minLife) {
      skip("Expires too soon.");
      continue;
    }
    const taken = input.committed?.get(offer.ref) ?? 0n;
    const room = max(0n, maxP - taken);
    const lo = max(1n, BigInt(offer.minProtection));
    const hi = cap === null ? room : min(room, cap);
    if (hi < lo) {
      skip(
        room < lo
          ? "No room left within its protection limits."
          : "Its minimum protection is above your per-loan cap.",
      );
      continue;
    }
    candidates.push({
      offer,
      lo,
      hi,
      room,
      term: termBucket(offer.durationMs),
    });
  }
  candidates.sort(byRate);

  // Pick in order of diversification: a borrower not yet covered first, then
  // a term not yet covered, then a lender not yet used; ties keep rate order.
  // An offer open to any borrower counts as a new borrower (it is not known).
  const picks: Candidate[] = [];
  const borrowers = new Set<string>();
  const terms = new Set<TermBucket>();
  const lenders = new Set<string>();
  const pool = [...candidates];
  while (picks.length < maxItems && pool.length > 0) {
    let best = 0;
    let bestScore = -1;
    pool.forEach((c, i) => {
      const b = c.offer.allowedBorrower;
      const score =
        (b === null || !borrowers.has(b) ? 4 : 0) +
        (terms.has(c.term) ? 0 : 2) +
        (lenders.has(c.offer.lender) ? 0 : 1);
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    });
    const [c] = pool.splice(best, 1) as [Candidate];
    picks.push(c);
    if (c.offer.allowedBorrower) borrowers.add(c.offer.allowedBorrower);
    terms.add(c.term);
    lenders.add(c.offer.lender);
  }
  for (const c of pool)
    skipped.push({
      ref: c.offer.ref,
      reason: "Left out to keep the basket to a few signatures.",
    });

  // Spread evenly: each pick takes an equal share of what is left, raised to
  // its minimum and cut to its room. A pick the budget cannot reach the
  // minimum of is dropped and its share goes to the rest.
  let remaining = budget;
  const amounts = new Map<Candidate, bigint>();
  picks.forEach((c, i) => {
    const share = remaining / BigInt(picks.length - i);
    const amount = min(min(max(share, c.lo), c.hi), remaining);
    if (amount < c.lo) {
      skipped.push({
        ref: c.offer.ref,
        reason: "Its minimum protection does not fit the budget left.",
      });
      return;
    }
    amounts.set(c, amount);
    remaining -= amount;
  });
  // Then top up in the same order, up to each offer's room or cap.
  for (const c of picks) {
    const a = amounts.get(c);
    if (a === undefined || remaining === 0n) continue;
    const more = min(c.hi - a, remaining);
    amounts.set(c, a + more);
    remaining -= more;
  }

  const items: BasketItem[] = picks
    .filter((c) => amounts.has(c))
    .map((c) => {
      const reserve = amounts.get(c) as bigint;
      return {
        offer: c.offer,
        reserve,
        premium:
          (reserve * BigInt(c.offer.maxPremium)) /
          BigInt(c.offer.maxProtection),
        borrower: c.offer.allowedBorrower,
        term: c.term,
        room: c.room,
      };
    });
  const totalReserve = items.reduce((n, x) => n + x.reserve, 0n);
  const totalPremium = items.reduce((n, x) => n + x.premium, 0n);
  return {
    items,
    totalReserve,
    totalPremium,
    premiumBps:
      totalReserve > 0n ? (totalPremium * 10_000n) / totalReserve : null,
    namedBorrowers: new Set(
      items.flatMap((x) => (x.borrower ? [x.borrower] : [])),
    ).size,
    openBorrowers: items.filter((x) => x.borrower === null).length,
    distinctLenders: new Set(items.map((x) => x.offer.lender)).size,
    distinctTerms: new Set(items.map((x) => x.term)).size,
    worstCaseLoss: totalReserve,
    worstCaseNet: totalPremium - totalReserve,
    unspent: budget - totalReserve,
    skipped,
  };
}
