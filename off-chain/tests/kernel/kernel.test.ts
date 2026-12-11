import { readFileSync, writeFileSync } from "node:fs";
import type { UTxO } from "@meshsdk/common";
import { serializePlutusScript } from "@meshsdk/core";
import {
  CredentialType,
  deserializeTx,
  EnterpriseAddress,
  Hash28ByteBase16,
  NetworkId,
  normalizePlutusScript,
  resolveTxHash,
  Slot,
  type TransactionBody,
  toScriptRef,
} from "@meshsdk/core-cst";
import { describe, expect, it } from "vitest";
import abi from "../../../tests/fixtures/abi/v1.json" with { type: "json" };
import tagVectors from "../../../tests/fixtures/kernel/tag-hashes.json" with {
  type: "json",
};
import {
  decodeAbi,
  tagCodec,
  taggedOutputTag,
  tagHash,
} from "../../src/codec/index.js";
import { getBundledValidators } from "../../src/contract.js";
import { referenceKey } from "../../src/query/index.js";
import {
  buildTransaction,
  inspectTx,
  type LedgerReader,
  type TransactionPlan,
} from "../../src/tx/index.js";
import { minimumAda, sdkOutput } from "../../src/tx/value.js";

const account = (byte: string) =>
  EnterpriseAddress.fromCredentials(NetworkId.Testnet, {
    type: CredentialType.KeyHash,
    hash: Hash28ByteBase16(byte.repeat(28)),
  })
    .toAddress()
    .toBech32();
const payer = account("11");
const payee = account("22");
const unrelated = account("33");
const reference = { txHash: "a1".repeat(32), outputIndex: 2 };
const asset = `${"dd".repeat(28)}aa`;
const ada = (quantity: bigint) => ({ unit: "lovelace", quantity });
const tag = tagVectors[0];
if (!tag) throw new Error("Missing tag fixture.");
const tagCbor = tag.cbor;

function fixture(overrides: Partial<LedgerReader> = {}) {
  const item: UTxO = {
    input: reference,
    output: {
      address: payer,
      amount: [
        { unit: "lovelace", quantity: "12000000" },
        { unit: asset, quantity: "25" },
      ],
    },
  };
  const provider: LedgerReader = {
    chain: {
      network: "devnet",
      fingerprint: "42".repeat(32),
      slotLengthMs: 1000,
    },
    async verifyIdentity() {},
    async getTip() {
      return {
        hash: "01".repeat(32),
        height: 55,
        slot: 100,
        time: 1_796_631_223,
      };
    },
    async getProtocolParameters() {
      return {
        maxTxSize: 16384,
        maxValSize: 5000,
        coinsPerUtxoByte: 4310n,
        maxTxExMem: 17_500_000n,
        maxTxExSteps: 10_000_000_000n,
        collateralPercent: 150,
        maxCollateralInputs: 3,
        minFeeA: 44n,
        minFeeB: 155_381n,
        costModels: [],
      };
    },
    async getUtxoByRef(ref) {
      return referenceKey(ref) === referenceKey(item.input) ? item : null;
    },
    async getScriptRef() {
      return null;
    },
    async evaluateTx() {
      return [];
    },
    ...overrides,
  };
  const plan: TransactionPlan = {
    chain: provider.chain,
    validity: { lowerSlot: 100, upperSlot: 120 },
    lockedInputs: [],
    funding: [reference],
    collateral: [],
    changeAddress: payer,
    outputs: [
      {
        address: payee,
        value: [{ unit: asset, quantity: 7n }],
        datum: { kind: "inline", cbor: tagCbor },
        maxTopUp: 2_500_000n,
      },
    ],
    mint: [],
    mintPolicies: [],
    requiredSigners: ["11".repeat(28)],
    maxFee: 300_000n,
    maxCollateral: 0n,
  };
  return { plan, provider };
}

function mutated(
  cbor: string,
  change: (body: TransactionBody) => void,
): string {
  const tx = deserializeTx(cbor);
  const body = tx.body();
  change(body);
  tx.setBody(body);
  return tx.toCbor();
}

describe("CIP-57 Mesh codecs", () => {
  it("round-trips existing datum, spend and mint vectors and rejects unknown constructors", () => {
    for (const { root, cbor } of abi.vectors) {
      if (root === "datum" || root === "spend" || root === "mint") {
        expect(decodeAbi(root, cbor)).toBeDefined();
      }
    }
    for (const root of ["datum", "spend", "mint"] as const) {
      expect(() => decodeAbi(root, "d9050180")).toThrow();
    }
    for (const { cbor, hash } of tagVectors) {
      const decoded = taggedOutputTag(cbor);
      expect(tagCodec(decoded)).toBe(cbor);
      expect(tagHash(decoded)).toBe(hash);
    }
  });
});

