// Signs an unsigned transaction body with a hex Ed25519 test seed and prints
// the CIP-30 style key witness set (CBOR hex), standing in for a wallet's
// signTx. The seed comes from SHIELD_SIGNER_SEED and is never printed.
// Usage: node --import tsx scripts/sign-witness.ts < unsigned.cbor.hex
import { readFileSync } from "node:fs";
import {
  bytesToHex,
  decodeTransaction,
  encodeCbor,
  hexToBytes,
} from "@cushionlend/shared/xray";
import { ed25519 } from "@noble/curves/ed25519.js";

const seed = process.env.SHIELD_SIGNER_SEED ?? "";
if (!/^[0-9a-f]{64}$/.test(seed))
  throw new Error("SHIELD_SIGNER_SEED is not set.");
const unsigned = readFileSync(0, "utf8").trim();
const { bodyHash } = decodeTransaction(unsigned);
const key = hexToBytes(seed);
const signature = ed25519.sign(hexToBytes(bodyHash), key);
process.stdout.write(
  bytesToHex(
    encodeCbor({
      m: [
        [
          { u: 0 },
          { a: [{ a: [{ b: ed25519.getPublicKey(key) }, { b: signature }] }] },
        ],
      ],
    }),
  ),
);
