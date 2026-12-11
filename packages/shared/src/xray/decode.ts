import { blake2b } from "@noble/hashes/blake2.js";
import { base58, bech32 } from "@scure/base";
import {
  bytesToHex,
  CborError,
  type CborItem,
  decodeCbor,
  hexToBytes,
} from "./cbor.js";

export type XRayRef = { txHash: string; outputIndex: number };
export type XRayAsset = { unit: string; quantity: string };
export type XRayOutput = {
  address: string;
  lovelace: string;
  assets: XRayAsset[];
  datum?: { kind: "hash"; hash: string } | { kind: "inline"; cbor: string };
  referenceScriptHash?: string;
};
export type XRay = {
  /** BLAKE2b-256 of the exact body bytes: the value every witness signs. */
  bodyHash: string;
  networkId?: number;
  validity: { lowerSlot?: number; upperSlot?: number };
  fee: string;
  inputs: XRayRef[];
  referenceInputs: XRayRef[];
  collateral: XRayRef[];
  collateralReturn?: XRayOutput;
  totalCollateral?: string;
  requiredSigners: string[];
  mint: XRayAsset[];
  withdrawals: { account: string; lovelace: string }[];
  outputs: XRayOutput[];
  scriptDataHash?: string;
  certificates: number;
  governanceActions: number;
  /** Key hashes of the vkey witnesses already attached. */
  witnessSigners: string[];
  isValid: boolean;
  hasAuxiliaryData: boolean;
  /** Body fields this inspector does not render; shown as a warning. */
  unrecognizedFields: number[];
};

const MAX_TX_HEX = 2 * 16_384 * 8; // generous bound over the 16 KiB ledger limit

const fail = (what: string): never => {
  throw new CborError(`Unexpected ${what}.`);
};

function uint(item: CborItem | undefined, what: string): bigint {
  return item?.kind === "uint" ? item.value : fail(what);
}
function int(item: CborItem | undefined, what: string): bigint {
  return item?.kind === "uint" || item?.kind === "nint"
    ? item.value
    : fail(what);
}
function bytes(
  item: CborItem | undefined,
  what: string,
  size?: number,
): Uint8Array {
  if (
    item?.kind !== "bytes" ||
    (size !== undefined && item.value.length !== size)
  )
    fail(what);
  return (item as { value: Uint8Array }).value;
}
function untag(item: CborItem | undefined, tag?: bigint): CborItem | undefined {
  return item?.kind === "tag" && (tag === undefined || item.tag === tag)
    ? item.item
    : item;
}
function list(item: CborItem | undefined, what: string): CborItem[] {
  const inner = untag(item, 258n);
  return inner?.kind === "array" ? inner.items : fail(what);
}
function map(item: CborItem | undefined, what: string): [CborItem, CborItem][] {
  return item?.kind === "map" ? item.entries : fail(what);
}
function safe(value: bigint, what: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) fail(what);
  return Number(value);
}

const hash224 = (data: Uint8Array) => bytesToHex(blake2b(data, { dkLen: 28 }));

export function encodeAddress(raw: Uint8Array): string {
  const header = raw[0];
  if (header === undefined) return fail("empty address");
  const type = header >> 4;
  const network = header & 0x0f;
  if (type === 8) return base58.encode(raw);
  const prefix =
    type === 14 || type === 15
      ? network === 0
        ? "stake_test"
        : "stake"
      : network === 0
        ? "addr_test"
        : "addr";
  return bech32.encode(prefix, bech32.toWords(raw), 1023);
}

function refs(item: CborItem | undefined, what: string): XRayRef[] {
  return list(item, what).map((entry) => {
    const pair = entry.kind === "array" ? entry.items : fail(what);
    return {
      txHash: bytesToHex(bytes(pair[0], `${what} id`, 32)),
      outputIndex: safe(uint(pair[1], `${what} index`), what),
    };
  });
}

function multiasset(item: CborItem, signed: boolean): XRayAsset[] {
  const assets: XRayAsset[] = [];
  for (const [policy, names] of map(item, "multiasset")) {
    const id = bytesToHex(bytes(policy, "policy", 28));
    for (const [name, quantity] of map(names, "asset names")) {
      const amount = signed
        ? int(quantity, "mint quantity")
        : uint(quantity, "asset quantity");
      assets.push({
        unit: id + bytesToHex(bytes(name, "asset name")),
        quantity: amount.toString(),
      });
    }
  }
  return assets.sort((a, b) =>
    a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0,
  );
}

function scriptRefHash(item: CborItem): string {
  const inner = untag(item, 24n);
  const decoded = decodeCbor(bytes(inner, "script reference"));
  const pair =
    decoded.kind === "array" ? decoded.items : fail("script reference");
  const language = safe(uint(pair[0], "script language"), "script language");
  const script = pair[1] ?? fail("script body");
  // Native scripts hash their CBOR; Plutus scripts hash their serialized bytes.
  const body =
    language === 0
      ? hexToBytes(bytesToHex(decodedSlice(inner, script)))
      : bytes(script, "plutus script");
  return hash224(new Uint8Array([language, ...body]));
}

function decodedSlice(container: CborItem | undefined, script: CborItem) {
  const raw = bytes(container, "script reference");
  return raw.subarray(script.start, script.end);
}

