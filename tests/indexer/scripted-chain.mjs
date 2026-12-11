// A scripted chain source over confirmed Preprod blocks, with injectable
// faults (429, outage, duplicated and reordered delivery) and forks. Shared by
// the indexer (T47) and API (T46/T47) suites.
import { createHash } from "node:crypto";
import { decodeTransaction } from "@cushionlend/shared/xray";
import { SourceError } from "../../server/dist/indexer/source.js";

export const gapHash = (h, tag = "gap") =>
  createHash("sha256").update(`${tag}:${h}`).digest("hex");

/** A scripted chain over the fixture: contiguous heights, faults on demand. */
export class ScriptedChain {
  constructor(blocks) {
    // Real blocks in real order on contiguous heights (derivation never
    // depends on height values), with an empty block after each and a short
    // empty tail, so gaps and empty blocks are exercised without replaying
    // every unrelated Preprod block.
    this.start = 999;
    this.chain = [];
    for (const real of blocks) {
      const height = this.start + 1 + this.chain.length;
      this.chain.push({
        hash: real.hash,
        height,
        slot: real.slot,
        txs: real.txs,
      });
      this.chain.push({
        hash: gapHash(height + 1),
        height: height + 1,
        slot: real.slot + 1,
        txs: [],
      });
    }
    for (let i = 0; i < 3; i++) {
      const prev = this.chain.at(-1);
      this.chain.push({
        hash: gapHash(prev.height + 1),
        height: prev.height + 1,
        slot: prev.slot + 1,
        txs: [],
      });
    }
    this.faults = { rateLimit: 0, shuffle: false, unavailable: 0 };
    this.calls = 0;
  }
  #fault() {
    this.calls++;
    if (this.faults.rateLimit > 0) {
      this.faults.rateLimit--;
      throw new SourceError("rate-limit", "scripted 429");
    }
    if (this.faults.unavailable > 0) {
      this.faults.unavailable--;
      throw new SourceError("unavailable", "scripted outage");
    }
  }
  #view(b) {
    return {
      hash: b.hash,
      height: b.height,
      slot: b.slot,
      txCount: b.txs.length,
    };
  }
  async tip() {
    this.#fault();
    const b = this.chain.at(-1);
    return { height: b.height, slot: b.slot, hash: b.hash };
  }
  async blocksAfter(height, limit) {
    this.#fault();
    const out = this.chain
      .filter((b) => b.height > height)
      .slice(0, limit)
      .map((b) => this.#view(b));
    if (!this.faults.shuffle) return out;
    // Duplicated and reordered delivery.
    return [...out, ...out.slice(0, 3)].sort(() => Math.random() - 0.5);
  }
  async blockAt(height) {
    this.#fault();
    const b = this.chain.find((x) => x.height === height);
    return b ? this.#view(b) : null;
  }
  async blockTxs(hash) {
    this.#fault();
    const b = this.chain.find((x) => x.hash === hash);
    return (b?.txs ?? []).map((t) => ({
      blockHash: hash,
      txHash: t.txHash,
      cbor: t.cbor,
    }));
  }
  async txHeight() {
    return null;
  }
  /** Live outputs at an address: created on this chain and not spent on it. */
  async addressUtxos(address) {
    this.#fault();
    const live = new Map();
    for (const b of this.chain)
      for (const t of b.txs) {
        const x = decodeTransaction(t.cbor);
        for (const i of x.isValid ? x.inputs : x.collateral)
          live.delete(`${i.txHash}#${i.outputIndex}`);
        (x.isValid ? x.outputs : []).forEach((o, index) => {
          if (o.address !== address) return;
          const value = { lovelace: BigInt(o.lovelace) };
          for (const a of o.assets) value[a.unit] = BigInt(a.quantity);
          live.set(`${t.txHash}#${index}`, {
            ref: `${t.txHash}#${index}`,
            address,
            value,
            inlineDatum: o.datum?.kind === "inline" ? o.datum.cbor : "",
            hasReferenceScript: Boolean(o.referenceScriptHash),
          });
        });
      }
    return [...live.values()];
  }
  /** Replace every block above `height` with empty blocks of a competing fork. */
  fork(height) {
    this.chain = this.chain.map((b) =>
      b.height > height
        ? { ...b, hash: gapHash(b.height, "fork"), txs: [] }
        : b,
    );
  }
}
