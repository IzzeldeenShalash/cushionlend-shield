import { z } from "zod";

/**
 * Request and response contracts. Every input is a strict object of bounded
 * primitives, so no client-supplied object ever reaches a database filter.
 * Ledger integers travel as canonical decimal strings.
 */
export const Amount = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,39})$/, "canonical non-negative integer");
export const Hash32 = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "32-byte lowercase hex");
export const Hash28 = z
  .string()
  .regex(/^[a-f0-9]{56}$/, "28-byte lowercase hex");
export const OutputRef = z
  .string()
  .regex(/^[a-f0-9]{64}#(?:0|[1-9]\d{0,4})$/, "txHash#index");
export const Unit = z
  .string()
  .regex(/^(?:lovelace|[a-f0-9]{56}(?:[a-f0-9]{2}){0,32})$/, "asset unit");
export const Lane = z.enum(["native", "programmable"]);
export const Cursor = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "opaque cursor");
export const Limit = z.coerce.number().int().min(1).max(100).default(20);
export const TestAddress = z.string().min(20).max(200).startsWith("addr_test1");

export const Page = z.strictObject({ cursor: Cursor.optional(), limit: Limit });

export const OffersQuery = Page.extend({
  lane: Lane.optional(),
  asset: Unit.optional(),
  minPrincipal: Amount.optional(),
  maxPrincipal: Amount.optional(),
  maxDurationMs: Amount.optional(),
  maxInterest: Amount.optional(),
});
export const ProtectionQuery = Page.extend({ offerRef: OutputRef });
export const LoansQuery = Page.extend({
  role: z.enum(["borrower", "lender", "protector"]).optional(),
  address: TestAddress.optional(),
  state: z.enum(["active", "closed"]).optional(),
});
export const EventsQuery = z.strictObject({
  loanId: Hash32.optional(),
  lane: Lane.optional(),
  kind: z.enum(["LendingOffer", "ProtectionOffer", "Agreement"]).optional(),
});
export const EmptyQuery = z.strictObject({});

export const EvaluateBody = z.strictObject({
  cbor: z
    .string()
    .regex(/^(?:[a-f0-9]{2})+$/, "lowercase hex")
    .max(32_768),
});

export const SimulateBody = z.strictObject({
  debt: Amount,
  collateralLovelace: Amount,
  assetDecimals: z.number().int().min(0).max(19),
  adaPrice: z.string().regex(/^\d{1,12}(?:\.\d{1,12})?$/),
  tokenPrice: z.string().regex(/^\d{1,12}(?:\.\d{1,12})?$/),
  haircut: z.string().regex(/^(?:0(?:\.\d{1,12})?|1(?:\.0{1,12})?)$/),
  defaultProbability: z
    .string()
    .regex(/^(?:0(?:\.\d{1,12})?|1(?:\.0{1,12})?)$/),
  protectors: z
    .array(
      z.strictObject({
        remainingReserve: Amount,
        premium: Amount,
        costs: z.string().regex(/^\d{1,12}(?:\.\d{1,12})?$/),
      }),
    )
    .max(3),
});

export const LabBody = SimulateBody.extend({ principal: Amount });

