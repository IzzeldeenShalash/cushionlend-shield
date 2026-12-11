import { bech32 } from "@scure/base";
import { Router } from "express";
import type { ServerConfig } from "../config.js";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { ChainProvider } from "../provider/preprod.js";
import { EmptyQuery } from "./schemas.js";

/** Accept only a canonical test-network payment address (decoded, not regex-matched). */
export function testPaymentAddress(value: string): string {
  if (value.length > 200 || !value.startsWith("addr_test1"))
    throw new ApiError(
      400,
      "INVALID_INPUT",
      "Expected a Cardano test payment address.",
    );
  try {
    const { prefix, words } = bech32.decode(
      value as `${string}1${string}`,
      200,
    );
    const bytes = bech32.fromWords(words);
    const header = bytes[0] ?? 0xff;
    if (prefix !== "addr_test" || header >> 4 > 7 || (header & 0x0f) !== 0)
      throw new Error("not a test payment address");
    if (bech32.encode(prefix, words, 200) !== value)
      throw new Error("not canonical");
  } catch {
    throw new ApiError(
      400,
      "INVALID_INPUT",
      "Expected a Cardano test payment address.",
    );
  }
  return value;
}

const TX_HASH = /^[a-f0-9]{64}$/;

/** Bounded, provider-backed reads used by wallet checks and the X-Ray flow. */
export function chainRouter(
  config: ServerConfig,
  provider: ChainProvider | null,
) {
  const router = Router();
  const need = () => {
    if (!provider)
      throw new ApiError(
        503,
        "PROVIDER_UNAVAILABLE",
        "No chain provider is configured for this network.",
        true,
      );
    return provider;
  };

  router.get("/api/v1/utxos/:address", async (request, response, next) => {
    try {
      parse(EmptyQuery, request.query);
      const address = testPaymentAddress(String(request.params.address));
      const utxos = await need().addressUtxos(address);
      utxos.sort((a, b) =>
        a.txHash === b.txHash
          ? a.outputIndex - b.outputIndex
          : a.txHash < b.txHash
            ? -1
            : 1,
      );
      sendOk(response, config.network, {
        address,
        utxos: utxos.slice(0, 100),
        truncated: utxos.length > 100,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/v1/tx/:hash", async (request, response, next) => {
    try {
      parse(EmptyQuery, request.query);
      const hash = String(request.params.hash);
      if (!TX_HASH.test(hash))
        throw new ApiError(
          400,
          "INVALID_INPUT",
          "Expected a 32-byte transaction hash.",
        );
      const chain = need();
      const [tx, tip] = await Promise.all([
        chain.transaction(hash),
        chain.tip(),
      ]);
      sendOk(response, config.network, {
        txHash: hash,
        status: tx ? "confirmed" : "unknown",
        ...(tx
          ? {
              blockHash: tx.blockHash,
              blockHeight: tx.blockHeight,
              slot: String(tx.slot),
              confirmations: Math.max(0, tip.height - tx.blockHeight + 1),
              ...(tx.cbor ? { cbor: tx.cbor } : {}),
            }
          : {}),
        tipHeight: tip.height,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/v1/protocol-parameters", async (request, response, next) => {
    try {
      parse(EmptyQuery, request.query);
      const chain = need();
      const [fees, tip] = await Promise.all([
        chain.feeParameters(),
        chain.tip(),
      ]);
      sendOk(response, config.network, {
        ...fees,
        tip: { height: tip.height, slot: String(tip.slot), hash: tip.hash },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
