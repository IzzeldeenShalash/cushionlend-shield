import {
  type IEvaluator,
  SLOT_CONFIG_NETWORK,
  slotToBeginUnixTime,
  type UTxO,
} from "@meshsdk/common";
import { deserializeTx, resolveTxHash } from "@meshsdk/core-cst";
import { referenceKey } from "../query/index.js";
import { ProviderError } from "./http.js";
import {
  exactQuantity,
  integer,
  record,
  responseCbor,
  responseHash,
  rows,
  testAddress,
} from "./schema.js";
import type {
  ChainTip,
  LocalProtocolParameters,
  LocalTransaction,
  TxRef,
} from "./yaci.js";

export const PREPROD_CHAIN = Object.freeze({
  network: "preprod" as const,
  fingerprint:
    "162d29c4e1cf6b8a84f2d692e67a3ac6bc7851bc3e6e4afe64d15778bed8bd86",
  slotLengthMs: 1_000,
});
export const PREPROD_NATIVE_PRINCIPAL =
  "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c90014df10745553444d";

/**
 * Public Koios by default. PREPROD_GATEWAY_URL may name a loopback gateway in
 * front of a self-hosted Preprod node that serves the same Koios v1 subset;
 * every identity, tip and body check below still applies to its responses.
 */
function preprodBaseUrl(): string {
  const gateway = process.env.PREPROD_GATEWAY_URL?.trim();
  if (!gateway) return "https://preprod.koios.rest/api/v1/";
  if (!/^http:\/\/127\.0\.0\.1:\d{2,5}\/api\/v1\/$/.test(gateway))
    throw new TypeError(
      "PREPROD_GATEWAY_URL must be a loopback http://127.0.0.1:<port>/api/v1/ URL.",
    );
  return gateway;
}
const baseUrl = preprodBaseUrl();

function koiosToken(): string | undefined {
  const token = process.env.KOIOS_API_TOKEN?.trim();
  if (!token) return undefined;
  if (!/^[A-Za-z0-9._-]{16,2048}$/.test(token))
    throw new TypeError("KOIOS_API_TOKEN is not a bearer token.");
  return token;
}

/** Fixed public read endpoint for independent Preprod deployment verification. */
export class PreprodReader {
  readonly chain = PREPROD_CHAIN;

