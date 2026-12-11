/** The owner's repayment grade (spec/DECISIONS.md): a direct reading of the record. */
export const GRADE_SCALE =
  "Grade of this address's on-chain repayment record as a borrower: A+ all of at least 5 closed loans repaid, A 95% or more, B 85%, C 70%, D 50%, F below. A record of past loans, not a credit rating.";

/** Letter grade of the closed loans repaid. */
export function grade(repaid: number, defaulted: number): string {
  const closed = repaid + defaulted;
  if (closed === 0) return "New";
  const rate = repaid / closed;
  if (rate === 1 && closed >= 5) return "A+";
  if (rate >= 0.95) return "A";
  if (rate >= 0.85) return "B";
  if (rate >= 0.7) return "C";
  if (rate >= 0.5) return "D";
  return "F";
}
