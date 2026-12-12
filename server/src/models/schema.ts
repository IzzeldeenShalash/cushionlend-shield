import type { Db, Document, IndexDescription } from "mongodb";

/**
 * MCP §9.3 collections. Every document carries network, deploymentId,
 * schemaVersion and timestamps, and none of it is financial authority: the
 * ledger is. Ledger integers are canonical decimal strings.
 */
export const SCHEMA_VERSION = 1;

const NETWORK = { enum: ["preprod", "devnet"] };
const HEX = (bytes: number) => ({
  bsonType: "string",
  pattern: `^[a-f0-9]{${2 * bytes}}$`,
});
const REF = { bsonType: "string", pattern: "^[a-f0-9]{64}#[0-9]{1,5}$" };
const AMOUNT = { bsonType: "string", pattern: "^(0|[1-9][0-9]{0,39})$" };
const INT = { bsonType: "int", minimum: 0 };
const DATE = { bsonType: "date" };
const STR = (max: number) => ({ bsonType: "string", maxLength: max });
const NULLABLE = (schema: Document) => ({
  oneOf: [schema, { bsonType: "null" }],
});
const VALUE = {
  bsonType: "object",
  maxProperties: 64,
  additionalProperties: AMOUNT,
};

const COMMON = {
  _id: {},
  network: NETWORK,
  deploymentId: HEX(32),
  schemaVersion: { bsonType: "int", minimum: 1 },
  createdAt: DATE,
  updatedAt: DATE,
};
const COMMON_REQUIRED = Object.keys(COMMON).filter((k) => k !== "_id");
const ND = { network: 1, deploymentId: 1 } as const;

type Spec = {
  name: string;
  properties: Record<string, Document>;
  required: string[];
  indexes: IndexDescription[];
};

const unique = (
  name: string,
  key: Record<string, 1 | -1>,
): IndexDescription => ({
  name,
  key: { ...ND, ...key },
  unique: true,
});
const index = (
  name: string,
  key: Record<string, 1 | -1>,
): IndexDescription => ({ name, key: { ...ND, ...key } });

