import { readFileSync, writeFileSync } from "node:fs";
import {
  approvalCovers,
  approveBody,
  attachWitnesses,
  buildConsolidation,
  buildSelfPayment,
  bytesToHex,
  compareIntent,
  decodeCbor,
  decodeTransaction,
  encodeAddress,
  hexToBytes,
  verifyWitnessSet,
  type XRay,
} from "@cushionlend/shared/xray";
import { DatumKind, deserializeTx } from "@meshsdk/core-cst";
import { afterAll, describe, expect, it } from "vitest";

const fixtures = JSON.parse(
  readFileSync(
    new URL(
      "../../../tests/fixtures/xray/preprod-transactions.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as {
  network: string;
  source: string;
  transactions: { txHash: string; blockHash: string; cbor: string }[];
};

// With XRAY_PARITY_REPORT set, the suite writes a per-transaction parity
// report of what it compared (public chain data only).
const report: Record<string, unknown>[] = [];
afterAll(() => {
  const out = process.env.XRAY_PARITY_REPORT;
  if (!out) return;
  writeFileSync(
    out,
    `${JSON.stringify(
      {
        network: fixtures.network,
        source: fixtures.source,
        reference: "@meshsdk/core-cst deserializer",
        comparedFields: [
          "bodyHash",
          "networkId",
          "fee",
          "validity",
          "inputs",
          "referenceInputs",
          "collateral",
          "requiredSigners",
          "mint",
          "totalCollateral",
          "outputs (address, lovelace, assets, datum, reference script)",
        ],
        transactions: report.length,
        matched: report.filter((r) => r.matched).length,
        rows: report,
      },
      null,
      2,
    )}\n`,
  );
});

/** Reference view built with the Mesh/Cardano SDK deserializer. */
function meshView(cbor: string) {
  const tx = deserializeTx(cbor);
  const body = tx.body();
  const refs = (
    inputs?: readonly { transactionId(): string; index(): bigint }[],
  ) =>
    (inputs ?? []).map((i) => ({
      txHash: i.transactionId(),
      outputIndex: Number(i.index()),
    }));
  const assets = (map?: Map<string, bigint>) =>
    [...(map ?? new Map())]
      .map(([unit, quantity]) => ({ unit, quantity: quantity.toString() }))
      .sort((a, b) => (a.unit < b.unit ? -1 : 1));
  return {
    bodyHash: tx.getId(),
    networkId: body.networkId(),
    fee: body.fee().toString(),
    lowerSlot: body.validityStartInterval(),
    upperSlot: body.ttl(),
    inputs: refs(body.inputs().values()),
    referenceInputs: refs(body.referenceInputs()?.values()),
    collateral: refs(body.collateral()?.values()),
    requiredSigners: (body.requiredSigners()?.values() ?? [])
      .map((k) => k.value())
      .sort(),
    mint: assets(body.mint()),
    totalCollateral: body.totalCollateral()?.toString(),
    outputs: body.outputs().map((out) => {
      const datum = out.datum();
      return {
        address: out.address().toBech32(),
        lovelace: out.amount().coin().toString(),
        assets: assets(out.amount().multiasset()),
        datum:
          datum?.kind() === DatumKind.InlineData
            ? { kind: "inline", cbor: datum.asInlineData()?.toCbor() }
            : datum?.kind() === DatumKind.DataHash
              ? { kind: "hash", hash: datum.asDataHash() }
              : undefined,
        referenceScriptHash: out.scriptRef()?.hash(),
      };
    }),
  };
}

function xrayView(x: XRay) {
  return {
    bodyHash: x.bodyHash,
    networkId: x.networkId,
    fee: x.fee,
    lowerSlot: x.validity.lowerSlot,
    upperSlot: x.validity.upperSlot,
    inputs: x.inputs,
    referenceInputs: x.referenceInputs,
    collateral: x.collateral,
    requiredSigners: x.requiredSigners,
    mint: x.mint,
    totalCollateral: x.totalCollateral,
    outputs: x.outputs.map((o) => ({
      address: o.address,
      lovelace: o.lovelace,
      assets: o.assets,
      datum: o.datum,
      referenceScriptHash: o.referenceScriptHash,
    })),
  };
}

/** Witness set CBOR of a signed transaction (the second array element). */
function witnessSet(cbor: string) {
  const bytes = hexToBytes(cbor);
  const root = decodeCbor(bytes);
  if (root.kind !== "array") throw new Error("bad tx");
  const w = root.items[1];
  if (!w) throw new Error("no witness");
  return bytesToHex(bytes.subarray(w.start, w.end));
}

/** Keep only the vkey witnesses (key 0), as a CIP-30 signTx response would. */
function vkeyOnly(witnessHex: string) {
  const bytes = hexToBytes(witnessHex);
  const root = decodeCbor(bytes);
  if (root.kind !== "map") throw new Error("bad witness set");
  const entry = root.entries.find(([k]) => k.kind === "uint" && k.value === 0n);
  if (!entry) return null;
  return `a100${bytesToHex(bytes.subarray(entry[1].start, entry[1].end))}`;
}

describe("Transaction X-Ray parity on confirmed Preprod transactions", () => {
  it("has a meaningful real-chain sample", () => {
    expect(fixtures.transactions.length).toBeGreaterThanOrEqual(30);
  });

  for (const { txHash, cbor } of fixtures.transactions) {
    it(`decodes ${txHash.slice(0, 16)} identically to the SDK and verifies its witnesses`, () => {
      const xray = decodeTransaction(cbor);
      expect(xray.bodyHash).toBe(txHash);
      expect(xrayView(xray)).toEqual(
        JSON.parse(JSON.stringify(meshView(cbor))),
      );
      expect(xray.unrecognizedFields).toEqual([]);
      expect(xray.isValid).toBe(true);
      const vkeys = vkeyOnly(witnessSet(cbor));
      let verified = 0;
      if (vkeys) {
        const witnesses = verifyWitnessSet(vkeys, xray.bodyHash);
        expect(witnesses.map((w) => w.keyHash).sort()).toEqual(
          xray.witnessSigners,
        );
        verified = witnesses.length;
      }
      report.push({
        txHash,
        inputs: xray.inputs.length,
        referenceInputs: xray.referenceInputs.length,
        collateral: xray.collateral.length,
        outputs: xray.outputs.length,
        inlineDatums: xray.outputs.filter((o) => o.datum?.kind === "inline")
          .length,
        referenceScripts: xray.outputs.filter((o) => o.referenceScriptHash)
          .length,
        mintedOrBurned: xray.mint.length,
        requiredSigners: xray.requiredSigners.length,
        validity: xray.validity,
        verifiedWitnesses: verified,
        matched: true,
      });
    });
  }
});

describe("X-Ray rejects altered bodies and foreign witnesses", () => {
  const [first, second] = fixtures.transactions;
  if (!first || !second) throw new Error("Missing transaction fixtures.");
  const xray = decodeTransaction(first.cbor);
  const intent = {
    networkId: 0 as const,
    inputs: xray.inputs,
    outputs: xray.outputs,
    mint: xray.mint,
    maxFee: xray.fee,
    collateral: xray.collateral,
    requiredSigners: xray.requiredSigners,
    validity: {
      lowerSlot: xray.validity.lowerSlot ?? 0,
      upperSlot: xray.validity.upperSlot ?? 0,
    },
  };

  it("approves only an exact match and binds the approval to the body hash", () => {
    expect(compareIntent(xray, intent)).toEqual([]);
    const approval = approveBody(xray, []);
    expect(approvalCovers(approval, xray)).toBe(true);
    expect(approvalCovers(approval, decodeTransaction(second.cbor))).toBe(
      false,
    );
  });

  it("detects one changed output amount and voids the approval", () => {
    const original = xray.outputs[0]?.lovelace ?? "0";
    const hex = BigInt(original).toString(16);
    const bytes = hexToBytes(first.cbor);
    // Locate the first output's coin encoding and change it by one lovelace.
    const target = hex.length % 2 ? `0${hex}` : hex;
    const at = first.cbor.indexOf(target);
    expect(at).toBeGreaterThan(0);
    const altered =
      first.cbor.slice(0, at) +
      (BigInt(`0x${target}`) + 1n).toString(16).padStart(target.length, "0") +
      first.cbor.slice(at + target.length);
    expect(altered).not.toBe(first.cbor);
    expect(bytes.length).toBe(hexToBytes(altered).length);
    const changed = decodeTransaction(altered);
    expect(changed.bodyHash).not.toBe(xray.bodyHash);
    const mismatches = compareIntent(changed, intent);
    expect(mismatches.map((m) => m.field)).toContain("outputs");
    expect(() => approveBody(changed, mismatches)).toThrow();
    expect(approvalCovers(approveBody(xray, []), changed)).toBe(false);
  });

  it("refuses to merge a witness made for another body", () => {
    const foreign = vkeyOnly(witnessSet(second.cbor));
    expect(foreign).not.toBeNull();
    expect(() => verifyWitnessSet(foreign as string, xray.bodyHash)).toThrow(
      /does not sign this transaction body/,
    );
  });

  it("flags wrong network, extra fee and shifted validity", () => {
    const fields = compareIntent(
      {
        ...xray,
        networkId: 1,
        fee: (BigInt(xray.fee) + 1n).toString(),
        validity: {
          ...xray.validity,
          upperSlot: (xray.validity.upperSlot ?? 0) + 1,
        },
      },
      intent,
    ).map((m) => m.field);
    expect(fields).toEqual(
      expect.arrayContaining(["networkId", "fee", "validity.upperSlot"]),
    );
  });

  it("rejects truncated and trailing CBOR", () => {
    expect(() => decodeTransaction(first.cbor.slice(0, -2))).toThrow();
    expect(() => decodeTransaction(`${first.cbor}00`)).toThrow();
  });
});

describe("Self-payment builder", () => {
  const seed = new Uint8Array(32).fill(7);
  const params = {
    minFeeA: 44n,
    minFeeB: 155381n,
    coinsPerUtxoByte: 4310n,
    maxTxSize: 16384,
  };

  async function signed(cbor: string) {
    const { ed25519 } = await import("@noble/curves/ed25519.js");
    const xray = decodeTransaction(cbor);
    const vkey = ed25519.getPublicKey(seed);
    const sig = ed25519.sign(hexToBytes(xray.bodyHash), seed);
    const witness = `a10081825820${bytesToHex(vkey)}5840${bytesToHex(sig)}`;
    expect(verifyWitnessSet(witness, xray.bodyHash)).toHaveLength(1);
    return attachWitnesses(cbor, witness);
  }

  it("encodes exactly the stated intent, which the SDK reads back identically", async () => {
    const address = `60${"ab".repeat(28)}`;
    const utxos = [5_000_000n, 40_000_000n, 9_000_000n].map((lovelace, i) => ({
      ref: { txHash: String(i).repeat(64), outputIndex: i },
      output: {
        address: encodeAddress(hexToBytes(address)),
        lovelace: lovelace.toString(),
        assets: [],
      },
    }));
    const built = buildSelfPayment({
      utxos,
      changeAddressHex: address,
      amount: 2_000_000n,
      tipSlot: 141_000_000,
      params,
    });
    const xray = decodeTransaction(built.cbor);
    expect(compareIntent(xray, built.intent)).toEqual([]);
    expect(xray.inputs).toEqual([{ txHash: "1".repeat(64), outputIndex: 1 }]);
    const sdk = meshView(built.cbor);
    expect(sdk.outputs.map((o) => [o.address, o.lovelace])).toEqual(
      built.intent.outputs.map((o) => [o.address, o.lovelace]),
    );
    expect(sdk.fee).toBe(built.intent.maxFee);
    const signedCbor = await signed(built.cbor);
    expect(decodeTransaction(signedCbor).bodyHash).toBe(xray.bodyHash);
    expect(deserializeTx(signedCbor).getId()).toBe(xray.bodyHash);
    const minimum =
      params.minFeeA * BigInt(signedCbor.length / 2) + params.minFeeB;
    expect(BigInt(xray.fee) >= minimum).toBe(true);
    expect(BigInt(xray.fee) - minimum < 2_000n).toBe(true);
    const total =
      BigInt(xray.outputs[0]?.lovelace ?? 0) +
      BigInt(xray.outputs[1]?.lovelace ?? 0) +
      BigInt(xray.fee);
    expect(total).toBe(40_000_000n);
  });

  it("never spends token-bearing, datum or reference-script outputs and refuses dust", () => {
    const address = `60${"cd".repeat(28)}`;
    const bech = encodeAddress(hexToBytes(address));
    const utxos = [
      {
        ref: { txHash: "a".repeat(64), outputIndex: 0 },
        output: {
          address: bech,
          lovelace: "90000000",
          assets: [{ unit: "ff".repeat(28), quantity: "1" }],
        },
      },
      {
        ref: { txHash: "b".repeat(64), outputIndex: 0 },
        output: {
          address: bech,
          lovelace: "90000000",
          assets: [],
          datum: { kind: "hash" as const, hash: "00".repeat(32) },
        },
      },
    ];
    expect(() =>
      buildSelfPayment({
        utxos,
        changeAddressHex: address,
        amount: 2_000_000n,
        tipSlot: 1,
        params,
      }),
    ).toThrow(/no ADA-only outputs/);
    expect(() =>
      buildSelfPayment({
        utxos,
        changeAddressHex: address,
        amount: 1n,
        tipSlot: 1,
        params,
      }),
    ).toThrow(/at least/);
  });

  it("refuses to attach witnesses to an already signed transaction", async () => {
    const first = fixtures.transactions[0];
    if (!first) throw new Error("Missing transaction fixtures.");
    expect(() => attachWitnesses(first.cbor, "a0")).toThrow(/unsigned/);
  });
});

describe("Payout consolidation builder", () => {
  const seed = new Uint8Array(32).fill(9);
  const params = {
    minFeeA: 44n,
    minFeeB: 155381n,
    coinsPerUtxoByte: 4310n,
    maxTxSize: 16384,
  };
  const address = `60${"ef".repeat(28)}`;
  const bech = encodeAddress(hexToBytes(address));
  const tusdm = `${"c0".repeat(28)}74555344`;
  const other = `${"0a".repeat(28)}`;
  const tag = { kind: "inline" as const, cbor: "d8799f4100ff" };
  const tagged = (
    i: number,
    lovelace: string,
    assets: { unit: string; quantity: string }[],
  ) => ({
    ref: { txHash: String(i).repeat(64), outputIndex: i },
    output: { address: bech, lovelace, assets, datum: tag },
  });

  it("moves every tagged payout, whole, into one plain output the SDK reads back", async () => {
    const utxos = [
      tagged(1, "1280000", [{ unit: tusdm, quantity: "100" }]),
      tagged(2, "1280000", [
        { unit: tusdm, quantity: "100" },
        { unit: other, quantity: "3" },
      ]),
      tagged(3, "4761904", []),
      {
        ref: { txHash: "4".repeat(64), outputIndex: 0 },
        output: { address: bech, lovelace: "50000000", assets: [] },
      },
      {
        ref: { txHash: "5".repeat(64), outputIndex: 0 },
        output: {
          address: encodeAddress(hexToBytes(`60${"12".repeat(28)}`)),
          lovelace: "1500000",
          assets: [],
          datum: tag,
        },
      },
    ];
    const built = buildConsolidation({
      utxos,
      changeAddressHex: address,
      tipSlot: 141_000_000,
      params,
    });
    const xray = decodeTransaction(built.cbor);
    expect(compareIntent(xray, built.intent)).toEqual([]);
    expect(xray.inputs.map((r) => r.txHash[0])).toEqual(["1", "2", "3"]);
    expect(xray.outputs).toHaveLength(1);
    expect(xray.outputs[0]?.datum).toBeUndefined();
    expect(BigInt(xray.outputs[0]?.lovelace ?? 0) + BigInt(xray.fee)).toBe(
      7_321_904n,
    );
    const sdk = meshView(built.cbor);
    expect(sdk.outputs[0]?.address).toBe(bech);
    expect(sdk.outputs[0]?.assets).toEqual([
      { unit: other, quantity: "3" },
      { unit: tusdm, quantity: "200" },
    ]);
    expect(sdk.mint).toEqual([]);
    const { ed25519 } = await import("@noble/curves/ed25519.js");
    const sig = ed25519.sign(hexToBytes(xray.bodyHash), seed);
    const witness = `a10081825820${bytesToHex(ed25519.getPublicKey(seed))}5840${bytesToHex(sig)}`;
    const signedCbor = attachWitnesses(built.cbor, witness);
    expect(deserializeTx(signedCbor).getId()).toBe(xray.bodyHash);
    const minimum =
      params.minFeeA * BigInt(signedCbor.length / 2) + params.minFeeB;
    expect(BigInt(xray.fee) >= minimum).toBe(true);
    expect(BigInt(xray.fee) - minimum < 2_000n).toBe(true);
  });

  it("leaves collateral alone, adds pure ADA only for the fee, and refuses when nothing is tagged", () => {
    const dust = [tagged(1, "1000000", [{ unit: tusdm, quantity: "7" }])];
    const pure = {
      ref: { txHash: "6".repeat(64), outputIndex: 0 },
      output: { address: bech, lovelace: "8000000", assets: [] },
    };
    expect(() =>
      buildConsolidation({
        utxos: dust,
        changeAddressHex: address,
        tipSlot: 1,
        params,
      }),
    ).toThrow(/too little ADA/);
    const topped = buildConsolidation({
      utxos: [...dust, pure],
      changeAddressHex: address,
      tipSlot: 1,
      params,
    });
    expect(topped.intent.inputs.map((r) => r.txHash[0]).sort()).toEqual([
      "1",
      "6",
    ]);
    expect(() =>
      buildConsolidation({
        utxos: [...dust, pure],
        changeAddressHex: address,
        tipSlot: 1,
        params,
        exclude: [dust[0]?.ref as { txHash: string; outputIndex: number }],
      }),
    ).toThrow(/no tagged payout/);
  });
});
