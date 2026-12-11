import { createHash, randomBytes } from "node:crypto";
import {
  type ListingStatement,
  listingPayload,
  ProofError,
  utf8,
  verifyDataSignature,
} from "@cushionlend/shared/xray";
import type { Db, Document } from "mongodb";
import { paymentKeyHash } from "../api/read.js";
import { ApiError } from "../middleware/envelope.js";
import { SCHEMA_VERSION } from "../models/schema.js";
import type { ReadScope } from "./read.js";

/** How long a listing challenge stays usable. */
export const CHALLENGE_TTL_MS = 5 * 60_000;
/** The longest a listing may stay up, and the shortest useful lifetime. */
export const MAX_LISTING_MS = 30 * 24 * 3_600_000;
export const MIN_LISTING_MS = 60_000;

export type ListingRole =
  | { role: "lender"; index: null }
  | { role: "protector"; index: number };

export type CreateListing = {
  seller: string;
  loanId: string;
  stateVersion: string;
  currentRef: string;
  price: string;
  expiresAt: string;
  nonce: string;
  signature: string;
  key: string;
} & ListingRole;

export type DeleteListing = {
  seller: string;
  nonce: string;
  signature: string;
  key: string;
};

const sha256 = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

const PROOF_MESSAGES: Record<string, string> = {
  MALFORMED_PROOF: "The signed proof is malformed.",
  WRONG_ADDRESS: "The proof was signed for another address.",
  WRONG_KEY: "The signing key does not control the seller address.",
  PAYLOAD_MISMATCH: "The signed statement differs from the listing.",
  BAD_SIGNATURE: "The proof signature does not verify.",
};

/**
 * Nonbinding position listings (MCP §3 item 8). A listing is metadata: it
 * holds no funds and authorizes nothing. Each write is a CIP-8 proof over a
 * canonical statement bound to this app's domain, network and deployment,
 * one exact action and a single-use challenge. No key, signature or witness
 * is stored; only a digest of the verified proof.
 */
export class ListingService {
  constructor(
    readonly db: Db,
    readonly scope: ReadScope,
    readonly domain: string,
    readonly clock: () => number = Date.now,
  ) {}