// Local AI Risk Assistant (F21): a bounded question about one scenario.
export const AssistantBody = z.strictObject({
  question: z.string().trim().min(3).max(500),
  scenario: LabBody,
  useModel: z.boolean().default(true),
});
const AssistantFact = z.object({
  id: z.string(),
  label: z.string(),
  value: z.string().nullable(),
  unit: z.enum(["quote", "ratio", "ada-price", "count"]),
});
export const GuideBody = z.strictObject({
  question: z.string().trim().min(3).max(500),
  /** The screen the user is on, by guide route id; context only. */
  page: z
    .string()
    .regex(/^[a-z-]{1,24}$/)
    .nullable()
    .default(null),
  useModel: z.boolean().default(true),
  /** The last turns of this conversation, for follow-up questions. */
  history: z
    .array(
      z.strictObject({
        question: z.string().max(500),
        answer: z.string().max(1200),
      }),
    )
    .max(4)
    .default([]),
});
const GuideAction = z.object({
  type: z.string(),
  target: z.string(),
  values: z.record(z.string(), z.string()).optional(),
  /** query only: conditions from a fixed list, filled in by the browser. */
  filter: z.record(z.string(), z.string()).optional(),
});
export const GuideView = z.object({
  source: z.enum(["model", "rules", "refusal"]),
  label: z.string(),
  answer: z.string(),
  cited: z.array(
    z.object({ id: z.string(), label: z.string(), text: z.string() }),
  ),
  route: z
    .object({ id: z.string(), path: z.string(), label: z.string() })
    .nullable(),
  actions: z.array(GuideAction),
  followUps: z.array(z.string()),
  /** Documentation sections the answer draws on; `path` opens the Docs page. */
  sources: z.array(
    z.object({
      id: z.string(),
      doc: z.string(),
      title: z.string(),
      section: z.string(),
      anchor: z.string().nullable(),
      path: z.string(),
      excerpt: z.string(),
    }),
  ),
  supported: z.boolean(),
  refusal: z
    .object({
      reason: z.enum(["secrets", "action", "advice", "forecast", "injection"]),
      message: z.string(),
    })
    .nullable(),
  fallbackReason: z
    .enum([
      "disabled",
      "user-disabled",
      "unavailable",
      "model-unavailable",
      "digest-mismatch",
      "timeout",
      "busy",
      "invalid-output",
      "unverified-number",
      "unsafe-output",
    ])
    .nullable(),
  model: z.object({ name: z.string(), digest: z.string() }).nullable(),
  elapsedMs: z.number(),
  disclaimer: z.string(),
});
export const AssistantView = z.object({
  source: z.enum(["model", "rules", "refusal"]),
  label: z.string(),
  answer: z.string(),
  citedFacts: z.array(z.string()),
  facts: z.array(AssistantFact),
  supported: z.boolean(),
  refusal: z
    .object({
      reason: z.enum(["secrets", "action", "advice", "forecast", "injection"]),
      message: z.string(),
    })
    .nullable(),
  fallbackReason: z
    .enum([
      "disabled",
      "user-disabled",
      "unavailable",
      "model-unavailable",
      "digest-mismatch",
      "timeout",
      "busy",
      "invalid-output",
      "unverified-number",
      "unsafe-output",
    ])
    .nullable(),
  model: z.object({ name: z.string(), digest: z.string() }).nullable(),
  elapsedMs: z.number(),
  disclaimer: z.string(),
});
export const AssistantStatus = z.object({
  enabled: z.boolean(),
  available: z.boolean(),
  reason: z
    .enum([
      "disabled",
      "model-unavailable",
      "digest-mismatch",
      "timeout",
      "unavailable",
    ])
    .nullable(),
  model: z.string().nullable(),
  pinnedDigest: z.string().nullable(),
  installed: z
    .object({
      name: z.string(),
      digest: z.string(),
      parameterSize: z.string().nullable(),
      quantization: z.string().nullable(),
      family: z.string().nullable(),
    })
    .nullable(),
  license: z.string().nullable(),
  timeoutMs: z.number(),
  ruleLabel: z.string(),
});

const Recovery = z.object({
  recovered: z.string(),
  shortfall: z.string(),
  overRecovery: z.string(),
  coverage: z.string().nullable(),
});
export const LabView = z.object({
  point: z.object({
    debtValue: z.string(),
    principalValue: z.string(),
    unprotected: Recovery,
    protected: Recovery,
    protectors: z.array(
      z.object({
        performing: z.string(),
        onDefault: z.string(),
        expected: z.string(),
        breakEvenDefaultProbability: z.string().nullable(),
      }),
    ),
    lender: z.object({
      performing: z.string(),
      onDefaultUnprotected: z.string(),
      onDefaultProtected: z.string(),
      expectedUnprotected: z.string(),
      expectedProtected: z.string(),
    }),
    strategicDefaultPrice: z.string().nullable(),
    overRecoveryPrice: z.string().nullable(),
  }),
  recovery: z.array(
    z.object({
      adaPrice: z.string(),
      unprotectedCoverage: z.string().nullable(),
      protectedCoverage: z.string().nullable(),
      unprotectedRecovered: z.string(),
      protectedRecovered: z.string(),
    }),
  ),
  payoff: z.array(
    z.object({
      defaultProbability: z.string(),
      lenderUnprotected: z.string(),
      lenderProtected: z.string(),
      protectors: z.string(),
    }),
  ),
  assumptions: z.array(z.string()),
});

