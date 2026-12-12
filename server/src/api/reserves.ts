import { Router } from "express";
import { z } from "zod";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { ReservesService } from "../services/reserves.js";
import {
  Amount,
  Cursor,
  Freshness,
  Hash28,
  Hash32,
  Lane,
  OutputRef,
  Unit,
} from "./schemas.js";

const Kind = z.enum(["offer", "protection", "agreement"]);
const AssetClass = z.enum(["ada", "principal", "auth", "other"]);
const Policy = z.string().regex(/^[a-f0-9]{56}$/, "policy ID");

export const ReservesQuery = z.strictObject({
  kind: Kind.optional(),
  cursor: Cursor.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const AssetTotal = z.object({
  /** An asset unit, or a policy ID for agreement auth tokens. */
  unit: z.union([Unit, Policy]),
  class: AssetClass,
  quantity: Amount,
  outputs: z.number().int(),
});

export const ReservesView = z.object({
  asOf: Freshness.extend({
    slot: Amount.nullable(),
    blockHash: Hash32.nullable(),
  }),
  scripts: z.array(
    z.object({
      lane: Lane,
      vaultAddress: z.string(),
      paymentScriptHash: Hash28.nullable(),
      stakeCredential: Hash28.nullable(),
      loanAuthPolicy: Hash28,
      principalUnit: Unit.nullable(),
    }),
  ),
  truncated: z.boolean(),
  totals: z.object({
    outputs: z.number().int(),
    unvalued: z.number().int(),
    byAsset: z.array(AssetTotal),
    byKind: z.array(
      z.object({
        kind: Kind,
        outputs: z.number().int(),
        assets: z.array(AssetTotal),
      }),
    ),
    collateralLovelace: Amount,
    reserves: z.array(z.object({ unit: Unit, quantity: Amount })),
    offeredPrincipal: z.array(z.object({ unit: Unit, quantity: Amount })),
  }),
  items: z.array(
    z.object({
      ref: OutputRef,
      kind: Kind,
      lane: Lane,
      address: z.string().nullable(),
      loanId: Hash32.nullable(),
      offerRef: OutputRef.nullable(),
      slot: Amount.nullable(),
      blockHeight: z.number().int().nullable(),
      value: z.record(z.string(), Amount).nullable(),
      collateralLovelace: Amount.nullable(),
      reserve: Amount.nullable(),
      reserveUnit: Unit.nullable(),
      principal: Amount.nullable(),
      principalUnit: Unit.nullable(),
    }),
  ),
  nextCursor: Cursor.nullable(),
});

/**
 * Proof of reserves: the protocol's script outputs as the index holds them,
 * with exact totals and the block they are as of. Read-only; without the
 * index it answers STALE_INDEX instead of any figure.
 */
export function reservesRouter(
  network: "preprod" | "devnet",
  reserves: ReservesService | null,
) {
  const router = Router();
  router.get("/api/v1/reserves", async (request, response) => {
    const query = parse(ReservesQuery, request.query);
    if (!reserves)
      throw new ApiError(
        503,
        "STALE_INDEX",
        "Reserves need the chain index, which is not available.",
        true,
      );
    const data = await reserves.reserves(query);
    sendOk(response, network, data, {
      stale: data.asOf.stale,
      ...(data.asOf.slot ? { chainSlot: data.asOf.slot } : {}),
    });
  });
  return router;
}
