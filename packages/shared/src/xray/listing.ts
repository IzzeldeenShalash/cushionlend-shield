/**
 * Secondary-market listing proofs (MCP §3 item 8, §5 position sale) and the
 * multi-party witness exchange for position assignments.
 *
 * A listing is a nonbinding, off-chain indication signed with CIP-30
 * `signData` (a CIP-8 COSE_Sign1). The signed payload is canonical text
 * bound to the protocol, the app's domain, the network, the deployment, one
 * exact action and a one-time nonce, so a proof made for another site,
 * network, action, agreement version or challenge never verifies. A proof
 * never authorizes a transaction: assignment consent is the three ledger
 * signatures on one exact body.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { bech32 } from "@scure/base";
import {
  bytesToHex,
  CborError,
  type CborItem,
  decodeCbor,
  hexToBytes,
} from "./cbor.js";
import { type Encodable, encodeCbor } from "./encode.js";

export const LISTING_PROTOCOL = "CushionLend Shield listing proof v1";

export type ListingAction = "create-listing" | "delete-listing";

/** The terms a seller states for one position at one exact agreement state. */
export type ListingTerms = {
  loanId: string;
  stateVersion: string;
  currentRef: string;
  role: "lender" | "protector";
  /** Protector slot; null for the lender position. */
  index: number | null;
  /** Asking price in the principal asset's smallest unit. */
  price: string;
  asset: string;
  /** POSIX milliseconds after which the listing is void. */
  expiresAt: string;
};

export type ListingStatement = {
  domain: string;
  network: string;
  deploymentId: string;
  seller: string;
  nonce: string;
} & (
  | ({ action: "create-listing" } & ListingTerms)
  | { action: "delete-listing"; listingId: string }
);

const HEX = (n: number) => new RegExp(`^[0-9a-f]{${n}}$`);
const RULES: Record<string, RegExp> = {
  domain: /^https?:\/\/[A-Za-z0-9.-]{1,200}(?::\d{1,5})?$/,
  network: /^(preprod|preview|devnet)$/,
  deploymentId: /^[0-9a-f]{64}$/,
  seller: /^addr(_test)?1[02-9ac-hj-np-z]{20,200}$/,
  nonce: HEX(64),
  loanId: HEX(64),
  stateVersion: /^(0|[1-9]\d{0,19})$/,
  currentRef: /^[0-9a-f]{64}#\d{1,5}$/,
  role: /^(lender|protector)$/,
  index: /^(none|[0-2])$/,
  price: /^[1-9]\d{0,18}$/,
  asset: /^[0-9a-f]{56,120}$/,
  expiresAt: /^[1-9]\d{12}$/,
  listingId: HEX(64),
};

/**
 * The exact text the wallet signs. Lines are fixed and ordered per action;
 * every value is checked against a strict pattern first, so no field can
 * inject a line or change another field's meaning.
 */
export function listingPayload(s: ListingStatement): string {
  const lines: [string, string][] = [
    ["domain", s.domain],
    ["network", s.network],
    ["deploymentId", s.deploymentId],
    ["action", s.action],
    ["seller", s.seller],
  ];
  if (s.action === "create-listing") {
    if (
      (s.role === "lender") !== (s.index === null) ||
      (s.index !== null && !Number.isSafeInteger(s.index))
    )
      throw new TypeError(
        "A protector listing needs a slot; a lender one none.",
      );
    lines.push(
      ["loanId", s.loanId],
      ["stateVersion", s.stateVersion],
      ["currentRef", s.currentRef],
      ["role", s.role],
      ["index", s.index === null ? "none" : String(s.index)],
      ["price", s.price],
      ["asset", s.asset],
      ["expiresAt", s.expiresAt],
    );
  } else lines.push(["listingId", s.listingId]);
  lines.push(["nonce", s.nonce]);
  for (const [name, value] of lines) {
    if (name === "action") continue;
    const rule = RULES[name];
    if (!rule?.test(value)) throw new TypeError(`Invalid listing ${name}.`);
  }
  return [LISTING_PROTOCOL, ...lines.map(([k, v]) => `${k}: ${v}`)].join("\n");
}

