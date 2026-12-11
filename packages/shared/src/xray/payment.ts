import {
  bytesToHex,
  CborError,
  type CborItem,
  decodeCbor,
  hexToBytes,
} from "./cbor.js";
import {
  decodeOutputItem,
  decodeTransaction,
  type XRayOutput,
  type XRayRef,
} from "./decode.js";
import { type Encodable, encodeCbor } from "./encode.js";
import type { ApprovedIntent } from "./intent.js";

export type WalletUtxo = { ref: XRayRef; output: XRayOutput };

/** Decode one CIP-30 `getUtxos` entry: `[input, output]` CBOR hex. */
export function decodeWalletUtxo(hex: string): WalletUtxo {
  const root = decodeCbor(hexToBytes(hex));
  const pair =
    root.kind === "array" && root.items.length === 2 ? root.items : null;
  const input = pair?.[0];
  if (!pair || input?.kind !== "array")
    throw new CborError("Unexpected wallet UTxO.");
  const [id, index] = input.items;
  if (id?.kind !== "bytes" || id.value.length !== 32 || index?.kind !== "uint")
    throw new CborError("Unexpected wallet UTxO input.");
  return {
    ref: { txHash: bytesToHex(id.value), outputIndex: Number(index.value) },
    output: decodeOutputItem(pair[1] as NonNullable<(typeof pair)[1]>),
  };
}

/** Decode a CIP-30 `getBalance` value: a coin or `[coin, multiasset]`. */
export function decodeWalletBalance(hex: string): {
  lovelace: bigint;
  assetCount: number;
} {
  const root = decodeCbor(hexToBytes(hex));
  if (root.kind === "uint") return { lovelace: root.value, assetCount: 0 };
  if (
    root.kind !== "array" ||
    root.items[0]?.kind !== "uint" ||
    root.items[1]?.kind !== "map"
  )
    throw new CborError("Unexpected wallet balance.");
  const assetCount = root.items[1].entries.reduce(
    (n, [, names]) => n + (names.kind === "map" ? names.entries.length : 0),
    0,
  );
  return { lovelace: root.items[0].value, assetCount };
}

export type FeeParameters = {
  minFeeA: bigint;
  minFeeB: bigint;
  coinsPerUtxoByte: bigint;
  maxTxSize: number;
};

export type SelfPaymentRequest = {
  utxos: readonly WalletUtxo[];
  /** Wallet change address as raw hex (CIP-30 returns hex). */
  changeAddressHex: string;
  amount: bigint;
  tipSlot: number;
  params: FeeParameters;
  /** Validity window after the tip, in slots. */
  ttlSlots?: number;
};

export type BuiltPayment = { cbor: string; intent: ApprovedIntent };

/** Size added to the unsigned body by one vkey witness (`{0: [[vkey, sig]]}`). */
const ONE_WITNESS_BYTES = 103;

const output = (address: Uint8Array, lovelace: bigint): Encodable => ({
  m: [
    [{ u: 0 }, { b: address }],
    [{ u: 1 }, { u: lovelace }],
  ],
});

function minLovelace(address: Uint8Array, params: FeeParameters) {
  const size = BigInt(encodeCbor(output(address, 0xffffffffffn)).length);
  return (160n + size) * params.coinsPerUtxoByte;
}

/**
 * Build an unsigned, ADA-only payment to the wallet's own change address. It
 * spends only pure-ADA outputs, so no token can be moved by this action, and
 * returns the intent stated independently of the encoded body.
 */
