import {
  createHash,
  type KeyObject,
  randomBytes,
  randomInt,
} from "node:crypto";
import {
  ProofError,
  utf8,
  verifyDataSignature,
} from "@cushionlend/shared/xray";
import type { Db, Document } from "mongodb";
import { paymentKeyHash } from "../api/read.js";
import { ApiError } from "../middleware/envelope.js";
import { SCHEMA_VERSION } from "../models/schema.js";
import { buildDigest, type DigestLoan } from "../push/digest.js";
import type { LoanFacts, Party, PushMessage } from "../push/messages.js";
import type { TelegramClient } from "../push/telegram.js";
import {
  encryptPayload,
  type PushResult,
  sendWebPush,
  type Vapid,
  vapidKey,
} from "../push/webpush.js";
import { loanView, type ReadScope, transitionView } from "./read.js";

/** How long a subscribe, unsubscribe or digest challenge stays usable. */
export const PUSH_CHALLENGE_TTL_MS = 5 * 60_000;
/** How long a Telegram link code stays usable. */
export const TELEGRAM_CODE_TTL_MS = 10 * 60_000;
/** Devices one wallet may register; the oldest is replaced beyond it. */
export const MAX_DEVICES = 5;
/** A subscription that failed this often in a row is dropped. */
export const MAX_FAILURES = 10;
/** Delivery records (one per wallet and message) are kept this long. */
const DELIVERY_TTL_MS = 30 * 86_400_000;
/** Agreements one digest reads at most. */
const DIGEST_LOANS = 200;
/** The collections this service writes, prepared when the server starts. */
export const PUSH_COLLECTIONS = [
  "pushSubscriptions",
  "digestSubscriptions",
  "pushDeliveries",
  "notifierState",
] as const;

export type PushAction =
  | "subscribe"
  | "unsubscribe"
  | "digest-on"
  | "digest-off"
  | "telegram-link";

/**
 * The exact text the wallet signs with CIP-30 signData for each action,
 * with a single-use server nonce; the client refuses any other text.
 */
export function pushMessage(action: PushAction, nonce: string) {
  switch (action) {
    case "subscribe":
      return `Send CushionLend alerts for this wallet to this device: ${nonce}`;
    case "unsubscribe":
      return `Stop CushionLend alerts for this wallet on this device: ${nonce}`;
    case "digest-on":
      return `Send me the weekly CushionLend digest: ${nonce}`;
    case "digest-off":
      return `Stop the weekly CushionLend digest: ${nonce}`;
    case "telegram-link":
      return `Link a Telegram chat to my weekly CushionLend digest: ${nonce}`;
  }
}

export type PushProof = {
  address: string;
  nonce: string;
  signature: string;
  key: string;
};

export type BrowserSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

const PUSH_HOSTS = [
  /^(fcm|android)\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+(\.[a-z0-9-]+)*\.notify\.windows\.com$/,
  /^([a-z0-9-]+\.)?push\.apple\.com$/,
];

/**
 * The browsers' push services. The server POSTs to a subscription's
 * endpoint, so only these HTTPS hosts are accepted: no other host,
 * port or address can be made a target.
 */
export function knownPushService(url: URL): boolean {
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    url.port === "" &&
    PUSH_HOSTS.some((host) => host.test(url.hostname))
  );
}

/** Letters and digits that read unambiguously; 8 of them, about 40 bits. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const normalizeCode = (text: string) =>
  text.toUpperCase().replace(/[^A-Z0-9]/g, "");

const sha256 = (data: string) =>
  createHash("sha256").update(data).digest("hex");
const unpadded = (s: string) => s.replace(/=+$/, "");

const PROOF_MESSAGES: Record<string, string> = {
  MALFORMED_PROOF: "The signed proof is malformed.",
  WRONG_ADDRESS: "The proof was signed for another address.",
  WRONG_KEY: "The signing key does not control this address.",
  PAYLOAD_MISMATCH: "The signed message differs from the challenge.",
  BAD_SIGNATURE: "The proof signature does not verify.",
};

const disabled = (what: string) =>
  new ApiError(
    503,
    "FEATURE_NOT_VERIFIED",
    `${what} are not configured on this server.`,
  );

export type PushServiceOptions = {
  vapid: Vapid | null;
  telegram?: TelegramClient | null;
  /** The app's public origin, for links in digest messages. */
  origin: string;
  clock?: () => number;
  /** Which push endpoints may be stored and sent to (tests: localhost). */
  endpointAllowed?: (url: URL) => boolean;
  fetch?: typeof fetch;
};

