import { decodeAbi } from "@cushionlend/shared";
import type { Db, Document, Filter } from "mongodb";
import type { z } from "zod";
import type {
  Freshness,
  LoansQuery,
  OffersQuery,
  ProtectionQuery,
} from "../api/schemas.js";
import { ApiError } from "../middleware/envelope.js";

export type ReadScope = { network: "preprod" | "devnet"; deploymentId: string };

/** The indexer runs every ~10 s; a checkpoint older than this is not current. */
export const STALE_AFTER_MS = 5 * 60_000;

type Plain = Record<string, unknown>;
const str = (value: unknown) => String(value);
const unit = (
  asset: { policy_id?: unknown; asset_name?: unknown } | undefined,
) =>
  asset?.policy_id
    ? `${str(asset.policy_id)}${str(asset.asset_name ?? "")}`
    : "lovelace";
const some = (value: unknown) => {
  const option = value as { kind?: string; value?: unknown } | undefined;
  return option?.kind === "Some" ? str(option.value) : null;
};

/** Opaque cursor: the stable `slot:txIndex:outputIndex` position, base64url. */
export function encodeCursor(position: string) {
  return Buffer.from(position, "utf8").toString("base64url");
}
export function decodeCursor(cursor: string) {
  const position = Buffer.from(cursor, "base64url").toString("utf8");
  if (!/^[0-9]{12}:[0-9]{5}:[0-9]{5}$/.test(position))
    throw new ApiError(400, "INVALID_INPUT", "The cursor is invalid.");
  return position;
}

export function offerView(doc: Document) {
  const t = doc.terms as Plain;
  return {
    ref: str(doc.ref),
    lane: doc.lane as "native" | "programmable",
    lender: str(doc.lenderCredential),
    termsHash: str(doc.termsHash),
    asset: str(doc.asset) || "lovelace",
    principal: str(t.principal),
    interest: str(t.interest),
    collateralLovelace: str(t.collateral_ada),
    depositLovelace: str(t.deposit_lovelace),
    durationMs: str(t.duration_ms),
    expiryMs: str(t.expiry_ms),
    minProtection: str(t.min_protection),
    maxProtection: str(t.max_protection),
    maxPremium: str(t.max_premium),
    allowedBorrower: some(t.allowed_borrower),
    createdSlot: str(doc.createdSlot),
    status: doc.status as "open" | "spent",
  };
}

/** The locked ADA of a commitment, read from its stored inline datum. */
function protectionDeposit(doc: Document): string {
  const d = decodeAbi("datum", str(doc.datumCbor));
  if (d.kind !== "ProtectionOffer") throw new TypeError("Not a commitment.");
  return d.value.deposit_lovelace.toString();
}

export function protectionView(doc: Document) {
  return {
    ref: str(doc.ref),
    lane: doc.lane as "native" | "programmable",
    offerRef: str(doc.offerRef),
    termsHash: str(doc.termsHash),
    protector: str(doc.protector),
    reserve: str(doc.reserve),
    premium: str(doc.premium),
    expiryMs: str(doc.expiryMs),
    depositLovelace: protectionDeposit(doc),
    createdSlot: str(doc.createdSlot),
    status: doc.status as "open" | "spent",
  };
}

export function loanView(doc: Document) {
  const v = doc.datumSnapshot as Plain;
  const shares = (v.protectors as Plain[]).map((share) => ({
    protector: str((share.owner as Plain).payment_key_hash),
    originalReserve: str(share.original_reserve),
    remainingReserve: str(share.remaining_reserve),
    premiumPaid: str(share.premium_paid),
  }));
  return {
    loanId: str(doc.loanId),
    lane: doc.lane as "native" | "programmable",
    status: doc.status as "active" | "closed",
    currentRef: str(doc.currentRef),
    version: str(doc.version),
    borrower: str(doc.borrower),
    lender: str(doc.lender),
    protectors: shares,
    principalAsset: unit(v.principal_asset as Plain),
    originalPrincipal: str(v.original_principal),
    originalInterest: str(v.original_interest),
    remainingDebt: str(v.remaining_debt),
    remainingCollateralLovelace: str(v.remaining_collateral_ada),
    startedAtMs: str(v.started_at_ms),
    maturityMs: str(v.maturity_ms),
    confirmedSlot: str(doc.confirmedSlot),
    lastTx: str(doc.lastTx),
    // The exact on-chain datum: the browser decodes it to check every action.
    datumCbor: str(doc.datumCbor),
    refinanceFrom:
      (v.refinance_from as Plain | undefined)?.kind === "Some"
        ? str((v.refinance_from as Plain).value)
        : null,
  };
}