  #common(now: number) {
    const date = new Date(now);
    return {
      ...this.scope,
      schemaVersion: SCHEMA_VERSION,
      createdAt: date,
      updatedAt: date,
    };
  }

  /** A one-time nonce for one wallet and one exact purpose. */
  async challenge(
    wallet: string,
    action: "create-listing" | "delete-listing",
    listingId: string | null,
  ) {
    paymentKeyHash(wallet);
    if ((action === "delete-listing") !== (listingId !== null))
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "A delete challenge names one listing; a create challenge none.",
      );
    if (listingId) {
      const listing = await this.db
        .collection("positionListings")
        .findOne({ ...this.scope, listingId, status: "listed" });
      if (!listing || listing.sellerAddress !== wallet)
        throw new ApiError(404, "NOT_FOUND", "No such listing of yours.");
    }
    const now = this.clock();
    const nonce = randomBytes(32).toString("hex");
    const expiresAt = new Date(now + CHALLENGE_TTL_MS);
    await this.db.collection("challenges").insertOne({
      ...this.#common(now),
      nonceHash: sha256(nonce),
      wallet,
      action: listingId ? `${action}:${listingId}` : action,
      expiresAt,
      usedAt: null,
    });
    return {
      nonce,
      action,
      listingId,
      domain: this.domain,
      network: this.scope.network,
      deploymentId: this.scope.deploymentId,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Mark a challenge used, atomically: of two concurrent uses, one wins.
   * A replayed, expired, foreign or wrong-purpose nonce is refused.
   */
  async #consume(nonce: string, wallet: string, action: string) {
    const now = new Date(this.clock());
    const used = await this.db.collection("challenges").findOneAndUpdate(
      {
        ...this.scope,
        nonceHash: sha256(nonce),
        wallet,
        action,
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now, updatedAt: now } },
    );
    if (!used)
      throw new ApiError(
        409,
        "SESSION_EXPIRED",
        "The challenge is used, expired or was issued for another purpose. Request a new one.",
      );
  }

  #verify(
    proof: { signature: string; key: string },
    statement: ListingStatement,
  ) {
    let payload: Uint8Array;
    try {
      payload = utf8(listingPayload(statement));
    } catch (error) {
      throw new ApiError(
        400,
        "INVALID_INPUT",
        error instanceof Error ? error.message : "Invalid listing.",
      );
    }
    try {
      verifyDataSignature(proof, payload, statement.seller);
    } catch (error) {
      if (error instanceof ProofError)
        throw Object.assign(
          new ApiError(
            403,
            "INVALID_WITNESS",
            PROOF_MESSAGES[error.code] ?? "Invalid proof.",
          ),
          { field: error.code },
        );
      throw error;
    }
    return {
      listingId: sha256(payload),
      digest: sha256(`${proof.signature}.${proof.key}`),
    };
  }

  async create(request: CreateListing) {
    const keyHash = paymentKeyHash(request.seller);
    const now = this.clock();
    const loan = await this.db
      .collection("agreements")
      .findOne({ ...this.scope, loanId: request.loanId });
    if (!loan || loan.status !== "active")
      throw new ApiError(404, "NOT_FOUND", "No active agreement with that ID.");
    if (
      loan.version !== request.stateVersion ||
      loan.currentRef !== request.currentRef
    )
      throw new ApiError(
        409,
        "UTXO_SPENT",
        "The agreement changed since you loaded it. Refresh and list again.",
        true,
      );
    const owner =
      request.role === "lender"
        ? loan.lender
        : (loan.protectors as string[] | undefined)?.[request.index];
    if (owner !== keyHash)
      throw new ApiError(
        403,
        "INVALID_WITNESS",
        "Only the current owner of a position can list it.",
      );
    const expires = Number(request.expiresAt);
    const maturity = Number(loan.maturityMs);
    if (expires < now + MIN_LISTING_MS || expires > now + MAX_LISTING_MS)
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "A listing must last between one minute and 30 days.",
      );
    if (expires > maturity)
      throw new ApiError(
        422,
        "MATURITY_BOUNDARY",
        "A listing must end by the loan's maturity; positions cannot be sold after it.",
      );
    const asset = principalUnit(loan);
    const { listingId, digest } = this.#verify(request, {
      action: "create-listing",
      domain: this.domain,
      network: this.scope.network,
      deploymentId: this.scope.deploymentId,
      seller: request.seller,
      nonce: request.nonce,
      loanId: request.loanId,
      stateVersion: request.stateVersion,
      currentRef: request.currentRef,
      role: request.role,
      index: request.index,
      price: request.price,
      asset,
      expiresAt: request.expiresAt,
    });
    await this.#consume(request.nonce, request.seller, "create-listing");
    // One live listing per position and state: a new one replaces the old.
    await this.db.collection("positionListings").updateMany(
      {
        ...this.scope,
        loanId: request.loanId,
        role: request.role,
        ...(request.index === null ? {} : { index: request.index }),
        seller: keyHash,
        status: "listed",
      },
      { $set: { status: "withdrawn", updatedAt: new Date(now) } },
    );
    const doc = {
      ...this.#common(now),
      listingId,
      loanId: request.loanId,
      stateVersion: request.stateVersion,
      currentRef: request.currentRef,
      role: request.role,
      ...(request.index === null ? {} : { index: request.index }),
      seller: keyHash,
      sellerAddress: request.seller,
      asset,
      price: request.price,
      expiry: new Date(expires),
      expiresAtMs: request.expiresAt,
      verifiedProofDigest: digest,
      status: "listed",
    };
    await this.db.collection("positionListings").insertOne(doc);
    return this.#view(doc, loan, now);
  }

  async remove(listingId: string, request: DeleteListing) {
    paymentKeyHash(request.seller);
    const now = this.clock();
    const listing = await this.db
      .collection("positionListings")
      .findOne({ ...this.scope, listingId, status: "listed" });
    if (!listing || listing.sellerAddress !== request.seller)
      throw new ApiError(404, "NOT_FOUND", "No such listing of yours.");
    this.#verify(request, {
      action: "delete-listing",
      domain: this.domain,
      network: this.scope.network,
      deploymentId: this.scope.deploymentId,
      seller: request.seller,
      nonce: request.nonce,
      listingId,
    });
    await this.#consume(
      request.nonce,
      request.seller,
      `delete-listing:${listingId}`,
    );
    await this.db
      .collection("positionListings")
      .updateOne(
        { ...this.scope, listingId, status: "listed" },
        { $set: { status: "withdrawn", updatedAt: new Date(now) } },
      );
    return { listingId, status: "withdrawn" as const };
  }

  /**
   * Listed positions and their validity against the indexed agreement: a
   * listing is stale once the agreement moved past the listed version or
   * closed, and expired at its stated end.
   */
  async list(query: {
    role?: "lender" | "protector";
    loanId?: string;
    seller?: string;
    includeStale?: boolean;
    limit: number;
  }) {
    const now = this.clock();
    const filter: Document = { ...this.scope, status: "listed" };
    if (query.role) filter.role = query.role;
    if (query.loanId) filter.loanId = query.loanId;
    if (query.seller) filter.seller = paymentKeyHash(query.seller);
    const docs = await this.db
      .collection("positionListings")
      .find(filter, { projection: { verifiedProofDigest: 0 } })
      .sort({ createdAt: -1 })
      .limit(Math.min(query.limit, 100))
      .toArray();
    const loans = new Map<string, Document>();
    for (const loan of await this.db
      .collection("agreements")
      .find({
        ...this.scope,
        loanId: { $in: [...new Set(docs.map((d) => d.loanId))] },
      })
      .toArray())
      loans.set(String(loan.loanId), loan);
    const views = docs.map((doc) =>
      this.#view(doc, loans.get(doc.loanId), now),
    );
    return query.includeStale
      ? views
      : views.filter((v) => v.validity === "valid");
  }

  async get(listingId: string) {
    const doc = await this.db
      .collection("positionListings")
      .findOne(
        { ...this.scope, listingId },
        { projection: { verifiedProofDigest: 0 } },
      );
    if (!doc) throw new ApiError(404, "NOT_FOUND", "No such listing.");
    const loan = await this.db
      .collection("agreements")
      .findOne({ ...this.scope, loanId: doc.loanId });
    return this.#view(doc, loan ?? undefined, this.clock());
  }

  #view(doc: Document, loan: Document | undefined, now: number) {
    const owner =
      doc.role === "lender"
        ? loan?.lender
        : (loan?.protectors as string[] | undefined)?.[doc.index as number];
    const validity =
      doc.status !== "listed"
        ? (doc.status as string)
        : !loan || loan.status !== "active"
          ? "closed"
          : loan.version !== doc.stateVersion ||
              loan.currentRef !== doc.currentRef ||
              owner !== doc.seller
            ? "stale"
            : Number(doc.expiresAtMs) <= now || Number(loan.maturityMs) <= now
              ? "expired"
              : "valid";
    return {
      listingId: String(doc.listingId),
      loanId: String(doc.loanId),
      stateVersion: String(doc.stateVersion),
      currentRef: String(doc.currentRef),
      role: doc.role as "lender" | "protector",
      index: doc.role === "protector" ? Number(doc.index) : null,
      seller: String(doc.seller),
      sellerAddress: String(doc.sellerAddress),
      asset: String(doc.asset),
      price: String(doc.price),
      expiresAtMs: String(doc.expiresAtMs),
      createdAt: (doc.createdAt as Date).toISOString(),
      status: doc.status as "listed" | "withdrawn" | "filled" | "expired",
      validity: validity as
        | "valid"
        | "stale"
        | "closed"
        | "expired"
        | "withdrawn"
        | "filled",
      verified: true as const,
      holdsFunds: false as const,
    };
  }
}

function principalUnit(loan: Document): string {
  const asset = (loan.datumSnapshot as Document | undefined)?.principal_asset as
    | Document
    | undefined;
  const unit = `${asset?.policy_id ?? ""}${asset?.asset_name ?? ""}`;
  if (!/^[0-9a-f]{56,120}$/.test(unit))
    throw new ApiError(
      422,
      "UNSUPPORTED_ASSET",
      "This agreement's principal asset cannot be listed.",
    );
  return unit;
}
