import { createHash, randomBytes } from "node:crypto";
import {
  ProofError,
  utf8,
  verifyDataSignature,
} from "@cushionlend/shared/xray";
import type { Db, Document } from "mongodb";
import { paymentKeyHash } from "../api/read.js";
import { ApiError } from "../middleware/envelope.js";
import { SCHEMA_VERSION } from "../models/schema.js";
import type { ReadScope } from "./read.js";

/** How long a post or cancel challenge stays usable. */
export const REQUEST_CHALLENGE_TTL_MS = 5 * 60_000;
/** Open requests one payment key may have at a time. */
export const MAX_OPEN_REQUESTS = 3;
/** The longest a request stays open. */
export const MAX_REQUEST_DAYS = 30;
const MAX_PRINCIPAL = 1_000_000_000_000n;
const MIN_COLLATERAL_ADA = 2n;
const MAX_COLLATERAL_ADA = 1_000_000n;
const DAY_MS = 86_400_000;

export type RequestAction = "post" | "cancel";

/** What a borrower asks for; whole tUSDM and whole ADA. */
export type RequestTerms = {
  principal: string;
  maxRateBps: number;
  termDays: number;
  maxCollateralAda: string;
  wantsProtection: boolean;
  expiryDays: number;
};

export type RequestProof = {
  address: string;
  nonce: string;
  signature: string;
  key: string;
};

const plural = (n: number | string, one: string, many: string) =>
  `${n} ${String(n) === "1" ? one : many}`;

/** Basis points as a percentage with two decimals, e.g. 450 -> "4.50". */
export const bpsText = (bps: number) =>
  `${Math.floor(bps / 100)}.${String(bps % 100).padStart(2, "0")}`;

/**
 * The exact text the wallet signs with CIP-30 signData. A post names every
 * term, so the proof covers what is published; a cancel names the request.
 * The client builds the same text (client/src/features/requests/board.ts)
 * and refuses to sign any other.
 */
export function requestMessage(
  action: "post",
  subject: RequestTerms,
  nonce: string,
): string;
export function requestMessage(
  action: "cancel",
  subject: string,
  nonce: string,
): string;
export function requestMessage(
  action: RequestAction,
  subject: RequestTerms | string,
  nonce: string,
): string {
  if (action === "cancel")
    return `Cancel my CushionLend loan request ${subject as string}. One-time code: ${nonce}`;
  const t = subject as RequestTerms;
  return [
    `Post my CushionLend loan request: ${t.principal} tUSDM for ${plural(t.termDays, "day", "days")},`,
    `up to ${bpsText(t.maxRateBps)}% interest for the term,`,
    `up to ${t.maxCollateralAda} ADA collateral,`,
    `protection ${t.wantsProtection ? "wanted" : "not needed"},`,
    `open for ${plural(t.expiryDays, "day", "days")}.`,
    `One-time code: ${nonce}`,
  ].join(" ");
}

const sha256 = (data: string) =>
  createHash("sha256").update(data).digest("hex");

/** The terms in canonical form, for the challenge binding. */
const termsDigest = (t: RequestTerms) =>
  sha256(
    JSON.stringify([
      t.principal,
      t.maxRateBps,
      t.termDays,
      t.maxCollateralAda,
      t.wantsProtection,
      t.expiryDays,
    ]),
  );

const PROOF_MESSAGES: Record<string, string> = {
  MALFORMED_PROOF: "The signed proof is malformed.",
  WRONG_ADDRESS: "The proof was signed for another address.",
  WRONG_KEY: "The signing key does not control this address.",
  PAYLOAD_MISMATCH: "The signed message differs from the challenge.",
  BAD_SIGNATURE: "The proof signature does not verify.",
};

const invalid = (field: string, message: string) =>
  Object.assign(new ApiError(400, "INVALID_INPUT", message), { field });

/** Range checks the schema cannot state on decimal strings. */
function checkTerms(t: RequestTerms) {
  const principal = BigInt(t.principal);
  if (principal < 1n || principal > MAX_PRINCIPAL)
    throw invalid(
      "terms.principal",
      "The amount must be between 1 and 1,000,000,000,000 tUSDM.",
    );
  const ada = BigInt(t.maxCollateralAda);
  if (ada < MIN_COLLATERAL_ADA || ada > MAX_COLLATERAL_ADA)
    throw invalid(
      "terms.maxCollateralAda",
      "The collateral must be between 2 and 1,000,000 ADA.",
    );
  if (t.expiryDays > MAX_REQUEST_DAYS)
    throw invalid(
      "terms.expiryDays",
      `A request stays open for at most ${MAX_REQUEST_DAYS} days.`,
    );
}

