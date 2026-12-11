import { ApiError } from "../middleware/envelope.js";

/**
 * Bounded server-side Preprod reads through the fixed Koios v1 subset, served
 * either by public Koios or by the loopback gateway in front of the
 * self-hosted relay. Only these fixed paths are ever requested: the server is
 * not a general proxy.
 */
export type ProviderUtxo = {
  txHash: string;
  outputIndex: number;
  address: string;
  lovelace: string;
  assets: { unit: string; quantity: string }[];
};

export type ProviderTx = {
  txHash: string;
  blockHash: string;
  blockHeight: number;
  slot: number;
  /** The confirmed transaction's CBOR, when the provider serves it. */
  cbor?: string;
};

export type ChainProvider = {
  tip(): Promise<{ height: number; slot: number; hash: string }>;
  addressUtxos(address: string): Promise<ProviderUtxo[]>;
  transaction(hash: string): Promise<ProviderTx | null>;
  feeParameters(): Promise<{
    minFeeA: string;
    minFeeB: string;
    maxTxSize: number;
    coinsPerUtxoByte: string;
  }>;
  /** Whether an output is currently unspent (one fixed utxo_info read). */
  outputExists(ref: string): Promise<boolean>;
  /** Script budgets for an unsigned transaction; never submits. */
  evaluate(cbor: string): Promise<EvaluationBudget[]>;
};

export type EvaluationBudget = {
  purpose: string;
  index: number;
  memory: string;
  steps: string;
};

type Options = { baseUrl: string; token?: string; timeoutMs?: number };

const HEX32 = /^[a-f0-9]{64}$/;
/** Twice the 16 KiB ledger limit on a transaction, in hex characters. */
const MAX_TX_HEX = 2 * 16_384 * 2;