  protected async request(
    path: string,
    body?: object,
    operation = `Preprod ${path}`,
  ): Promise<unknown> {
    let response: Response | undefined;
    // The public endpoint refuses excess or overloaded requests with 429 or
    // 503 before processing them, so a bounded wait and retry cannot repeat
    // an effect. Every other status keeps its distinct failure.
    for (let attempt = 0; ; attempt++) {
      try {
        response = await fetch(new URL(path, baseUrl), {
          method: body === undefined ? "GET" : "POST",
          headers: {
            ...(body === undefined
              ? {}
              : { "Content-Type": "application/json" }),
            // Optional Koios account token for a larger quota; never logged.
            ...(koiosToken()
              ? { Authorization: `Bearer ${koiosToken()}` }
              : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          redirect: "error",
          // A self-hosted relay answers a first by-address read with a full
          // ledger UTxO scan; allow for it rather than failing the run.
          signal: AbortSignal.timeout(60_000),
        });
      } catch {
        throw new ProviderError("unavailable", operation);
      }
      if ((response.status !== 429 && response.status !== 503) || attempt >= 6)
        break;
      const advised = Number(response.headers.get("retry-after"));
      await response.body?.cancel();
      await new Promise((done) =>
        setTimeout(
          done,
          Number.isFinite(advised) && advised > 0
            ? Math.min(advised, 60) * 1_000
            : Math.min(2_000 * 2 ** attempt, 30_000),
        ),
      );
    }
    const rpcError = path === "ogmios" && response.status === 400;
    if (!response.ok && !rpcError) {
      await response.body?.cancel();
      throw new ProviderError("http", operation, response.status);
    }
    try {
      return await response.json();
    } catch {
      throw new ProviderError("invalid-response", operation);
    }
  }

  async #read(path: string, body?: object) {
    return rows(await this.request(path, body), `Preprod ${path}`);
  }

  async getTip(): Promise<ChainTip> {
    const op = "Preprod tip";
    const tip = record((await this.#read("tip"))[0], op);
    const slot = integer(tip.abs_slot, op);
    const time = integer(tip.block_time, op);
    if (slotToBeginUnixTime(slot, SLOT_CONFIG_NETWORK.preprod) !== time * 1_000)
      throw new ProviderError("identity-mismatch", op);
    return {
      hash: responseHash(tip.hash, 32, op),
      height: integer(tip.block_no, op),
      slot,
      time,
    };
  }

  #genesisVerified = false;

  async verifyIdentity() {
    // Genesis is immutable: check it once per reader, then keep checking the
    // live tip against the Preprod slot clock on every call.
    if (!this.#genesisVerified) {
      const op = "Preprod genesis";
      const genesis = record((await this.#read("genesis"))[0], op);
      if (
        integer(genesis.networkmagic, op) !== 1 ||
        integer(genesis.systemstart, op) !== 1_654_041_600 ||
        Number(genesis.slotlength) !== 1 ||
        genesis.networkid !== "Testnet"
      )
        throw new ProviderError("identity-mismatch", op);
      this.#genesisVerified = true;
    }
    await this.getTip();
  }

  #output(data: unknown, op: string): UTxO {
    const item = record(data, op);
    const input = {
      txHash: responseHash(item.tx_hash, 32, op),
      outputIndex: integer(item.tx_index, op),
    };
    const amount = [
      { unit: "lovelace", quantity: exactQuantity(item.value, op) },
    ];
    const usedUnits = new Set<string>();
    for (const data of rows(item.asset_list ?? [], op)) {
      const asset = record(data, op);
      const name = asset.asset_name;
      if (typeof name !== "string" || !/^(?:[a-f0-9]{2}){0,32}$/.test(name))
        throw new ProviderError("invalid-response", op);
      const unit = responseHash(asset.policy_id, 28, op) + name;
      if (usedUnits.has(unit)) throw new ProviderError("invalid-response", op);
      usedUnits.add(unit);
      amount.push({ unit, quantity: exactQuantity(asset.quantity, op) });
    }
    return {
      input,
      output: {
        address: testAddress(String(item.address)),
        amount,
        plutusData:
          item.inline_datum == null
            ? undefined
            : responseCbor(record(item.inline_datum, op).bytes, op),
        dataHash:
          item.datum_hash == null
            ? undefined
            : responseHash(item.datum_hash, 32, op),
        scriptHash:
          item.reference_script == null
            ? undefined
            : responseHash(record(item.reference_script, op).hash, 28, op),
      },
    };
  }

  async getUtxoByRef(ref: TxRef): Promise<UTxO | null> {
    return this.#byRef(ref, true);
  }

  getTransactionOutput(ref: TxRef): Promise<UTxO | null> {
    return this.#byRef(ref, false);
  }

  async #byRef(ref: TxRef, live: boolean): Promise<UTxO | null> {
    const key = referenceKey(ref);
    const op = "Preprod UTxO";
    const entries = await this.#read("utxo_info", {
      _utxo_refs: [key],
      _extended: true,
    });
    if (!entries.length) return null;
    if (entries.length !== 1) throw new ProviderError("invalid-response", op);
    const item = record(entries[0], op);
    const output = this.#output(item, op);
    if (
      referenceKey(output.input) !== key ||
      typeof item.is_spent !== "boolean"
    )
      throw new ProviderError("invalid-response", op);
    return live && item.is_spent ? null : output;
  }

  async getTx(hash: string): Promise<LocalTransaction | null> {
    const op = "Preprod transaction";
    responseHash(hash, 32, op);
    const data = await this.#read("tx_info", { _tx_hashes: [hash] });
    if (!data.length) return null;
    const tx = record(data[0], op);
    if (data.length !== 1 || tx.tx_hash !== hash || tx.valid_contract === false)
      throw new ProviderError("invalid-response", op);
    // Koios serves tx_info and tx_cbor from separately synchronized backends.
    // Until both agree on the including block the transaction is not yet
    // observed; a body that is present but wrong still fails closed below.
    const observed = await this.#confirmedBody(hash);
    if (!observed || observed.block !== tx.block_hash) return null;
    return {
      hash,
      block: responseHash(tx.block_hash, 32, op),
      blockHeight: integer(tx.block_height, op),
      slot: integer(tx.absolute_slot, op),
      fee: BigInt(exactQuantity(tx.fee, op)),
    };
  }

  async #confirmedBody(hash: string) {
    const op = "Preprod confirmed transaction body";
    const encoded = await this.#read("tx_cbor", { _tx_hashes: [hash] });
    if (!encoded.length) return null;
    const row = record(encoded[0], op);
    if (row.cbor === null || row.block_hash === null) return null;
    const cbor = responseCbor(row.cbor, op);
    const tx = deserializeTx(cbor);
    if (
      encoded.length !== 1 ||
      row.tx_hash !== hash ||
      resolveTxHash(cbor) !== hash ||
      !tx.isValid()
    )
      throw new ProviderError("invalid-response", op);
    return { tx, block: responseHash(row.block_hash, 32, op) };
  }

