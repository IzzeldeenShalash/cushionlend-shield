import {
  assetLabel,
  type CreditSummary,
  MAX_SUMMARY_ASSETS,
} from "@cushionlend/shared";
import type { Document } from "mongodb";

/**
 * The credit passport's summary figures, from the same indexed agreements
 * the passport lists: counts and amounts only, recomputed per request. No
 * rating, score or prediction is derived from them.
 */
type Plain = Record<string, unknown>;
const big = (v: unknown) => {
  try {
    return BigInt(String(v ?? "0"));
  } catch {
    return 0n;
  }
};
const unitOf = (asset: Plain | undefined) =>
  asset?.policy_id
    ? `${String(asset.policy_id)}${String(asset.asset_name ?? "")}`
    : "lovelace";

export function creditSummary(input: {
  credential: string;
  /** The credential's agreements (bounded by the caller). */
  docs: Document[];
  /** Close outcome per closed agreement. */
  outcomes: Map<string, { outcome: string }>;
  /** Partial repayment transactions per agreement. */
  partials: Map<string, number>;
  /** Block heights of every indexed event of these agreements. */
  blocks: number[];
}): CreditSummary {
  const { credential, docs, outcomes, partials } = input;
  const s: CreditSummary = {
    borrowed: 0,
    repaid: 0,
    defaulted: 0,
    refinanced: 0,
    open: 0,
    unclassified: 0,
    partialRepayments: 0,
    loansWithPartials: 0,
    principal: [],
    lent: 0,
    protected: 0,
    firstBlock: null,
    lastBlock: null,
  };
  const assets = new Map<
    string,
    { loans: number; total: bigint; largest: bigint }
  >();
  for (const d of docs) {
    if (d.lender === credential) s.lent++;
    if ((d.protectors as string[] | undefined)?.includes(credential))
      s.protected++;
    if (d.borrower !== credential) continue;
    s.borrowed++;
    const id = String(d.loanId);
    const outcome =
      d.status === "active"
        ? "open"
        : (outcomes.get(id)?.outcome ?? "closed-unclassified");
    if (outcome === "open") s.open++;
    else if (outcome === "repaid") s.repaid++;
    else if (outcome === "defaulted") s.defaulted++;
    else if (outcome === "refinanced") s.refinanced++;
    else s.unclassified++;
    const p = partials.get(id) ?? 0;
    s.partialRepayments += p;
    if (p > 0) s.loansWithPartials++;
    const v = (d.datumSnapshot as Plain | undefined) ?? {};
    const unit = unitOf(v.principal_asset as Plain | undefined);
    const principal = big(v.original_principal);
    const a = assets.get(unit) ?? { loans: 0, total: 0n, largest: 0n };
    a.loans++;
    a.total += principal;
    if (principal > a.largest) a.largest = principal;
    assets.set(unit, a);
  }
  s.principal = [...assets.entries()]
    .sort(([x, a], [y, b]) => b.loans - a.loans || (x < y ? -1 : 1))
    .slice(0, MAX_SUMMARY_ASSETS)
    .map(([unit, a]) => ({
      asset: assetLabel(unit),
      loans: a.loans,
      average: (a.total / BigInt(a.loans)).toString(),
      largest: a.largest.toString(),
    }));
  if (input.blocks.length) {
    s.firstBlock = Math.min(...input.blocks);
    s.lastBlock = Math.max(...input.blocks);
  }
  return s;
}