export const Freshness = z.object({
  indexedHeight: z.number().int().nullable(),
  tipHeight: z.number().int().nullable(),
  stale: z.boolean(),
  staleReason: z.string().nullable(),
  coverageStartHeight: z.number().int().nullable(),
});

export const OfferView = z.object({
  ref: OutputRef,
  lane: Lane,
  lender: Hash28,
  termsHash: Hash32,
  asset: Unit,
  principal: Amount,
  interest: Amount,
  collateralLovelace: Amount,
  depositLovelace: Amount,
  durationMs: Amount,
  expiryMs: Amount,
  minProtection: Amount,
  maxProtection: Amount,
  maxPremium: Amount,
  allowedBorrower: Hash28.nullable(),
  createdSlot: Amount,
  status: z.enum(["open", "spent"]),
});
export const ProtectionView = z.object({
  ref: OutputRef,
  lane: Lane,
  offerRef: OutputRef,
  termsHash: Hash32,
  protector: Hash28,
  reserve: Amount,
  premium: Amount,
  expiryMs: Amount,
  depositLovelace: Amount,
  createdSlot: Amount,
  status: z.enum(["open", "spent"]),
});
export const LoanView = z.object({
  loanId: Hash32,
  lane: Lane,
  status: z.enum(["active", "closed"]),
  currentRef: OutputRef,
  version: Amount,
  borrower: Hash28,
  lender: Hash28,
  protectors: z.array(
    z.object({
      protector: Hash28,
      originalReserve: Amount,
      remainingReserve: Amount,
      premiumPaid: Amount,
    }),
  ),
  principalAsset: Unit,
  originalPrincipal: Amount,
  originalInterest: Amount,
  remainingDebt: Amount,
  remainingCollateralLovelace: Amount,
  startedAtMs: Amount,
  maturityMs: Amount,
  confirmedSlot: Amount,
  lastTx: Hash32,
  datumCbor: z.string().regex(/^(?:[a-f0-9]{2}){1,2048}$/),
  refinanceFrom: Hash32.nullable(),
});
export const TransitionView = z.object({
  eventId: z.string(),
  action: z.string(),
  kind: z.string(),
  lane: Lane,
  loanId: Hash32.nullable(),
  txHash: Hash32,
  blockHeight: z.number().int(),
  blockHash: Hash32,
  slot: Amount,
  inputRef: OutputRef.nullable(),
  outputRef: OutputRef.nullable(),
  priorVersion: Amount.nullable(),
  newVersion: Amount.nullable(),
  flows: z.record(z.string(), z.string()),
});

export const Paged = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: Cursor.nullable(),
    freshness: Freshness,
  });

/** The block the index has read up to and its newest protocol transition. */
export const IndexTipView = z.object({
  height: z.number().int(),
  slot: Amount.nullable(),
  blockHash: Hash32.nullable(),
  /** When the indexer last advanced (server clock). */
  updatedAt: z.string().nullable(),
  lastTransition: z
    .object({
      txHash: Hash32,
      action: z.string(),
      kind: z.string(),
      loanId: Hash32.nullable(),
      blockHeight: z.number().int(),
      slot: Amount,
    })
    .nullable(),
});
export const NetworkView = z.object({
  network: z.enum(["preprod", "devnet"]),
  deploymentId: Hash32,
  provider: z.string(),
  lanes: z.array(
    z.object({
      lane: Lane,
      vaultAddress: z.string(),
      loanAuthPolicy: Hash28,
      principalUnit: Unit,
    }),
  ),
  freshness: Freshness,
  /** Null when no index is configured or it has not been built. */
  index: IndexTipView.nullable(),
});
export const OfferDetail = z.object({
  offer: OfferView,
  live: z.boolean().nullable(),
  freshness: Freshness,
});
export const LoanDetail = z.object({
  loan: LoanView,
  transitions: z.array(TransitionView),
  successor: Hash32.nullable(),
  freshness: Freshness,
});
export const PositionsView = z.object({
  address: z.string(),
  paymentKeyHash: Hash28,
  borrowing: z.array(LoanView),
  lending: z.array(LoanView),
  protecting: z.array(LoanView),
  openOffers: z.array(OfferView),
  openProtection: z.array(ProtectionView),
  freshness: Freshness,
});
export const EvaluateView = z.object({
  budgets: z.array(
    z.object({
      purpose: z.string(),
      index: z.number().int(),
      memory: Amount,
      steps: Amount,
    }),
  ),
});