export function transitionView(doc: Document) {
  return {
    eventId: str(doc.eventId),
    action: str(doc.action),
    kind: str(doc.kind),
    lane: doc.lane as "native" | "programmable",
    loanId: doc.loanId ? str(doc.loanId) : null,
    txHash: str(doc.txHash),
    blockHeight: Number(doc.blockHeight),
    blockHash: str(doc.blockHash),
    slot: str(doc.slot),
    inputRef: doc.inputRef ? str(doc.inputRef) : null,
    outputRef: doc.outputRef ? str(doc.outputRef) : null,
    priorVersion: doc.priorVersion ? str(doc.priorVersion) : null,
    newVersion: doc.newVersion ? str(doc.newVersion) : null,
    flows: Object.fromEntries(
      Object.entries((doc.flows ?? {}) as Plain).map(([k, value]) => [
        k,
        str(value),
      ]),
    ),
  };
}

/** Bounded, index-backed reads of the derived index; chain data stays authoritative. */
export class ReadService {
  /**
   * @param clock Ledger-time clock for expiry filters (tests pin it); index
   * freshness always uses wall-clock time.
   */
  constructor(
    readonly db: Db,
    readonly scope: ReadScope,
    readonly clock: () => number = Date.now,
  ) {}

  async freshness(now = Date.now()): Promise<Freshness> {
    const checkpoint = await this.db
      .collection("indexerCheckpoints")
      .findOne(this.scope, { projection: { recent: 0 } });
    if (!checkpoint)
      return {
        indexedHeight: null,
        tipHeight: null,
        stale: true,
        staleReason: "The index has not been built.",
        coverageStartHeight: null,
      };
    const last =
      checkpoint.lastSuccess instanceof Date
        ? checkpoint.lastSuccess.getTime()
        : 0;
    const late = now - last > STALE_AFTER_MS;
    return {
      indexedHeight: Number(checkpoint.cursor),
      tipHeight:
        checkpoint.tipHeight == null ? null : Number(checkpoint.tipHeight),
      stale: Boolean(checkpoint.stale) || late,
      staleReason: checkpoint.stale
        ? str(checkpoint.staleReason ?? "The index is stale.").slice(0, 200)
        : late
          ? "The indexer has not advanced recently."
          : null,
      coverageStartHeight: Number(checkpoint.coverageStart) + 1,
    };
  }

