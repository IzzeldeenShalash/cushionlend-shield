import type { IEvaluator, NativeScript, UTxO } from "@meshsdk/common";
import {
  CborReader,
  deserializeTx,
  HexBlob,
  normalizePlutusScript,
  resolveTxHash,
  toScriptRef,
} from "@meshsdk/core-cst";
import { decodeJson, ProviderError } from "./http.js";
import {
  anchoredIndexer,
  type DevnetIdentity,
  type LocalProviderConfig,
  localClients,
  verifyDevnet,
} from "./identity.js";
import {
  exactQuantity,
  integer,
  record,
  responseCbor,
  responseHash,
  rows,
  suppliedHash,
  testAddress,
  validCborHex,
} from "./schema.js";

const pageSize = 100;
const maximumPages = 10;
const purposes = {
  spend: "SPEND",
  mint: "MINT",
  certificate: "CERT",
  publish: "CERT",
  withdraw: "REWARD",
  withdrawal: "REWARD",
  reward: "REWARD",
  vote: "VOTE",
  propose: "PROPOSE",
} as const;
const versions = { plutusV1: "V1", plutusV2: "V2", plutusV3: "V3" } as const;
type Evaluation = Awaited<ReturnType<IEvaluator["evaluateTx"]>>;

export type TxRef = { readonly txHash: string; readonly outputIndex: number };

function refId(ref: TxRef) {
  suppliedHash(ref.txHash, 32);
  if (
    !Number.isInteger(ref.outputIndex) ||
    ref.outputIndex < 0 ||
    ref.outputIndex > 65_535
  ) {
    throw new TypeError("Invalid transaction output index.");
  }
  return `${ref.txHash}#${ref.outputIndex}`;
}

function output(data: unknown, op: string, historicalHash?: string): UTxO {
  const raw = record(data, op);
  const txHash = historicalHash ?? responseHash(raw.tx_hash, 32, op);
  const outputIndex = integer(raw.output_index, op);
  if (outputIndex > 65_535 || typeof raw.address !== "string")
    throw new ProviderError("invalid-response", op);
  try {
    testAddress(raw.address);
  } catch {
    throw new ProviderError("invalid-response", op);
  }
  const amount = rows(raw.amount, op).map((entry) => {
    const asset = record(entry, op);
    const { unit } = asset;
    if (
      typeof unit !== "string" ||
      (unit !== "lovelace" &&
        (unit.length < 56 || unit.length > 120 || !validCborHex(unit)))
    ) {
      throw new ProviderError("invalid-response", op);
    }
    const quantity = exactQuantity(asset.quantity, op);
    if (quantity === "0") throw new ProviderError("invalid-response", op);
    return { unit, quantity };
  });
  if (
    !amount.some(({ unit }) => unit === "lovelace") ||
    new Set(amount.map(({ unit }) => unit)).size !== amount.length
  ) {
    throw new ProviderError("invalid-response", op);
  }
  return {
    input: { txHash, outputIndex },
    output: {
      address: raw.address,
      amount,
      dataHash:
        raw.data_hash == null ? undefined : responseHash(raw.data_hash, 32, op),
      plutusData:
        raw.inline_datum == null
          ? undefined
          : responseCbor(raw.inline_datum, op),
      scriptHash:
        raw.reference_script_hash == null
          ? undefined
          : responseHash(raw.reference_script_hash, 28, op),
    },
  };
}

function parseEvaluation(data: unknown): Evaluation {
  const op = "evaluate transaction";
  const result = record(record(data, op).result, op);
  const actions = record(result.EvaluationResult, op);
  const seen = new Set<string>();
  return Object.entries(actions).map(([id, value]) => {
    const match = /^([a-z]+):(0|[1-9][0-9]*)(?![\s\S])/.exec(id);
    const purpose = match?.[1] as keyof typeof purposes;
    if (!match || !Object.hasOwn(purposes, purpose))
      throw new ProviderError("invalid-response", op);
    const tag = purposes[purpose];
    const index = integer(match[2], op);
    const key = `${tag}:${index}`;
    if (seen.has(key)) throw new ProviderError("invalid-response", op);
    seen.add(key);
    const budget = record(value, op);
    return {
      tag,
      index,
      budget: {
        mem: integer(budget.memory, op),
        steps: integer(budget.steps, op),
      },
    };
  });
}

export type ChainTip = {
  readonly hash: string;
  readonly height: number;
  readonly slot: number;
  readonly time: number;
};

export type LocalProtocolParameters = {
  readonly maxTxSize: number;
  readonly maxValSize: number;
  readonly coinsPerUtxoByte: bigint;
  readonly maxTxExMem: bigint;
  readonly maxTxExSteps: bigint;
  readonly collateralPercent: number;
  readonly maxCollateralInputs: number;
  readonly minFeeA: bigint;
  readonly minFeeB: bigint;
  readonly priceMem?: string;
  readonly priceStep?: string;
  readonly referenceFeePerByte?: string;
  readonly costModels: readonly (readonly number[])[];
};

export type LocalTransaction = {
  readonly hash: string;
  readonly block: string;
  readonly blockHeight: number;
  readonly slot: number;
  readonly fee: bigint;
};