/**
 * Phone push subscriptions and weekly digest opt-ins, each bound to a
 * wallet by a CIP-8 proof of its address over a single-use nonce (as the
 * leaderboard), and the delivery of messages to them. Nothing here signs,
 * holds funds or changes any ledger state.
 */
export class PushService {
  readonly vapid: Vapid | null;
  readonly telegram: TelegramClient | null;
  readonly origin: string;
  readonly clock: () => number;
  readonly endpointAllowed: (url: URL) => boolean;
  readonly fetchImpl: typeof fetch | undefined;
  /** The bot's username once learned, for the app's t.me link. */
  telegramBot: string | null = null;
  readonly #key: KeyObject | null;

  constructor(
    readonly db: Db,
    readonly scope: ReadScope,
    options: PushServiceOptions,
  ) {
    this.vapid = options.vapid;
    this.telegram = options.telegram ?? null;
    this.origin = options.origin;
    this.clock = options.clock ?? Date.now;
    this.endpointAllowed = options.endpointAllowed ?? knownPushService;
    this.fetchImpl = options.fetch;
    this.#key = this.vapid ? vapidKey(this.vapid) : null;
  }

  /** Whether a weekly digest can be delivered by any channel. */
  get digestEnabled() {
    return Boolean(this.vapid || this.telegram);
  }