  async #page(
    collection: string,
    filter: Filter<Document>,
    query: { cursor?: string; limit: number },
  ) {
    const after = query.cursor
      ? { position: { $gt: decodeCursor(query.cursor) } }
      : {};
    const docs = await this.db
      .collection(collection)
      .find(
        { ...this.scope, ...filter, ...after },
        // Commitment and loan views read the datum; offer views do not.
        collection === "offers" ? { projection: { datumCbor: 0 } } : {},
      )
      .sort({ position: 1 })
      .limit(query.limit + 1)
      .maxTimeMS(5_000)
      .toArray();
    const more = docs.length > query.limit;
    const items = docs.slice(0, query.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor: more && last ? encodeCursor(str(last.position)) : null,
    };
  }

  /** Open, unexpired lending offers matching numeric term filters. */
  async offers(query: z.infer<typeof OffersQuery>, nowMs = this.clock()) {
    const numeric = (field: string, op: "$gte" | "$lte", value?: string) =>
      value === undefined
        ? []
        : [
            {
              [op]: [{ $toDecimal: `$terms.${field}` }, { $toDecimal: value }],
            },
          ];
    const conditions = [
      { $gt: [{ $toDecimal: "$expiryMs" }, { $toDecimal: String(nowMs) }] },
      ...numeric("principal", "$gte", query.minPrincipal),
      ...numeric("principal", "$lte", query.maxPrincipal),
      ...numeric("duration_ms", "$lte", query.maxDurationMs),
      ...numeric("interest", "$lte", query.maxInterest),
    ];
    const filter: Filter<Document> = {
      status: "open",
      ...(query.lane ? { lane: query.lane } : {}),
      ...(query.asset
        ? { asset: query.asset === "lovelace" ? "" : query.asset }
        : {}),
      $expr: { $and: conditions },
    };
    const page = await this.#page("offers", filter, query);
    return { ...page, items: page.items.map(offerView) };
  }

  async offer(ref: string) {
    const doc = await this.db
      .collection("offers")
      .findOne({ ...this.scope, ref }, { projection: { datumCbor: 0 } });
    return doc ? offerView(doc) : null;
  }

  /**
   * Open protection commitments for one lender offer whose terms hash still
   * matches it (a commitment to other terms is never a match).
   */
  async protection(
    query: z.infer<typeof ProtectionQuery>,
    nowMs = this.clock(),
  ) {
    const offer = await this.db
      .collection("offers")
      .findOne(
        { ...this.scope, ref: query.offerRef },
        { projection: { termsHash: 1, status: 1 } },
      );
    if (!offer || offer.status !== "open")
      return { items: [], nextCursor: null };
    const page = await this.#page(
      "protectionOffers",
      {
        offerRef: query.offerRef,
        termsHash: str(offer.termsHash),
        status: "open",
        $expr: {
          $gt: [{ $toDecimal: "$expiryMs" }, { $toDecimal: String(nowMs) }],
        },
      },
      query,
    );
    return { ...page, items: page.items.map(protectionView) };
  }

  async loans(query: z.infer<typeof LoansQuery>, credential: string | null) {
    const filter: Filter<Document> = {};
    if (query.state) filter.status = query.state;
    if (credential) {
      if (query.role === "borrower") filter.borrower = credential;
      else if (query.role === "lender") filter.lender = credential;
      else if (query.role === "protector") filter.protectors = credential;
      else
        filter.$or = [
          { borrower: credential },
          { lender: credential },
          { protectors: credential },
        ];
    }
    const page = await this.#page("agreements", filter, query);
    return { ...page, items: page.items.map(loanView) };
  }

  async loan(loanId: string) {
    const doc = await this.db
      .collection("agreements")
      .findOne({ ...this.scope, loanId });
    if (!doc) return null;
    const transitions = await this.db
      .collection("transitions")
      .find({ ...this.scope, loanId })
      .sort({ blockHeight: 1, slot: 1, txIndex: 1, seq: 1 })
      .limit(500)
      .toArray();
    // A refinance records its origin in the successor; link both directions.
    const next = await this.db
      .collection("agreements")
      .findOne(
        { ...this.scope, "datumSnapshot.refinance_from.value": loanId },
        { projection: { loanId: 1 } },
      );
    return {
      loan: loanView(doc),
      transitions: transitions.map(transitionView),
      successor: next ? str(next.loanId) : null,
    };
  }

  /**
   * Role views for one payment credential; not a custody balance. Open
   * offers and commitments include expired and orphaned ones: the owner can
   * still cancel them and recover the locked value (MCP: "including after
   * expiry"), so the owner's view must not hide them.
   */
  async positions(credential: string) {
    const [borrowing, lending, protecting, offers, protection] =
      await Promise.all([
        this.db
          .collection("agreements")
          .find({ ...this.scope, status: "active", borrower: credential })
          .limit(100)
          .toArray(),
        this.db
          .collection("agreements")
          .find({ ...this.scope, status: "active", lender: credential })
          .limit(100)
          .toArray(),
        this.db
          .collection("agreements")
          .find({ ...this.scope, status: "active", protectors: credential })
          .limit(100)
          .toArray(),
        this.db
          .collection("offers")
          .find(
            { ...this.scope, status: "open", lenderCredential: credential },
            { projection: { datumCbor: 0 } },
          )
          .limit(100)
          .toArray(),
        this.db
          .collection("protectionOffers")
          // The view reads the locked ADA from the datum, so keep it here.
          .find({ ...this.scope, status: "open", protector: credential })
          .limit(100)
          .toArray(),
      ]);
    return {
      borrowing: borrowing.map(loanView),
      lending: lending.map(loanView),
      protecting: protecting.map(loanView),
      openOffers: offers.map(offerView),
      openProtection: protection.map(protectionView),
    };
  }

  /**
   * The block the index has read up to (height, slot and hash from the
   * checkpoint), when the indexer last advanced, and the newest protocol
   * transition it holds. Null when the index has not been built.
   */
  async indexTip() {
    const [checkpoint, last] = await Promise.all([
      this.db.collection("indexerCheckpoints").findOne(this.scope, {
        projection: { cursor: 1, slot: 1, blockHash: 1, lastSuccess: 1 },
      }),
      this.db
        .collection("transitions")
        .find(this.scope, {
          projection: {
            txHash: 1,
            action: 1,
            kind: 1,
            loanId: 1,
            blockHeight: 1,
            slot: 1,
          },
        })
        .sort({ blockHeight: -1, seq: -1 })
        .limit(1)
        .maxTimeMS(5_000)
        .next(),
    ]);
    if (!checkpoint) return null;
    return {
      height: Number(checkpoint.cursor),
      slot: checkpoint.slot == null ? null : str(checkpoint.slot),
      blockHash:
        checkpoint.blockHash == null ? null : str(checkpoint.blockHash),
      updatedAt:
        checkpoint.lastSuccess instanceof Date
          ? checkpoint.lastSuccess.toISOString()
          : null,
      lastTransition: last
        ? {
            txHash: str(last.txHash),
            action: str(last.action),
            kind: str(last.kind),
            loanId: last.loanId ? str(last.loanId) : null,
            blockHeight: Number(last.blockHeight),
            slot: str(last.slot),
          }
        : null,
    };
  }

  /** Checkpoint plus its recent block hashes, for SSE rollback detection. */
  async checkpoint() {
    return this.db.collection("indexerCheckpoints").findOne(this.scope);
  }

  /** Transitions above a height, optionally narrowed by validated filters. */
  async transitionsAfter(
    height: number,
    filter: { loanId?: string; lane?: string; kind?: string } = {},
    limit = 200,
  ) {
    const narrow: Filter<Document> = {};
    if (filter.loanId) narrow.loanId = filter.loanId;
    if (filter.lane) narrow.lane = filter.lane;
    if (filter.kind) narrow.kind = filter.kind;
    const docs = await this.db
      .collection("transitions")
      .find({ ...this.scope, ...narrow, blockHeight: { $gt: height } })
      .sort({ blockHeight: 1, slot: 1, txIndex: 1, seq: 1 })
      .limit(limit)
      .toArray();
    return docs.map(transitionView);
  }
}