export class YaciLedgerProvider {
  readonly #clients: Pick<ReturnType<typeof localClients>, "indexer">;
  readonly #verify: () => Promise<void>;
  readonly chain: {
    readonly network: "devnet";
    readonly fingerprint: string;
    readonly slotLengthMs: number;
  };

  constructor(
    config:
      | LocalProviderConfig
      | { readonly indexerUrl: string; readonly independentlyAnchored: true },
    identity: DevnetIdentity,
  ) {
    const expected = Object.freeze({ ...identity });
    if ("independentlyAnchored" in config) {
      const direct = anchoredIndexer(config.indexerUrl, expected);
      this.#clients = direct;
      this.#verify = direct.verify;
    } else {
      const clients = localClients(config);
      this.#clients = clients;
      this.#verify = () => verifyDevnet(clients, expected);
    }
    this.chain = Object.freeze({
      network: "devnet",
      fingerprint: identity.genesisHash,
      slotLengthMs: identity.slotLength * 1000,
    });
  }

  verifyIdentity(): Promise<void> {
    return this.#verify();
  }

  async getTip(): Promise<ChainTip> {
    await this.verifyIdentity();
    const op = "chain tip";
    const data = record(
      await this.#clients.indexer.json("blocks/latest", op),
      op,
    );
    return {
      hash: responseHash(data.hash, 32, op),
      height: integer(data.height, op),
      slot: integer(data.slot, op),
      time: integer(data.time, op),
    };
  }

