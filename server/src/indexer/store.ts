import { type AbiRoot, decodeAbi, termsHash } from "@cushionlend/shared";
import { type ClientSession, type Db, Long } from "mongodb";
import { SCHEMA_VERSION } from "../models/schema.js";
import { type IndexEvent, plain } from "./derive.js";
import type { Lane } from "./lanes.js";

export type StoreContext = {
  network: "preprod" | "devnet";
  deploymentId: string;
  lanes: readonly Lane[];
};

const scope = (ctx: StoreContext) => ({
  network: ctx.network,
  deploymentId: ctx.deploymentId,
});

/** Stable cursor key: slot, transaction index, output index (fixed width). */
export function position(
  e: Pick<IndexEvent, "slot" | "txIndex" | "outputRef">,
) {
  const output = Number(e.outputRef?.split("#")[1] ?? 0);
  return `${e.slot.padStart(12, "0")}:${String(e.txIndex).padStart(5, "0")}:${String(output).padStart(5, "0")}`;
}

function datum(cbor: string): AbiRoot<"datum"> {
  return decodeAbi("datum", cbor, "ledger");
}

/**
 * Apply one event to the transitions log and the current-state snapshots.
 * Every write is an upsert or a guarded update, so applying an event twice,
 * or an older event after a newer one, never changes the result.
 */
export async function applyEvent(
  db: Db,
  session: ClientSession,
  ctx: StoreContext,
  e: IndexEvent,
  now: Date,
) {
  const s = scope(ctx);
  const meta = { ...s, schemaVersion: SCHEMA_VERSION };
  await db
    .collection("transitions")
    .updateOne(
      { ...s, eventId: e.eventId },
      { $setOnInsert: { ...meta, ...e, createdAt: now, updatedAt: now } },
      { upsert: true, session },
    );
  const ref = e.outputRef ?? e.inputRef;
  switch (e.action) {
    case "offer-posted": {
      const d = datum(e.datumCbor as string);
      if (d.kind !== "LendingOffer")
        throw new TypeError("Expected a lending offer.");
      const v = d.value;
      await db.collection("offers").updateOne(
        { ...s, ref },
        {
          $setOnInsert: {
            ...meta,
            ref,
            position: position(e),
            lane: e.lane,
            lenderCredential: v.lender.payment_key_hash,
            termsHash: termsHash(v),
            terms: plain(v),
            datumCbor: e.datumCbor,
            asset: v.principal_asset.policy_id + v.principal_asset.asset_name,
            status: "open",
            expiryMs: v.expiry_ms.toString(),
            createdSlot: e.slot,
            createdTx: e.txHash,
            spentTx: null,
            spentSlot: null,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true, session },
      );
      return;
    }
    case "protection-posted": {
      const d = datum(e.datumCbor as string);
      if (d.kind !== "ProtectionOffer")
        throw new TypeError("Expected a protection offer.");
      const v = d.value;
      await db.collection("protectionOffers").updateOne(
        { ...s, ref },
        {
          $setOnInsert: {
            ...meta,
            ref,
            position: position(e),
            lane: e.lane,
            offerRef: `${v.lender_offer_ref.transaction_id}#${v.lender_offer_ref.output_index}`,
            termsHash: v.terms_hash,
            protector: v.protector.payment_key_hash,
            reserve: v.reserve.toString(),
            premium: v.premium.toString(),
            expiryMs: v.expiry_ms.toString(),
            datumCbor: e.datumCbor,
            status: "open",
            createdSlot: e.slot,
            createdTx: e.txHash,
            spentTx: null,
            spentSlot: null,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true, session },
      );
      return;
    }
    case "offer-spent":
    case "protection-spent":
      await db
        .collection(e.action === "offer-spent" ? "offers" : "protectionOffers")
        .updateOne(
          { ...s, ref, status: "open" },
          {
            $set: {
              status: "spent",
              spentTx: e.txHash,
              spentSlot: e.slot,
              updatedAt: now,
            },
          },
          { session },
        );
      return;
    case "agreement-created":
    case "agreement-updated": {
      const d = datum(e.datumCbor as string);
      if (d.kind !== "Agreement") throw new TypeError("Expected an agreement.");
      const v = d.value;
      const lane = ctx.lanes.find((l) => l.name === e.lane);
      if (!lane) throw new TypeError("Unknown lane.");
      const state = {
        currentRef: ref,
        version: v.state_version.toString(),
        versionNum: Long.fromBigInt(v.state_version),
        datumSnapshot: plain(v),
        datumCbor: e.datumCbor,
        status: "active",
        borrower: v.borrower.payment_key_hash,
        lender: v.lender.payment_key_hash,
        protectors: v.protectors.map(
          (p) =>
            (p as { owner: { payment_key_hash: string } }).owner
              .payment_key_hash,
        ),
        maturityMs: v.maturity_ms.toString(),
        confirmedSlot: e.slot,
        lastTx: e.txHash,
        updatedAt: now,
      };
      const identity = {
        position: position(e),
        ...meta,
        loanId: v.id,
        lane: e.lane,
        authAsset: lane.identity.scriptHash + v.id,
        createdAt: now,
      };
      if (e.action === "agreement-created")
        await db
          .collection("agreements")
          .updateOne(
            { ...s, loanId: v.id },
            { $setOnInsert: { ...identity, ...state } },
            { upsert: true, session },
          );
      else {
        // Only move forward: an older or duplicate state never overwrites a newer one.
        const moved = await db.collection("agreements").updateOne(
          {
            ...s,
            loanId: v.id,
            status: "active",
            versionNum: { $lt: state.versionNum },
          },
          { $set: state },
          { session },
        );
        if (!moved.matchedCount)
          await db
            .collection("agreements")
            .updateOne(
              { ...s, loanId: v.id },
              { $setOnInsert: { ...identity, ...state } },
              { upsert: true, session },
            )
            .catch((error: { code?: number }) => {
              if (error.code !== 11000) throw error; // exists at the same or a newer version
            });
      }
      return;
    }
    case "agreement-closed":
      await db.collection("agreements").updateOne(
        { ...s, loanId: e.loanId, currentRef: ref, status: "active" },
        {
          $set: {
            status: "closed",
            lastTx: e.txHash,
            confirmedSlot: e.slot,
            updatedAt: now,
          },
        },
        { session },
      );
      return;
  }
}

export const SNAPSHOTS = ["offers", "protectionOffers", "agreements"] as const;
