/**
 * Use-case stories: three illustrative people walked through the protocol's
 * real mechanics (spec/ECONOMICS.md), step by step. The people and their
 * amounts are made up. Each step links a real, confirmed Preprod test
 * transaction of the same kind from the native (tUSDM) lane's lifecycle run,
 * recorded in deployments/preprod.lifecycle.native.json under `record`; the
 * transaction belongs to that test run, not to the person in the story.
 *
 * Self-contained (no imports), so it compiles on its own for unit tests.
 */

export type StepKind =
  | "offer"
  | "protect"
  | "borrow"
  | "partial"
  | "repay"
  | "refinance"
  | "default"
  | "sell";

export type StoryStep = {
  kind: StepKind;
  title: string;
  /** What happens, in the protocol's own terms. */
  body: string;
  /** Who signs the transaction. */
  signer: string;
  /** The confirmed Preprod test transaction of this kind. */
  tx: { hash: string; record: string; cliExit?: boolean };
};

export type Story = {
  id: "freelancer" | "shop" | "dao";
  persona: string;
  title: string;
  /** Why they use the protocol. */
  need: string;
  /** The illustrative loan's terms, in tUSDM and ADA. */
  terms: { label: string; value: string }[];
  steps: StoryStep[];
  outcome: string;
};

/** The repository file the transactions are recorded in. */
export const TX_SOURCE = "deployments/preprod.lifecycle.native.json";

