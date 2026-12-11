import { createPublicKey, verify } from "node:crypto";
import {
  addVKeyWitnessesToTransaction,
  blake2b,
  CborReader,
  deserializeTx,
  HexBlob,
  TransactionWitnessSet,
  type VkeyWitness,
  withoutKeyWitnesses,
} from "@meshsdk/core-cst";
import type { BuiltTransaction } from "./index.js";
import { cborItem } from "./value.js";

type Approval = Pick<
  BuiltTransaction,
  "inspection" | "requiredWitnesses" | "unsignedCbor" | "verify"
>;

function verifiedKeys(
  approval: Approval,
  witnesses: readonly VkeyWitness[],
): string[] {
  const required = new Set(approval.requiredWitnesses);
  const hash = Buffer.from(approval.inspection.bodyHash, "hex");
  return witnesses.map((witness) => {
    const [key, signature] = witness.toCore();
    const keyHash = blake2b.hash(HexBlob(key), 28);
    if (!required.delete(keyHash))
      throw new Error("Duplicate or unapproved key witness.");
    const publicKey = createPublicKey({
      key: Buffer.from(`302a300506032b6570032100${key}`, "hex"),
      format: "der",
      type: "spki",
    });
    if (!verify(null, hash, publicKey, Buffer.from(signature, "hex")))
      throw new Error("Invalid signature for the approved transaction body.");
    return keyHash;
  });
}

export function verifySignedTransaction(
  approval: Approval,
  signedCbor: string,
) {
  const witnessSet = deserializeTx(signedCbor).witnessSet();
  if (witnessSet.bootstraps()?.values().length)
    throw new Error("Unexpected bootstrap witness.");
  approval.verify(withoutKeyWitnesses(signedCbor));
  const signers = verifiedKeys(approval, witnessSet.vkeys()?.values() ?? []);
  if (signers.length !== approval.requiredWitnesses.length)
    throw new Error("A required signature is missing.");
  return signers;
}

/** An in-memory session tied to exact unsigned bytes. It only accepts one vkey witness set per signer. */
export class WitnessSession {
  readonly #approval: Approval;
  readonly #witnesses: VkeyWitness[] = [];
  readonly bodyHash: string;

  constructor(approval: Approval) {
    this.#approval = Object.freeze({
      unsignedCbor: approval.unsignedCbor,
      inspection: structuredClone(approval.inspection),
      requiredWitnesses: [...approval.requiredWitnesses],
      verify: approval.verify.bind(approval),
    });
    this.bodyHash = this.#approval.verify(this.#approval.unsignedCbor).bodyHash;
    if (this.bodyHash !== this.#approval.inspection.bodyHash)
      throw new Error("The approved body hash changed.");
  }

  add(bodyHash: string, witnessCbor: string) {
    if (bodyHash !== this.bodyHash)
      throw new Error("The witness names a different transaction body.");
    if (witnessCbor.length > 512)
      throw new RangeError(
        "Witness set exceeds the single-signature envelope.",
      );
    const cbor = cborItem(witnessCbor);
    const reader = new CborReader(HexBlob(cbor));
    if (reader.readStartMap() !== 1 || reader.readUInt() !== 0n)
      throw new TypeError("Expected one vkey entry in the witness set.");
    const witnesses = TransactionWitnessSet.fromCbor(HexBlob(cbor))
      .vkeys()
      ?.values();
    if (witnesses?.length !== 1)
      throw new TypeError("Expected exactly one vkey witness.");
    verifiedKeys(this.#approval, [...this.#witnesses, ...witnesses]);
    this.#witnesses.push(...witnesses);
    return this.#witnesses.length;
  }

  finalize() {
    const signedCbor = addVKeyWitnessesToTransaction(
      this.#approval.unsignedCbor,
      this.#witnesses,
    );
    const signers = verifySignedTransaction(this.#approval, signedCbor);
    return { signedCbor, bodyHash: this.bodyHash, signers };
  }
}
