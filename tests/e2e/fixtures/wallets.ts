import { setTimeout as delay } from "node:timers/promises";
import { MeshWallet, type UTxO } from "@meshsdk/core";
import {
  type LocalTransaction,
  ProviderError,
  type TxRef,
} from "../../../off-chain/src/provider/index.js";
import { referenceKey } from "../../../off-chain/src/query/index.js";
import type { BuiltTransaction } from "../../../off-chain/src/tx/index.js";
import type { LedgerReader } from "../../../off-chain/src/tx/plan.js";
import type { YaciProvider } from "../../../off-chain/src/yaci-provider.js";

export interface FixtureLedger extends LedgerReader {
  getUtxos(address: string): Promise<UTxO[]>;
  getTx(hash: string): Promise<LocalTransaction | null>;
  getTransactionOutput(ref: TxRef): Promise<UTxO | null>;
  submitTx(cbor: string): Promise<string>;
}

export const fixtureRoles = [
  "borrower",
  "lender",
  "protector-1",
  "protector-2",
  "protector-3",
] as const;

export async function disposableWallet(
  fetcher: YaciProvider,
  words = MeshWallet.brew(),
) {
  if (!Array.isArray(words))
    throw new Error("Mesh did not generate a mnemonic.");
  const wallet = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words },
    fetcher,
  });
  await wallet.init();
  return { wallet, address: await wallet.getChangeAddress() };
}

/** Poll confirmed state with a bounded deadline; provider failures stay distinguishable. */
export async function waitFor<T>(
  label: string,
  read: () => Promise<T | null>,
  timeoutMs = 75_000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  // Back off toward 10 s so long waits stay within public provider quotas.
  for (let pause = 1_000; ; pause = Math.min(pause * 1.5, 10_000)) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() >= end) throw new Error(`Timed out waiting for ${label}.`);
    await delay(Math.min(pause, Math.max(end - Date.now(), 0) + 1));
  }
}

/** Blocks a public transaction must be buried under before the next wallet read. */
const PREPROD_SETTLE_DEPTH = 2;

type Rebroadcaster = {
  rebroadcast?(hash: string): Promise<number | undefined>;
  forget?(hash: string): void;
};

export async function waitForTransaction(
  provider: Pick<FixtureLedger, "chain" | "getTx" | "getTip"> & Rebroadcaster,
  txHash: string,
) {
  const preprod = provider.chain.network === "preprod";
  let resendAt = Date.now() + 30_000;
  const observed = await waitFor(
    "indexed transaction",
    async () => {
      const found = await provider.getTx(txHash);
      if (!found && preprod) {
        if (provider.rebroadcast && Date.now() >= resendAt) {
          resendAt = Date.now() + 30_000;
          const refused = await provider.rebroadcast(txHash).catch(() => -1);
          console.log(
            `Preprod rebroadcast ${txHash}: ${refused === undefined ? "accepted" : `refused ${refused}`}`,
          );
        }
        await delay(4_000);
      }
      return found;
    },
    preprod ? 240_000 : 75_000,
  );
  provider.forget?.(txHash);
  // Public Koios balances reads and Ogmios submissions across backends that
  // can trail each other by a block. Settle before the caller selects wallet
  // inputs, or a lagging backend can offer an output this transaction spent
  // and accept a conflicting submission that the network later drops.
  if (preprod)
    await waitFor(
      "settled transaction",
      async () => {
        const tip = await provider.getTip();
        if (tip.height >= observed.blockHeight + PREPROD_SETTLE_DEPTH)
          return tip;
        await delay(4_000);
        return null;
      },
      240_000,
    );
  return observed;
}

export function assertSingleSpendEvaluation(
  transaction: BuiltTransaction,
  ref: TxRef,
) {
  const expected = referenceKey(ref);
  const index = transaction.inspection.inputs.findIndex(
    (input) => referenceKey(input) === expected,
  );
  assert.ok(
    index >= 0,
    "The approved script input must be in the inspected transaction.",
  );
  assert.deepEqual(
    transaction.evaluation.map(({ purpose }) => purpose),
    [`SPEND:${index}`],
  );
}

export function temporarilyOffline(error: unknown): boolean {
  return (
    error instanceof ProviderError &&
    (error.code === "unavailable" ||
      (error.code === "http" && error.status === 503))
  );
}

import assert from "node:assert/strict";
