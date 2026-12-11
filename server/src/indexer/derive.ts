import {
  type AbiRoot,
  decodeAbi,
  inspectVaultCandidate,
} from "@cushionlend/shared";
import { decodeTransaction } from "@cushionlend/shared/xray";
import type { Lane, LaneName } from "./lanes.js";
import { type SourceBlock, SourceError, type SourceTx } from "./source.js";

export type DatumKind = "LendingOffer" | "ProtectionOffer" | "Agreement";
export type Action =
  | "offer-posted"
  | "offer-spent"
  | "protection-posted"
  | "protection-spent"
  | "agreement-created"
  | "agreement-updated"
  | "agreement-closed";

/** An indexed vault output that a later transaction may spend. */
export type OpenRef = {
  kind: DatumKind;
  lane: LaneName;
  datumCbor: string;
  loanId?: string;
};

/** A normalized, idempotent chain event: the transitions log entry. */
export type IndexEvent = {
  eventId: string;
  lane: LaneName;
  kind: DatumKind;
  action: Action;
  txHash: string;
  txIndex: number;
  seq: number;
  blockHash: string;
  blockHeight: number;
  slot: string;
  inputRef: string | null;
  outputRef: string | null;
  loanId: string | null;
  priorVersion: string | null;
  newVersion: string | null;
  flows: Record<string, string>;
  datumCbor: string | null;
  value: Record<string, string> | null;
};

/** JSON-safe copy: bigint becomes a canonical decimal string. */
export function plain(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, plain(v)]),
    );
  return value;
}

type Created = {
  ref: string;
  lane: Lane;
  datum: AbiRoot<"datum">;
  cbor: string;
  value: Record<string, string>;
};

/**
 * Settlement tags paid by one transaction, per agreement: which action the
 * validator tagged (repay, default, refinance, partial, assignment) and the
 * tagged amounts per payout role. Outputs whose inline datum is not a
 * settlement tag are ignored.
 */
function settlementTags(
  outputs: readonly {
    out: {
      lovelace: string;
      assets: readonly { quantity: string }[];
      datum?: { kind: string; cbor?: string } | null;
    };
  }[],
) {
  const byEntity = new Map<
    string,
    { actions: Set<string>; flows: Record<string, bigint> }
  >();
  for (const { out } of outputs) {
    if (out.datum?.kind !== "inline" || !out.datum.cbor) continue;
    let tag: AbiRoot<"tag">;
    try {
      tag = decodeAbi("tag", out.datum.cbor, "ledger");
    } catch {
      continue;
    }
    if (tag.kind !== "SettlementTag") continue;
    const entry = byEntity.get(tag.entity_id) ?? {
      actions: new Set<string>(),
      flows: {},
    };
    entry.actions.add(tag.action.kind);
    const role = tag.role.kind;
    const tokens = out.assets.reduce((n, a) => n + BigInt(a.quantity), 0n);
    entry.flows[`tokens:${role}`] =
      (entry.flows[`tokens:${role}`] ?? 0n) + tokens;
    entry.flows[`lovelace:${role}`] =
      (entry.flows[`lovelace:${role}`] ?? 0n) + BigInt(out.lovelace);
    byEntity.set(tag.entity_id, entry);
  }
  return byEntity;
}

/** The one tagged action for an agreement in this transaction, or "unknown". */
function taggedAction(
  tags: ReturnType<typeof settlementTags>,
  loanId: string | undefined,
  allowed: readonly string[],
) {
  const actions = [...(tags.get(loanId ?? "")?.actions ?? [])].filter((a) =>
    allowed.includes(a),
  );
  return actions.length === 1 ? (actions[0] as string) : "unknown";
}

const flowText = (flows: Record<string, bigint> | undefined) =>
  Object.fromEntries(
    Object.entries(flows ?? {}).map(([k, v]) => [k, v.toString()]),
  );

function units(
  lovelace: string,
  assets: readonly { unit: string; quantity: string }[],
) {
  const value: Record<string, bigint> = { lovelace: BigInt(lovelace) };
  for (const a of assets) value[a.unit] = BigInt(a.quantity);
  return value;
}

/**
 * Derive one block's events. Pure: the same block and open set always give
 * the same events in the same order, which makes replay idempotent. `open` is
 * updated in place so later transactions in the block see earlier outputs.
 */