export type Freshness = z.infer<typeof Freshness>;

export const SimulateView = z.object({
  risk: z.object({
    debtValue: z.string(),
    unprotected: z.object({
      recovered: z.string(),
      shortfall: z.string(),
      overRecovery: z.string(),
      coverage: z.string().nullable(),
    }),
    protected: z.object({
      recovered: z.string(),
      shortfall: z.string(),
      overRecovery: z.string(),
      coverage: z.string().nullable(),
    }),
    protectors: z.array(
      z.object({
        performing: z.string(),
        onDefault: z.string(),
        expected: z.string(),
        breakEvenDefaultProbability: z.string().nullable(),
      }),
    ),
  }),
  assumptions: z.array(z.string()),
});
const ListingAction = z.enum(["create-listing", "delete-listing"]);
const ProofHex = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^(?:[a-f0-9]{2})+$/, "lowercase hex");
export const ListingChallengeBody = z.strictObject({
  wallet: TestAddress,
  action: ListingAction,
  listingId: Hash32.nullable().default(null),
});
export const ListingChallengeView = z.object({
  nonce: Hash32,
  action: ListingAction,
  listingId: Hash32.nullable(),
  domain: z.string(),
  network: z.enum(["preprod", "devnet"]),
  deploymentId: Hash32,
  expiresAt: z.string(),
});
const ListingProof = {
  seller: TestAddress,
  nonce: Hash32,
  signature: ProofHex(4000),
  key: ProofHex(400),
};
export const CreateListingBody = z.strictObject({
  ...ListingProof,
  loanId: Hash32,
  stateVersion: Amount,
  currentRef: OutputRef,
  role: z.enum(["lender", "protector"]),
  index: z.number().int().min(0).max(2).nullable(),
  price: Amount,
  expiresAt: Amount,
});
export const DeleteListingBody = z.strictObject(ListingProof);
export const ListingsQuery = Page.extend({
  role: z.enum(["lender", "protector"]).optional(),
  loanId: Hash32.optional(),
  seller: TestAddress.optional(),
  includeStale: z.enum(["true", "false"]).optional(),
});
export const ListingView = z.object({
  listingId: Hash32,
  loanId: Hash32,
  stateVersion: Amount,
  currentRef: OutputRef,
  role: z.enum(["lender", "protector"]),
  index: z.number().int().nullable(),
  seller: Hash28,
  sellerAddress: TestAddress,
  asset: z.string(),
  price: Amount,
  expiresAtMs: Amount,
  createdAt: z.string(),
  status: z.enum(["listed", "withdrawn", "filled", "expired"]),
  validity: z.enum([
    "valid",
    "stale",
    "closed",
    "expired",
    "withdrawn",
    "filled",
  ]),
  verified: z.literal(true),
  holdsFunds: z.literal(false),
});
export const ListingsView = z.object({ items: z.array(ListingView) });
export const ListingDeletedView = z.object({
  listingId: Hash32,
  status: z.literal("withdrawn"),
});
const LeaderboardAction = z.enum(["opt-in", "opt-out"]);
export const LeaderboardChallengeBody = z.strictObject({
  address: TestAddress,
  action: LeaderboardAction,
});
export const LeaderboardChallengeView = z.object({
  nonce: Hash32,
  action: LeaderboardAction,
  message: z.string(),
  expiresAt: z.string(),
});
export const LeaderboardProofBody = z.strictObject({
  address: TestAddress,
  nonce: Hash32,
  signature: ProofHex(4000),
  key: ProofHex(400),
});
export const LeaderboardStatusQuery = z.strictObject({ address: TestAddress });
export const LeaderboardStatusView = z.object({
  address: TestAddress,
  optedIn: z.boolean(),
});
// Loan request board: nonbinding, off-chain requests a borrower signs for.
export const RequestId = z
  .string()
  .regex(/^[a-f0-9]{32}$/, "16-byte lowercase hex");
