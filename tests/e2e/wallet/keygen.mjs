// Generates a fresh test-wallet seed and prints {seed, address} for the
// caller to protect in memory. Used once to create the CIP-30 test wallet.
import { randomBytes } from "node:crypto";
import { encodeAddress } from "@cushionlend/shared/xray";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";

const seed = randomBytes(32);
const vkey = ed25519.getPublicKey(seed);
const address = encodeAddress(
  Uint8Array.from([0x60, ...blake2b(vkey, { dkLen: 28 })]),
);
process.stdout.write(JSON.stringify({ seed: seed.toString("hex"), address }));
