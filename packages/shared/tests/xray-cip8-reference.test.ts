// Independent cross-check of the CIP-8 format against EMURGO's
// cardano-message-signing library (the implementation CIP-30 wallets use):
// a proof that library builds must verify here, and the proofs our test
// wallet builds must parse there into the same signed data and headers.
import * as MS from "@emurgo/cardano-message-signing-nodejs";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { describe, expect, it } from "vitest";
import {
  addressBytes,
  bytesToHex,
  decodeCbor,
  encodeAddress,
  hexToBytes,
  listingPayload,
  signDataWith,
  sigStructure,
  utf8,
  verifyDataSignature,
} from "../src/xray/index.js";

const sk = new Uint8Array(32).fill(9);
const pk = ed25519.getPublicKey(sk);
const address = encodeAddress(
  Uint8Array.from([0x60, ...blake2b(pk, { dkLen: 28 })]),
);
const payload = utf8(
  listingPayload({
    action: "delete-listing",
    domain: "http://127.0.0.1:4180",
    network: "preprod",
    deploymentId: "d".repeat(64),
    seller: address,
    listingId: "1".repeat(64),
    nonce: "2".repeat(64),
  }),
);

function referenceProof() {
  const protectedMap = MS.HeaderMap.new();
  protectedMap.set_algorithm_id(
    MS.Label.from_algorithm_id(MS.AlgorithmId.EdDSA),
  );
  protectedMap.set_header(
    MS.Label.new_text("address"),
    MS.CBORValue.new_bytes(addressBytes(address)),
  );
  const headers = MS.Headers.new(
    MS.ProtectedHeaderMap.new(protectedMap),
    MS.HeaderMap.new(),
  );
  const builder = MS.COSESign1Builder.new(headers, payload, false);
  const signature = ed25519.sign(builder.make_data_to_sign().to_bytes(), sk);
  const sign1 = builder.build(signature);
  const key = MS.COSEKey.new(MS.Label.from_key_type(MS.KeyType.OKP));
  key.set_algorithm_id(MS.Label.from_algorithm_id(MS.AlgorithmId.EdDSA));
  key.set_header(
    MS.Label.new_int(MS.Int.new_negative(MS.BigNum.from_str("1"))),
    MS.CBORValue.new_int(MS.Int.new_i32(6)),
  );
  key.set_header(
    MS.Label.new_int(MS.Int.new_negative(MS.BigNum.from_str("2"))),
    MS.CBORValue.new_bytes(pk),
  );
  return {
    signature: bytesToHex(sign1.to_bytes()),
    key: bytesToHex(key.to_bytes()),
  };
}

describe("CIP-8 reference cross-check", () => {
  it("verifies a COSE_Sign1 and COSE_Key built by the reference library", () => {
    expect(
      verifyDataSignature(referenceProof(), payload, address).keyHash,
    ).toBe(bytesToHex(blake2b(pk, { dkLen: 28 })));
  });
  it("builds proofs the reference library parses to the same signed data", () => {
    const ours = signDataWith(sk, address, payload);
    const parsed = MS.COSESign1.from_bytes(hexToBytes(ours.signature));
    const prot = parsed.headers().protected();
    expect(bytesToHex(parsed.payload() ?? new Uint8Array())).toBe(
      bytesToHex(payload),
    );
    expect(
      bytesToHex(
        prot
          .deserialized_headers()
          .header(MS.Label.new_text("address"))
          ?.as_bytes() ?? new Uint8Array(),
      ),
    ).toBe(bytesToHex(addressBytes(address)));
    const signed = parsed.signed_data(undefined, undefined).to_bytes();
    const ownSign1 = decodeCbor(hexToBytes(ours.signature));
    const protectedBytes =
      ownSign1.kind === "array" && ownSign1.items[0]?.kind === "bytes"
        ? ownSign1.items[0].value
        : new Uint8Array();
    expect(bytesToHex(signed)).toBe(
      bytesToHex(sigStructure(protectedBytes, payload)),
    );
    expect(ed25519.verify(parsed.signature(), signed, pk)).toBe(true);
    const key = MS.COSEKey.from_bytes(hexToBytes(ours.key));
    expect(
      bytesToHex(
        key
          .header(
            MS.Label.new_int(MS.Int.new_negative(MS.BigNum.from_str("2"))),
          )
          ?.as_bytes() ?? new Uint8Array(),
      ),
    ).toBe(bytesToHex(pk));
  });
});