describe("unsigned transaction kernel", () => {
  it("pins exact CBOR and pays for minimum ADA and fees from wallet funding", async () => {
    const { plan, provider } = fixture();
    const built = await buildTransaction(plan, provider);
    const { bodyCbor, bodyHash, outputs, fee, mint } = built.inspection;
    expect(resolveTxHash(built.unsignedCbor)).toBe(bodyHash);
    expect(built.verify(built.unsignedCbor)).toEqual(
      inspectTx(built.unsignedCbor),
    );
    expect(mint).toEqual([]);
    expect(built.evaluation).toEqual([]);
    expect(built.requiredWitnesses).toEqual(["11".repeat(28)]);
    const funded = outputs[0];
    const change = outputs[1];
    if (!funded || !change) throw new Error("Missing output.");
    const added = minimumAda(sdkOutput(funded), 4310n);
    expect(built.outputFunding).toEqual([added]);
    expect(funded.value).toContainEqual(ada(added));
    expect(change.address).toBe(payer);
    expect(change.value).toContainEqual(ada(12_000_000n - fee - added));
    expect(change.value).toContainEqual({ unit: asset, quantity: 18n });
    expect(fee).toBe(44n * BigInt(built.expectedSignedSize) + 155_381n);
    const golden = new URL(
      "../../../tests/fixtures/kernel/unsigned.json",
      import.meta.url,
    );
    const serialized = `${JSON.stringify({ unsigned: built.unsignedCbor, bodyCbor, bodyHash, fee: fee.toString(), minimumAda: added.toString() }, null, 2)}\n`;
    if (process.env.SHIELD_WRITE_KERNEL_GOLDEN === "1")
      writeFileSync(golden, serialized);
    else
      expect(readFileSync(golden, "utf8").replaceAll("\r\n", "\n")).toBe(
        serialized,
      );
  });

  it.each([
    "recipient",
    "asset",
    "amount",
    "tag",
    "change",
    "fee",
    "time",
    "mint",
    "missing output",
  ])("rejects a decoded %s mutation before signing", async (kind) => {
    const { plan, provider } = fixture();
    const built = await buildTransaction(plan, provider);
    const changed = mutated(built.unsignedCbor, (body) => {
      const [target, change] = built.inspection.outputs;
      if (!target || !change) throw new Error("Missing test output.");
      switch (kind) {
        case "recipient":
          body.setOutputs([
            sdkOutput({ ...target, address: unrelated }),
            sdkOutput(change),
          ]);
          break;
        case "asset":
          body.setOutputs([
            sdkOutput({
              ...target,
              value: target.value.map((item) =>
                item.unit === asset
                  ? { ...item, unit: `${"cc".repeat(28)}aa` }
                  : item,
              ),
            }),
            sdkOutput(change),
          ]);
          break;
        case "amount":
          body.setOutputs([
            sdkOutput({
              ...target,
              value: target.value.map((item) =>
                item.unit === asset ? { ...item, quantity: 8n } : item,
              ),
            }),
            sdkOutput(change),
          ]);
          break;
        case "tag":
          body.setOutputs([
            sdkOutput({ ...target, datum: { kind: "inline", cbor: "d87980" } }),
            sdkOutput(change),
          ]);
          break;
        case "change":
          body.setOutputs([
            sdkOutput(target),
            sdkOutput({ ...change, address: unrelated }),
          ]);
          break;
        case "fee":
          body.setFee(body.fee() + 1n);
          break;
        case "time":
          body.setTtl(Slot(121));
          break;
        case "mint": {
          const token = sdkOutput(target).amount().multiasset();
          if (!token) throw new Error("Missing test token.");
          body.setMint(token);
          break;
        }
        case "missing output":
          body.setOutputs([sdkOutput(target)]);
          break;
        default:
          throw new Error("Unknown mutation.");
      }
    });
    expect(changed).not.toBe(built.unsignedCbor);
    expect(() => built.verify(changed)).toThrow();
  });

  it("rejects insufficient authorized top-up, an unsafe fee cap and a different ledger", async () => {
    const { plan, provider } = fixture();
    const first = plan.outputs[0];
    if (!first) throw new Error("Missing test output.");
    await expect(
      buildTransaction(
        { ...plan, outputs: [{ ...first, maxTopUp: 0n }] },
        provider,
      ),
    ).rejects.toThrow(/minimum ADA/);
    await expect(
      buildTransaction({ ...plan, maxFee: 160_000n }, provider),
    ).rejects.toThrow(/approved cap/);
    await expect(
      buildTransaction(
        { ...plan, chain: { ...plan.chain, fingerprint: "45".repeat(32) } },
        provider,
      ),
    ).rejects.toThrow(/another ledger/);
  });

  it("rejects duplicate roles, spent inputs and unexpected evaluation purposes", async () => {
    const { plan, provider } = fixture();
    await expect(
      buildTransaction({ ...plan, collateral: [reference] }, provider),
    ).rejects.toThrow(/overlap/);
    await expect(
      buildTransaction(plan, {
        ...provider,
        async getUtxoByRef() {
          return null;
        },
      }),
    ).rejects.toThrow(/spent/);
    await expect(
      buildTransaction(plan, {
        ...provider,
        async evaluateTx() {
          return [{ tag: "MINT", index: 0, budget: { mem: 1, steps: 1 } }];
        },
      }),
    ).rejects.toThrow(/Unexpected evaluation/);
  });
});