const SmallInt = (min: number, max: number) =>
  z.number().int().min(min).max(max);
export const RequestTerms = z.strictObject({
  /** Whole tUSDM, 1 to 1,000,000,000,000. */
  principal: Amount,
  /** Most interest for the whole term, in basis points of the principal. */
  maxRateBps: SmallInt(1, 10_000),
  termDays: SmallInt(1, 365),
  /** Most ADA collateral the borrower will lock, whole ADA, 2 to 1,000,000. */
  maxCollateralAda: Amount,
  wantsProtection: z.boolean(),
  /** Days the request stays open, 1 to 30. */
  expiryDays: SmallInt(1, 30),
});
const RequestAction = z.enum(["post", "cancel"]);
export const RequestChallengeBody = z.strictObject({
  address: TestAddress,
  action: RequestAction,
  /** The terms to post (post only). */
  terms: RequestTerms.nullable().default(null),
  /** The request to cancel (cancel only). */
  requestId: RequestId.nullable().default(null),
});
export const RequestChallengeView = z.object({
  nonce: Hash32,
  action: RequestAction,
  message: z.string(),
  expiresAt: z.string(),
});
const RequestProof = {
  address: TestAddress,
  nonce: Hash32,
  signature: ProofHex(4000),
  key: ProofHex(400),
};
export const CreateRequestBody = z.strictObject({
  ...RequestProof,
  terms: RequestTerms,
});
export const CancelRequestBody = z.strictObject(RequestProof);
const SmallIntQuery = (min: number, max: number) =>
  z.coerce.number().int().min(min).max(max);