  async getUtxos(address: string): Promise<UTxO[]> {
    testAddress(address);
    const op = "Preprod address UTxOs";
    const entries = await this.#read("address_utxos?limit=1000", {
      _addresses: [address],
      _extended: true,
    });
    if (entries.length >= 1000) throw new ProviderError("page-limit", op);
    const seen = new Set<string>();
    return entries.map((data) => {
      const item = this.#output(data, op);
      const key = referenceKey(item.input);
      if (item.output.address !== address || seen.has(key))
        throw new ProviderError("invalid-response", op);
      seen.add(key);
      return item;
    });
  }

  async getScriptRef(ref: TxRef): Promise<string | null> {
    const live = await this.getUtxoByRef(ref);
    if (!live) return null;
    const op = "Preprod reference script";
    const confirmed = await this.#confirmedBody(ref.txHash);
    if (!confirmed) throw new ProviderError("invalid-response", op);
    const { tx } = confirmed;
    const output = tx.body().outputs()[ref.outputIndex];
    if (!output || output.address().toBech32() !== live.output.address)
      throw new ProviderError("invalid-response", op);
    const script = output.scriptRef();
    if (live.output.scriptHash && script?.hash() !== live.output.scriptHash)
      throw new ProviderError("invalid-response", op);
    return script?.toCbor() ?? null;
  }
}

/** Approved plan execution via the fixed Preprod Ogmios bridge. */
export class PreprodLedgerProvider extends PreprodReader implements IEvaluator {
  async getProtocolParameters(): Promise<LocalProtocolParameters> {
    const op = "Preprod protocol parameters";
    const [first] = rows(
      await this.request("epoch_params?limit=1&order=epoch_no.desc"),
      op,
    );
    const parameters = record(first, op);
    const costs = record(parameters.cost_models, op);
    const price = (data: unknown) => {
      if (typeof data !== "number" && typeof data !== "string")
        throw new ProviderError("invalid-response", op);
      const value = String(data);
      if (!/^\d+(?:\.\d+)?(?:e[+-]?\d{1,2})?$/i.test(value))
        throw new ProviderError("invalid-response", op);
      return value;
    };
    const big = (data: unknown) => BigInt(exactQuantity(data, op));
    return {
      maxTxSize: integer(parameters.max_tx_size, op),
      maxValSize: integer(parameters.max_val_size, op),
      coinsPerUtxoByte: big(parameters.coins_per_utxo_size),
      maxTxExMem: big(parameters.max_tx_ex_mem),
      maxTxExSteps: big(parameters.max_tx_ex_steps),
      collateralPercent: integer(parameters.collateral_percent, op),
      maxCollateralInputs: integer(parameters.max_collateral_inputs, op),
      minFeeA: big(parameters.min_fee_a),
      minFeeB: big(parameters.min_fee_b),
      priceMem: price(parameters.price_mem),
      priceStep: price(parameters.price_step),
      referenceFeePerByte: price(parameters.min_fee_ref_script_cost_per_byte),
      costModels: ["PlutusV1", "PlutusV2", "PlutusV3"].map((language) =>
        rows(costs[language], op).map((cost) => {
          if (typeof cost !== "number" || !Number.isSafeInteger(cost))
            throw new ProviderError("invalid-response", op);
          return cost;
        }),
      ),
    };
  }

