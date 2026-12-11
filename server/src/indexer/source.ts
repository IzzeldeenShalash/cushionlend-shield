/**
 * Chain reads for the indexer through the fixed Koios v1 subset (public Koios
 * or the loopback relay gateway). Every response is validated; nothing is
 * trusted because it came from a provider.
 */
export type SourceBlock = {
  hash: string;
  height: number;
  slot: number;
  txCount: number;
};
export type SourceTx = { blockHash: string; txHash: string; cbor: string };
export type SourceUtxo = {
  ref: string;
  address: string;
  value: Record<string, bigint>;
  inlineDatum: string;
  hasReferenceScript: boolean;
};

export interface ChainSource {
  tip(): Promise<{ height: number; slot: number; hash: string }>;
  /** Up to `limit` blocks with height > `height`, ascending. */
  blocksAfter(height: number, limit: number): Promise<SourceBlock[]>;
  blockAt(height: number): Promise<SourceBlock | null>;
  blockTxs(blockHash: string): Promise<SourceTx[]>;
  txHeight(txHash: string): Promise<number | null>;
  addressUtxos(address: string): Promise<SourceUtxo[]>;
}

export class SourceError extends Error {
  constructor(
    readonly kind: "rate-limit" | "unavailable" | "invalid",
    message: string,
  ) {
    super(message);
  }
}

const HASH = /^[a-f0-9]{64}$/;
const HEXS = /^(?:[a-f0-9]{2})*$/;
const QTY = /^(?:0|[1-9]\d{0,39})$/;

function int(value: unknown, what: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new SourceError("invalid", `Invalid ${what}.`);
  return n;
}
function hash(value: unknown, what: string): string {
  if (typeof value !== "string" || !HASH.test(value))
    throw new SourceError("invalid", `Invalid ${what}.`);
  return value;
}
function qty(value: unknown): bigint {
  const text = String(value);
  if (!QTY.test(text)) throw new SourceError("invalid", "Invalid quantity.");
  return BigInt(text);
}

export function koiosChainSource({
  baseUrl,
  token,
  timeoutMs = 30_000,
}: {
  baseUrl: string;
  token?: string;
  timeoutMs?: number;
}): ChainSource {
  async function call(
    path: string,
    body?: object,
  ): Promise<Record<string, unknown>[]> {
    let response: Response;
    try {
      response = await fetch(new URL(path, baseUrl), {
        method: body ? "POST" : "GET",
        headers: {
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new SourceError("unavailable", "Chain provider unreachable.");
    }
    if (response.status === 429) {
      await response.body?.cancel();
      throw new SourceError("rate-limit", "Chain provider rate limit.");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new SourceError(
        "unavailable",
        `Chain provider HTTP ${response.status}.`,
      );
    }
    const data = (await response.json().catch(() => null)) as unknown;
    if (!Array.isArray(data))
      throw new SourceError("invalid", "Chain provider returned a non-array.");
    return data as Record<string, unknown>[];
  }
  const block = (row: Record<string, unknown>): SourceBlock => ({
    hash: hash(row.hash, "block hash"),
    height: int(row.block_height, "block height"),
    slot: int(row.abs_slot, "slot"),
    txCount: int(row.tx_count, "tx count"),
  });
  return {
    async tip() {
      const [row] = await call("tip");
      if (!row) throw new SourceError("invalid", "Empty tip.");
      return {
        height: int(row.block_no, "tip height"),
        slot: int(row.abs_slot, "tip slot"),
        hash: hash(row.hash, "tip hash"),
      };
    },
    async blocksAfter(height, limit) {
      const rows = await call(
        `blocks?block_height=gt.${int(height, "height")}&order=block_height.asc&limit=${Math.min(limit, 100)}`,
      );
      return rows.map(block);
    },
    async blockAt(height) {
      const [row] = await call(
        `blocks?block_height=eq.${int(height, "height")}`,
      );
      return row ? block(row) : null;
    },
    async blockTxs(blockHash) {
      const rows = await call("block_tx_cbor", {
        _block_hashes: [hash(blockHash, "block hash")],
      });
      return rows.map((row) => {
        if (row.block_hash !== blockHash)
          throw new SourceError("invalid", "Transaction from another block.");
        if (
          typeof row.cbor !== "string" ||
          !HEXS.test(row.cbor) ||
          row.cbor.length > 65_536
        )
          throw new SourceError("invalid", "Invalid transaction CBOR.");
        return {
          blockHash,
          txHash: hash(row.tx_hash, "tx hash"),
          cbor: row.cbor,
        };
      });
    },
    async txHeight(txHash) {
      const [row] = await call("tx_info", {
        _tx_hashes: [hash(txHash, "tx hash")],
      });
      return row ? int(row.block_height, "tx height") : null;
    },
    async addressUtxos(address) {
      const rows = await call("address_utxos", {
        _addresses: [address],
        _extended: true,
      });
      return rows.map((row) => {
        if (row.address !== address)
          throw new SourceError("invalid", "Output for another address.");
        const value: Record<string, bigint> = { lovelace: qty(row.value) };
        for (const asset of (row.asset_list as
          | Record<string, unknown>[]
          | undefined) ?? [])
          value[`${String(asset.policy_id)}${String(asset.asset_name ?? "")}`] =
            qty(asset.quantity);
        const inline = (row.inline_datum as { bytes?: unknown } | null)?.bytes;
        return {
          ref: `${hash(row.tx_hash, "tx hash")}#${int(row.tx_index, "output index")}`,
          address,
          value,
          inlineDatum:
            typeof inline === "string" && HEXS.test(inline) ? inline : "",
          hasReferenceScript: Boolean(row.reference_script),
        };
      });
    },
  };
}