export const STORIES: readonly Story[] = [
  {
    id: "freelancer",
    persona: "Maya, a freelance designer",
    title: "Bridging a late invoice",
    need: "A client pays a 2,000 tUSDM invoice in 30 days, but rent is due now. Maya holds ADA she does not want to sell.",
    terms: [
      { label: "Principal", value: "1,500 tUSDM" },
      { label: "Fixed interest", value: "15 tUSDM" },
      { label: "Term", value: "30 days" },
      { label: "Collateral", value: "6,000 ADA" },
      { label: "Protection", value: "None" },
    ],
    steps: [
      {
        kind: "offer",
        title: "A lender posts an offer",
        body: "A lender locks 1,500 tUSDM in an offer with its principal, fixed interest, term, collateral and the protection it requires. The offer can be cancelled by its owner until someone accepts it.",
        signer: "Lender",
        tx: {
          hash: "9956d86d5c68e92d5cac3c7f61ea940ec2ff4a5772b7d208f1c2f16534d5c290",
          record: "post 5 programmable lender offer",
        },
      },
      {
        kind: "borrow",
        title: "Maya borrows against her ADA",
        body: "One transaction moves the principal to Maya and locks her 6,000 ADA collateral with a 3 ADA state deposit. Her debt is fixed at D0 = P0 + I0 = 1,515 tUSDM; there is no price oracle and no liquidation before maturity.",
        signer: "Borrower",
        tx: {
          hash: "e7a12d6ae3e84988a5172db5dc743c97656281aa41d5de92bc52e1b69e8ae3bf",
          record: "accept unprotected programmable loan",
        },
      },
      {
        kind: "partial",
        title: "Half the invoice arrives: a partial repayment",
        body: "Maya pays 757 tUSDM. The debt falls to D′ = 758, and the collateral released is C − C′ with C′ = ceil(C0 × D′ ÷ D0), so about half her ADA comes back at once.",
        signer: "Borrower",
        tx: {
          hash: "cc708e7ab4df2f40f9fb15bff035ffa6d2b6485e4d54f243a33607cc8b1f3246",
          record: "partially repay programmable loan",
        },
      },
      {
        kind: "repay",
        title: "The rest arrives: full repayment",
        body: "Maya pays the remaining 758 tUSDM to the lender and the rest of her collateral and the deposit return to her. This test repayment was built with the standalone command-line exit, with no server or website.",
        signer: "Borrower",
        tx: {
          hash: "3e9088fb20cb35cf6c34dca27d4bf44bc1932369e1af30ce4fb1df3ee29fd16f",
          record: "repay unprotected programmable loan",
          cliExit: true,
        },
      },
    ],
    outcome:
      "Maya paid 15 tUSDM of interest for 30 days of cash flow and kept her ADA. Each on-time repayment adds to her public credit passport.",
  },
  {
    id: "shop",
    persona: "Tomás, who runs a small bike shop",
    title: "Financing stock before the season",
    need: "Tomás wants 5,000 tUSDM of stock for spring. A lender will fund it only with a cushion, so the offer requires protection.",
    terms: [
      { label: "Principal", value: "5,000 tUSDM" },
      { label: "Fixed interest", value: "250 tUSDM" },
      { label: "Term", value: "60 days" },
      { label: "Collateral", value: "20,000 ADA" },
      {
        label: "Protection",
        value: "1,000 tUSDM reserve for a 75 tUSDM premium",
      },
    ],
    steps: [
      {
        kind: "offer",
        title: "A lender requires protection",
        body: "The lender's offer sets a minimum and maximum total reserve and a cap on the premiums the borrower pays.",
        signer: "Lender",
        tx: {
          hash: "d41a4a8c9b90829a05377a416d9e94c70889152b7d7ec398470075cc54260869",
          record: "post 20 programmable lender offer",
        },
      },
      {
        kind: "protect",
        title: "A protector commits a reserve",
        body: "A protector commits 1,000 tUSDM of reserve to that exact offer for a 75 tUSDM premium. The reserve is funded before the loan starts.",
        signer: "Protector",
        tx: {
          hash: "39022e7e1a15c46d5be6fff42a82cd6f60855da7a4c545dd3c4c76015739c16e",
          record: "post 21 programmable protection",
        },
      },
      {
        kind: "borrow",
        title: "Tomás borrows with the protection",
        body: "In one transaction the principal goes to Tomás, his premium goes to the protector, and his collateral and the reserve lock together under the validator.",
        signer: "Borrower",
        tx: {
          hash: "3fa54ac0c48a4cd1cfdab9d8a5cbca5f479c70869bde8bc71afd767090ece9b0",
          record: "accept protected programmable loan for repayment",
        },
      },
      {
        kind: "repay",
        title: "Spring sales repay the loan",
        body: "Tomás pays 5,250 tUSDM to the lender, his collateral comes back, and the protector's reserve is released to the protector. The protector keeps the premium: it is never refunded on early repayment.",
        signer: "Borrower",
        tx: {
          hash: "7613c0c9db38511d1db548adea2d65d87cec741881e2bcc7b33966cbe3f07761",
          record: "repay protected programmable loan with borrower only",
        },
      },
    ],
    outcome:
      "The lender earned 250 tUSDM with a funded cushion behind it, the protector earned 75 tUSDM for underwriting the loan, and Tomás paid 325 tUSDM in total for 60 days of stock financing.",
  },
  {
    id: "dao",
    persona: "A DAO treasury",
    title: "Lending idle stablecoins with a cushion",
    need: "A DAO holds 50,000 tUSDM idle. Its members want fixed yield with a worst case they can read before the multisig signs.",
    terms: [
      { label: "Principal", value: "10,000 tUSDM" },
      { label: "Fixed interest", value: "300 tUSDM" },
      { label: "Term", value: "90 days" },
      { label: "Collateral", value: "40,000 ADA" },
      { label: "Protection", value: "2,500 tUSDM reserve" },
    ],
    steps: [
      {
        kind: "offer",
        title: "The treasury posts a protected offer",
        body: "The DAO's offer requires a reserve, so no borrower can take it without a protector's funded cushion.",
        signer: "Lender",
        tx: {
          hash: "496139f3fb4604e1696b1d4ba35263b97b1d8385dc3aa1e2f0049a5003f2db94",
          record: "post 26 programmable lender offer",
        },
      },
      {
        kind: "protect",
        title: "A protector commits 2,500 tUSDM",
        body: "The protector prices the risk: its break-even default rate is the premium divided by the reserve.",
        signer: "Protector",
        tx: {
          hash: "db4c7f405cf3d6d85f6b690fc5fc6e804e33ccaed3d24ecc8ed663c0718f9b79",
          record: "post 27 programmable protection",
        },
      },
      {
        kind: "borrow",
        title: "A borrower takes the loan",
        body: "Principal moves to the borrower; collateral and reserve lock in the agreement. The DAO can read the exact transaction in plain words first.",
        signer: "Borrower",
        tx: {
          hash: "9b6c17f45c904a6172728f508b063345457d4378fd49523f506c20c35725ce1c",
          record: "accept programmable loan for default",
        },
      },
      {
        kind: "default",
        title: "The borrower defaults; the DAO claims",
        body: "At or after maturity the lender alone may claim. The DAO receives the 40,000 ADA collateral plus the 2,500 tUSDM reserve, in kind, in one transaction. No oracle, auction or bot is involved. This test claim used the standalone command-line exit.",
        signer: "Lender",
        tx: {
          hash: "94a893e8ce95a6cdce948f9ec4018655ba6c2a1920cf221c9815e70d81c6828a",
          record: "claim matured protected programmable loan",
          cliExit: true,
        },
      },
    ],
    outcome:
      "The DAO recovered the collateral plus the reserve instead of the collateral alone. Whether that covers the debt depends on ADA's price on the day, which the Risk Lab lets members model beforehand.",
  },
];

/** The /check page link for a transaction. */
export const checkPath = (hash: string) =>
  `/check?tx=${encodeURIComponent(hash)}`;

export const shortHash = (hash: string) =>
  `${hash.slice(0, 8)}…${hash.slice(-6)}`;