export function decodeOutputItem(item: CborItem): XRayOutput {
  let address: CborItem | undefined;
  let value: CborItem | undefined;
  let datum: XRayOutput["datum"];
  let referenceScriptHash: string | undefined;
  if (item.kind === "array") {
    [address, value] = item.items;
    const legacyHash = item.items[2];
    if (legacyHash)
      datum = {
        kind: "hash",
        hash: bytesToHex(bytes(legacyHash, "datum hash", 32)),
      };
  } else {
    for (const [key, field] of map(item, "output")) {
      const k = uint(key, "output key");
      if (k === 0n) address = field;
      else if (k === 1n) value = field;
      else if (k === 2n) {
        const option =
          field.kind === "array" ? field.items : fail("datum option");
        const kind = uint(option[0], "datum kind");
        datum =
          kind === 0n
            ? {
                kind: "hash",
                hash: bytesToHex(bytes(option[1], "datum hash", 32)),
              }
            : {
                kind: "inline",
                cbor: bytesToHex(bytes(untag(option[1], 24n), "inline datum")),
              };
      } else if (k === 3n) referenceScriptHash = scriptRefHash(field);
      else fail("output field");
    }
  }
  const coin = value?.kind === "array" ? value.items[0] : value;
  return {
    address: encodeAddress(bytes(address, "address")),
    lovelace: uint(coin, "coin").toString(),
    assets:
      value?.kind === "array"
        ? multiasset(value.items[1] ?? fail("assets"), false)
        : [],
    ...(datum ? { datum } : {}),
    ...(referenceScriptHash ? { referenceScriptHash } : {}),
  };
}

/** Decode the exact transaction CBOR a wallet would be asked to sign. */
export function decodeTransaction(cborHex: string): XRay {
  if (cborHex.length > MAX_TX_HEX)
    throw new CborError("Transaction exceeds the inspection bound.");
  const raw = hexToBytes(cborHex);
  const root = decodeCbor(raw);
  const parts =
    root.kind === "array" && root.items.length === 4
      ? root.items
      : fail("transaction shape");
  const [bodyItem, witnessItem, validItem, auxItem] = parts as [
    CborItem,
    CborItem,
    CborItem,
    CborItem,
  ];
  const bodyHash = bytesToHex(
    blake2b(raw.subarray(bodyItem.start, bodyItem.end), { dkLen: 32 }),
  );
  const view: XRay = {
    bodyHash,
    validity: {},
    fee: "0",
    inputs: [],
    referenceInputs: [],
    collateral: [],
    requiredSigners: [],
    mint: [],
    withdrawals: [],
    outputs: [],
    certificates: 0,
    governanceActions: 0,
    witnessSigners: [],
    isValid: validItem.kind === "simple" && validItem.value === true,
    hasAuxiliaryData: !(auxItem.kind === "simple" && auxItem.value === null),
    unrecognizedFields: [],
  };
  const seen = new Set<bigint>();
  for (const [key, field] of map(bodyItem, "body")) {
    const k = uint(key, "body key");
    if (seen.has(k)) fail("duplicate body field");
    seen.add(k);
    switch (k) {
      case 0n:
        view.inputs = refs(field, "input");
        break;
      case 1n:
        view.outputs = (
          field.kind === "array" ? field.items : fail("outputs")
        ).map(decodeOutputItem);
        break;
      case 2n:
        view.fee = uint(field, "fee").toString();
        break;
      case 3n:
        view.validity.upperSlot = safe(uint(field, "ttl"), "ttl");
        break;
      case 4n:
        view.certificates = list(field, "certificates").length;
        break;
      case 5n:
        view.withdrawals = map(field, "withdrawals").map(
          ([account, amount]) => ({
            account: encodeAddress(bytes(account, "reward account")),
            lovelace: uint(amount, "withdrawal").toString(),
          }),
        );
        break;
      case 7n:
        break; // auxiliary data hash: covered by hasAuxiliaryData
      case 8n:
        view.validity.lowerSlot = safe(
          uint(field, "validity start"),
          "validity start",
        );
        break;
      case 9n:
        view.mint = multiasset(field, true);
        break;
      case 11n:
        view.scriptDataHash = bytesToHex(bytes(field, "script data hash", 32));
        break;
      case 13n:
        view.collateral = refs(field, "collateral");
        break;
      case 14n:
        view.requiredSigners = list(field, "required signers")
          .map((signer) => bytesToHex(bytes(signer, "signer", 28)))
          .sort();
        break;
      case 15n:
        view.networkId = safe(uint(field, "network id"), "network id");
        break;
      case 16n:
        view.collateralReturn = decodeOutputItem(field);
        break;
      case 17n:
        view.totalCollateral = uint(field, "total collateral").toString();
        break;
      case 18n:
        view.referenceInputs = refs(field, "reference input");
        break;
      case 19n:
      case 20n:
        view.governanceActions +=
          k === 20n
            ? list(field, "proposals").length
            : map(field, "votes").length;
        break;
      default:
        view.unrecognizedFields.push(Number(k));
    }
  }
  for (const [key, field] of map(witnessItem, "witness set")) {
    if (uint(key, "witness key") !== 0n) continue;
    view.witnessSigners = list(field, "vkey witnesses")
      .map((witness) => {
        const pair =
          witness.kind === "array" ? witness.items : fail("vkey witness");
        return hash224(bytes(pair[0], "verification key", 32));
      })
      .sort();
  }
  return view;
}
