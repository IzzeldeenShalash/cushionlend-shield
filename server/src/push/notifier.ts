import type { PushService } from "../services/push.js";
import { digestSummary, digestText, isoWeek, weekStart } from "./digest.js";
import {
  eventMessages,
  type PushMessage,
  reminderMessages,
  slotMs,
} from "./messages.js";

const HOUR = 3_600_000;
/** Events older than this are not pushed (a restart, an index rebuild). */
const MAX_EVENT_AGE_MS = 48 * HOUR;
/** Transitions read per pass. */
const BATCH = 500;
/** Wallets sent a digest per pass. */
const DIGESTS_PER_PASS = 200;
/** The digest goes out from Monday 08:00 UTC of each ISO week. */
const DIGEST_HOUR_UTC = 8;

export type NotifierLog = (
  message: string,
  detail?: Record<string, unknown>,
) => void;

/**
 * The server's push sender: every pass it reads what the indexer recorded
 * since the last pass and pushes the events that concern subscribed
 * wallets, then due maturity reminders, then any weekly digest not yet
 * sent this week, and reads Telegram for link codes. Each message is
 * claimed once per wallet before it is sent, so passes are idempotent.
 */
export class Notifier {
  #timer: NodeJS.Timeout | null = null;
  #running = false;
  #telegramOffset: number | null = null;

  constructor(
    readonly push: PushService,
    readonly options: { intervalMs?: number; log?: NotifierLog } = {},
  ) {}

  start() {
    if (this.#timer) return;
    const every = this.options.intervalMs ?? 30_000;
    this.#timer = setInterval(() => void this.tick(), every);
    this.#timer.unref();
    void this.tick();
  }

  stop() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  /** One pass; never throws, and never overlaps another pass. */
  async tick() {
    const done = { events: 0, reminders: 0, digests: 0, telegram: 0 };
    if (this.#running) return done;
    this.#running = true;
    const step = async (
      name: keyof typeof done,
      run: () => Promise<number>,
    ) => {
      try {
        done[name] = await run();
      } catch (error) {
        // The name of the error only: no URL, token or payload.
        this.options.log?.("push pass failed", {
          step: name,
          err: error instanceof Error ? error.name : "unknown",
        });
      }
    };
    try {
      if (this.push.vapid) {
        await step("events", () => this.events());
        await step("reminders", () => this.reminders());
      }
      if (this.push.telegram) await step("telegram", () => this.telegram());
      if (this.push.digestEnabled) await step("digests", () => this.digests());
    } finally {
      this.#running = false;
    }
    return done;
  }

  async #send(messages: PushMessage[], keys: Set<string>) {
    let sent = 0;
    for (const m of messages) {
      if (!keys.has(m.key)) continue;
      const r = await this.push.deliver(m);
      sent += r.sent;
    }
    return sent;
  }

  /** Repayments, claims and returned reserves since the last pass. */
  async events() {
    const { db, scope } = this.push;
    const checkpoint = await db
      .collection("indexerCheckpoints")
      .findOne(scope, { projection: { cursor: 1 } });
    if (!checkpoint) return 0;
    const tip = Number(checkpoint.cursor);
    const state = db.collection("notifierState");
    const saved = await state.findOne({ ...scope, name: "push-events" });
    const now = new Date(this.push.clock());
    const save = (height: number) =>
      state.updateOne(
        { ...scope, name: "push-events" },
        {
          $set: { height, updatedAt: now, schemaVersion: 1 },
          $setOnInsert: { createdAt: now },
        },
        { upsert: true },
      );
    // The first pass starts at the index's tip: history is not pushed.
    if (!saved) {
      await save(tip);
      return 0;
    }
    // After a rollback or rebuild the index is behind: follow it back;
    // the delivery records keep anything already sent from going again.
    let from = Math.min(Number(saved.height), tip);
    const docs = await db
      .collection("transitions")
      .find({
        ...scope,
        kind: "Agreement",
        action: { $in: ["agreement-updated", "agreement-closed"] },
        blockHeight: { $gt: from, $lte: tip },
      })
      .sort({ blockHeight: 1, slot: 1, txIndex: 1, seq: 1 })
      .limit(BATCH)
      .toArray();
    const keys = await this.push.subscribedKeys();
    let sent = 0;
    const loans = new Map<
      string,
      Awaited<ReturnType<PushService["loanFacts"]>>
    >();
    for (const t of docs) {
      const loanId = t.loanId ? String(t.loanId) : null;
      if (!loanId) continue;
      if (this.push.clock() - slotMs(String(t.slot)) > MAX_EVENT_AGE_MS)
        continue;
      if (!loans.has(loanId))
        loans.set(loanId, await this.push.loanFacts(loanId));
      const loan = loans.get(loanId);
      if (!loan) continue;
      sent += await this.#send(
        eventMessages(loan, String(t.txHash), String(t.action)),
        keys,
      );
    }
    // A full batch may end inside a block: resume from that block again.
    const last = docs.at(-1);
    from =
      docs.length === BATCH && last
        ? Math.max(from, Number(last.blockHeight) - 1)
        : tip;
    await save(from);
    return sent;
  }