/** Opaque page cursor: the last item's creation time and ID. */
const CURSOR = /^(\d{1,15})_([a-f0-9]{32})$/;

export type RequestFilters = {
  cursor?: string;
  limit: number;
  minPrincipal?: string;
  maxPrincipal?: string;
  maxTermDays?: number;
  minRateBps?: number;
  protection?: "wanted" | "not-needed";
  borrower?: string;
};

const pad = (n: bigint) => n.toString().padStart(13, "0");

/**
 * The loan request board: nonbinding, off-chain requests ("I need 1,000
 * tUSDM for 30 days, up to 4% for the term"). Posting or cancelling needs a
 * CIP-8 signature by the address's payment key over a fixed text carrying
 * a single-use, short-lived nonce bound to the address, the action and the
 * terms (or the request). The proof is verified and dropped; only its digest
 * is kept. A request expires by itself; nothing here moves funds or touches
 * the ledger, and a lender's answer is an ordinary private offer.
 */
export class RequestService {
  constructor(
    readonly db: Db,
    readonly scope: ReadScope,
    readonly clock: () => number = Date.now,
  ) {}

  get #requests() {
    return this.db.collection("loanRequests");
  }

  /** A one-time nonce for one address and one action, and the text to sign. */
  async challenge(
    address: string,
    action: RequestAction,
    terms: RequestTerms | null,
    requestId: string | null,
  ) {
    const key = paymentKeyHash(address);
    let bound: string;
    let message: (nonce: string) => string;
    if (action === "post") {
      if (!terms || requestId !== null)
        throw invalid("terms", "A post names its terms and no request.");
      checkTerms(terms);
      await this.#underCap(key);
      bound = `request-post:${termsDigest(terms)}`;
      message = (nonce) => requestMessage("post", terms, nonce);
    } else {
      if (!requestId || terms !== null)
        throw invalid("requestId", "A cancel names its request and no terms.");
      await this.#own(requestId, key);
      bound = `request-cancel:${requestId}`;
      message = (nonce) => requestMessage("cancel", requestId, nonce);
    }
    const now = this.clock();
    const nonce = randomBytes(32).toString("hex");
    const expiresAt = new Date(now + REQUEST_CHALLENGE_TTL_MS);
    await this.db.collection("challenges").insertOne({
      ...this.scope,
      schemaVersion: SCHEMA_VERSION,
      createdAt: new Date(now),
      updatedAt: new Date(now),
      nonceHash: sha256(nonce),
      wallet: address,
      action: bound,
      expiresAt,
      usedAt: null,
    });
    return {
      nonce,
      action,
      message: message(nonce),
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** Verify the CIP-8 proof over the exact text for this address. */
  #verify(proof: RequestProof, text: string) {
    try {
      verifyDataSignature(proof, utf8(text), proof.address);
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
    return sha256(`${proof.signature}.${proof.key}`);
  }

  /**
   * Mark the challenge used, atomically: of two concurrent uses, one wins.
   * A replayed, expired, foreign or wrong-purpose nonce is refused.
   */
  async #consume(nonce: string, address: string, bound: string) {
    const now = new Date(this.clock());
    const used = await this.db.collection("challenges").findOneAndUpdate(
      {
        ...this.scope,
        nonceHash: sha256(nonce),
        wallet: address,
        action: bound,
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

  #open(key: string) {
    return this.#requests.countDocuments({
      ...this.scope,
      borrower: key,
      expiresAt: { $gt: new Date(this.clock()) },
    });
  }

  async #underCap(key: string) {
    if ((await this.#open(key)) >= MAX_OPEN_REQUESTS)
      throw Object.assign(
        new ApiError(
          409,
          "INVALID_INPUT",
          `This wallet already has ${MAX_OPEN_REQUESTS} open requests. Cancel one first.`,
        ),
        { field: "openRequests" },
      );
  }

  async #own(requestId: string, key: string) {
    const found = await this.#requests.findOne(
      {
        ...this.scope,
        requestId,
        borrower: key,
        expiresAt: { $gt: new Date(this.clock()) },
      },
      { projection: { _id: 1 } },
    );
    if (!found)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "No open request of this wallet with that ID.",
      );
  }

  async create(proof: RequestProof, terms: RequestTerms) {
    const key = paymentKeyHash(proof.address);
    checkTerms(terms);
    const digest = this.#verify(
      proof,
      requestMessage("post", terms, proof.nonce),
    );
    await this.#consume(
      proof.nonce,
      proof.address,
      `request-post:${termsDigest(terms)}`,
    );
    await this.#underCap(key);
    const now = this.clock();
    const requestId = randomBytes(16).toString("hex");
    const doc = {
      ...this.scope,
      schemaVersion: SCHEMA_VERSION,
      createdAt: new Date(now),
      updatedAt: new Date(now),
      requestId,
      borrower: key,
      borrowerAddress: proof.address,
      principal: BigInt(terms.principal).toString(),
      principalKey: pad(BigInt(terms.principal)),
      maxRateBps: terms.maxRateBps,
      termDays: terms.termDays,
      maxCollateralLovelace: (
        BigInt(terms.maxCollateralAda) * 1_000_000n
      ).toString(),
      wantsProtection: terms.wantsProtection,
      expiresAt: new Date(now + terms.expiryDays * DAY_MS),
      verifiedProofDigest: digest,
    };
    await this.#requests.insertOne(doc);
    // Two concurrent posts may both pass the check above; the later one
    // (by creation, then ID) steps back, so the cap always holds.
    const open = await this.#requests
      .find(
        {
          ...this.scope,
          borrower: key,
          expiresAt: { $gt: new Date(now) },
        },
        { projection: { requestId: 1 } },
      )
      .sort({ createdAt: 1, requestId: 1 })
      .toArray();
    if (open.findIndex((d) => d.requestId === requestId) >= MAX_OPEN_REQUESTS) {
      await this.#requests.deleteOne({ ...this.scope, requestId });
      await this.#underCap(key);
    }
    return view(doc);
  }

  async cancel(requestId: string, proof: RequestProof) {
    const key = paymentKeyHash(proof.address);
    this.#verify(proof, requestMessage("cancel", requestId, proof.nonce));
    await this.#consume(
      proof.nonce,
      proof.address,
      `request-cancel:${requestId}`,
    );
    // Nothing of a cancelled request is kept.
    const gone = await this.#requests.deleteOne({
      ...this.scope,
      requestId,
      borrower: key,
    });
    if (gone.deletedCount !== 1)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "No open request of this wallet with that ID.",
      );
    return { requestId, status: "cancelled" as const };
  }

  /** Open requests, newest first, with the board's filters. */
  async list(q: RequestFilters) {
    const now = new Date(this.clock());
    const filter: Document = { ...this.scope, expiresAt: { $gt: now } };
    const principal: Document = {};
    if (q.minPrincipal !== undefined)
      principal.$gte = pad(BigInt(q.minPrincipal));
    if (q.maxPrincipal !== undefined) {
      const max = BigInt(q.maxPrincipal);
      principal.$lte = pad(max > MAX_PRINCIPAL ? MAX_PRINCIPAL : max);
    }
    if (Object.keys(principal).length) filter.principalKey = principal;
    if (q.maxTermDays !== undefined) filter.termDays = { $lte: q.maxTermDays };
    if (q.minRateBps !== undefined) filter.maxRateBps = { $gte: q.minRateBps };
    if (q.protection) filter.wantsProtection = q.protection === "wanted";
    if (q.borrower) filter.borrower = paymentKeyHash(q.borrower);
    if (q.cursor) {
      const m = CURSOR.exec(q.cursor);
      if (!m) throw invalid("cursor", "The cursor is invalid.");
      const at = new Date(Number(m[1]));
      filter.$or = [
        { createdAt: { $lt: at } },
        { createdAt: at, requestId: { $lt: m[2] } },
      ];
    }
    const docs = await this.#requests
      .find(filter)
      .sort({ createdAt: -1, requestId: -1 })
      .limit(q.limit + 1)
      .toArray();
    const page = docs.slice(0, q.limit);
    const last = page.at(-1);
    return {
      items: page.map(view),
      nextCursor:
        docs.length > q.limit && last
          ? `${(last.createdAt as Date).getTime()}_${last.requestId}`
          : null,
    };
  }
}

function view(d: Document) {
  const principal = BigInt(String(d.principal));
  const bps = Number(d.maxRateBps);
  return {
    requestId: String(d.requestId),
    borrower: String(d.borrower),
    borrowerAddress: String(d.borrowerAddress),
    principal: principal.toString(),
    maxRateBps: bps,
    maxInterest: ((principal * BigInt(bps)) / 10_000n).toString(),
    termDays: Number(d.termDays),
    maxCollateralLovelace: String(d.maxCollateralLovelace),
    wantsProtection: Boolean(d.wantsProtection),
    createdAt: (d.createdAt as Date).toISOString(),
    expiresAt: (d.expiresAt as Date).toISOString(),
    binding: false as const,
    holdsFunds: false as const,
  };
}