export const COLLECTIONS: readonly Spec[] = [
  {
    name: "offers",
    properties: {
      position: {
        bsonType: "string",
        pattern: "^[0-9]{12}:[0-9]{5}:[0-9]{5}$",
      },
      ref: REF,
      lane: { enum: ["native", "programmable"] },
      lenderCredential: HEX(28),
      termsHash: HEX(32),
      terms: { bsonType: "object" },
      datumCbor: STR(4096),
      asset: STR(120),
      status: { enum: ["open", "spent"] },
      expiryMs: AMOUNT,
      createdSlot: AMOUNT,
      createdTx: HEX(32),
      spentTx: NULLABLE(HEX(32)),
      spentSlot: NULLABLE(AMOUNT),
    },
    required: [
      "ref",
      "lane",
      "lenderCredential",
      "termsHash",
      "terms",
      "asset",
      "status",
      "createdSlot",
    ],
    indexes: [
      unique("offer_ref", { ref: 1 }),
      index("offer_status_expiry", { status: 1, expiryMs: 1 }),
      index("offer_status_position", { status: 1, position: 1 }),
      index("offer_lender_status", { lenderCredential: 1, status: 1 }),
    ],
  },
  {
    name: "protectionOffers",
    properties: {
      position: {
        bsonType: "string",
        pattern: "^[0-9]{12}:[0-9]{5}:[0-9]{5}$",
      },
      ref: REF,
      lane: { enum: ["native", "programmable"] },
      offerRef: REF,
      termsHash: HEX(32),
      protector: HEX(28),
      reserve: AMOUNT,
      premium: AMOUNT,
      expiryMs: AMOUNT,
      datumCbor: STR(4096),
      status: { enum: ["open", "spent"] },
      createdSlot: AMOUNT,
      createdTx: HEX(32),
      spentTx: NULLABLE(HEX(32)),
      spentSlot: NULLABLE(AMOUNT),
    },
    required: [
      "ref",
      "lane",
      "offerRef",
      "termsHash",
      "protector",
      "reserve",
      "premium",
      "expiryMs",
      "status",
    ],
    indexes: [
      unique("protection_ref", { ref: 1 }),
      index("protection_offer_status", { offerRef: 1, status: 1 }),
      index("protection_status_position", { status: 1, position: 1 }),
      index("protection_protector_status", { protector: 1, status: 1 }),
    ],
  },
  {
    name: "agreements",
    properties: {
      position: {
        bsonType: "string",
        pattern: "^[0-9]{12}:[0-9]{5}:[0-9]{5}$",
      },
      loanId: HEX(32),
      lane: { enum: ["native", "programmable"] },
      authAsset: STR(120),
      currentRef: REF,
      version: AMOUNT,
      versionNum: { bsonType: "long", minimum: 0 },
      datumSnapshot: { bsonType: "object" },
      datumCbor: STR(4096),
      status: { enum: ["active", "closed"] },
      borrower: HEX(28),
      lender: HEX(28),
      protectors: { bsonType: "array", maxItems: 16, items: HEX(28) },
      maturityMs: AMOUNT,
      confirmedSlot: AMOUNT,
      lastTx: HEX(32),
    },
    required: [
      "loanId",
      "lane",
      "authAsset",
      "currentRef",
      "version",
      "status",
      "borrower",
      "lender",
      "maturityMs",
    ],
    indexes: [
      unique("agreement_loan", { loanId: 1 }),
      unique("agreement_current_ref", { currentRef: 1 }),
      index("agreement_borrower", { borrower: 1 }),
      index("agreement_lender", { lender: 1 }),
      index("agreement_protectors", { protectors: 1 }),
      index("agreement_status_maturity", { status: 1, maturityMs: 1 }),
      index("agreement_status_position", { status: 1, position: 1 }),
      index("agreement_refinance_from", {
        "datumSnapshot.refinance_from.value": 1,
      }),
    ],
  },
  {
    name: "transitions",
    properties: {
      eventId: STR(220),
      lane: { enum: ["native", "programmable"] },
      kind: { enum: ["LendingOffer", "ProtectionOffer", "Agreement"] },
      action: {
        enum: [
          "offer-posted",
          "offer-spent",
          "protection-posted",
          "protection-spent",
          "agreement-created",
          "agreement-updated",
          "agreement-closed",
        ],
      },
      txHash: HEX(32),
      txIndex: INT,
      seq: INT,
      blockHash: HEX(32),
      blockHeight: INT,
      slot: AMOUNT,
      inputRef: NULLABLE(REF),
      outputRef: NULLABLE(REF),
      loanId: NULLABLE(HEX(32)),
      priorVersion: NULLABLE(AMOUNT),
      newVersion: NULLABLE(AMOUNT),
      flows: { bsonType: "object" },
      datumCbor: NULLABLE(STR(4096)),
      value: NULLABLE(VALUE),
    },
    required: [
      "eventId",
      "lane",
      "kind",
      "action",
      "txHash",
      "txIndex",
      "seq",
      "blockHash",
      "blockHeight",
      "slot",
    ],
    indexes: [
      unique("transition_event", { eventId: 1 }),
      index("transition_loan_slot", { loanId: 1, blockHeight: 1 }),
      index("transition_tx", { txHash: 1 }),
      index("transition_block", { blockHash: 1 }),
      index("transition_order", { blockHeight: 1, seq: 1 }),
    ],
  },
  {
    name: "txObservations",
    properties: {
      hash: HEX(32),
      status: { enum: ["pending", "confirmed", "rolled-back", "unknown"] },
      confirmations: INT,
      slot: NULLABLE(AMOUNT),
      blockHash: NULLABLE(HEX(32)),
      lastChecked: DATE,
    },
    required: ["hash", "status", "confirmations", "lastChecked"],
    indexes: [
      unique("observation_hash", { hash: 1 }),
      index("observation_status_checked", { status: 1, lastChecked: 1 }),
    ],
  },
  {
    name: "positionListings",
    properties: {
      listingId: HEX(32),
      loanId: HEX(32),
      stateVersion: AMOUNT,
      role: { enum: ["lender", "protector"] },
      index: INT,
      seller: HEX(28),
      sellerAddress: STR(200),
      currentRef: REF,
      asset: STR(120),
      price: AMOUNT,
      expiry: DATE,
      expiresAtMs: AMOUNT,
      verifiedProofDigest: NULLABLE(HEX(32)),
      status: { enum: ["listed", "withdrawn", "filled", "expired"] },
    },
    required: [
      "listingId",
      "loanId",
      "stateVersion",
      "role",
      "seller",
      "sellerAddress",
      "currentRef",
      "asset",
      "price",
      "expiry",
      "expiresAtMs",
      "status",
    ],
    indexes: [
      unique("listing_id", { listingId: 1 }),
      index("listing_loan_version_status", {
        loanId: 1,
        stateVersion: 1,
        status: 1,
      }),
      // Nonbinding metadata only: expired listings are removed.
      { name: "listing_expiry_ttl", key: { expiry: 1 }, expireAfterSeconds: 0 },
    ],
  },
  {
    name: "challenges",
    properties: {
      nonceHash: HEX(32),
      wallet: STR(200),
      action: STR(128),
      expiresAt: DATE,
      usedAt: NULLABLE(DATE),
    },
    required: ["nonceHash", "wallet", "action", "expiresAt"],
    indexes: [
      unique("challenge_nonce", { nonceHash: 1 }),
      {
        name: "challenge_expiry_ttl",
        key: { expiresAt: 1 },
        expireAfterSeconds: 0,
      },
    ],
  },
  {
    // Opt-in public leaderboard: one wallet per payment key, after a
    // verified CIP-8 proof. No key, signature or nonce is stored.
    name: "leaderboardOptIns",
    properties: {
      paymentKeyHash: HEX(28),
      address: STR(200),
      verifiedProofDigest: HEX(32),
      optedInAt: DATE,
    },
    required: ["paymentKeyHash", "address", "verifiedProofDigest", "optedInAt"],
    indexes: [
      unique("leaderboard_key", { paymentKeyHash: 1 }),
      index("leaderboard_opted_in", { optedInAt: 1 }),
    ],
  },
  {
    // Loan request board: nonbinding off-chain requests, each posted with a
    // verified CIP-8 proof by the borrower's payment key. They expire by
    // themselves (at most 30 days); no key, signature or nonce is stored.
    name: "loanRequests",
    properties: {
      requestId: HEX(16),
      borrower: HEX(28),
      borrowerAddress: STR(200),
      principal: AMOUNT,
      // The principal zero-padded to 13 digits, so a range filter on the
      // string is exact (principals are at most 10^12).
      principalKey: { bsonType: "string", pattern: "^[0-9]{13}$" },
      maxRateBps: { bsonType: "int", minimum: 1, maximum: 10_000 },
      termDays: { bsonType: "int", minimum: 1, maximum: 365 },
      maxCollateralLovelace: AMOUNT,
      wantsProtection: { bsonType: "bool" },
      expiresAt: DATE,
      verifiedProofDigest: HEX(32),
    },
    required: [
      "requestId",
      "borrower",
      "borrowerAddress",
      "principal",
      "principalKey",
      "maxRateBps",
      "termDays",
      "maxCollateralLovelace",
      "wantsProtection",
      "expiresAt",
      "verifiedProofDigest",
    ],
    indexes: [
      unique("request_id", { requestId: 1 }),
      index("request_borrower_expiry", { borrower: 1, expiresAt: 1 }),
      index("request_newest", { createdAt: -1, requestId: -1 }),
      index("request_principal", { principalKey: 1 }),
      {
        name: "request_expiry_ttl",
        key: { expiresAt: 1 },
        expireAfterSeconds: 0,
      },
    ],
  },
  {
    // Phone push: one browser push subscription per device, bound to the
    // wallet whose CIP-8 proof registered it. The endpoint is a capability,
    // so it is kept for sending and looked up by its digest.
    name: "pushSubscriptions",
    properties: {
      paymentKeyHash: HEX(28),
      address: STR(200),
      endpointHash: HEX(32),
      endpoint: STR(1000),
      p256dh: { bsonType: "string", pattern: "^[A-Za-z0-9_-]{87}$" },
      auth: { bsonType: "string", pattern: "^[A-Za-z0-9_-]{22}$" },
      verifiedProofDigest: HEX(32),
      lastSentAt: NULLABLE(DATE),
      failures: INT,
    },
    required: [
      "paymentKeyHash",
      "address",
      "endpointHash",
      "endpoint",
      "p256dh",
      "auth",
      "verifiedProofDigest",
      "failures",
    ],
    indexes: [
      unique("push_endpoint", { endpointHash: 1 }),
      index("push_key_updated", { paymentKeyHash: 1, updatedAt: 1 }),
    ],
  },
  {
    // Weekly digest opt-ins, one per payment key, after a CIP-8 proof; the
    // last ISO week sent makes sending idempotent per wallet and week.
    name: "digestSubscriptions",
    properties: {
      paymentKeyHash: HEX(28),
      address: STR(200),
      verifiedProofDigest: HEX(32),
      telegramChatId: NULLABLE({
        bsonType: "string",
        pattern: "^-?[0-9]{1,20}$",
      }),
      lastWeek: NULLABLE({
        bsonType: "string",
        pattern: "^[0-9]{4}-W[0-9]{2}$",
      }),
      lastSentAt: NULLABLE(DATE),
    },
    required: ["paymentKeyHash", "address", "verifiedProofDigest"],
    indexes: [
      unique("digest_key", { paymentKeyHash: 1 }),
      index("digest_week", { lastWeek: 1 }),
      index("digest_chat", { telegramChatId: 1 }),
    ],
  },
  {
    // One record per wallet and message sent, so an event is pushed once;
    // only a digest of the two is kept, and records expire.
    name: "pushDeliveries",
    properties: {
      deliveryKey: HEX(32),
      sentAt: DATE,
      expiresAt: DATE,
    },
    required: ["deliveryKey", "sentAt", "expiresAt"],
    indexes: [
      unique("delivery_key", { deliveryKey: 1 }),
      {
        name: "delivery_expiry_ttl",
        key: { expiresAt: 1 },
        expireAfterSeconds: 0,
      },
    ],
  },
  {
    // Where the push sender is in the index's transitions.
    name: "notifierState",
    properties: {
      name: STR(64),
      height: INT,
    },
    required: ["name", "height"],
    indexes: [unique("notifier_name", { name: 1 })],
  },
  {
    name: "indexerCheckpoints",
    properties: {
      source: STR(64),
      cursor: INT,
      blockHash: NULLABLE(HEX(32)),
      slot: NULLABLE(AMOUNT),
      lastSuccess: NULLABLE(DATE),
      coverageStart: INT,
      reorgWindow: INT,
      confirmDepth: { bsonType: "int", minimum: 1 },
      recent: {
        bsonType: "array",
        maxItems: 512,
        items: {
          bsonType: "object",
          required: ["height", "hash"],
          properties: { height: INT, hash: HEX(32) },
        },
      },
      // Blocks dropped by rollbacks and where the index rejoined, so a
      // reconnecting event client can be told its true rejoin point.
      orphaned: {
        bsonType: "array",
        maxItems: 512,
        items: {
          bsonType: "object",
          required: ["height", "hash", "rejoinHeight", "rejoinHash"],
          properties: {
            height: INT,
            hash: HEX(32),
            rejoinHeight: INT,
            rejoinHash: HEX(32),
          },
        },
      },
      stale: { bsonType: "bool" },
      staleReason: NULLABLE(STR(200)),
      tipHeight: NULLABLE(INT),
    },
    required: [
      "source",
      "cursor",
      "coverageStart",
      "reorgWindow",
      "confirmDepth",
      "recent",
      "stale",
    ],
    indexes: [unique("checkpoint_source", { source: 1 })],
  },
  {
    name: "analyticsSnapshots",
    properties: {
      bucket: STR(64),
      counts: { bsonType: "object" },
      rawTotals: { bsonType: "object" },
      coverageStart: INT,
      asOfSlot: AMOUNT,
    },
    required: ["bucket", "counts", "rawTotals", "coverageStart", "asOfSlot"],
    indexes: [unique("analytics_bucket", { bucket: 1 })],
  },
  {
    name: "evidenceRuns",
    properties: {
      commit: { bsonType: "string", pattern: "^[a-f0-9]{40}$" },
      runId: STR(100),
      scriptHash: HEX(28),
      suite: STR(100),
      result: { enum: ["pass", "fail"] },
      artifactDigest: HEX(32),
      generatedAt: DATE,
    },
    required: [
      "commit",
      "runId",
      "suite",
      "result",
      "artifactDigest",
      "generatedAt",
    ],
    indexes: [
      unique("evidence_run", { runId: 1 }),
      index("evidence_commit_suite", { commit: 1, suite: 1 }),
    ],
  },
];