export function buildSelfPayment(request: SelfPaymentRequest): BuiltPayment {
  const { params, amount } = request;
  const address = hexToBytes(request.changeAddressHex);
  const header = address[0] ?? 0xff;
  if (header >> 4 > 7 || (header & 0x0f) !== 0)
    throw new CborError("Change address is not a test payment address.");
  const floor = minLovelace(address, params);
  if (amount < floor)
    throw new RangeError(`Amount must be at least ${floor} lovelace.`);
  const candidates = request.utxos
    .filter(
      (u) =>
        u.output.assets.length === 0 &&
        !u.output.datum &&
        !u.output.referenceScriptHash,
    )
    .sort((a, b) =>
      BigInt(b.output.lovelace) > BigInt(a.output.lovelace) ? 1 : -1,
    );
  const lower = request.tipSlot;
  const upper = request.tipSlot + (request.ttlSlots ?? 900);
  for (let take = 1; take <= Math.min(candidates.length, 20); take++) {
    const chosen = candidates
      .slice(0, take)
      .sort((a, b) =>
        a.ref.txHash === b.ref.txHash
          ? a.ref.outputIndex - b.ref.outputIndex
          : a.ref.txHash < b.ref.txHash
            ? -1
            : 1,
      );
    const total = chosen.reduce((n, u) => n + BigInt(u.output.lovelace), 0n);
    let fee = 200_000n;
    for (let round = 0; round < 4; round++) {
      const change = total - amount - fee;
      if (change < floor) break;
      const body = encodeCbor({
        m: [
          [
            { u: 0 },
            {
              a: chosen.map((u) => ({
                a: [{ b: hexToBytes(u.ref.txHash) }, { u: u.ref.outputIndex }],
              })),
            },
          ],
          [{ u: 1 }, { a: [output(address, amount), output(address, change)] }],
          [{ u: 2 }, { u: fee }],
          [{ u: 3 }, { u: upper }],
          [{ u: 8 }, { u: lower }],
          [{ u: 15 }, { u: 0 }],
        ],
      });
      const tx = encodeCbor({
        a: [{ raw: body }, { m: [] }, { t: true }, { t: null }],
      });
      const needed =
        params.minFeeA * BigInt(tx.length + ONE_WITNESS_BYTES) + params.minFeeB;
      if (needed <= fee && fee - needed < 2_000n) {
        if (tx.length + ONE_WITNESS_BYTES > params.maxTxSize)
          throw new RangeError("Transaction too large.");
        const cbor = bytesToHex(tx);
        const decoded = decodeTransaction(cbor);
        const own = decoded.outputs[0]?.address as string;
        return {
          cbor,
          intent: {
            networkId: 0,
            inputs: chosen.map((u) => u.ref),
            outputs: [
              { address: own, lovelace: amount.toString(), assets: [] },
              { address: own, lovelace: change.toString(), assets: [] },
            ],
            mint: [],
            maxFee: fee.toString(),
            collateral: [],
            requiredSigners: [],
            validity: { lowerSlot: lower, upperSlot: upper },
          },
        };
      }
      fee = needed;
    }
  }
  throw new RangeError(
    "The wallet has no ADA-only outputs large enough for this payment and its fee.",
  );
}

export type ConsolidationRequest = {
  utxos: readonly WalletUtxo[];
  /** Wallet change address as raw hex (CIP-30 returns hex). */
  changeAddressHex: string;
  tipSlot: number;
  params: FeeParameters;
  /** Outputs to leave untouched, such as the wallet's collateral. */
  exclude?: readonly XRayRef[];
  /** Validity window after the tip, in slots. */
  ttlSlots?: number;
};

const refId = (ref: XRayRef) => `${ref.txHash}#${ref.outputIndex}`;
const byRef = (a: WalletUtxo, b: WalletUtxo) =>
  a.ref.txHash === b.ref.txHash
    ? a.ref.outputIndex - b.ref.outputIndex
    : a.ref.txHash < b.ref.txHash
      ? -1
      : 1;
/** Canonical CBOR map-key order for byte strings: shorter first, then bytewise. */
const canonical = (a: string, b: string) =>
  a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