export function deriveBlock(
  lanes: readonly Lane[],
  block: SourceBlock,
  txs: readonly SourceTx[],
  open: Map<string, OpenRef>,
): { events: IndexEvent[]; rejectedOutputs: number } {
  if (txs.length !== block.txCount)
    throw new SourceError("invalid", "Block transaction count mismatch.");
  const byAddress = new Map(lanes.map((lane) => [lane.custodyAddress, lane]));
  const events: IndexEvent[] = [];
  let rejectedOutputs = 0;
  let seq = 0;
  txs.forEach((tx, txIndex) => {
    if (tx.blockHash !== block.hash)
      throw new SourceError("invalid", "Transaction from another block.");
    const x = decodeTransaction(tx.cbor);
    if (x.bodyHash !== tx.txHash)
      throw new SourceError(
        "invalid",
        "Transaction body does not match its hash.",
      );
    // A phase-2 failure spends only collateral and creates only the return.
    const spent = x.isValid ? x.inputs : x.collateral;
    const outputs = x.isValid
      ? x.outputs.map((out, index) => ({ out, index }))
      : x.collateralReturn
        ? [{ out: x.collateralReturn, index: x.outputs.length }]
        : [];
    const base = {
      txHash: tx.txHash,
      txIndex,
      blockHash: block.hash,
      blockHeight: block.height,
      slot: String(block.slot),
    };

    const tags = settlementTags(outputs);
    const created: Created[] = [];
    for (const { out, index } of outputs) {
      const lane = byAddress.get(out.address);
      if (!lane) continue;
      const inlineDatum = out.datum?.kind === "inline" ? out.datum.cbor : "";
      const candidate = inspectVaultCandidate(lane.identity, {
        address: lane.logicalAddress,
        inlineDatum,
        value: units(out.lovelace, out.assets),
        hasReferenceScript: Boolean(out.referenceScriptHash),
      });
      if (candidate.status !== "candidate") {
        rejectedOutputs++;
        continue;
      }
      created.push({
        ref: `${tx.txHash}#${index}`,
        lane,
        datum: candidate.datum,
        cbor: inlineDatum,
        value: Object.fromEntries([
          ["lovelace", out.lovelace],
          ...out.assets.map((a) => [a.unit, a.quantity]),
        ]),
      });
    }

    const spends = spent
      .map((ref) => `${ref.txHash}#${ref.outputIndex}`)
      .filter((ref) => open.has(ref))
      .map((ref) => ({ ref, entry: open.get(ref) as OpenRef }));
    const continuing = new Map(
      created
        .filter((c) => c.datum.kind === "Agreement")
        .map((c) => [(c.datum.value as { id: string }).id, c]),
    );
    const continued = new Set<string>();

    for (const { ref, entry } of spends) {
      open.delete(ref);
      if (entry.kind === "Agreement") {
        const next = entry.loanId ? continuing.get(entry.loanId) : undefined;
        const prior = decodeAbi("datum", entry.datumCbor, "ledger");
        if (
          next &&
          prior.kind === "Agreement" &&
          next.datum.kind === "Agreement"
        ) {
          continued.add(next.ref);
          const before = prior.value;
          const after = next.datum.value;
          events.push({
            ...base,
            eventId: `${tx.txHash}:agreement-updated:${ref}`,
            seq: seq++,
            lane: entry.lane,
            kind: "Agreement",
            action: "agreement-updated",
            inputRef: ref,
            outputRef: next.ref,
            loanId: after.id,
            priorVersion: before.state_version.toString(),
            newVersion: after.state_version.toString(),
            flows: {
              updateAction: taggedAction(tags, after.id, [
                "PartialTag",
                "AssignLenderTag",
                "AssignProtectorTag",
              ]),
              ...flowText(tags.get(after.id)?.flows),
              debtDelta: (
                after.remaining_debt - before.remaining_debt
              ).toString(),
              collateralDelta: (
                after.remaining_collateral_ada - before.remaining_collateral_ada
              ).toString(),
            },
            datumCbor: next.cbor,
            value: next.value,
          });
          open.set(next.ref, {
            kind: "Agreement",
            lane: entry.lane,
            datumCbor: next.cbor,
            loanId: after.id,
          });
        } else {
          events.push({
            ...base,
            eventId: `${tx.txHash}:agreement-closed:${ref}`,
            seq: seq++,
            lane: entry.lane,
            kind: "Agreement",
            action: "agreement-closed",
            inputRef: ref,
            outputRef: null,
            loanId: entry.loanId ?? null,
            priorVersion:
              prior.kind === "Agreement"
                ? prior.value.state_version.toString()
                : null,
            newVersion: null,
            // How it closed, from the validator's own settlement tags.
            flows: {
              closeAction: taggedAction(tags, entry.loanId, [
                "RepayTag",
                "DefaultTag",
                "RefinanceTag",
              ]),
              ...flowText(tags.get(entry.loanId ?? "")?.flows),
            },
            datumCbor: null,
            value: null,
          });
        }
      } else {
        const action =
          entry.kind === "LendingOffer" ? "offer-spent" : "protection-spent";
        events.push({
          ...base,
          eventId: `${tx.txHash}:${action}:${ref}`,
          seq: seq++,
          lane: entry.lane,
          kind: entry.kind,
          action,
          inputRef: ref,
          outputRef: null,
          loanId: null,
          priorVersion: null,
          newVersion: null,
          flows: {},
          datumCbor: null,
          value: null,
        });
      }
    }

    for (const c of created) {
      if (continued.has(c.ref)) continue;
      const kind = c.datum.kind as DatumKind;
      const action =
        kind === "LendingOffer"
          ? "offer-posted"
          : kind === "ProtectionOffer"
            ? "protection-posted"
            : "agreement-created";
      const loanId =
        kind === "Agreement" ? (c.datum.value as { id: string }).id : null;
      events.push({
        ...base,
        eventId: `${tx.txHash}:${action}:${c.ref}`,
        seq: seq++,
        lane: c.lane.name,
        kind,
        action,
        inputRef: null,
        outputRef: c.ref,
        loanId,
        priorVersion: null,
        newVersion:
          kind === "Agreement"
            ? (
                c.datum.value as { state_version: bigint }
              ).state_version.toString()
            : null,
        flows: {},
        datumCbor: c.cbor,
        value: c.value,
      });
      open.set(c.ref, {
        kind,
        lane: c.lane.name,
        datumCbor: c.cbor,
        ...(loanId ? { loanId } : {}),
      });
    }
  });
  return { events, rejectedOutputs };
}