function validator(spec: Spec): Document {
  return {
    $jsonSchema: {
      bsonType: "object",
      required: [...COMMON_REQUIRED, ...spec.required],
      additionalProperties: false,
      properties: { ...COMMON, ...spec.properties },
    },
  };
}

/**
 * Create or update every collection's validator and indexes, or only the
 * named ones. Idempotent.
 */
export async function ensureSchema(db: Db, only?: readonly string[]) {
  const existing = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map(
      (c) => c.name,
    ),
  );
  for (const spec of COLLECTIONS) {
    if (only && !only.includes(spec.name)) continue;
    if (existing.has(spec.name))
      await db.command({
        collMod: spec.name,
        validator: validator(spec),
        validationLevel: "strict",
        validationAction: "error",
      });
    else
      await db.createCollection(spec.name, {
        validator: validator(spec),
        validationLevel: "strict",
        validationAction: "error",
      });
    await db.collection(spec.name).createIndexes(spec.indexes);
  }
}

/** The live schema and indexes, for evidence. */
export async function describeSchema(db: Db) {
  const out: Record<string, unknown> = {};
  for (const spec of COLLECTIONS) {
    const [info] = await db.listCollections({ name: spec.name }).toArray();
    out[spec.name] = {
      validator: (info as { options?: { validator?: unknown } } | undefined)
        ?.options?.validator,
      indexes: (await db.collection(spec.name).listIndexes().toArray()).map(
        ({ name, key, unique, expireAfterSeconds }) => ({
          name,
          key,
          ...(unique ? { unique } : {}),
          ...(expireAfterSeconds !== undefined ? { expireAfterSeconds } : {}),
        }),
      ),
    };
  }
  return out;
}
