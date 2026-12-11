// The pre-signing summary states only figures from the checked expectation
// or the live agreement's datum, formatted by code.
import { describe, expect, it } from "vitest";
import golden from "../../../tests/fixtures/abi/v1.json" with { type: "json" };
import { type AbiRoot, decodeAbi } from "../src/index.js";
import {
  adaText,
  durationText,
  explainLoan,
  explainMarket,
  instantText,
  type TxSummary,
} from "../src/xray/explain.js";
import type { LoanExpectation } from "../src/xray/loan.js";
import type { MarketExpectation } from "../src/xray/market.js";

const units = { ticker: "tUSDM" };
const ref = (n: number) => ({
  txHash: n.toString(16).padStart(64, "0"),
  outputIndex: 0,
});
const cborOf = (name: string) =>
  golden.vectors.find((v) => v.name === name)!.cbor;
const agreementCbor = cborOf("agreementUnprotected");
const agreement = (
  decodeAbi("datum", agreementCbor) as Extract<
    AbiRoot<"datum">,
    { kind: "Agreement" }
  >
).value;

// The fields the summary does not read are irrelevant here.
const market = (extra: object) => extra as unknown as MarketExpectation;
const loanWant = (extra: object) => extra as unknown as LoanExpectation;

const terms = {
  principal: 105_000n,
  interest: 5_250n,
  collateralAda: 8_000_000n,
  durationMs: 30n * 86_400_000n,
  expiryMs: 1_797_012_257_000n,
  minProtection: 10_000n,
  maxProtection: 30_000n,
  maxPremium: 1_500n,
  depositLovelace: 1_409_370n,
  allowedBorrower: null,
};
const offer = {
  ref: ref(1),
  termsHash: "aa".repeat(32),
  lender: "lender",
  ...terms,
};
const protections = [
  {
    ref: ref(2),
    protector: "p1",
    reserve: 10_000n,
    premium: 400n,
    depositLovelace: 1_400_000n,
  },
  {
    ref: ref(3),
    protector: "p2",
    reserve: 15_000n,
    premium: 600n,
    depositLovelace: 1_400_000n,
  },
];

/** Every stated fact must appear, verbatim, in the sentences. */
function factsAreStated(s: TxSummary) {
  const text = s.lines.join(" ");
  for (const f of s.facts) expect(text).toContain(f.value);
  expect(new Set(s.facts.map((f) => f.id)).size).toBe(s.facts.length);
}

describe("formatting", () => {
  it("writes exact ADA without trailing zeros", () => {
    expect(adaText(0n)).toBe("0 ADA");
    expect(adaText(8_000_000n)).toBe("8 ADA");
    expect(adaText(1_250_000n)).toBe("1.25 ADA");
    expect(adaText(1_409_370n)).toBe("1.40937 ADA");
    expect(adaText(12_345_678_000_001n)).toBe("12,345,678.000001 ADA");
  });
  it("names durations in the largest whole unit", () => {
    expect(durationText(60_000n)).toBe("1 minute");
    expect(durationText(30n * 60_000n)).toBe("30 minutes");
    expect(durationText(2n * 3_600_000n)).toBe("2 hours");
    expect(durationText(90n * 60_000n)).toBe("90 minutes");
    expect(durationText(150n * 60_000n)).toBe("150 minutes");
    expect(durationText(36n * 3_600_000n)).toBe("36 hours");
    expect(durationText(30n * 86_400_000n)).toBe("30 days");
    expect(durationText(1n * 86_400_000n)).toBe("24 hours");
    expect(durationText(50n * 3_600_000n)).toBe("50 hours");
  });
  it("writes instants in UTC", () => {
    expect(instantText(1_797_012_257_000n)).toBe("11 Dec 2026, 18:04 UTC");
  });
});

