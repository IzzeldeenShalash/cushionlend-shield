// The credit summary's wording: every number comes from the summary, the
// text never scores, rates or predicts, and empty records say so.
import { describe, expect, it } from "vitest";
import {
  assetLabel,
  type CreditSummary,
  creditSummaryText,
} from "../src/index.js";

const TUSDM =
  "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c90014df10745553444d";

const base: CreditSummary = {
  borrowed: 7,
  repaid: 4,
  defaulted: 1,
  refinanced: 1,
  open: 1,
  unclassified: 0,
  partialRepayments: 3,
  loansWithPartials: 2,
  principal: [
    { asset: "tUSDM", loans: 7, average: "1428", largest: "2500000" },
  ],
  lent: 2,
  protected: 1,
  firstBlock: 4_101_200,
  lastBlock: 4_188_031,
};

describe("credit summary text", () => {
  it("states each count and amount from the record", () => {
    expect(creditSummaryText(base)).toEqual([
      "Took 7 loans as a borrower: 4 repaid, 1 defaulted, 1 refinanced and 1 still open.",
      "Made 3 partial repayments on 2 loans.",
      "Principal across 7 tUSDM loans averaged 1,428 tUSDM; the largest was 2,500,000 tUSDM.",
      "Currently holds the lender position on 2 agreements and a protector position on 1.",
      "Indexed activity runs from block 4101200 to block 4188031.",
    ]);
  });

  it("uses only numbers that are summary values", () => {
    const values = new Set(
      [
        base.borrowed,
        base.repaid,
        base.defaulted,
        base.refinanced,
        base.open,
        base.partialRepayments,
        base.loansWithPartials,
        base.lent,
        base.protected,
        base.firstBlock,
        base.lastBlock,
        ...base.principal.flatMap((p) => [p.loans, p.average, p.largest]),
      ].map(String),
    );
    const text = creditSummaryText(base).join(" ");
    for (const n of text.match(/\d[\d,]*/g) ?? [])
      expect(values.has(n.replace(/,/g, ""))).toBe(true);
    expect(text).not.toMatch(/score|rating|grade|should|will|likely/i);
  });

  it("words an empty record and single values plainly", () => {
    expect(
      creditSummaryText({
        ...base,
        borrowed: 0,
        repaid: 0,
        defaulted: 0,
        refinanced: 0,
        open: 0,
        partialRepayments: 0,
        loansWithPartials: 0,
        principal: [],
        lent: 0,
        protected: 0,
        firstBlock: null,
        lastBlock: null,
      }),
    ).toEqual([
      "This payment key has not borrowed in the indexed history.",
      "No indexed activity yet.",
    ]);
    const one = creditSummaryText({
      ...base,
      borrowed: 1,
      repaid: 0,
      defaulted: 0,
      refinanced: 0,
      open: 0,
      unclassified: 1,
      partialRepayments: 0,
      loansWithPartials: 0,
      principal: [{ asset: "tUSDM", loans: 1, average: "50", largest: "50" }],
      lent: 0,
      protected: 0,
      firstBlock: 9,
      lastBlock: 9,
    });
    expect(one).toEqual([
      "Took 1 loan as a borrower: 0 repaid, 0 defaulted, 0 refinanced and 0 still open, with 1 closed without a recorded outcome.",
      "Made no partial repayments.",
      "The one tUSDM loan had a principal of 50 tUSDM.",
      "All indexed activity is in block 9.",
    ]);
  });

  it("names assets from their printable name, else by policy", () => {
    expect(assetLabel(TUSDM)).toBe("tUSDM");
    expect(
      assetLabel(
        "e51bef2058a35c415abd4db0425091ecf6acc5197ed16e9767783279534849454c442d434950313133",
      ),
    ).toBe("SHIELD-CIP113");
    expect(assetLabel(`${"ab".repeat(28)}00ff`)).toBe(
      "units of policy abababab",
    );
    expect(assetLabel("lovelace")).toBe("lovelace");
  });
});