function valueOutput(
  address: Uint8Array,
  lovelace: bigint,
  assets: ReadonlyMap<string, bigint>,
): Encodable {
  if (assets.size === 0) return output(address, lovelace);
  const policies = new Map<string, [string, bigint][]>();
  for (const [unit, quantity] of assets) {
    const policy = unit.slice(0, 56);
    policies.set(policy, [
      ...(policies.get(policy) ?? []),
      [unit.slice(56), quantity],
    ]);
  }
  return {
    m: [
      [{ u: 0 }, { b: address }],
      [
        { u: 1 },
        {
          a: [
            { u: lovelace },
            {
              m: [...policies.keys()].sort(canonical).map((policy) => [
                { b: hexToBytes(policy) },
                {
                  m: (policies.get(policy) ?? [])
                    .sort(([a], [b]) => canonical(a, b))
                    .map(([name, quantity]) => [
                      { b: hexToBytes(name) },
                      { u: quantity },
                    ]),
                },
              ]),
            },
          ],
        },
      ],
    ],
  };
}

/**
 * Settlement payouts reach the wallet as key-locked outputs carrying a
 * settlement tag datum. They belong to the wallet, but protocol builders fund
 * only from plain outputs. This builds an unsigned self-payment that spends
 * those tagged outputs (plus pure-ADA outputs only if the fee needs them) and
 * returns their whole value, minus the fee, to one plain output at the change
 * address. It mints nothing and needs no script.
 */
export function buildConsolidation(
  request: ConsolidationRequest,
): BuiltPayment {
  const { params } = request;
  const address = hexToBytes(request.changeAddressHex);
  const header = address[0] ?? 0xff;
  if (header >> 4 > 7 || (header & 0x0f) !== 0)
    throw new CborError("Change address is not a test payment address.");
  const own = decodeTransaction(
    bytesToHex(
      encodeCbor({
        a: [
          {
            m: [
              [{ u: 0 }, { a: [] }],
              [{ u: 1 }, { a: [output(address, 0n)] }],
              [{ u: 2 }, { u: 0 }],
            ],
          },
          { m: [] },
          { t: true },
          { t: null },
        ],
      }),
    ),
  ).outputs[0]?.address;
  const skip = new Set((request.exclude ?? []).map(refId));
  const mine = request.utxos.filter(
    (u) =>
      u.output.address === own &&
      !u.output.referenceScriptHash &&
      !skip.has(refId(u.ref)),
  );
  const tagged = mine
    .filter((u) => u.output.datum?.kind === "inline")
    .sort(byRef)
    .slice(0, 20);
  if (tagged.length === 0)
    throw new RangeError("The wallet holds no tagged payout outputs to move.");
  const pure = mine
    .filter((u) => !u.output.datum && u.output.assets.length === 0)
    .sort((a, b) =>
      BigInt(b.output.lovelace) > BigInt(a.output.lovelace) ? 1 : -1,
    );
  const lower = request.tipSlot;
  const upper = request.tipSlot + (request.ttlSlots ?? 900);
  for (let extra = 0; extra <= Math.min(pure.length, 2); extra++) {
    const chosen = [...tagged, ...pure.slice(0, extra)].sort(byRef);
    const assets = new Map<string, bigint>();
    let total = 0n;
    for (const u of chosen) {
      total += BigInt(u.output.lovelace);
      for (const a of u.output.assets)
        assets.set(a.unit, (assets.get(a.unit) ?? 0n) + BigInt(a.quantity));
    }
    const floor =
      (160n +
        BigInt(
          encodeCbor(valueOutput(address, 0xffffffffffn, assets)).length,
        )) *
      params.coinsPerUtxoByte;
    let fee = 200_000n;
    for (let round = 0; round < 4; round++) {
      const lovelace = total - fee;
      if (lovelace < floor) break;
      const body = encodeCbor({
        m: [
          [
            { u: 0 },
            {
              a: chosen.map((u) => ({
                a: [{ b: hexToBytes(u.ref.txHash) }, { u: u.ref.outputIndex }],
              })),
            },
          ],
          [{ u: 1 }, { a: [valueOutput(address, lovelace, assets)] }],
          [{ u: 2 }, { u: fee }],
          [{ u: 3 }, { u: upper }],
          [{ u: 8 }, { u: lower }],
          [{ u: 15 }, { u: 0 }],
        ],
      });
      const tx = encodeCbor({
        a: [{ raw: body }, { m: [] }, { t: true }, { t: null }],
      });
      const needed =
        params.minFeeA * BigInt(tx.length + ONE_WITNESS_BYTES) + params.minFeeB;
      if (needed <= fee && fee - needed < 2_000n) {
        if (tx.length + ONE_WITNESS_BYTES > params.maxTxSize)
          throw new RangeError("Transaction too large.");
        return {
          cbor: bytesToHex(tx),
          intent: {
            networkId: 0,
            inputs: chosen.map((u) => u.ref),
            outputs: [
              {
                address: own as string,
                lovelace: lovelace.toString(),
                assets: [...assets].map(([unit, quantity]) => ({
                  unit,
                  quantity: quantity.toString(),
                })),
              },
            ],
            mint: [],
            maxFee: fee.toString(),
            collateral: [],
            requiredSigners: [],
            validity: { lowerSlot: lower, upperSlot: upper },
          },
        };
      }
      fee = needed;
    }
  }
  throw new RangeError(
    "The wallet has too little ADA to move its tagged payouts and pay the fee.",
  );
}

