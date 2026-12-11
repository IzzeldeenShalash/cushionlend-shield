import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import {
  bytesToHex,
  CborError,
  type CborItem,
  decodeCbor,
  hexToBytes,
} from "./cbor.js";
import type { XRay, XRayAsset, XRayOutput, XRayRef } from "./decode.js";

/** What the user approved, stated independently of the built transaction. */
export type ApprovedIntent = {
  networkId: 0;
  inputs: readonly XRayRef[];
  outputs: readonly XRayOutput[];
  mint: readonly XRayAsset[];
  maxFee: string;
  collateral: readonly XRayRef[];
  requiredSigners: readonly string[];
  validity: { lowerSlot: number; upperSlot: number };
};

export type Mismatch = { field: string; expected: string; actual: string };

const refKey = (ref: XRayRef) => `${ref.txHash}#${ref.outputIndex}`;
const sortedKeys = (refs: readonly XRayRef[]) =>
  refs.map(refKey).sort().join(",");
const outputKey = (out: XRayOutput) =>
  JSON.stringify([
    out.address,
    out.lovelace,
    [...out.assets].sort((a, b) => (a.unit < b.unit ? -1 : 1)),
    out.datum ?? null,
    out.referenceScriptHash ?? null,
  ]);

/**
 * Compare the decoded final body with the approved intent. Any difference is a
 * mismatch; the caller must not invoke the wallet unless the list is empty.
 */
export function compareIntent(xray: XRay, intent: ApprovedIntent): Mismatch[] {
  const out: Mismatch[] = [];
  const check = (field: string, expected: string, actual: string) => {
    if (expected !== actual) out.push({ field, expected, actual });
  };
  check(
    "networkId",
    String(intent.networkId),
    String(xray.networkId ?? "absent"),
  );
  check("inputs", sortedKeys(intent.inputs), sortedKeys(xray.inputs));
  check(
    "collateral",
    sortedKeys(intent.collateral),
    sortedKeys(xray.collateral),
  );
  check(
    "outputs",
    intent.outputs.map(outputKey).join("|"),
    xray.outputs.map(outputKey).join("|"),
  );
  check("mint", JSON.stringify(intent.mint), JSON.stringify(xray.mint));
  check(
    "requiredSigners",
    [...intent.requiredSigners].sort().join(","),
    xray.requiredSigners.join(","),
  );
  check(
    "validity.lowerSlot",
    String(intent.validity.lowerSlot),
    String(xray.validity.lowerSlot ?? "absent"),
  );
  check(
    "validity.upperSlot",
    String(intent.validity.upperSlot),
    String(xray.validity.upperSlot ?? "absent"),
  );
  if (BigInt(xray.fee) > BigInt(intent.maxFee))
    out.push({
      field: "fee",
      expected: `<= ${intent.maxFee}`,
      actual: xray.fee,
    });
  if (xray.unrecognizedFields.length)
    out.push({
      field: "unrecognizedFields",
      expected: "none",
      actual: xray.unrecognizedFields.join(","),
    });
  if (xray.withdrawals.length || xray.certificates || xray.governanceActions)
    out.push({
      field: "sideEffects",
      expected: "none",
      actual: "withdrawals, certificates or governance",
    });
  return out;
}

export type VerifiedWitness = { keyHash: string };

/**
 * Verify a CIP-30 `signTx` witness set against an exact body hash. Every vkey
 * signature must verify over that hash; a witness made for any other body is
 * rejected, so it can never be merged.
 */
export function verifyWitnessSet(
  witnessSetHex: string,
  bodyHash: string,
): VerifiedWitness[] {
  const root = decodeCbor(hexToBytes(witnessSetHex));
  if (root.kind !== "map") throw new CborError("Witness set must be a map.");
  const message = hexToBytes(bodyHash);
  if (message.length !== 32) throw new CborError("Invalid body hash.");
  const verified: VerifiedWitness[] = [];
  for (const [key, value] of root.entries) {
    if (key.kind !== "uint" || key.value !== 0n)
      throw new CborError("Wallet returned a non-vkey witness.");
    const inner: CborItem =
      value.kind === "tag" && value.tag === 258n ? value.item : value;
    if (inner.kind !== "array" || inner.items.length === 0)
      throw new CborError("Empty vkey witness list.");
    for (const witness of inner.items) {
      const [vkey, signature] = witness.kind === "array" ? witness.items : [];
      if (
        vkey?.kind !== "bytes" ||
        vkey.value.length !== 32 ||
        signature?.kind !== "bytes" ||
        signature.value.length !== 64
      )
        throw new CborError("Malformed vkey witness.");
      if (!ed25519.verify(signature.value, message, vkey.value))
        throw new CborError("A witness does not sign this transaction body.");
      verified.push({
        keyHash: bytesToHex(blake2b(vkey.value, { dkLen: 28 })),
      });
    }
  }
  return verified;
}

/**
 * Approval bound to one exact body. Rebuilding or editing the transaction
 * yields a different body hash and voids the approval and any signature.
 */
export type BodyApproval = {
  readonly bodyHash: string;
  readonly approvedAt: number;
};

export function approveBody(
  xray: XRay,
  mismatches: readonly Mismatch[],
  now = Date.now(),
): BodyApproval {
  if (mismatches.length)
    throw new Error(
      "Cannot approve a transaction that differs from its intent.",
    );
  return Object.freeze({ bodyHash: xray.bodyHash, approvedAt: now });
}

export function approvalCovers(
  approval: BodyApproval | null,
  xray: XRay,
): boolean {
  return approval !== null && approval.bodyHash === xray.bodyHash;
}