  async #rpc(
    method: "evaluateTransaction" | "submitTransaction",
    cbor: string,
  ) {
    const op =
      method === "evaluateTransaction"
        ? "evaluate transaction"
        : "submit transaction";
    if (cbor.length > 131_072)
      throw new TypeError("Transaction CBOR exceeds its input limit.");
    const tx = deserializeTx(responseCbor(cbor, op));
    const body = tx.body();
    if (body.networkId() !== undefined && body.networkId() !== 0)
      throw new TypeError("Expected a test-network transaction.");
    for (const output of [...body.outputs(), body.collateralReturn()])
      if (output) testAddress(output.address().toBech32());
    await this.verifyIdentity();
    const envelope = record(
      await this.request(
        "ogmios",
        {
          jsonrpc: "2.0",
          id: 1,
          method,
          params: { transaction: { cbor } },
        },
        op,
      ),
      op,
    );
    if (envelope.id !== 1 || envelope.method !== method)
      throw new ProviderError("invalid-response", op);
    if (envelope.error) {
      const error = record(envelope.error, op);
      const code = typeof error.code === "number" ? error.code : undefined;
      throw new ProviderError(
        method === "evaluateTransaction" && code === 3010
          ? "script-rejection"
          : "invalid-response",
        op,
        undefined,
        code,
      );
    }
    return envelope.result;
  }

  async evaluateTx(cbor: string): ReturnType<IEvaluator["evaluateTx"]> {
    const op = "Preprod evaluate transaction";
    const tags = {
      spend: "SPEND",
      mint: "MINT",
      withdraw: "REWARD",
      withdrawal: "REWARD",
      reward: "REWARD",
      publish: "CERT",
      vote: "VOTE",
      propose: "PROPOSE",
    } as const;
    return rows(await this.#rpc("evaluateTransaction", cbor), op).map(
      (data) => {
        const item = record(data, op);
        const purpose = record(item.validator, op);
        const budget = record(item.budget, op);
        const tag = tags[purpose.purpose as keyof typeof tags];
        if (!tag || !Object.hasOwn(tags, String(purpose.purpose)))
          throw new ProviderError("invalid-response", op);
        return {
          tag,
          index: integer(purpose.index, op),
          budget: {
            mem: integer(budget.memory, op),
            steps: integer(budget.cpu, op),
          },
        };
      },
    );
  }

  /** Signed bodies this provider submitted, kept until their hash is indexed. */
  readonly #submitted = new Map<string, string>();

  async submitTx(cbor: string) {
    const op = "Preprod submit transaction";
    const result = record(await this.#rpc("submitTransaction", cbor), op);
    const hash = responseHash(record(result.transaction, op).id, 32, op);
    if (hash !== resolveTxHash(cbor))
      throw new ProviderError("invalid-response", op);
    if (this.#submitted.size >= 64) this.#submitted.clear();
    this.#submitted.set(hash, cbor);
    return hash;
  }

  /**
   * Resend the identical signed body of an unindexed submission. Public
   * Ogmios backends can accept a transaction into a mempool that never
   * relays it; the same bytes cannot conflict with themselves. Returns the
   * ledger's rejection code when a backend refuses the resend, which also
   * covers a transaction the network has already included.
   */
  async rebroadcast(hash: string): Promise<number | undefined> {
    const cbor = this.#submitted.get(hash);
    if (!cbor) return undefined;
    try {
      await this.#rpc("submitTransaction", cbor);
      return undefined;
    } catch (error) {
      if (error instanceof ProviderError && error.ledgerCode !== undefined)
        return error.ledgerCode;
      throw error;
    }
  }

  forget(hash: string) {
    this.#submitted.delete(hash);
  }
}