export const RequestsQuery = Page.extend({
  minPrincipal: Amount.optional(),
  maxPrincipal: Amount.optional(),
  maxTermDays: SmallIntQuery(1, 365).optional(),
  minRateBps: SmallIntQuery(0, 10_000).optional(),
  protection: z.enum(["wanted", "not-needed"]).optional(),
  borrower: TestAddress.optional(),
});
export const RequestView = z.object({
  requestId: RequestId,
  borrower: Hash28,
  borrowerAddress: TestAddress,
  principal: Amount,
  maxRateBps: z.number().int(),
  /** floor(principal × maxRateBps ÷ 10,000): the most interest asked for. */
  maxInterest: Amount,
  termDays: z.number().int(),
  maxCollateralLovelace: Amount,
  wantsProtection: z.boolean(),
  createdAt: z.string(),
  expiresAt: z.string(),
  binding: z.literal(false),
  holdsFunds: z.literal(false),
});
export const RequestsView = z.object({
  items: z.array(RequestView),
  nextCursor: Cursor.nullable(),
});
export const RequestCancelledView = z.object({
  requestId: RequestId,
  status: z.literal("cancelled"),
});
export const LeaderboardView = z.object({
  optedIn: z.number().int(),
  truncated: z.boolean(),
  borrowers: z.array(
    z.object({
      rank: z.number().int(),
      address: TestAddress,
      paymentKeyHash: Hash28,
      agreements: z.number().int(),
      active: z.number().int(),
      repaid: z.number().int(),
      defaulted: z.number().int(),
      grade: z.enum(["A+", "A", "B", "C", "D", "F", "New"]),
    }),
  ),
  protectors: z.array(
    z.object({
      rank: z.number().int(),
      address: TestAddress,
      paymentKeyHash: Hash28,
      loansProtected: z.number().int(),
      active: z.number().int(),
      repaid: z.number().int(),
      defaulted: z.number().int(),
      premiumsEarned: Amount,
    }),
  ),
  limitations: z.array(z.string()),
});
const CoverageView = Freshness.extend({
  complete: z.boolean(),
  rollbacks: z.number().int(),
  lastRollback: z
    .object({ height: z.number().int(), rejoinHeight: z.number().int() })
    .nullable(),
  label: z.string(),
});
const Outcome = z.enum([
  "active",
  "repaid",
  "defaulted",
  "refinanced",
  "closed-unclassified",
]);
export const AnalyticsView = z.object({
  coverage: CoverageView,
  truncated: z.boolean(),
  agreements: z.object({
    originated: z.number().int(),
    active: z.number().int(),
    closed: z.number().int(),
    repaid: z.number().int(),
    defaulted: z.number().int(),
    refinanced: z.number().int(),
    unclassified: z.number().int(),
    partialRepayments: z.number().int(),
    assignments: z.number().int(),
  }),
  assets: z.array(
    z.object({
      unit: z.string(),
      originated: z.number().int(),
      active: z.number().int(),
      originatedPrincipal: Amount,
      outstandingDebt: Amount,
      activeReserves: Amount,
      reserveCoverageBps: Amount.nullable(),
    }),
  ),
  activeCollateralLovelace: Amount,
  /** Protocol transactions per window of chain time; null before indexing. */
  transactions: z
    .object({
      days: z.number().int(),
      current: z.object({
        total: z.number().int(),
        flagged: z.number().int(),
        highRisk: z.number().int(),
        verified: z.number().int(),
      }),
      previous: z.object({
        total: z.number().int(),
        flagged: z.number().int(),
        highRisk: z.number().int(),
        verified: z.number().int(),
      }),
      /** The index cursor's slot: the series' and windows' end. */
      endSlot: Amount,
      /** Per day of chain time, oldest first, the last ending at endSlot. */
      daily: z
        .array(
          z.object({
            total: z.number().int(),
            flagged: z.number().int(),
            highRisk: z.number().int(),
          }),
        )
        .max(365),
      /** Per hour of chain time over the last day, oldest first. */
      hourly: z
        .array(
          z.object({
            total: z.number().int(),
            flagged: z.number().int(),
            highRisk: z.number().int(),
          }),
        )
        .max(24),
    })
    .nullable(),
  openOffers: z.number().int(),
  openProtection: z.number().int(),
  recent: z.array(
    z.object({
      txHash: Hash32,
      action: z.string(),
      detail: z.string().nullable(),
      loanId: Hash32.nullable(),
      newVersion: Amount.nullable(),
      blockHeight: z.number().int(),
      slot: Amount,
    }),
  ),
});
const RoleHistory = z.object({
  agreements: z.number().int(),
  active: z.number().int(),
  repaid: z.number().int(),
  defaulted: z.number().int(),
  refinanced: z.number().int(),
  unclassified: z.number().int(),
  firstSlot: Amount.nullable(),
  lastSlot: Amount.nullable(),
  loans: z.array(
    z.object({
      loanId: Hash32,
      outcome: Outcome,
      asset: z.string(),
      principal: Amount,
      interest: Amount,
      partialRepayments: z.number().int(),
      createdTx: Hash32.nullable(),
      createdSlot: Amount.nullable(),
      closedTx: Hash32.nullable(),
      closedSlot: Amount.nullable(),
    }),
  ),
});
/** Aggregate counts and amounts of one key's record; no hash or address. */
const Count = z.number().int().min(0).max(1_000_000);
const AssetLabel = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9._ -]+$/)
  // A display name, never an address, credential or hash.
  .refine((v) => !/^(?:addr|stake)/i.test(v) && !/[a-f0-9]{16}/i.test(v));
const BaseUnits = z.string().regex(/^(?:0|[1-9]\d{0,19})$/);
export const CreditSummaryView = z.strictObject({
  borrowed: Count,
  repaid: Count,
  defaulted: Count,
  refinanced: Count,
  open: Count,
  unclassified: Count,
  partialRepayments: Count,
  loansWithPartials: Count,
  principal: z
    .array(
      z.strictObject({
        asset: AssetLabel,
        loans: Count,
        average: BaseUnits,
        largest: BaseUnits,
      }),
    )
    .max(4),
  lent: Count,
  protected: Count,
  firstBlock: z.number().int().min(0).max(1_000_000_000).nullable(),
  lastBlock: z.number().int().min(0).max(1_000_000_000).nullable(),
});
export const CreditView = z.object({
  address: TestAddress,
  paymentKeyHash: Hash28,
  coverage: CoverageView,
  truncated: z.boolean(),
  borrower: RoleHistory,
  lender: RoleHistory,
  protector: RoleHistory,
  summary: CreditSummaryView,
  limitations: z.array(z.string()),
});
export const ExplorerTxView = z.object({
  txHash: Hash32,
  events: z.array(
    z.object({
      eventId: z.string(),
      kind: z.string(),
      action: z.string(),
      lane: z.string(),
      blockHeight: z.number().int(),
      slot: Amount,
      inputRef: OutputRef.nullable(),
      outputRef: OutputRef.nullable(),
      loanId: Hash32.nullable(),
      priorVersion: Amount.nullable(),
      newVersion: Amount.nullable(),
      flows: z.record(z.string(), z.string()),
    }),
  ),
  coverage: CoverageView,
});
export const LoansPage = Paged(LoanView);
export const OffersPage = Paged(OfferView);
export const ProtectionPage = Paged(ProtectionView);

