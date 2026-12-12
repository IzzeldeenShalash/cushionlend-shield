import { createHash, randomBytes } from "node:crypto";
import {
  ProofError,
  utf8,
  verifyDataSignature,
} from "@cushionlend/shared/xray";
import type { Db } from "mongodb";
import { paymentKeyHash } from "../api/read.js";
import { ApiError } from "../middleware/envelope.js";
import { SCHEMA_VERSION } from "../models/schema.js";
import type { ReadScope } from "./read.js";

/** How long an opt-in or opt-out challenge stays usable. */
export const LEADERBOARD_CHALLENGE_TTL_MS = 5 * 60_000;
/** Entries per list on the public page. */
export const LEADERBOARD_SIZE = 25;
/** Opted-in wallets read per request; beyond it the reply says so. */
export const MAX_OPT_INS = 1_000;
/** Agreements read per request across the opted-in wallets. */
const MAX_AGREEMENTS = 5_000;

export type LeaderboardAction = "opt-in" | "opt-out";

/**
 * The exact text the wallet signs with CIP-30 signData. It names the one
 * thing the signature allows and carries a single-use server nonce; the
 * client refuses to sign any other text.
 */
export function leaderboardMessage(action: LeaderboardAction, nonce: string) {
  return action === "opt-in"
    ? `Show my CushionLend record on the public leaderboard: ${nonce}`
    : `Remove my CushionLend record from the public leaderboard: ${nonce}`;
}

export type LeaderboardProof = {
  address: string;
  nonce: string;
  signature: string;
  key: string;
};

/**
 * The repayment grade of spec/DECISIONS.md, the same rule as the client's
 * credit passport (client/src/features/credit/grade.ts); a parity test keeps
 * the two equal.
 */
export function gradeOf(repaid: number, defaulted: number): string {
  const closed = repaid + defaulted;
  if (closed === 0) return "New";
  const rate = repaid / closed;
  if (rate === 1 && closed >= 5) return "A+";
  if (rate >= 0.95) return "A";
  if (rate >= 0.85) return "B";
  if (rate >= 0.7) return "C";
  if (rate >= 0.5) return "D";
  return "F";
}
const GRADE_ORDER = ["A+", "A", "B", "C", "D", "F", "New"];

const sha256 = (data: string) =>
  createHash("sha256").update(data).digest("hex");

const PROOF_MESSAGES: Record<string, string> = {
  MALFORMED_PROOF: "The signed proof is malformed.",
  WRONG_ADDRESS: "The proof was signed for another address.",
  WRONG_KEY: "The signing key does not control this address.",
  PAYLOAD_MISMATCH: "The signed message differs from the challenge.",
  BAD_SIGNATURE: "The proof signature does not verify.",
};

type Plain = Record<string, unknown>;
const big = (v: unknown) => {
  try {
    return BigInt(String(v ?? "0"));
  } catch {
    return 0n;
  }
};

/**
 * The opt-in public leaderboard. A wallet appears only after proving control
 * of its address: a CIP-8 signature, by the address's payment key, over a
 * fixed message carrying a single-use, short-lived nonce. The proof is
 * verified and dropped; only its digest is kept. Every figure shown is a
 * count or sum of indexed chain data, recomputed on each request.
 */