export function koiosSubsetProvider({
  baseUrl,
  token,
  timeoutMs = 20_000,
}: Options): ChainProvider {
  async function request(
    path:
      | "tip"
      | "address_utxos"
      | "tx_info"
      | "tx_cbor"
      | "epoch_params?limit=1&order=epoch_no.desc"
      | "utxo_info"
      | "ogmios",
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
      throw new ApiError(
        503,
        "PROVIDER_UNAVAILABLE",
        "The chain provider is unavailable.",
        true,
      );
    }
    if (response.status === 429) {
      await response.body?.cancel();
      throw new ApiError(
        429,
        "PROVIDER_RATE_LIMIT",
        "The chain provider is rate limiting requests.",
        true,
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ApiError(
        503,
        "PROVIDER_UNAVAILABLE",
        "The chain provider is unavailable.",
        true,
      );
    }
    const data = (await response.json().catch(() => null)) as unknown;
    // The Ogmios bridge answers with one JSON-RPC object, not a row list.
    if (path === "ogmios" && data && typeof data === "object")
      return [data as Record<string, unknown>];
    if (!Array.isArray(data))
      throw new ApiError(
        503,
        "PROVIDER_UNAVAILABLE",
        "The chain provider returned an invalid response.",
        true,
      );
    return data as Record<string, unknown>[];
  }
  const quantity = (value: unknown) => {
    const text = String(value);
    if (!/^(?:0|[1-9]\d{0,30})$/.test(text))
      throw new ApiError(
        503,
        "PROVIDER_UNAVAILABLE",
        "The chain provider returned an invalid amount.",
        true,
      );
    return text;
  };
  return {
    async tip() {
      const [row] = await request("tip");
      if (!row || !HEX32.test(String(row.hash)))
        throw new ApiError(
          503,
          "PROVIDER_UNAVAILABLE",
          "The chain provider returned an invalid tip.",
          true,
        );
      return {
        height: Number(row.block_no),
        slot: Number(row.abs_slot),
        hash: String(row.hash),
      };
    },
    async addressUtxos(address) {
      const rows = await request("address_utxos", {
        _addresses: [address],
        _extended: true,
      });
      if (rows.length > 1000)
        throw new ApiError(
          503,
          "PROVIDER_UNAVAILABLE",
          "The address holds too many outputs to list.",
          true,
        );
      return rows.map((row) => {
        if (!HEX32.test(String(row.tx_hash)) || row.address !== address)
          throw new ApiError(
            503,
            "PROVIDER_UNAVAILABLE",
            "The chain provider returned an invalid output.",
            true,
          );
        return {
          txHash: String(row.tx_hash),
          outputIndex: Number(row.tx_index),
          address,
          lovelace: quantity(row.value),
          assets: (Array.isArray(row.asset_list) ? row.asset_list : []).map(
            (asset: Record<string, unknown>) => ({
              unit: `${String(asset.policy_id)}${String(asset.asset_name ?? "")}`,
              quantity: quantity(asset.quantity),
            }),
          ),
        };
      });
    },
    async transaction(hash) {
      const [row] = await request("tx_info", { _tx_hashes: [hash] });
      if (!row) return null;
      if (row.tx_hash !== hash || !HEX32.test(String(row.block_hash)))
        throw new ApiError(
          503,
          "PROVIDER_UNAVAILABLE",
          "The chain provider returned an invalid transaction.",
          true,
        );
      // The body is read only for a confirmed transaction; one the provider
      // cannot serve, or that is not a bounded hex string, is left out.
      const [body] = await request("tx_cbor", { _tx_hashes: [hash] });
      const cbor =
        body?.tx_hash === hash &&
        typeof body.cbor === "string" &&
        body.cbor.length <= MAX_TX_HEX &&
        /^(?:[a-f0-9]{2})+$/.test(body.cbor)
          ? body.cbor
          : undefined;
      return {
        txHash: hash,
        blockHash: String(row.block_hash),
        blockHeight: Number(row.block_height),
        slot: Number(row.absolute_slot),
        ...(cbor ? { cbor } : {}),
      };
    },
    async feeParameters() {
      const [row] = await request("epoch_params?limit=1&order=epoch_no.desc");
      if (!row)
        throw new ApiError(
          503,
          "PROVIDER_UNAVAILABLE",
          "No protocol parameters.",
          true,
        );
      return {
        minFeeA: quantity(row.min_fee_a),
        minFeeB: quantity(row.min_fee_b),
        maxTxSize: Number(row.max_tx_size),
        coinsPerUtxoByte: quantity(row.coins_per_utxo_size),
      };
    },
    async outputExists(ref) {
      if (!/^[a-f0-9]{64}#\d{1,5}$/.test(ref))
        throw new ApiError(
          400,
          "INVALID_INPUT",
          "Expected an output reference.",
        );
      const rows = await request("utxo_info", { _utxo_refs: [ref] });
      return rows.some(
        (row) =>
          `${String(row.tx_hash)}#${String(row.tx_index)}` === ref &&
          row.is_spent !== true,
      );
    },
    async evaluate(cbor) {
      const [reply] = await request("ogmios", {
        jsonrpc: "2.0",
        method: "evaluateTransaction",
        params: { transaction: { cbor } },
      });
      if (reply && "error" in reply) {
        // Evaluation failures are the caller's transaction, not an outage;
        // provider error text is not forwarded.
        throw new ApiError(
          422,
          "EVALUATION_FAILED",
          "The transaction failed script evaluation.",
        );
      }
      const result = reply?.result;
      if (!Array.isArray(result))
        throw new ApiError(
          503,
          "PROVIDER_UNAVAILABLE",
          "The chain provider returned an invalid evaluation.",
          true,
        );
      return result.map((row: Record<string, unknown>) => {
        const validator = row.validator as {
          purpose?: unknown;
          index?: unknown;
        };
        const budget = row.budget as { memory?: unknown; cpu?: unknown };
        return {
          purpose: String(validator?.purpose).slice(0, 16),
          index: Number(validator?.index),
          memory: quantity(budget?.memory),
          steps: quantity(budget?.cpu),
        };
      });
    },
  };
}
