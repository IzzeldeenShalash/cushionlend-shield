import { ApiError } from "../middleware/envelope.js";
import type { ChainProvider, ProviderTx, ProviderUtxo } from "./preprod.js";

/**
 * A read cache in front of the chain provider, so visitors do not spend the
 * provider's rate limit on answers that cannot have changed:
 *
 * - fee parameters change once an epoch: kept 10 minutes;
 * - a confirmed transaction never changes: kept (the most recent 2000);
 * - the tip and an address's outputs move with each block: kept 5 seconds,
 *   so a burst of screens opening shares one read.
 *
 * Identical reads in flight share one request. When the provider is rate
 * limiting or unavailable, the last good answer is served for a while
 * longer instead of an error. Spend checks and script evaluation, which
 * decide what is built and signed, are never cached.
 */
export type CacheLimits = {
  feesMs: number;
  liveMs: number;
  /** How long past its time a cached answer may stand in for a failed read. */
  staleMs: number;
  maxTransactions: number;
};

const LIMITS: CacheLimits = {
  feesMs: 10 * 60_000,
  liveMs: 5_000,
  staleMs: 5 * 60_000,
  maxTransactions: 2_000,
};

type Entry<T> = { value: T; at: number };

export function cachedProvider(
  inner: ChainProvider,
  limits: Partial<CacheLimits> = {},
  now: () => number = Date.now,
): ChainProvider {
  const lim = { ...LIMITS, ...limits };
  const entries = new Map<string, Entry<unknown>>();
  const flying = new Map<string, Promise<unknown>>();
  const txs = new Map<string, ProviderTx>();

  /** Fresh within ttl; else one shared read; else, on a retryable failure, stale. */
  async function read<T>(key: string, ttl: number, load: () => Promise<T>) {
    const hit = entries.get(key) as Entry<T> | undefined;
    if (hit && now() - hit.at < ttl) return hit.value;
    const pending = flying.get(key) as Promise<T> | undefined;
    if (pending) return pending;
    const run = load().then(
      (value) => {
        entries.set(key, { value, at: now() });
        return value;
      },
      (error: unknown) => {
        const retryable = error instanceof ApiError && error.retryable;
        if (retryable && hit && now() - hit.at < ttl + lim.staleMs)
          return hit.value;
        throw error;
      },
    );
    flying.set(key, run);
    try {
      return await run;
    } finally {
      flying.delete(key);
    }
  }

  return {
    tip: () => read("tip", lim.liveMs, () => inner.tip()),
    addressUtxos: (address) =>
      read<ProviderUtxo[]>(`utxos:${address}`, lim.liveMs, () =>
        inner.addressUtxos(address),
      ),
    feeParameters: () => read("fees", lim.feesMs, () => inner.feeParameters()),
    async transaction(hash) {
      const known = txs.get(hash);
      if (known) return known;
      // Not yet on chain is not final: share the read, but keep it briefly.
      const tx = await read(`tx:${hash}`, lim.liveMs, () =>
        inner.transaction(hash),
      );
      if (tx) {
        entries.delete(`tx:${hash}`);
        txs.set(hash, tx);
        if (txs.size > lim.maxTransactions) {
          const oldest = txs.keys().next().value;
          if (oldest !== undefined) txs.delete(oldest);
        }
      }
      return tx;
    },
    outputExists: (ref) => inner.outputExists(ref),
    evaluate: (cbor) => inner.evaluate(cbor),
  };
}
