import { grade } from "./grade.js";

/** The parts of a passport record the card reads. */
export type ShareRecord = {
  address: string;
  borrower: { repaid: number; defaulted: number; active: number };
  lender: { agreements: number };
  protector: { agreements: number };
};

/** The figures a shared passport card shows, all read from the record. */
export type PassportShare = {
  grade: string;
  headline: string;
  stats: { label: string; value: string }[];
  address: string;
  file: string;
  text: string;
};

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** First 12 and last 6 characters of an address. */
export const shortAddress = (a: string) =>
  a.length > 24 ? `${a.slice(0, 12)}…${a.slice(-6)}` : a;

/**
 * The text of a shareable passport card. Counts come straight from the
 * record; the grade is the same reading as the page's (grade.ts).
 */
export function passportShare(c: ShareRecord): PassportShare {
  const b = c.borrower;
  const closed = b.repaid + b.defaulted;
  const g = grade(b.repaid, b.defaulted);
  const headline =
    closed === 0
      ? "No closed loans yet"
      : b.defaulted === 0
        ? `${plural(b.repaid, "loan")} repaid, 0 defaults`
        : `${b.repaid} of ${closed} closed loans repaid`;
  const stats = [
    { label: "Repaid as borrower", value: `${b.repaid} / ${closed}` },
    { label: "Defaults", value: String(b.defaulted) },
    { label: "Active loans", value: String(b.active) },
    { label: "Loans funded", value: String(c.lender.agreements) },
    { label: "Loans protected", value: String(c.protector.agreements) },
  ];
  const address = c.address;
  return {
    grade: g,
    headline,
    stats,
    address,
    file: `credit-passport-${address.slice(-8) || "record"}.png`,
    text: `CushionLend Shield credit passport: grade ${g}, ${headline}. An on-chain record, not a credit rating.`,
  };
}

/** The public link to an address's passport. */
export const passportLink = (origin: string, address: string) =>
  `${origin}/app/credit/${encodeURIComponent(address)}`;