describe("marketplace summaries", () => {
  it("states a protected offer's terms, bounds, expiry and deposit", () => {
    const s = explainMarket(market({ action: "post-offer", terms }), units);
    expect(s.title).toBe("Post a lending offer");
    expect(s.lines[0]).toBe("You offer to lend 105,000 tUSDM for 30 days.");
    expect(s.lines[1]).toBe(
      "A borrower who accepts owes 110,250 tUSDM in total (5,250 tUSDM interest) and locks 8 ADA as collateral.",
    );
    expect(s.lines.join(" ")).toContain(
      "must add protection reserves of 10,000 tUSDM to 30,000 tUSDM in total, paying protectors at most 1,500 tUSDM in premiums",
    );
    expect(s.lines.join(" ")).toContain("11 Dec 2026, 18:04 UTC");
    expect(s.lines.join(" ")).toContain("1.40937 ADA is held with it");
    factsAreStated(s);
  });
  it("says when an offer allows no protection or names one borrower", () => {
    const s = explainMarket(
      market({
        action: "post-offer",
        terms: {
          ...terms,
          minProtection: 0n,
          maxProtection: 0n,
          allowedBorrower: "ab".repeat(28),
        },
      }),
      units,
    );
    expect(s.lines).toContain("The loan is taken without protection.");
    expect(s.lines).toContain(
      "Only the one borrower named in the offer can accept it.",
    );
    expect(s.facts.map((f) => f.id)).not.toContain("max-premium");
    factsAreStated(s);
  });
  it("states optional protection when there is no minimum", () => {
    const s = explainMarket(
      market({ action: "post-offer", terms: { ...terms, minProtection: 0n } }),
      units,
    );
    expect(s.lines.join(" ")).toContain(
      "may add protection reserves of up to 30,000 tUSDM",
    );
    factsAreStated(s);
  });
  it("states a protection commitment's reserve, premium and outcomes", () => {
    const s = explainMarket(
      market({
        action: "post-protection",
        protection: {
          offer: ref(1),
          termsHash: "aa".repeat(32),
          reserve: 15_000n,
          premium: 600n,
          expiryMs: terms.expiryMs,
          depositLovelace: 1_400_000n,
        },
      }),
      units,
    );
    expect(s.title).toBe("Commit protection");
    expect(s.lines[0]).toContain("15,000 tUSDM protection reserve");
    expect(s.lines[0]).toContain("600 tUSDM premium");
    expect(s.lines[1]).toContain("the lender claims your remaining reserve");
    factsAreStated(s);
  });
  it("states what a cancellation returns", () => {
    const offerCancel = explainMarket(
      market({
        action: "cancel-offer",
        target: ref(1),
        locked: { lovelace: 3_000_000n, principal: 105_000n },
        maxTopUp: 0n,
      }),
      units,
    );
    expect(offerCancel.lines[0]).toBe(
      "You cancel your lending offer and get back what it holds: 105,000 tUSDM and 3 ADA.",
    );
    factsAreStated(offerCancel);
    const protectionCancel = explainMarket(
      market({
        action: "cancel-protection",
        target: ref(2),
        locked: { lovelace: 1_400_000n, principal: 0n },
        maxTopUp: 0n,
      }),
      units,
    );
    expect(protectionCancel.lines[0]).toBe(
      "You cancel your protection commitment and get back what it holds: 1.4 ADA.",
    );
    factsAreStated(protectionCancel);
  });
});