export const TxHash = Hash32;
export const UtxosView = z.object({
  address: z.string(),
  utxos: z.array(
    z.object({
      txHash: Hash32,
      outputIndex: z.number().int(),
      address: z.string(),
      lovelace: Amount,
      assets: z.array(z.object({ unit: Unit, quantity: Amount })),
    }),
  ),
  truncated: z.boolean(),
});
export const TxStatusView = z.object({
  txHash: Hash32,
  status: z.enum(["confirmed", "unknown"]),
  blockHash: Hash32.optional(),
  blockHeight: z.number().int().optional(),
  slot: Amount.optional(),
  confirmations: z.number().int().optional(),
  /** The confirmed transaction's CBOR, for the Transaction X-Ray. */
  cbor: z
    .string()
    .max(65_536)
    .regex(/^(?:[a-f0-9]{2})+$/)
    .optional(),
  tipHeight: z.number().int(),
});
export const ProtocolParametersView = z.object({
  minFeeA: Amount,
  minFeeB: Amount,
  maxTxSize: z.number().int(),
  coinsPerUtxoByte: Amount,
  tip: z.object({ height: z.number().int(), slot: Amount, hash: Hash32 }),
});

const Ref = OutputRef;
const Lovelace = Amount;
export const WalletPlanBody = z.strictObject({
  changeAddress: TestAddress,
  funding: z.array(Ref).min(1).max(40),
  collateral: z.array(Ref).max(3),
  maxFee: Lovelace,
});
export const BuildOfferBody = z.strictObject({
  wallet: WalletPlanBody,
  terms: z.strictObject({
    principal: Amount,
    interest: Amount,
    collateralLovelace: Lovelace,
    durationMs: Amount,
    expiryMs: Amount,
    minProtection: Amount,
    maxProtection: Amount,
    maxPremium: Amount,
    depositLovelace: Lovelace,
    allowedBorrower: Hash28.nullable(),
  }),
});
export const BuildProtectionBody = z.strictObject({
  wallet: WalletPlanBody,
  offerRef: Ref,
  termsHash: Hash32,
  reserve: Amount,
  premium: Amount,
  expiryMs: Amount,
  depositLovelace: Lovelace,
});
export const BuildCancelBody = z.strictObject({
  wallet: WalletPlanBody,
  target: Ref,
});
const ProtectionPick = z.strictObject({
  ref: Ref,
  protector: Hash28,
  reserve: Amount,
  premium: Amount,
});
const Acceptance = z.strictObject({
  offerRef: Ref,
  termsHash: Hash32,
  stateDeposit: Lovelace,
  protections: z.array(ProtectionPick).max(3),
});
const LoanTarget = z.strictObject({
  loanRef: Ref,
  loanId: Hash32,
  version: Amount,
});
export const BuildAcceptBody = z.strictObject({
  wallet: WalletPlanBody,
  acceptance: Acceptance,
});
export const BuildLoanBody = z.strictObject({
  wallet: WalletPlanBody,
  loan: LoanTarget,
});
export const BuildPartialBody = z.strictObject({
  wallet: WalletPlanBody,
  loan: LoanTarget,
  payment: Amount,
});
export const BuildAssignBody = z.strictObject({
  wallet: WalletPlanBody,
  loan: LoanTarget,
  position: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("lender") }),
    z.strictObject({
      kind: z.literal("protector"),
      index: z.number().int().min(0).max(2),
    }),
  ]),
  purchase: Amount,
});
export const BuildRefinanceBody = z.strictObject({
  wallet: WalletPlanBody,
  loan: LoanTarget,
  acceptance: Acceptance,
});
export const BuildView = z.object({
  cbor: z.string().regex(/^(?:[a-f0-9]{2})+$/),
  bodyHash: Hash32,
  validity: z.object({
    lowerSlot: z.number().int(),
    upperSlot: z.number().int(),
  }),
  vaultAddress: TestAddress,
  principalUnit: Unit,
  ref: OutputRef.optional(),
  termsHash: Hash32.optional(),
  refundTopUp: Amount.optional(),
});