  #common(now: number) {
    const date = new Date(now);
    return {
      ...this.scope,
      schemaVersion: SCHEMA_VERSION,
      createdAt: date,
      updatedAt: date,
    };
  }

  #needPush() {
    if (!this.vapid) throw disabled("Phone notifications");
  }
  #needDigest() {
    if (!this.digestEnabled) throw disabled("Weekly digests");
  }
  #needTelegram() {
    if (!this.telegram) throw disabled("Telegram digests");
  }

  /** A one-time nonce for one address and one action, and the text to sign. */
  async challenge(address: string, action: PushAction) {
    if (action === "subscribe" || action === "unsubscribe") this.#needPush();
    else if (action === "telegram-link") this.#needTelegram();
    else this.#needDigest();
    paymentKeyHash(address);
    const now = this.clock();
    const nonce = randomBytes(32).toString("hex");
    const expiresAt = new Date(now + PUSH_CHALLENGE_TTL_MS);
    await this.db.collection("challenges").insertOne({
      ...this.#common(now),
      nonceHash: sha256(nonce),
      wallet: address,
      action: `push-${action}`,
      expiresAt,
      usedAt: null,
    });
    return {
      nonce,
      action,
      message: pushMessage(action, nonce),
      expiresAt: expiresAt.toISOString(),
    };
  }

  #verify(proof: PushProof, action: PushAction) {
    try {
      verifyDataSignature(
        proof,
        utf8(pushMessage(action, proof.nonce)),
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

  /** Use the challenge once, atomically; replays and mismatches are refused. */
  async #consume(nonce: string, address: string, action: string) {
    const now = new Date(this.clock());
    const used = await this.db.collection("challenges").findOneAndUpdate(
      {
        ...this.scope,
        nonceHash: sha256(nonce),
        wallet: address,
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

  /** Verify, then consume: a bad proof does not burn the nonce. */
  async #prove(proof: PushProof, action: PushAction) {
    const keyHash = paymentKeyHash(proof.address);
    const digest = this.#verify(proof, action);
    await this.#consume(proof.nonce, proof.address, `push-${action}`);
    return { keyHash, digest };
  }

  /** The browser subscription, checked before anything is stored. */
  #target(subscription: BrowserSubscription) {
    const url = URL.parse(subscription.endpoint);
    if (!url || !this.endpointAllowed(url) || url.href.length > 1000)
      throw Object.assign(
        new ApiError(
          400,
          "INVALID_INPUT",
          "The push endpoint is not a known browser push service.",
        ),
        { field: "subscription.endpoint" },
      );
    const p256dh = unpadded(subscription.keys.p256dh);
    const auth = unpadded(subscription.keys.auth);
    try {
      // Rejects a key that is not a P-256 point, or a wrong-length secret.
      encryptPayload(Buffer.of(0), p256dh, auth);
    } catch {
      throw Object.assign(
        new ApiError(
          400,
          "INVALID_INPUT",
          "The subscription keys are invalid.",
        ),
        { field: "subscription.keys" },
      );
    }
    return { endpoint: url.href, p256dh, auth };
  }

  async subscribe(proof: PushProof, subscription: BrowserSubscription) {
    this.#needPush();
    const target = this.#target(subscription);
    const { keyHash, digest } = await this.#prove(proof, "subscribe");
    const now = this.clock();
    const endpointHash = sha256(target.endpoint);
    const { createdAt: _created, ...common } = this.#common(now);
    const subs = this.db.collection("pushSubscriptions");
    await subs.updateOne(
      { ...this.scope, endpointHash },
      {
        $set: {
          ...common,
          paymentKeyHash: keyHash,
          address: proof.address,
          endpoint: target.endpoint,
          p256dh: target.p256dh,
          auth: target.auth,
          verifiedProofDigest: digest,
          lastSentAt: null,
          failures: 0,
        },
        $setOnInsert: { createdAt: new Date(now) },
      },
      { upsert: true },
    );
    // At most MAX_DEVICES per wallet: the least recently registered go.
    const extra = await subs
      .find(
        { ...this.scope, paymentKeyHash: keyHash },
        { projection: { _id: 1 } },
      )
      .sort({ updatedAt: -1 })
      .skip(MAX_DEVICES)
      .toArray();
    if (extra.length)
      await subs.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
    return {
      address: proof.address,
      subscribed: true as const,
      devices: await this.#devices(keyHash),
    };
  }

  async unsubscribe(proof: PushProof, endpoint: string) {
    this.#needPush();
    const { keyHash } = await this.#prove(proof, "unsubscribe");
    const href = URL.parse(endpoint)?.href ?? endpoint;
    await this.db.collection("pushSubscriptions").deleteOne({
      ...this.scope,
      endpointHash: sha256(href),
      paymentKeyHash: keyHash,
    });
    return {
      address: proof.address,
      subscribed: false as const,
      devices: await this.#devices(keyHash),
    };
  }

  #devices(keyHash: string) {
    return this.db
      .collection("pushSubscriptions")
      .countDocuments({ ...this.scope, paymentKeyHash: keyHash });
  }

  /**
   * Whether this device's subscription is registered, and to which wallet.
   * Only the device knows its endpoint, so nothing is revealed to others.
   */
  async deviceStatus(endpoint: string) {
    this.#needPush();
    const href = URL.parse(endpoint)?.href ?? endpoint;
    const doc = await this.db
      .collection("pushSubscriptions")
      .findOne(
        { ...this.scope, endpointHash: sha256(href) },
        { projection: { address: 1 } },
      );
    return {
      subscribed: Boolean(doc),
      address: doc ? String(doc.address) : null,
    };
  }

  async digestOptIn(proof: PushProof) {
    this.#needDigest();
    const { keyHash, digest } = await this.#prove(proof, "digest-on");
    const now = this.clock();
    const { createdAt: _created, ...common } = this.#common(now);
    await this.db.collection("digestSubscriptions").updateOne(
      { ...this.scope, paymentKeyHash: keyHash },
      {
        $set: {
          ...common,
          address: proof.address,
          verifiedProofDigest: digest,
        },
        $setOnInsert: {
          createdAt: new Date(now),
          telegramChatId: null,
          lastWeek: null,
          lastSentAt: null,
        },
      },
      { upsert: true },
    );
    return this.digestStatus(proof.address);
  }

  async digestOptOut(proof: PushProof) {
    this.#needDigest();
    const { keyHash } = await this.#prove(proof, "digest-off");
    // The opt-in and any linked chat are removed together.
    await this.db
      .collection("digestSubscriptions")
      .deleteOne({ ...this.scope, paymentKeyHash: keyHash });
    return this.digestStatus(proof.address);
  }

  async digestStatus(address: string) {
    const keyHash = paymentKeyHash(address);
    const doc = await this.db
      .collection("digestSubscriptions")
      .findOne(
        { ...this.scope, paymentKeyHash: keyHash },
        { projection: { telegramChatId: 1, lastSentAt: 1 } },
      );
    return {
      address,
      weekly: Boolean(doc),
      telegram: Boolean(doc?.telegramChatId),
      lastSentAt:
        doc?.lastSentAt instanceof Date ? doc.lastSentAt.toISOString() : null,
    };
  }

  /**
   * A one-time code the user sends to the bot from Telegram; the bot then
   * links that chat to this wallet's digest. Only its digest is stored.
   */
  async telegramCode(proof: PushProof) {
    this.#needTelegram();
    const { keyHash } = await this.#prove(proof, "telegram-link");
    const opted = await this.db
      .collection("digestSubscriptions")
      .findOne({ ...this.scope, paymentKeyHash: keyHash });
    if (!opted)
      throw new ApiError(
        409,
        "SESSION_EXPIRED",
        "Turn on the weekly digest before linking Telegram.",
      );
    const code = Array.from(
      { length: 8 },
      () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
    ).join("");
    const now = this.clock();
    const expiresAt = new Date(now + TELEGRAM_CODE_TTL_MS);
    await this.db.collection("challenges").insertOne({
      ...this.#common(now),
      nonceHash: sha256(`telegram:${code}`),
      wallet: proof.address,
      action: "push-telegram-code",
      expiresAt,
      usedAt: null,
    });
    return {
      code: `${code.slice(0, 4)}-${code.slice(4)}`,
      expiresAt: expiresAt.toISOString(),
      bot: this.telegramBot,
    };
  }

  /**
   * Link the chat that sent a valid, unused code to the wallet it was
   * issued for. Returns whether a chat was linked.
   */
  async linkTelegram(text: string, chatId: string) {
    const code = normalizeCode(text.replace(/^\/start(@\w+)?\s*/i, ""));
    if (code.length !== 8 || !/^-?\d{1,20}$/.test(chatId)) return false;
    const now = new Date(this.clock());
    const used = await this.db.collection("challenges").findOneAndUpdate(
      {
        ...this.scope,
        nonceHash: sha256(`telegram:${code}`),
        action: "push-telegram-code",
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now, updatedAt: now } },
    );
    if (!used) return false;
    const r = await this.db
      .collection("digestSubscriptions")
      .updateOne(
        { ...this.scope, paymentKeyHash: paymentKeyHash(String(used.wallet)) },
        { $set: { telegramChatId: chatId, updatedAt: now } },
      );
    return r.matchedCount === 1;
  }

  /** The chat asked to stop: unlink it from every digest. */
  async unlinkTelegram(chatId: string) {
    const r = await this.db
      .collection("digestSubscriptions")
      .updateMany(
        { ...this.scope, telegramChatId: chatId },
        { $set: { telegramChatId: null, updatedAt: new Date(this.clock()) } },
      );
    return r.modifiedCount;
  }

  /** Payment key hashes with at least one registered device. */
  async subscribedKeys(limit = 5_000): Promise<Set<string>> {
    const docs = await this.db
      .collection("pushSubscriptions")
      .find(this.scope, { projection: { paymentKeyHash: 1 } })
      .limit(limit)
      .toArray();
    return new Set(docs.map((d) => String(d.paymentKeyHash)));
  }

  /**
   * Claim a message for a wallet: true the first time only, so the same
   * event is never sent twice, even across restarts.
   */
  async claim(keyHash: string, id: string) {
    const now = this.clock();
    try {
      await this.db.collection("pushDeliveries").insertOne({
        ...this.#common(now),
        deliveryKey: sha256(`${keyHash}:${id}`),
        sentAt: new Date(now),
        expiresAt: new Date(now + DELIVERY_TTL_MS),
      });
      return true;
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return false;
      throw error;
    }
  }

  /**
   * Send one message to every device of its wallet, once per wallet and
   * message ID. Gone subscriptions (404, 410) are deleted at once; one that
   * keeps failing is dropped after MAX_FAILURES.
   */
  async deliver(message: PushMessage, tag = message.id) {
    if (!this.vapid || !this.#key) return { sent: 0, gone: 0, failed: 0 };
    const subs = this.db.collection("pushSubscriptions");
    const devices = await subs
      .find({ ...this.scope, paymentKeyHash: message.key })
      .limit(MAX_DEVICES)
      .toArray();
    const counts = { sent: 0, gone: 0, failed: 0 };
    if (devices.length === 0) return counts;
    if (!(await this.claim(message.key, message.id))) return counts;
    const payload = {
      title: message.title,
      body: message.body,
      url: message.url,
      tag: sha256(tag).slice(0, 32),
    };
    for (const d of devices) {
      const result: PushResult = await sendWebPush(
        {
          endpoint: String(d.endpoint),
          keys: { p256dh: String(d.p256dh), auth: String(d.auth) },
        },
        payload,
        this.vapid,
        {
          key: this.#key,
          nowMs: this.clock(),
          urgency: message.urgency,
          fetch: this.fetchImpl,
        },
      );
      const now = new Date(this.clock());
      if (result.outcome === "sent") {
        counts.sent++;
        await subs.updateOne(
          { _id: d._id },
          { $set: { lastSentAt: now, failures: 0 } },
        );
      } else if (result.outcome === "gone") {
        counts.gone++;
        await subs.deleteOne({ _id: d._id });
      } else {
        counts.failed++;
        const failures = Number(d.failures ?? 0) + 1;
        if (failures >= MAX_FAILURES) await subs.deleteOne({ _id: d._id });
        else await subs.updateOne({ _id: d._id }, { $set: { failures } });
      }
    }
    return counts;
  }

  /** The agreement's view and transitions, as the read API serves them. */
  async loanFacts(loanId: string): Promise<LoanFacts | null> {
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
    return facts(doc, transitions);
  }

  /** The wallet's weekly digest, from the index as it stands now. */
  async digest(address: string) {
    const key = paymentKeyHash(address);
    const nowMs = this.clock();
    const docs = await this.db
      .collection("agreements")
      .find({
        ...this.scope,
        $or: [{ borrower: key }, { lender: key }, { protectors: key }],
      })
      .sort({ maturityMs: -1 })
      .limit(DIGEST_LOANS + 1)
      .maxTimeMS(5_000)
      .toArray();
    const agreements = docs.slice(0, DIGEST_LOANS);
    const ids = agreements.map((d) => String(d.loanId));
    const transitions = ids.length
      ? await this.db
          .collection("transitions")
          .find({
            ...this.scope,
            loanId: { $in: ids },
            action: { $in: ["agreement-updated", "agreement-closed"] },
          })
          .sort({ blockHeight: 1, slot: 1, txIndex: 1, seq: 1 })
          .limit(5_000)
          .maxTimeMS(5_000)
          .toArray()
      : [];
    const byLoan = new Map<string, Document[]>();
    for (const t of transitions) {
      const list = byLoan.get(String(t.loanId)) ?? [];
      list.push(t);
      byLoan.set(String(t.loanId), list);
    }
    const loans: DigestLoan[] = agreements.map((d) => {
      const f = facts(d, byLoan.get(String(d.loanId)) ?? []);
      const role: Party =
        f.borrower === key
          ? "borrower"
          : f.lender === key
            ? "lender"
            : "protector";
      return {
        ...f,
        role,
        remainingDebt: loanView(d).remainingDebt,
      };
    });
    const opportunities = await this.db.collection("offers").countDocuments(
      {
        ...this.scope,
        status: "open",
        $expr: {
          $and: [
            {
              $gt: [{ $toDecimal: "$expiryMs" }, { $toDecimal: String(nowMs) }],
            },
            { $gt: [{ $toDecimal: "$terms.max_protection" }, 0] },
          ],
        },
      },
      { maxTimeMS: 5_000 },
    );
    return buildDigest({
      address,
      nowMs,
      loans,
      openProtectionOpportunities: opportunities,
      truncated: docs.length > DIGEST_LOANS,
    });
  }

  /** The app's digest page for a wallet, for links in messages. */
  digestPath(address: string) {
    return `/app/digest?address=${encodeURIComponent(address)}`;
  }

  /** What the client needs to offer the features, keys excluded. */
  config() {
    return {
      push: {
        enabled: Boolean(this.vapid),
        publicKey: this.vapid?.publicKey ?? null,
      },
      digest: { enabled: this.digestEnabled },
      telegram: { enabled: Boolean(this.telegram), bot: this.telegramBot },
    };
  }
}

/** One agreement document and its transitions as pure facts. */
export function facts(doc: Document, transitions: Document[]): LoanFacts {
  const v = loanView(doc);
  return {
    loanId: v.loanId,
    lane: v.lane,
    status: v.status,
    borrower: v.borrower,
    lender: v.lender,
    maturityMs: String(doc.maturityMs ?? v.maturityMs),
    originalPrincipal: v.originalPrincipal,
    originalInterest: v.originalInterest,
    protectors: v.protectors.map((p) => ({
      protector: p.protector,
      originalReserve: p.originalReserve,
      remainingReserve: p.remainingReserve,
    })),
    transitions: transitions.map(transitionView).map((t) => ({
      eventId: t.eventId,
      action: t.action,
      txHash: t.txHash,
      blockHeight: t.blockHeight,
      slot: t.slot,
      flows: t.flows,
    })),
  };
}
