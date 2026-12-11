import { inspectVaultCandidate } from "@cushionlend/shared";
import type { Db, Document, MongoClient } from "mongodb";
import { SCHEMA_VERSION } from "../models/schema.js";
import { deriveBlock, type IndexEvent, type OpenRef } from "./derive.js";
import type { Lane } from "./lanes.js";
import { type ChainSource, type SourceBlock, SourceError } from "./source.js";
import { applyEvent, SNAPSHOTS, type StoreContext } from "./store.js";

export type IndexerOptions = StoreContext & {
  source: string;
  coverageStart: number;
  reorgWindow?: number;
  /** Blocks (including its own) after which an event counts as confirmed. */
  confirmDepth?: number;
  batch?: number;
  /** Test hook: runs inside each block's transaction, before the checkpoint write. */
  beforeCheckpoint?: (height: number) => void | Promise<void>;
};

type Checkpoint = {
  cursor: number;
  blockHash: string | null;
  slot: string | null;
  recent: { height: number; hash: string }[];
  stale: boolean;
  staleReason: string | null;
  coverageStart: number;
  tipHeight: number | null;
  confirmDepth: number;
};

/**
 * Confirmations of something included at `blockHeight`, counted from the
 * observed tip (the including block counts as one). Below `confirmDepth` it
 * is provisional: a rollback may still remove it.
 */
export function confirmations(
  blockHeight: number,
  cp: Pick<Checkpoint, "tipHeight" | "confirmDepth">,
) {
  const count =
    cp.tipHeight == null ? 0 : Math.max(0, cp.tipHeight - blockHeight + 1);
  return { confirmations: count, confirmed: count >= cp.confirmDepth };
}

export type StepResult = {
  processed: number;
  rolledBackTo: number | null;
  atTip: boolean;
  height: number;
};

/**
 * Follows the chain from a checkpoint. Each block's events, snapshot updates
 * and checkpoint advance commit in one replica-set transaction, so the
 * checkpoint never moves ahead of persisted events. Chain data stays
 * authoritative: everything here can be deleted and rebuilt.
 */
export class Indexer {
  readonly #scope: { network: string; deploymentId: string };

