/**
 * Plain-language summary of one payment key's indexed agreement record.
 * Every number in the text is a value of the summary itself: nothing is
 * estimated, scored, rated or predicted. The client renders these sentences
 * and the server uses the same sentences as the labelled rule-based wording
 * when the local model does not word them.
 */

/** Principal borrowed in one asset: count, floored mean and largest. */
export type CreditPrincipal = {
  /** Display name of the principal asset, e.g. "tUSDM". */
  asset: string;
  loans: number;
  /** Mean principal per loan in base units, rounded down. */
  average: string;
  largest: string;
};

/** Aggregate counts and amounts only: no address, hash or per-loan row. */
export type CreditSummary = {
  /** Agreements taken as borrower, and how each one ended. */
  borrowed: number;
  repaid: number;
  defaulted: number;
  refinanced: number;
  open: number;
  unclassified: number;
  /** Partial repayment transactions, and the loans they were made on. */
  partialRepayments: number;
  loansWithPartials: number;
  /** Borrowed principal per asset, at most four assets. */
  principal: CreditPrincipal[];
  /** Agreements where the key holds the lender or a protector position. */
  lent: number;
  protected: number;
  /** First and latest block with an indexed event of these agreements. */
  firstBlock: number | null;
  lastBlock: number | null;
};

/** Most assets a summary lists. */
export const MAX_SUMMARY_ASSETS = 4;

/** CIP-67 label prefixes stripped from an asset name before display. */
const LABELS = ["000643b0", "000de140", "0014df10", "001bc280"];

/** A readable name for an asset unit: its printable name, else a short policy. */
export function assetLabel(unit: string): string {
  if (unit === "lovelace") return "lovelace";
  let name = unit.slice(56);
  if (LABELS.some((l) => name.startsWith(l))) name = name.slice(8);
  const bytes = name.match(/../g) ?? [];
  const text = bytes.map((b) => String.fromCharCode(Number.parseInt(b, 16)));
  if (
    text.length > 0 &&
    text.length <= 32 &&
    text.every((c) => /^[A-Za-z0-9._-]$/.test(c))
  )
    return text.join("");
  return `units of policy ${unit.slice(0, 8)}`;
}

const count = (n: number) => n.toLocaleString("en-US");
const amount = (v: string) => BigInt(v).toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) =>
  n === 1 ? one : many;

/** The summary as short sentences, every figure taken from `s`. */
export function creditSummaryText(s: CreditSummary): string[] {
  const out: string[] = [];
  if (s.borrowed === 0)
    out.push("This payment key has not borrowed in the indexed history.");
  else {
    out.push(
      `Took ${count(s.borrowed)} ${plural(s.borrowed, "loan")} as a borrower: ${count(s.repaid)} repaid, ${count(s.defaulted)} defaulted, ${count(s.refinanced)} refinanced and ${count(s.open)} still open${
        s.unclassified
          ? `, with ${count(s.unclassified)} closed without a recorded outcome`
          : ""
      }.`,
    );
    out.push(
      s.partialRepayments === 0
        ? "Made no partial repayments."
        : `Made ${count(s.partialRepayments)} partial ${plural(s.partialRepayments, "repayment")} on ${count(s.loansWithPartials)} ${plural(s.loansWithPartials, "loan")}.`,
    );
    for (const p of s.principal)
      out.push(
        p.loans === 1
          ? `The one ${p.asset} loan had a principal of ${amount(p.largest)} ${p.asset}.`
          : `Principal across ${count(p.loans)} ${p.asset} loans averaged ${amount(p.average)} ${p.asset}; the largest was ${amount(p.largest)} ${p.asset}.`,
      );
  }
  if (s.lent > 0 || s.protected > 0)
    out.push(
      `Currently holds the lender position on ${count(s.lent)} ${plural(s.lent, "agreement")} and a protector position on ${count(s.protected)}.`,
    );
  if (s.firstBlock === null || s.lastBlock === null)
    out.push("No indexed activity yet.");
  else
    out.push(
      s.firstBlock === s.lastBlock
        ? `All indexed activity is in block ${s.firstBlock}.`
        : `Indexed activity runs from block ${s.firstBlock} to block ${s.lastBlock}.`,
    );
  return out;
}