export class LeaderboardService {
  constructor(
    readonly db: Db,
    readonly scope: ReadScope,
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

  /** A one-time nonce for one address and one action, and the text to sign. */
  async challenge(address: string, action: LeaderboardAction) {
    paymentKeyHash(address);
    const now = this.clock();
    const nonce = randomBytes(32).toString("hex");
    const expiresAt = new Date(now + LEADERBOARD_CHALLENGE_TTL_MS);
    await this.db.collection("challenges").insertOne({
      ...this.#common(now),
      nonceHash: sha256(nonce),
      wallet: address,
      action: `leaderboard-${action}`,
      expiresAt,
      usedAt: null,
    });
    return {
      nonce,
      action,
      message: leaderboardMessage(action, nonce),
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** Verify the CIP-8 proof over the action's exact message for this address. */
  #verify(proof: LeaderboardProof, action: LeaderboardAction) {
    try {
      verifyDataSignature(
        proof,
        utf8(leaderboardMessage(action, proof.nonce)),
        proof.address,
      );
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
  async #consume(nonce: string, address: string, action: LeaderboardAction) {
    const now = new Date(this.clock());
    const used = await this.db.collection("challenges").findOneAndUpdate(
      {
        ...this.scope,
        nonceHash: sha256(nonce),
        wallet: address,
        action: `leaderboard-${action}`,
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

  async optIn(proof: LeaderboardProof) {
    const keyHash = paymentKeyHash(proof.address);
    const digest = this.#verify(proof, "opt-in");
    await this.#consume(proof.nonce, proof.address, "opt-in");
    const now = this.clock();
    const { createdAt: _created, ...common } = this.#common(now);
    await this.db.collection("leaderboardOptIns").updateOne(
      { ...this.scope, paymentKeyHash: keyHash },
      {
        $set: {
          ...common,
          address: proof.address,
          verifiedProofDigest: digest,
          optedInAt: new Date(now),
        },
        $setOnInsert: { createdAt: new Date(now) },
      },
      { upsert: true },
    );
    return { address: proof.address, optedIn: true as const };
  }

  async optOut(proof: LeaderboardProof) {
    const keyHash = paymentKeyHash(proof.address);
    this.#verify(proof, "opt-out");
    await this.#consume(proof.nonce, proof.address, "opt-out");
    // Nothing of the wallet is kept once it leaves.
    await this.db
      .collection("leaderboardOptIns")
      .deleteOne({ ...this.scope, paymentKeyHash: keyHash });
    return { address: proof.address, optedIn: false as const };
  }

  async status(address: string) {
    const keyHash = paymentKeyHash(address);
    const doc = await this.db
      .collection("leaderboardOptIns")
      .findOne(
        { ...this.scope, paymentKeyHash: keyHash },
        { projection: { _id: 1 } },
      );
    return { address, optedIn: Boolean(doc) };
  }

  /**
   * Top opted-in borrowers by repayment record and top opted-in protectors
   * by premiums earned and loans protected. Wallets that did not opt in are
   * never read into the reply.
   */
  async board() {
    const optIns = await this.db
      .collection("leaderboardOptIns")
      .find(this.scope, { projection: { paymentKeyHash: 1, address: 1 } })
      .sort({ optedInAt: 1 })
      .limit(MAX_OPT_INS + 1)
      .toArray();
    const who = new Map(
      optIns
        .slice(0, MAX_OPT_INS)
        .map((d) => [String(d.paymentKeyHash), String(d.address)]),
    );
    const keys = [...who.keys()];
    const docs = keys.length
      ? await this.db
          .collection("agreements")
          .find(
            {
              ...this.scope,
              $or: [{ borrower: { $in: keys } }, { protectors: { $in: keys } }],
            },
            {
              projection: {
                loanId: 1,
                lane: 1,
                status: 1,
                borrower: 1,
                "datumSnapshot.protectors": 1,
              },
            },
          )
          .limit(MAX_AGREEMENTS + 1)
          .toArray()
      : [];
    const agreements = docs.slice(0, MAX_AGREEMENTS);
    const closes = agreements.length
      ? await this.db
          .collection("transitions")
          .find(
            {
              ...this.scope,
              action: "agreement-closed",
              loanId: { $in: agreements.map((d) => String(d.loanId)) },
            },
            { projection: { loanId: 1, "flows.closeAction": 1 } },
          )
          .limit(MAX_AGREEMENTS)
          .toArray()
      : [];
    const outcome = new Map(
      closes.map((c) => [
        String(c.loanId),
        String((c.flows as Plain | undefined)?.closeAction ?? "unknown"),
      ]),
    );

    type Borrower = {
      repaid: number;
      defaulted: number;
      active: number;
      agreements: number;
    };
    type Protector = {
      loansProtected: number;
      active: number;
      repaid: number;
      defaulted: number;
      premiumsEarned: bigint;
    };
    const borrowers = new Map<string, Borrower>();
    const protectors = new Map<string, Protector>();
    for (const d of agreements) {
      const tag =
        d.status === "active" ? "active" : outcome.get(String(d.loanId));
      const borrower = String(d.borrower);
      if (who.has(borrower)) {
        const b = borrowers.get(borrower) ?? {
          repaid: 0,
          defaulted: 0,
          active: 0,
          agreements: 0,
        };
        b.agreements++;
        if (tag === "active") b.active++;
        else if (tag === "RepayTag") b.repaid++;
        else if (tag === "DefaultTag") b.defaulted++;
        borrowers.set(borrower, b);
      }
      const shares =
        ((d.datumSnapshot as Plain | undefined)?.protectors as
          | Plain[]
          | undefined) ?? [];
      const mine = new Map<string, bigint>();
      for (const share of shares) {
        const owner = String(
          (share.owner as Plain | undefined)?.payment_key_hash ?? "",
        );
        if (!who.has(owner)) continue;
        mine.set(owner, (mine.get(owner) ?? 0n) + big(share.premium_paid));
      }
      for (const [owner, premium] of mine) {
        const p = protectors.get(owner) ?? {
          loansProtected: 0,
          active: 0,
          repaid: 0,
          defaulted: 0,
          premiumsEarned: 0n,
        };
        p.loansProtected++;
        if (tag === "active") p.active++;
        else if (tag === "RepayTag") p.repaid++;
        else if (tag === "DefaultTag") p.defaulted++;
        // Premiums are in the principal asset: tUSDM on the native lane.
        if (d.lane === "native") p.premiumsEarned += premium;
        protectors.set(owner, p);
      }
    }

    const byAddress = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const borrowerList = [...borrowers.entries()]
      .map(([key, b]) => ({
        address: who.get(key) as string,
        paymentKeyHash: key,
        ...b,
        grade: gradeOf(b.repaid, b.defaulted),
      }))
      .sort(
        (x, y) =>
          GRADE_ORDER.indexOf(x.grade) - GRADE_ORDER.indexOf(y.grade) ||
          y.repaid - x.repaid ||
          x.defaulted - y.defaulted ||
          y.agreements - x.agreements ||
          byAddress(x.address, y.address),
      )
      .slice(0, LEADERBOARD_SIZE)
      .map((b, i) => ({ rank: i + 1, ...b }));
    const protectorList = [...protectors.entries()]
      .map(([key, p]) => ({
        address: who.get(key) as string,
        paymentKeyHash: key,
        ...p,
      }))
      .sort(
        (x, y) =>
          (y.premiumsEarned > x.premiumsEarned
            ? 1
            : y.premiumsEarned < x.premiumsEarned
              ? -1
              : 0) ||
          y.loansProtected - x.loansProtected ||
          byAddress(x.address, y.address),
      )
      .slice(0, LEADERBOARD_SIZE)
      .map((p, i) => ({
        rank: i + 1,
        ...p,
        premiumsEarned: p.premiumsEarned.toString(),
      }));
    return {
      optedIn: who.size,
      truncated: optIns.length > MAX_OPT_INS || docs.length > MAX_AGREEMENTS,
      borrowers: borrowerList,
      protectors: protectorList,
      limitations: [
        "Only wallets that signed an opt-in appear; every other wallet is left out.",
        "Counts cover this deployment's agreements that the index holds since its coverage start.",
        "Protector figures follow the current holder of each protector position.",
        "Premiums are summed in tUSDM on the native lane.",
        "A record of past chain events, not a credit score, rating or prediction.",
      ],
    };
  }
}