  async getProtocolParameters(): Promise<LocalProtocolParameters> {
    await this.verifyIdentity();
    const op = "protocol parameters";
    const data = record(
      await this.#clients.indexer.json("epochs/latest/parameters", op),
      op,
    );
    const models = record(data.cost_models_raw, op);
    const costModels = ["PlutusV1", "PlutusV2", "PlutusV3"].map((language) => {
      const values = rows(models[language], op);
      if (
        !values.length ||
        !values.every(
          (value): value is number =>
            typeof value === "number" && Number.isSafeInteger(value),
        )
      ) {
        throw new ProviderError("invalid-response", op);
      }
      return values;
    });
    const big = (value: unknown) => BigInt(exactQuantity(value, op));
    const price = (value: unknown) => {
      if (value == null) return undefined;
      if (
        (typeof value !== "number" && typeof value !== "string") ||
        !/^[0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?$/i.test(String(value))
      ) {
        throw new ProviderError("invalid-response", op);
      }
      return String(value);
    };
    const params = {
      maxTxSize: integer(data.max_tx_size, op),
      maxValSize: integer(data.max_val_size, op),
      coinsPerUtxoByte: big(data.coins_per_utxo_size),
      maxTxExMem: big(data.max_tx_ex_mem),
      maxTxExSteps: big(data.max_tx_ex_steps),
      collateralPercent: integer(data.collateral_percent, op),
      maxCollateralInputs: integer(data.max_collateral_inputs, op),
      minFeeA: big(data.min_fee_a),
      minFeeB: big(data.min_fee_b),
      priceMem: price(data.price_mem),
      priceStep: price(data.price_step),
      referenceFeePerByte: price(data.min_fee_ref_script_cost_per_byte),
      costModels,
    };
    if (
      !params.maxTxSize ||
      !params.maxValSize ||
      !params.coinsPerUtxoByte ||
      !params.maxTxExMem ||
      !params.maxTxExSteps ||
      !params.maxCollateralInputs
    ) {
      throw new ProviderError("invalid-response", op);
    }
    return params;
  }

  async getUtxos(address: string): Promise<UTxO[]> {
    testAddress(address);
    await this.verifyIdentity();
    return this.#addressOutputs(address);
  }

  async #addressOutputs(address: string): Promise<UTxO[]> {
    const results: UTxO[] = [];
    const seen = new Set<string>();
    const op = "address UTxOs";
    for (let page = 1; page <= maximumPages; page++) {
      const data = await this.#clients.indexer.json(
        `addresses/${address}/utxos?count=${pageSize}&page=${page}`,
        op,
        true,
      );
      if (data === null) {
        if (page === 1) return [];
        throw new ProviderError("invalid-response", op);
      }
      const pageRows = rows(data, op);
      if (pageRows.length > pageSize)
        throw new ProviderError("invalid-response", op);
      for (const row of pageRows) {
        const item = output(row, op);
        const id = refId(item.input);
        if (item.output.address !== address || seen.has(id))
          throw new ProviderError("invalid-response", op);
        results.push(item);
        seen.add(id);
      }
      if (pageRows.length < pageSize) return results;
    }
    throw new ProviderError("page-limit", op);
  }

  async getUtxoByRef(ref: TxRef): Promise<UTxO | null> {
    const wanted = refId(ref);
    const historical = await this.getTransactionOutput(ref);
    if (!historical) return null;
    // Historical outputs remain available after spending. Only current address UTxOs confer liveness.
    const live = await this.#addressOutputs(historical.output.address);
    return live.find(({ input }) => refId(input) === wanted) ?? null;
  }

  async getTransactionOutput(ref: TxRef): Promise<UTxO | null> {
    refId(ref);
    await this.verifyIdentity();
    const op = "transaction outputs";
    const data = await this.#clients.indexer.json(
      `txs/${ref.txHash}/utxos`,
      op,
      true,
    );
    if (data === null) return null;
    const matches = rows(record(data, op).outputs, op)
      .map((item) => record(item, op))
      .filter((item) => integer(item.output_index, op) === ref.outputIndex);
    if (matches.length > 1) throw new ProviderError("invalid-response", op);
    const original = matches[0];
    if (!original) return null;
    if (original.tx_hash !== ref.txHash)
      throw new ProviderError("invalid-response", op);
    // A pruned Yaci output may contain only its reference.
    if (original.address == null && original.amount == null) return null;
    return output(original, op, ref.txHash);
  }

  async getTx(hash: string): Promise<LocalTransaction | null> {
    suppliedHash(hash, 32);
    await this.verifyIdentity();
    const op = "transaction";
    const data = await this.#clients.indexer.json(`txs/${hash}`, op, true);
    if (data === null) return null;
    const raw = record(data, op);
    if (raw.hash !== hash) throw new ProviderError("invalid-response", op);
    // Yaci's mapper omits the actual phase-2 flag and block hash. Report
    // inclusion only and check the block by height and slot.
    const slot = integer(raw.slot, op);
    const blockHeight = integer(raw.block_height, op);
    const block = record(
      await this.#clients.indexer.json(`blocks/${blockHeight}`, op),
      op,
    );
    if (
      integer(block.height, op) !== blockHeight ||
      integer(block.slot, op) !== slot
    ) {
      throw new ProviderError("invalid-response", op);
    }
    return {
      hash,
      block: responseHash(block.hash, 32, op),
      blockHeight,
      slot,
      fee: BigInt(exactQuantity(raw.fees, op)),
    };
  }

  async getScriptRef(ref: TxRef): Promise<string | null> {
    const item = await this.getUtxoByRef(ref);
    const hash = item?.output.scriptHash;
    if (!hash) return null;
    const op = "reference script";
    const details = await this.#clients.indexer.json(`scripts/${hash}`, op);
    const { type } = record(details, op);
    try {
      if (typeof type !== "string") throw new TypeError();
      const script =
        type === "timelock" || type === "native"
          ? toScriptRef(
              record(
                record(
                  await this.#clients.indexer.json(`scripts/${hash}/json`, op),
                  op,
                ).json,
                op,
              ) as NativeScript,
            )
          : Object.hasOwn(versions, type)
            ? toScriptRef({
                version: versions[type as keyof typeof versions],
                code: normalizePlutusScript(
                  responseCbor(
                    record(
                      await this.#clients.indexer.json(
                        `scripts/${hash}/cbor`,
                        op,
                      ),
                      op,
                    ).cbor,
                    op,
                  ),
                  "DoubleCBOR",
                ),
              })
            : undefined;
      if (!script || script.hash() !== hash) throw new TypeError();
      return script.toCbor();
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError("invalid-response", op);
    }
  }

  async evaluateTx(cbor: string): Promise<Evaluation> {
    const op = "evaluate transaction";
    await this.#checkTransaction(cbor);
    const response = await this.#clients.indexer.request(
      "utils/txs/evaluate",
      op,
      { body: cbor, contentType: "application/cbor" },
    );
    if (!response) throw new ProviderError("invalid-response", op);
    return parseEvaluation(decodeJson(response, op));
  }

  async submitTx(cbor: string): Promise<string> {
    const op = "submit transaction";
    await this.#checkTransaction(cbor);
    const expected = resolveTxHash(cbor);
    const response = await this.#clients.indexer.request("tx/submit", op, {
      body: cbor,
      contentType: "text/plain",
    });
    if (!response) throw new ProviderError("invalid-response", op);
    const text = new TextDecoder().decode(response).trim();
    const hash = text.startsWith('"') ? decodeJson(response, op) : text;
    if (hash !== expected) throw new ProviderError("invalid-response", op);
    return expected;
  }

  async #checkTransaction(cbor: string): Promise<void> {
    if (cbor.length > 131_072 || !validCborHex(cbor))
      throw new TypeError("Invalid transaction CBOR.");
    try {
      const reader = new CborReader(HexBlob(cbor));
      reader.readEncodedValue();
      if (reader.getBytesRemaining()) throw new TypeError();
      const tx = deserializeTx(cbor);
      if (tx.body().networkId() !== undefined && tx.body().networkId() !== 0)
        throw new TypeError();
      for (const entry of tx.body().outputs())
        testAddress(entry.toCore().address);
      const collateralReturn = tx.body().collateralReturn();
      if (collateralReturn) testAddress(collateralReturn.toCore().address);
    } catch {
      throw new TypeError("Expected a Cardano test-network transaction.");
    }
    if (cbor.length / 2 > (await this.getProtocolParameters()).maxTxSize)
      throw new RangeError(
        "Transaction exceeds the current ledger size limit.",
      );
  }
}