  /** Maturity within 24 hours or 1 hour for subscribed wallets' agreements. */
  async reminders() {
    const { db, scope } = this.push;
    const keys = await this.push.subscribedKeys();
    if (keys.size === 0) return 0;
    const now = this.push.clock();
    const list = [...keys];
    const docs = await db
      .collection("agreements")
      .find(
        {
          ...scope,
          status: "active",
          $or: [
            { borrower: { $in: list } },
            { lender: { $in: list } },
            { protectors: { $in: list } },
          ],
          $expr: {
            $and: [
              {
                $gt: [
                  { $toDecimal: "$maturityMs" },
                  { $toDecimal: String(now) },
                ],
              },
              {
                $lte: [
                  { $toDecimal: "$maturityMs" },
                  { $toDecimal: String(now + 24 * HOUR) },
                ],
              },
            ],
          },
        },
        { projection: { loanId: 1 } },
      )
      .limit(500)
      .toArray();
    let sent = 0;
    for (const d of docs) {
      const loan = await this.push.loanFacts(String(d.loanId));
      if (loan) sent += await this.#send(reminderMessages(loan, now), keys);
    }
    return sent;
  }

  /**
   * This week's digest for each opted-in wallet not yet sent it. The week
   * is marked before sending, atomically, so a wallet gets one per week.
   */
  async digests() {
    const { db, scope } = this.push;
    const now = this.push.clock();
    if (now < weekStart(now) + DIGEST_HOUR_UTC * HOUR) return 0;
    const week = isoWeek(now);
    const col = db.collection("digestSubscriptions");
    let sent = 0;
    for (let i = 0; i < DIGESTS_PER_PASS; i++) {
      const doc = await col.findOneAndUpdate(
        { ...scope, lastWeek: { $ne: week } },
        {
          $set: {
            lastWeek: week,
            lastSentAt: new Date(now),
            updatedAt: new Date(now),
          },
        },
      );
      if (!doc) break;
      const address = String(doc.address);
      const digest = await this.push.digest(address);
      const path = this.push.digestPath(address);
      if (this.push.vapid) {
        const r = await this.push.deliver({
          id: `digest:${week}`,
          key: String(doc.paymentKeyHash),
          title: `Your weekly digest, ${week}`,
          body: digestSummary(digest),
          url: path,
          urgency: "normal",
        });
        sent += r.sent;
      }
      const chat = doc.telegramChatId ? String(doc.telegramChatId) : null;
      if (this.push.telegram && chat)
        try {
          await this.push.telegram.send(
            chat,
            digestText(digest, `${this.push.origin}${path}`),
          );
          sent++;
        } catch (error) {
          this.options.log?.("telegram digest failed", {
            err: error instanceof Error ? error.name : "unknown",
          });
        }
    }
    return sent;
  }

  /** Link codes and /stop sent to the bot since the last pass. */
  async telegram() {
    const bot = this.push.telegram;
    if (!bot) return 0;
    if (!this.push.telegramBot)
      this.push.telegramBot = await bot.username().catch(() => null);
    const updates = await bot.updates(this.#telegramOffset);
    let handled = 0;
    for (const u of updates) {
      this.#telegramOffset = Math.max(
        this.#telegramOffset ?? 0,
        u.updateId + 1,
      );
      if (!u.chatId || !u.privateChat || !u.text) continue;
      const text = u.text.trim();
      let reply: string;
      if (/^\/stop\b/i.test(text)) {
        const n = await this.push.unlinkTelegram(u.chatId);
        reply =
          n > 0
            ? "This chat is unlinked. No more digests will be sent here."
            : "This chat is not linked to a digest.";
      } else if (await this.push.linkTelegram(text, u.chatId)) {
        reply =
          "Linked. Your weekly CushionLend digest will be sent here. Send /stop to unlink.";
      } else {
        reply =
          "Send the one-time code shown in the CushionLend app (Notifications page) to link this chat. Codes expire after 10 minutes.";
      }
      handled++;
      await bot.send(u.chatId, reply).catch(() => undefined);
    }
    return handled;
  }
}
