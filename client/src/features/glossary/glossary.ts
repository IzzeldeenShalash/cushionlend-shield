/**
 * Plain-language definitions of the protocol's terms, for the "Explain this"
 * tips (components/term.tsx). Each definition restates the specification in
 * one or two sentences and names the section it comes from, opened on the
 * Docs page at `/docs?doc=<id>#<heading id>`. Pure data: no browser, no
 * clock.
 */

export const GLOSSARY_IDS = [
  "collateral",
  "principal",
  "interest",
  "maturity",
  "protector",
  "reserve",
  "premium",
  "default",
  "partial-repayment",
  "refinance",
  "position-sale",
  "break-even",
  "credit-passport",
  "xray",
  "preprod",
] as const;

export type GlossaryId = (typeof GLOSSARY_IDS)[number];

/** A section of a published document: the Docs page's id and heading id. */
export type DocSection = { doc: string; anchor: string; title: string };

export type GlossaryEntry = {
  id: GlossaryId;
  /** The term as it reads at a sentence's start. */
  term: string;
  /** A name, capitalized mid-sentence too. */
  proper?: true;
  definition: string;
  source: DocSection;
};

const PRODUCT_TERMS: DocSection = {
  doc: "spec/product_spec",
  anchor: "terms-and-boundaries",
  title: "Product scope: terms and boundaries",
};
const ROLES: DocSection = {
  doc: "spec/product_spec",
  anchor: "roles-and-journeys",
  title: "Product scope: roles and journeys",
};
const UNITS: DocSection = {
  doc: "spec/economics",
  anchor: "units-and-bounds",
  title: "Economics: units and bounds",
};
const SETTLEMENT: DocSection = {
  doc: "spec/economics",
  anchor: "settlement-and-funding",
  title: "Economics: settlement and funding",
};
const CASH_FLOWS: DocSection = {
  doc: "spec/economics",
  anchor: "cash-flow-examples-and-limits",
  title: "Economics: cash flow examples and limits",
};

export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    id: "collateral",
    term: "Collateral",
    definition:
      "The ADA the borrower locks in the agreement for the whole term. It comes back on repayment and is never liquidated on price moves; if the loan is not repaid by maturity, the lender can claim it.",
    source: PRODUCT_TERMS,
  },
  {
    id: "principal",
    term: "Principal",
    definition:
      "The amount of the test stablecoin the lender's offer pays the borrower when the loan starts. The debt starts at the principal plus the fixed interest.",
    source: UNITS,
  },
  {
    id: "interest",
    term: "Interest",
    definition:
      "A fixed amount, set in the offer, that the borrower owes on top of the principal. It never compounds; an annual rate is only a simple 365-day comparison.",
    source: UNITS,
  },
  {
    id: "maturity",
    term: "Maturity",
    definition:
      "The agreement's fixed deadline. Repaying, refinancing and selling a position must happen before it; from maturity on, the lender can claim the collateral and any remaining reserve.",
    source: PRODUCT_TERMS,
  },
  {
    id: "protector",
    term: "Protector",
    definition:
      "Someone who locks a reserve behind one specific loan offer in exchange for a premium from the borrower. A loan can have up to three protectors.",
    source: ROLES,
  },
  {
    id: "reserve",
    term: "Reserve",
    definition:
      "The fixed amount of the principal asset a protector locks in the agreement. On repayment it goes back to the protector; on default the lender receives what remains of it, along with the collateral.",
    source: PRODUCT_TERMS,
  },
  {
    id: "premium",
    term: "Premium",
    definition:
      "What the borrower pays each protector up front when the loan starts. The protector keeps it whatever happens next, including early repayment.",
    source: PRODUCT_TERMS,
  },
  {
    id: "default",
    term: "Default",
    definition:
      "The loan was not repaid by maturity. The lender may then claim the remaining collateral and reserves in kind in one transaction, which can be worth less or more than the debt.",
    source: SETTLEMENT,
  },
  {
    id: "partial-repayment",
    term: "Partial repayment",
    definition:
      "Paying back part of the debt before maturity. The collateral and each reserve are released in proportion, so what stays locked matches the debt that remains.",
    source: SETTLEMENT,
  },
  {
    id: "refinance",
    term: "Refinance",
    definition:
      "Replacing a loan with a fresh offer in one transaction before maturity. The new lender's principal pays off the old debt, any surplus goes to the borrower, and the collateral moves to the new agreement.",
    source: SETTLEMENT,
  },
  {
    id: "position-sale",
    term: "Position sale",
    definition:
      "Selling a lender position or one protector slot of a live agreement before maturity. The borrower, seller and buyer all sign the same transaction; a listing alone holds no funds or authority.",
    source: PRODUCT_TERMS,
  },
  {
    id: "break-even",
    term: "Break-even",
    definition:
      "For a protector, the premium divided by the remaining reserve, before costs. It is the default probability at which the premium just equals the expected loss of the reserve.",
    source: CASH_FLOWS,
  },
  {
    id: "credit-passport",
    term: "Credit passport",
    definition:
      "The public history of one address on this protocol, read from the chain: the loans it took and how they ended. It carries no identity, score or guarantee.",
    source: PRODUCT_TERMS,
  },
  {
    id: "xray",
    term: "Transaction X-Ray",
    proper: true,
    definition:
      "An independent decoding of the exact unsigned transaction before you sign: every input, output and rule, checked against what you asked for. Your wallet signs only that reviewed body.",
    source: PRODUCT_TERMS,
  },
  {
    id: "preprod",
    term: "Preprod",
    proper: true,
    definition:
      "Cardano's public test network. CushionLend Shield runs only there, with test ADA and test tokens that have no real value; mainnet is disabled.",
    source: PRODUCT_TERMS,
  },
];

const BY_ID = new Map(GLOSSARY.map((e) => [e.id, e]));

/** The entry for a term; every id in GLOSSARY_IDS has one. */
export function glossaryEntry(id: GlossaryId): GlossaryEntry {
  const entry = BY_ID.get(id);
  if (!entry) throw new Error(`No glossary entry for ${id}.`);
  return entry;
}

/** The term as it reads mid-sentence: "collateral", "Preprod". */
export function termInSentence(entry: GlossaryEntry): string {
  return entry.proper ? entry.term : entry.term.toLowerCase();
}

/** The Docs page route that opens a section. */
export function docHref(section: DocSection): string {
  return `/docs?doc=${encodeURIComponent(section.doc)}#${section.anchor}`;
}