describe("agreement summaries", () => {
  it("states a protected loan's debt, collateral, reserves and premiums", () => {
    const s = explainLoan(
      loanWant({
        action: "accept",
        offer,
        protections,
        stateDeposit: 4_500_000n,
      }),
      units,
    );
    expect(s.title).toBe("Take a loan");
    expect(s.lines[0]).toBe("You borrow 105,000 tUSDM for 30 days.");
    expect(s.lines.join(" ")).toContain(
      "2 protectors commit 25,000 tUSDM of reserves in total. You pay 1,000 tUSDM in premiums now; premiums are not refunded, even if you repay early.",
    );
    expect(s.lines.join(" ")).toContain("4.5 ADA state deposit");
    factsAreStated(s);
  });
  it("states an unprotected loan and one protector in the singular", () => {
    const bare = explainLoan(
      loanWant({
        action: "accept",
        offer,
        protections: [],
        stateDeposit: 4_500_000n,
      }),
      units,
    );
    expect(bare.lines).toContain("The loan has no protection.");
    factsAreStated(bare);
    const one = explainLoan(
      loanWant({
        action: "accept",
        offer,
        protections: protections.slice(0, 1),
        stateDeposit: 4_500_000n,
      }),
      units,
    );
    expect(one.lines.join(" ")).toContain("One protector commits 10,000 tUSDM");
    factsAreStated(one);
  });
  it("reads the old debt of a refinanced loan from its datum", () => {
    const s = explainLoan(
      loanWant({
        action: "refinance",
        offer,
        protections: [],
        stateDeposit: 4_500_000n,
        old: { ref: ref(9), cbor: agreementCbor },
      }),
      units,
    );
    expect(s.title).toBe("Refinance a loan");
    expect(s.lines[0]).toContain(
      `${agreement.remaining_debt.toLocaleString("en-US")} tUSDM of it is paid off`,
    );
    expect(s.lines.join(" ")).toContain("your current collateral carries over");
    factsAreStated(s);
  });
  it("reads a repayment's debt and returned collateral from the datum", () => {
    const s = explainLoan(
      loanWant({ action: "repay", loan: { ref: ref(9), cbor: agreementCbor } }),
      units,
    );
    expect(s.title).toBe("Repay a loan");
    expect(s.lines[0]).toBe(
      `You repay the remaining ${agreement.remaining_debt.toLocaleString("en-US")} tUSDM to the lender and get back your ${adaText(agreement.remaining_collateral_ada)} collateral.`,
    );
    factsAreStated(s);
  });
  it("states the debt left after a partial payment", () => {
    const payment = agreement.remaining_debt / 4n;
    const s = explainLoan(
      loanWant({
        action: "partial",
        loan: { ref: ref(9), cbor: agreementCbor },
        payment,
      }),
      units,
    );
    expect(s.lines[0]).toContain(
      `leaving ${(agreement.remaining_debt - payment).toLocaleString("en-US")} tUSDM`,
    );
    factsAreStated(s);
  });
  it("states what a lender claims after default", () => {
    const s = explainLoan(
      loanWant({ action: "claim", loan: { ref: ref(9), cbor: agreementCbor } }),
      units,
    );
    expect(s.title).toBe("Claim a defaulted loan");
    expect(s.lines[0]).toContain(adaText(agreement.remaining_collateral_ada));
    factsAreStated(s);
  });
  it("states a position transfer from the buyer's and the seller's side", () => {
    const base = {
      action: "assign",
      loan: { ref: ref(9), cbor: agreementCbor },
      position: { kind: "lender" },
      buyerAddress: "addr_test1",
      purchase: 50_000n,
    };
    const buyer = explainLoan(loanWant({ ...base, funder: true }), units);
    expect(buyer.lines[0]).toBe(
      "You buy the lender position in an existing loan for 50,000 tUSDM; from then on its repayments or claims are yours.",
    );
    const seller = explainLoan(
      loanWant({
        ...base,
        funder: false,
        position: { kind: "protector", index: 0 },
      }),
      units,
    );
    expect(seller.lines[0]).toContain(
      "consent to selling the protector position",
    );
    factsAreStated(buyer);
    factsAreStated(seller);
  });
  it("still summarises when an agreement datum cannot be read", () => {
    const s = explainLoan(
      loanWant({ action: "repay", loan: { ref: ref(9), cbor: "d87980" } }),
      units,
    );
    expect(s.lines[0]).toBe(
      "You repay the loan's remaining debt to the lender and get back your remaining collateral.",
    );
    expect(s.lines.join(" ")).not.toMatch(/\b0 (tUSDM|ADA)\b/);
    expect(s.facts).toEqual([]);
  });
});