describe("protected balances and phase-2 collateral", () => {
  function scripted() {
    const { provider: original, plan: base } = fixture();
    const code = normalizePlutusScript(
      getBundledValidators().redeem,
      "DoubleCBOR",
    );
    const script = toScriptRef({ version: "V3", code });
    const address = serializePlutusScript(
      { version: "V3", code },
      undefined,
      0,
    ).address;
    const source = { txHash: "a0".repeat(32), outputIndex: 0 };
    const collateral = { txHash: "a2".repeat(32), outputIndex: 0 };
    const locked: UTxO = {
      input: source,
      output: {
        address,
        amount: [{ unit: "lovelace", quantity: "3000000" }],
        plutusData: "d87980",
      },
    };
    const payerCollateral: UTxO = {
      input: collateral,
      output: {
        address: payer,
        amount: [{ unit: "lovelace", quantity: "6000000" }],
      },
    };
    const plan: TransactionPlan = {
      ...base,
      lockedInputs: [
        {
          ref: source,
          address,
          value: [ada(3_000_000n)],
          datum: { kind: "inline", cbor: "d87980" },
          witness: {
            source: { kind: "direct", script: script.toCbor() },
            redeemer: "d87980",
          },
        },
      ],
      collateral: [collateral],
      outputs: [{ address: payee, value: [ada(3_000_000n)] }],
      maxFee: 500_000n,
      maxCollateral: 1_000_000n,
    };
    const provider: LedgerReader = {
      ...original,
      async getUtxoByRef(ref) {
        if (referenceKey(ref) === referenceKey(source)) return locked;
        if (referenceKey(ref) === referenceKey(collateral))
          return payerCollateral;
        return original.getUtxoByRef(ref);
      },
      async getProtocolParameters() {
        return {
          ...(await original.getProtocolParameters()),
          priceMem: "0.0577",
          priceStep: "0.0000721",
          costModels: [[], [], Array.from({ length: 350 }, () => 1)],
        };
      },
      async evaluateTx() {
        return [{ tag: "SPEND", index: 0, budget: { mem: 700, steps: 9000 } }];
      },
    };
    return { plan, provider, collateral };
  }

  it("preserves the entire locked value and keeps distinct phase-2 collateral", async () => {
    const { plan, provider, collateral } = scripted();
    const built = await buildTransaction(plan, provider);
    const view = built.inspection;
    const total = (view.fee * 150n + 99n) / 100n;
    expect(view.totalCollateral).toBe(total);
    expect(view.collateral).toEqual([collateral]);
    expect(view.collateralReturn).toMatchObject({
      address: payer,
      value: [ada(6_000_000n - total)],
    });
    expect(view.outputs[0]?.value).toEqual([ada(3_000_000n)]);
    expect(built.evaluation).toEqual([
      { purpose: "SPEND:0", mem: 700n, steps: 9000n },
    ]);
    const changed = mutated(built.unsignedCbor, (body) =>
      body.setTotalCollateral(1n),
    );
    expect(() => built.verify(changed)).toThrow(/collateral/);
  });

  it("rejects diverting locked ADA even if there is an approved wallet top-up", async () => {
    const { plan, provider } = scripted();
    await expect(
      buildTransaction(
        {
          ...plan,
          outputs: [
            { address: payee, value: [ada(800_000n)], maxTopUp: 3_000_000n },
          ],
        },
        provider,
      ),
    ).rejects.toThrow(/Locked or newly minted value/);
    await expect(
      buildTransaction({ ...plan, maxCollateral: 1n }, provider),
    ).rejects.toThrow(/collateral.*cap/);
  });
});
