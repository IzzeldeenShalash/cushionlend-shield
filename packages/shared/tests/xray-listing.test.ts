// Listing proofs: canonical payload, CIP-8 COSE_Sign1 verification and the
// multi-party witness combination used by position assignment.
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { describe, expect, it } from "vitest";
import {
  addressBytes,
  bytesToHex,
  combineWitnessSets,
  decodeCbor,
  encodeAddress,
  encodeCbor,
  hexToBytes,
  type ListingStatement,
  listingPayload,
  ProofError,
  signDataWith,
  utf8,
  verifyDataSignature,
  verifyWitnessSet,
} from "../src/xray/index.js";

const secret = (n: number) => new Uint8Array(32).fill(n);
const addressOf = (sk: Uint8Array) =>
  encodeAddress(
    Uint8Array.from([
      0x60,
      ...blake2b(ed25519.getPublicKey(sk), { dkLen: 28 }),
    ]),
  );
const seller = addressOf(secret(1));
const statement: ListingStatement = {
  action: "create-listing",
  domain: "http://127.0.0.1:4180",
  network: "preprod",
  deploymentId: "d".repeat(64),
  seller,
  nonce: "a".repeat(64),
  loanId: "b".repeat(64),
  stateVersion: "0",
  currentRef: `${"c".repeat(64)}#0`,
  role: "lender",
  index: null,
  price: "100",
  asset: "e".repeat(56) + "0014df10745553444d",
  expiresAt: "1796900000000",
};
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof ProofError ? error.code : "other";
  }
  return "ok";
};

describe("listing payload", () => {
  it("is fixed, ordered text naming every bound field", () => {
    const text = listingPayload(statement);
    expect(text.split("\n")).toEqual([
      "CushionLend Shield listing proof v1",
      "domain: http://127.0.0.1:4180",
      "network: preprod",
      `deploymentId: ${"d".repeat(64)}`,
      "action: create-listing",
      `seller: ${seller}`,
      `loanId: ${"b".repeat(64)}`,
      "stateVersion: 0",
      `currentRef: ${"c".repeat(64)}#0`,
      "role: lender",
      "index: none",
      "price: 100",
      `asset: ${"e".repeat(56)}0014df10745553444d`,
      "expiresAt: 1796900000000",
      `nonce: ${"a".repeat(64)}`,
    ]);
  });
  it("refuses values that could inject or blur a field", () => {
    for (const bad of [
      { domain: "http://evil\nnetwork: mainnet" },
      { price: "0" },
      { price: "1.5" },
      { stateVersion: "-1" },
      { nonce: "zz" },
      { role: "protector" as const },
    ])
      expect(() =>
        listingPayload({ ...statement, ...bad } as ListingStatement),
      ).toThrow();
  });
});

describe("CIP-8 data signature", () => {
  const payload = utf8(listingPayload(statement));
  const proof = signDataWith(secret(1), seller, payload);

  it("verifies the exact payload, address and key", () => {
    const keyHash = bytesToHex(addressBytes(seller).subarray(1, 29));
    expect(verifyDataSignature(proof, payload, seller)).toEqual({ keyHash });
  });
  it("has the CIP-30 shape: protected EdDSA + address, unhashed payload", () => {
    const sign1 = decodeCbor(hexToBytes(proof.signature));
    expect(sign1.kind).toBe("array");
    const key = decodeCbor(hexToBytes(proof.key));
    expect(key.kind === "map" && key.entries.length).toBe(4);
  });
  it("refuses another domain, network, version or nonce (changed hash)", () => {
    for (const change of [
      { domain: "http://127.0.0.1:9999" },
      { network: "preview" },
      { stateVersion: "1" },
      { nonce: "f".repeat(64) },
      { action: "delete-listing" as const, listingId: "1".repeat(64) },
    ]) {
      const other = utf8(
        listingPayload({ ...statement, ...change } as ListingStatement),
      );
      expect(code(() => verifyDataSignature(proof, other, seller))).toBe(
        "PAYLOAD_MISMATCH",
      );
    }
  });
  it("refuses a proof for another address or by another key", () => {
    const other = addressOf(secret(2));
    expect(code(() => verifyDataSignature(proof, payload, other))).toBe(
      "WRONG_ADDRESS",
    );
    // Key 2 signs, claiming the seller's address: its key does not match.
    const forged = signDataWith(secret(2), seller, payload);
    expect(code(() => verifyDataSignature(forged, payload, seller))).toBe(
      "WRONG_KEY",
    );
  });
  it("refuses a swapped key, a tampered signature and malformed CBOR", () => {
    const keyed = {
      ...proof,
      key: signDataWith(secret(2), seller, payload).key,
    };
    expect(code(() => verifyDataSignature(keyed, payload, seller))).toBe(
      "WRONG_KEY",
    );
    const flipped =
      proof.signature.slice(0, -2) +
      (proof.signature.endsWith("00") ? "01" : "00");
    expect(
      code(() =>
        verifyDataSignature({ ...proof, signature: flipped }, payload, seller),
      ),
    ).toBe("BAD_SIGNATURE");
    for (const signature of ["", "zz", "a1", "8301", proof.key])
      expect(
        code(() =>
          verifyDataSignature({ ...proof, signature }, payload, seller),
        ),
      ).toBe("MALFORMED_PROOF");
  });
  it("refuses a hashed payload", () => {
    const sign1 = decodeCbor(hexToBytes(proof.signature));
    if (sign1.kind !== "array") throw new Error("shape");
    const raw = hexToBytes(proof.signature);
    const span = (i: number) =>
      raw.subarray(sign1.items[i]!.start, sign1.items[i]!.end);
    const hashed = bytesToHex(
      encodeCbor({
        a: [
          { raw: span(0) },
          { m: [[{ s: "hashed" }, { t: true }]] },
          { raw: span(2) },
          { raw: span(3) },
        ],
      }),
    );
    expect(
      code(() =>
        verifyDataSignature({ ...proof, signature: hashed }, payload, seller),
      ),
    ).toBe("MALFORMED_PROOF");
  });
});

describe("witness combination", () => {
  const body = "11".repeat(32);
  const witness = (sk: Uint8Array, message = body) =>
    bytesToHex(
      encodeCbor({
        m: [
          [
            { u: 0 },
            {
              a: [
                {
                  a: [
                    { b: ed25519.getPublicKey(sk) },
                    { b: ed25519.sign(hexToBytes(message), sk) },
                  ],
                },
              ],
            },
          ],
        ],
      }),
    );
  it("merges three single-signer sets that all verify", () => {
    const merged = combineWitnessSets([1, 2, 3].map((n) => witness(secret(n))));
    expect(verifyWitnessSet(merged, body)).toHaveLength(3);
  });
  it("refuses a key twice and a witness for another body", () => {
    expect(() =>
      combineWitnessSets([witness(secret(1)), witness(secret(1))]),
    ).toThrow("twice");
    const merged = combineWitnessSets([
      witness(secret(1)),
      witness(secret(2), "22".repeat(32)),
    ]);
    expect(() => verifyWitnessSet(merged, body)).toThrow();
  });
});