export const utf8 = (text: string) => new TextEncoder().encode(text);

export type ProofErrorCode =
  | "MALFORMED_PROOF"
  | "WRONG_ADDRESS"
  | "WRONG_KEY"
  | "PAYLOAD_MISMATCH"
  | "BAD_SIGNATURE";

export class ProofError extends Error {
  constructor(
    readonly code: ProofErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Raw bytes of a bech32 Cardano address. */
export function addressBytes(address: string): Uint8Array {
  const { words } = bech32.decode(address as `${string}1${string}`, 200);
  return bech32.fromWords(words);
}

const label = (item: CborItem) =>
  item.kind === "uint"
    ? Number(item.value)
    : item.kind === "nint"
      ? Number(item.value)
      : item.kind === "text"
        ? item.value
        : Symbol();
function entry(map: CborItem, key: number | string): CborItem | undefined {
  if (map.kind !== "map") return undefined;
  return map.entries.find(([k]) => label(k) === key)?.[1];
}
const intOf = (item: CborItem | undefined) =>
  item?.kind === "uint"
    ? Number(item.value)
    : item?.kind === "nint"
      ? Number(item.value)
      : undefined;

/** CIP-8 Sig_structure: ["Signature1", protected, external_aad, payload]. */
export function sigStructure(
  protectedBytes: Uint8Array,
  payload: Uint8Array,
): Uint8Array {
  return encodeCbor({
    a: [
      { s: "Signature1" },
      { b: protectedBytes },
      { b: new Uint8Array() },
      { b: payload },
    ],
  });
}

/**
 * Verify a CIP-30 `signData` result for one exact payload and address:
 * the COSE_Sign1 must carry EdDSA in its protected header, name the exact
 * address there, sign the exact (unhashed) payload, and the COSE_Key's
 * public key must hash to the address's payment key and verify the
 * signature. Returns the signing key hash.
 */
export function verifyDataSignature(
  proof: { signature: string; key: string },
  expectedPayload: Uint8Array,
  expectedAddress: string,
): { keyHash: string } {
  let sign1: CborItem;
  let key: CborItem;
  try {
    if (!/^[0-9a-f]{2,8000}$/.test(proof.signature + proof.key))
      throw new CborError("Not hex.");
    sign1 = decodeCbor(hexToBytes(proof.signature));
    key = decodeCbor(hexToBytes(proof.key));
  } catch {
    throw new ProofError("MALFORMED_PROOF", "The proof is not valid CBOR.");
  }
  if (sign1.kind === "tag" && sign1.tag === 18n) sign1 = sign1.item;
  const [prot, unprot, payload, signature] =
    sign1.kind === "array" && sign1.items.length === 4 ? sign1.items : [];
  if (
    prot?.kind !== "bytes" ||
    unprot?.kind !== "map" ||
    payload?.kind !== "bytes" ||
    signature?.kind !== "bytes" ||
    signature.value.length !== 64 ||
    key.kind !== "map"
  )
    throw new ProofError("MALFORMED_PROOF", "The proof is not a COSE_Sign1.");
  let header: CborItem;
  try {
    header = decodeCbor(prot.value);
  } catch {
    throw new ProofError("MALFORMED_PROOF", "Unreadable protected header.");
  }
  const hashed = entry(unprot, "hashed");
  if (intOf(entry(header, 1)) !== -8 || (hashed && hashed.kind !== "simple"))
    throw new ProofError("MALFORMED_PROOF", "The proof must use EdDSA.");
  if (hashed?.kind === "simple" && hashed.value === true)
    throw new ProofError("MALFORMED_PROOF", "Hashed payloads are refused.");
  const signedAddress = entry(header, "address");
  const expected = addressBytes(expectedAddress);
  if (
    signedAddress?.kind !== "bytes" ||
    bytesToHex(signedAddress.value) !== bytesToHex(expected)
  )
    throw new ProofError(
      "WRONG_ADDRESS",
      "The proof was made for another address.",
    );
  const x = entry(key, -2);
  const kty = intOf(entry(key, 1));
  const crv = intOf(entry(key, -1));
  const alg = entry(key, 3);
  if (
    x?.kind !== "bytes" ||
    x.value.length !== 32 ||
    (kty !== undefined && kty !== 1) ||
    (crv !== undefined && crv !== 6) ||
    (alg !== undefined && intOf(alg) !== -8)
  )
    throw new ProofError("MALFORMED_PROOF", "The COSE key is not Ed25519.");
  const keyHash = bytesToHex(blake2b(x.value, { dkLen: 28 }));
  const type = (expected[0] ?? 0xff) >> 4;
  if (
    type > 7 ||
    type % 2 === 1 ||
    bytesToHex(expected.subarray(1, 29)) !== keyHash
  )
    throw new ProofError(
      "WRONG_KEY",
      "The signing key does not control the seller address.",
    );
  if (bytesToHex(payload.value) !== bytesToHex(expectedPayload))
    throw new ProofError(
      "PAYLOAD_MISMATCH",
      "The signed statement differs from the expected one.",
    );
  if (
    !ed25519.verify(
      signature.value,
      sigStructure(prot.value, payload.value),
      x.value,
    )
  )
    throw new ProofError("BAD_SIGNATURE", "The signature does not verify.");
  return { keyHash };
}

/** Build a CIP-8 COSE_Sign1 and COSE_Key, as a CIP-30 wallet's `signData` does. */
export function signDataWith(
  secretKey: Uint8Array,
  address: string,
  payload: Uint8Array,
): { signature: string; key: string } {
  const publicKey = ed25519.getPublicKey(secretKey);
  const protectedBytes = encodeCbor({
    m: [
      [{ u: 1 }, { n: -8 }],
      [{ s: "address" }, { b: addressBytes(address) }],
    ],
  });
  const signature = ed25519.sign(
    sigStructure(protectedBytes, payload),
    secretKey,
  );
  const sign1: Encodable = {
    a: [
      { b: protectedBytes },
      // { "hashed": false }; 0xf4 is CBOR false.
      { m: [[{ s: "hashed" }, { raw: Uint8Array.of(0xf4) }]] },
      { b: payload },
      { b: signature },
    ],
  };
  const key = encodeCbor({
    m: [
      [{ u: 1 }, { u: 1 }],
      [{ u: 3 }, { n: -8 }],
      [{ n: -1 }, { u: 6 }],
      [{ n: -2 }, { b: publicKey }],
    ],
  });
  return {
    signature: bytesToHex(encodeCbor(sign1)),
    key: bytesToHex(key),
  };
}

/**
 * Combine several single-party CIP-30 witness sets into one set with every
 * vkey witness, keeping each witness's exact bytes. A key that appears
 * twice is refused.
 */
export function combineWitnessSets(sets: readonly string[]): string {
  const witnesses: Encodable[] = [];
  const seen = new Set<string>();
  for (const hex of sets) {
    const bytes = hexToBytes(hex);
    const root = decodeCbor(bytes);
    if (root.kind !== "map" || root.entries.length !== 1)
      throw new CborError("A witness set must hold only key witnesses.");
    const [[k, v]] = root.entries as [[CborItem, CborItem]];
    if (k.kind !== "uint" || k.value !== 0n)
      throw new CborError("A witness set must hold only key witnesses.");
    const inner = v.kind === "tag" && v.tag === 258n ? v.item : v;
    if (inner.kind !== "array" || inner.items.length === 0)
      throw new CborError("Empty vkey witness list.");
    for (const w of inner.items) {
      const vkey = w.kind === "array" ? w.items[0] : undefined;
      if (vkey?.kind !== "bytes") throw new CborError("Malformed witness.");
      const id = bytesToHex(vkey.value);
      if (seen.has(id)) throw new CborError("A key signed twice.");
      seen.add(id);
      witnesses.push({ raw: bytes.subarray(w.start, w.end) });
    }
  }
  return bytesToHex(encodeCbor({ m: [[{ u: 0 }, { a: witnesses }]] }));
}