/** The local model's rewording of a pre-signing summary, or the app's own text. */
export const DescribeView = z.object({
  source: z.enum(["model", "rules"]),
  label: z.string(),
  text: z.string(),
  fallbackReason: AssistantView.shape.fallbackReason,
  model: z.object({ name: z.string(), digest: z.string() }).nullable(),
  elapsedMs: z.number(),
  disclaimer: z.string(),
});

/** Pricing history: one principal asset and a term in days (up to 365). */
export const PricingQuery = z.strictObject({
  unit: Unit,
  termDays: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?$/, "days, up to six decimals")
    .refine((v) => Number(v) > 0 && Number(v) <= 365, "0 to 365 days"),
});
const PriceRange = z.object({
  outcome: z.enum(["repaid", "defaulted", "refinanced", "open"]),
  n: z.number().int(),
  /** Two-decimal percentages; null below the minimum sample. */
  p25: z.string().nullable(),
  median: z.string().nullable(),
  p75: z.string().nullable(),
});
export const PricingView = z.object({
  unit: Unit,
  termDays: z.string(),
  bucket: z.object({
    id: z.enum(["day", "week", "month", "quarter", "long"]),
    label: z.string(),
  }),
  minSample: z.number().int(),
  agreements: z.number().int(),
  interest: z.object({
    groups: z.array(PriceRange),
    unclassified: z.number().int(),
  }),
  premium: z.object({
    groups: z.array(PriceRange),
    unclassified: z.number().int(),
  }),
  truncated: z.boolean(),
  coverage: CoverageView,
  basis: z.string(),
  note: z.string(),
});

/** Opt-in wording of a credit summary by the local model: aggregates only. */
export const CreditWordingBody = z.strictObject({
  summary: CreditSummaryView,
  useModel: z.boolean(),
});
export const CreditWordingView = z.object({
  source: z.enum(["model", "rules"]),
  label: z.string(),
  text: z.string(),
  /** The deterministic sentences the wording is checked against. */
  sentences: z.array(z.string()),
  fallbackReason: z
    .enum([
      "disabled",
      "user-disabled",
      "unavailable",
      "model-unavailable",
      "digest-mismatch",
      "timeout",
      "busy",
      "invalid-output",
      "unverified-number",
      "unsafe-output",
    ])
    .nullable(),
  model: z.object({ name: z.string(), digest: z.string() }).nullable(),
  elapsedMs: z.number(),
  disclaimer: z.string(),
});

/** The X-Ray's learned anomaly check for one transaction (experimental). */
export const AnomalyView = z.object({
  txHash: Hash32,
  /**
   * insufficient-data below the minimum training size; not-indexed when the
   * index holds no protocol event of the transaction.
   */
  status: z.enum(["scored", "insufficient-data", "not-indexed"]),
  minimumTrainingSize: z.number().int(),
  /** Indexed protocol transactions the model was trained on. */
  trainingSize: z.number().int(),
  trainedAt: z.string().nullable(),
  /** True when training read only the latest transitions. */
  truncated: z.boolean(),
  model: z.object({
    method: z.literal("isolation-forest"),
    trees: z.number().int(),
    sampleSize: z.number().int(),
    seed: z.number().int(),
    features: z.array(z.string()),
  }),
  /** Isolation-forest score in (0, 1]; about 0.5 or below is ordinary. */
  score: z.number().min(0).max(1).nullable(),
  /** Share of training transactions scoring lower, 0 to 100. */
  percentile: z.number().int().min(0).max(100).nullable(),
  verdict: z.enum(["typical", "unusual"]).nullable(),
  /** The features that set it apart most, in plain words (at most three). */
  contributions: z
    .array(
      z.object({
        feature: z.string(),
        detail: z.string(),
        weight: z.number(),
      }),
    )
    .max(3),
  coverage: CoverageView,
  note: z.string(),
});