  constructor(
    readonly client: MongoClient,
    readonly db: Db,
    readonly chain: ChainSource,
    readonly options: IndexerOptions,
  ) {
    this.#scope = {
      network: options.network,
      deploymentId: options.deploymentId,
    };
  }

  get #checkpoints() {
    return this.db.collection("indexerCheckpoints");
  }
  get #filter() {
    return { ...this.#scope, source: this.options.source };
  }

  async checkpoint(): Promise<Checkpoint> {
    const now = new Date();
    await this.#checkpoints.updateOne(
      this.#filter,
      {
        $setOnInsert: {
          ...this.#filter,
          schemaVersion: SCHEMA_VERSION,
          cursor: this.options.coverageStart,
          blockHash: null,
          slot: null,
          lastSuccess: null,
          coverageStart: this.options.coverageStart,
          reorgWindow: this.options.reorgWindow ?? 64,
          confirmDepth: this.options.confirmDepth ?? 6,
          recent: [],
          stale: false,
          staleReason: null,
          tipHeight: null,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
    return (await this.#checkpoints.findOne(
      this.#filter,
    )) as unknown as Checkpoint;
  }

  async markStale(reason: string) {
    await this.#checkpoints.updateOne(this.#filter, {
      $set: {
        stale: true,
        staleReason: reason.slice(0, 200),
        updatedAt: new Date(),
      },
    });
  }

  /** Open vault outputs the next block may spend. */
  async #open(): Promise<Map<string, OpenRef>> {
    const open = new Map<string, OpenRef>();
    for (const kind of ["offers", "protectionOffers"] as const)
      for await (const doc of this.db
        .collection(kind)
        .find({ ...this.#scope, status: "open" }))
        open.set(doc.ref, {
          kind: kind === "offers" ? "LendingOffer" : "ProtectionOffer",
          lane: doc.lane,
          datumCbor: doc.datumCbor,
        });
    for await (const doc of this.db
      .collection("agreements")
      .find({ ...this.#scope, status: "active" }))
      open.set(doc.currentRef, {
        kind: "Agreement",
        lane: doc.lane,
        datumCbor: doc.datumCbor,
        loanId: doc.loanId,
      });
    return open;
  }

  /** Process the next contiguous blocks after the checkpoint. */
  async step(): Promise<StepResult> {
    try {
      let cp = await this.checkpoint();
      let rolledBackTo: number | null = null;
      if (cp.blockHash) {
        const current = await this.chain.blockAt(cp.cursor);
        if (!current || current.hash !== cp.blockHash) {
          rolledBackTo = await this.#rollback(cp);
          cp = await this.checkpoint();
        }
      }
      const fetched = await this.chain.blocksAfter(
        cp.cursor,
        this.options.batch ?? 50,
      );
      // Accept only the contiguous run that starts right after the checkpoint;
      // duplicates and out-of-order deliveries are ignored and refetched later.
      const blocks: SourceBlock[] = [];
      for (const block of [...fetched].sort((a, b) => a.height - b.height))
        if (block.height === cp.cursor + 1 + blocks.length) blocks.push(block);
        else if (block.height > cp.cursor + blocks.length) break;
      for (const block of blocks) await this.#ingest(block);
      const tip = await this.chain.tip();
      const height = cp.cursor + blocks.length;
      await this.#checkpoints.updateOne(this.#filter, {
        $set: { tipHeight: tip.height },
      });
      // Reaching the tip clears only provider-caused staleness. A mismatch
      // with live outputs or a too-deep rollback stays until a rebuild.
      if (height >= tip.height - 1)
        await this.#checkpoints.updateOne(
          { ...this.#filter, staleReason: { $regex: "^provider " } },
          { $set: { stale: false, staleReason: null } },
        );
      return {
        processed: blocks.length,
        rolledBackTo,
        atTip: height >= tip.height,
        height,
      };
    } catch (error) {
      if (error instanceof SourceError)
        await this.markStale(
          error.kind === "rate-limit"
            ? "provider rate limit"
            : `provider ${error.kind}`,
        );
      throw error;
    }
  }

  async #ingest(block: SourceBlock) {
    const txs = block.txCount ? await this.chain.blockTxs(block.hash) : [];
    const open = await this.#open();
    const { events } = deriveBlock(this.options.lanes, block, txs, open);
    const window = this.options.reorgWindow ?? 64;
    const advance = (now: Date): Document => ({
      $set: {
        cursor: block.height,
        blockHash: block.hash,
        slot: String(block.slot),
        lastSuccess: now,
        updatedAt: now,
      },
      $push: {
        recent: {
          $each: [{ height: block.height, hash: block.hash }],
          $slice: -window,
        },
      },
    });
    if (!events.length) {
      // No events: one guarded single-document update is already atomic.
      const moved = await this.#checkpoints.updateOne(
        { ...this.#filter, cursor: block.height - 1 },
        advance(new Date()),
      );
      if (!moved.matchedCount)
        throw new Error("Checkpoint moved concurrently.");
      return;
    }
    const session = this.client.startSession();
    try {
      await session.withTransaction(async () => {
        const cp = (await this.#checkpoints.findOne(this.#filter, {
          session,
        })) as unknown as Checkpoint;
        if (cp.cursor !== block.height - 1)
          throw new Error("Checkpoint moved concurrently.");
        const now = new Date();
        for (const event of events)
          await applyEvent(this.db, session, this.options, event, now);
        await this.options.beforeCheckpoint?.(block.height);
        await this.#checkpoints.updateOne(this.#filter, advance(now), {
          session,
        });
      });
    } finally {
      await session.endSession();
    }
  }

  /** Walk back to the newest recorded block still on the chain, then rebuild. */
  async #rollback(cp: Checkpoint): Promise<number> {
    let ancestor: { height: number; hash: string } | null = null;
    for (const entry of [...cp.recent].reverse()) {
      const block = await this.chain.blockAt(entry.height);
      if (block?.hash === entry.hash) {
        ancestor = entry;
        break;
      }
    }
    if (!ancestor) {
      await this.markStale(
        "rollback deeper than the recorded window; reset the index",
      );
      throw new Error("Rollback deeper than the recorded window.");
    }
    const keep = ancestor;
    const window = this.options.reorgWindow ?? 64;
    const orphaned = cp.recent
      .filter((e) => e.height > keep.height)
      .map((e) => ({
        height: e.height,
        hash: e.hash,
        rejoinHeight: keep.height,
        rejoinHash: keep.hash,
      }));
    const session = this.client.startSession();
    try {
      await session.withTransaction(async () => {
        await this.db
          .collection("transitions")
          .deleteMany(
            { ...this.#scope, blockHeight: { $gt: keep.height } },
            { session },
          );
        await this.#rebuild(session);
        await this.#checkpoints.updateOne(
          this.#filter,
          {
            $set: {
              cursor: keep.height,
              blockHash: keep.hash,
              updatedAt: new Date(),
            },
            ...({
              $pull: { recent: { height: { $gt: keep.height } } },
              $push: { orphaned: { $each: orphaned, $slice: -window } },
            } as Document),
          },
          { session },
        );
      });
    } finally {
      await session.endSession();
    }
    return keep.height;
  }

  /** Recompute every snapshot from the transitions log, in chain order. */
  async #rebuild(session: import("mongodb").ClientSession) {
    for (const name of SNAPSHOTS)
      await this.db.collection(name).deleteMany(this.#scope, { session });
    const cursor = this.db
      .collection<IndexEvent>("transitions")
      .find(this.#scope, {
        session,
        sort: { blockHeight: 1, seq: 1 },
        projection: { _id: 0 },
      });
    const now = new Date();
    for await (const event of cursor)
      await applyEvent(
        this.db,
        session,
        this.options,
        event as IndexEvent,
        now,
      );
  }

  async rebuildSnapshots() {
    const session = this.client.startSession();
    try {
      await session.withTransaction(() => this.#rebuild(session));
    } finally {
      await session.endSession();
    }
  }

  /**
   * Compare open snapshots with a live read of each vault. Only valid vault
   * candidates count; a difference marks the index stale.
   */
  async reconcile() {
    const report = [];
    for (const lane of this.options.lanes) {
      const live = new Set<string>();
      for (const utxo of await this.chain.addressUtxos(lane.custodyAddress)) {
        const candidate = inspectVaultCandidate(lane.identity, {
          address: lane.logicalAddress,
          inlineDatum: utxo.inlineDatum,
          value: utxo.value,
          hasReferenceScript: utxo.hasReferenceScript,
        });
        if (candidate.status === "candidate") live.add(utxo.ref);
      }
      const indexed = new Set<string>();
      const where = { ...this.#scope, lane: lane.name };
      for await (const d of this.db
        .collection("offers")
        .find({ ...where, status: "open" }))
        indexed.add(d.ref);
      for await (const d of this.db
        .collection("protectionOffers")
        .find({ ...where, status: "open" }))
        indexed.add(d.ref);
      for await (const d of this.db
        .collection("agreements")
        .find({ ...where, status: "active" }))
        indexed.add(d.currentRef);
      const missing = [...live].filter((r) => !indexed.has(r)).sort();
      const extra = [...indexed].filter((r) => !live.has(r)).sort();
      report.push({
        lane: lane.name,
        live: live.size,
        indexed: indexed.size,
        missing,
        extra,
        match: !missing.length && !extra.length,
      });
    }
    if (report.some((r) => !r.match))
      await this.markStale("reconciliation mismatch with live vault outputs");
    return report;
  }
}