/**
 * Attach a verified wallet witness set to the unsigned transaction without
 * re-encoding the body, so the signed bytes hash to the approved body hash.
 */
export function attachWitnesses(
  unsignedCbor: string,
  witnessSetHex: string,
): string {
  const raw = hexToBytes(unsignedCbor);
  const root = decodeCbor(raw);
  if (root.kind !== "array" || root.items.length !== 4)
    throw new CborError("Unexpected transaction.");
  const [body, existing, valid, aux] = root.items;
  if (!body || !valid || !aux || existing?.kind !== "map")
    throw new CborError("Unexpected transaction.");
  const keyOf = (item: CborItem) =>
    item.kind === "uint" ? Number(item.value) : -1;
  // The builder's own witnesses (scripts, datums, redeemers) stay byte for
  // byte: the script data hash in the body covers them. Only key witnesses
  // may be added, and only to a body that has none yet.
  if (existing.entries.some(([k]) => keyOf(k) === 0))
    throw new CborError(
      "Only an unsigned transaction can receive wallet witnesses.",
    );
  const wallet = hexToBytes(witnessSetHex);
  const added = decodeCbor(wallet);
  if (
    added.kind !== "map" ||
    added.entries.length !== 1 ||
    keyOf(added.entries[0]![0]) !== 0
  )
    throw new CborError("The wallet returned more than key witnesses.");
  const span = (item: CborItem, from: Uint8Array) => ({
    raw: from.subarray(item.start, item.end),
  });
  const entries: [Encodable, Encodable][] = [
    [{ u: 0 }, span(added.entries[0]![1], wallet)],
    ...existing.entries.map(
      ([k, v]) => [span(k, raw), span(v, raw)] as [Encodable, Encodable],
    ),
  ];
  entries.sort((a, b) => keyOfRaw(a[0]) - keyOfRaw(b[0]));
  const signed = encodeCbor({
    a: [span(body, raw), { m: entries }, span(valid, raw), span(aux, raw)],
  });
  return bytesToHex(signed);
}

/** Witness-set keys are small unsigned integers. */
function keyOfRaw(item: Encodable): number {
  if ("u" in item) return Number(item.u);
  if ("raw" in item) {
    const k = decodeCbor(item.raw);
    if (k.kind === "uint") return Number(k.value);
  }
  return Number.MAX_SAFE_INTEGER;
}
