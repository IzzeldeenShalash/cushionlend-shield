import {
  blake2b,
  bytesToHex,
  CborReader,
  DatumKind,
  deserializeTx,
  HexBlob,
  type Transaction,
  type TransactionInput,
  type TransactionOutput,
} from "@meshsdk/core-cst";
import type { TxRef } from "../provider/index.js";
import { referenceKey } from "../query/index.js";
import {
  type BudgetMap,
  expectedIntegrity,
  expectedWitnesses,
  spendingRefs,
} from "./assemble.js";
import type { BalancedPlan } from "./balance.js";
import type { PreparedPlan } from "./plan.js";
import {
  cborItem,
  type OutputSpec,
  paymentAddress,
  sdkOutput,
  units,
} from "./value.js";

const bodyKeys = new Set([
  0n,
  1n,
  2n,
  3n,
  5n,
  8n,
  9n,
  11n,
  13n,
  14n,
  15n,
  16n,
  17n,
  18n,
]);
const witnessKeys = new Set([1n, 4n, 5n, 7n]);

function checkFields(
  bytes: Uint8Array,
  allowed: ReadonlySet<bigint>,
  what: string,
) {
  const reader = new CborReader(HexBlob(bytesToHex(bytes)));
  const count = reader.readStartMap();
  if (count === null || count > allowed.size)
    throw new TypeError(`Unsupported ${what} map.`);
  const seen = new Set<bigint>();
  for (let i = 0; i < count; i++) {
    const key = reader.readUInt();
    if (!allowed.has(key) || seen.has(key))
      throw new TypeError(`Unexpected or duplicate ${what} field.`);
    seen.add(key);
    reader.skipValue();
  }
  reader.readEndMap();
  if (reader.getBytesRemaining()) throw new TypeError(`Trailing ${what} data.`);
}

function readUnsigned(cbor: string) {
  if (cbor.length > 131072)
    throw new RangeError("Transaction CBOR exceeds inspection bound.");
  const reader = new CborReader(HexBlob(cborItem(cbor)));
  if (reader.readStartArray() !== 4)
    throw new TypeError("Expected a Conway unsigned transaction.");
  const body = reader.readEncodedValue();
  checkFields(body, bodyKeys, "body");
  checkFields(reader.readEncodedValue(), witnessKeys, "witness");
  if (!reader.readBoolean())
    throw new TypeError("Transaction is marked invalid.");
  reader.readNull();
  reader.readEndArray();
  if (reader.getBytesRemaining())
    throw new TypeError("Trailing transaction data.");
  const bodyCbor = bytesToHex(body);
  return {
    tx: deserializeTx(cbor),
    bodyCbor,
    bodyHash: blake2b.hash(HexBlob(bodyCbor), 32),
  };
}

function refs(inputs: readonly TransactionInput[] = []): TxRef[] {
  return inputs.map((input) => {
    const ref = {
      txHash: input.transactionId(),
      outputIndex: Number(input.index()),
    };
    referenceKey(ref);
    return ref;
  });
}

function outputView(out: TransactionOutput): OutputSpec {
  const amount = out.amount();
  const value = new Map<string, bigint>(amount.multiasset());
  if (amount.coin() > 0n) value.set("lovelace", amount.coin());
  const address = out.toCore().address;
  paymentAddress(address);
  const datum = out.datum();
  const inline =
    datum?.kind() === DatumKind.InlineData
      ? datum.asInlineData()?.toCbor()
      : undefined;
  const hash =
    datum?.kind() === DatumKind.DataHash ? datum.asDataHash() : undefined;
  return {
    address,
    value: units(value),
    datum:
      inline !== undefined
        ? { kind: "inline", cbor: inline }
        : hash !== undefined
          ? { kind: "hash", hash }
          : undefined,
    referenceScript: out.scriptRef()?.toCbor(),
  };
}

export type TxInspection = {
  readonly bodyCbor: string;
  readonly bodyHash: string;
  readonly networkId: 0;
  readonly lowerSlot: number;
  readonly upperSlot: number;
  readonly fee: bigint;
  readonly inputs: readonly TxRef[];
  readonly referenceInputs: readonly TxRef[];
  readonly collateral: readonly TxRef[];
  readonly totalCollateral?: bigint;
  readonly collateralReturn?: OutputSpec;
  readonly signers: readonly string[];
  readonly mint: OutputSpec["value"];
  readonly withdrawals: readonly (readonly [address: string, amount: bigint])[];
  readonly outputs: readonly OutputSpec[];
  readonly integrity?: string;
};

function snapshot(
  tx: Transaction,
  bodyCbor: string,
  bodyHash: string,
): TxInspection {
  const body = tx.body();
  if (body.networkId() !== 0)
    throw new TypeError("Expected an explicit Cardano test network ID.");
  const lowerSlot = body.validityStartInterval();
  const upperSlot = body.ttl();
  if (
    lowerSlot === undefined ||
    upperSlot === undefined ||
    !Number.isSafeInteger(lowerSlot) ||
    !Number.isSafeInteger(upperSlot) ||
    lowerSlot < 0 ||
    lowerSlot >= upperSlot
  )
    throw new TypeError("Missing bounded validity.");
  const collateralReturn = body.collateralReturn();
  return {
    bodyCbor,
    bodyHash,
    networkId: 0,
    lowerSlot,
    upperSlot,
    inputs: refs(body.inputs().values()),
    referenceInputs: refs(body.referenceInputs()?.values()),
    collateral: refs(body.collateral()?.values()),
    totalCollateral: body.totalCollateral(),
    collateralReturn: collateralReturn && outputView(collateralReturn),
    fee: body.fee(),
    signers: (body.requiredSigners()?.values() ?? [])
      .map((key) => key.value())
      .sort(),
    mint: units(new Map<string, bigint>(body.mint())),
    withdrawals: [...(body.withdrawals() ?? [])],
    outputs: body.outputs().map(outputView),
    integrity: body.scriptDataHash(),
  };
}

export function inspectTx(cbor: string) {
  const { tx, bodyCbor, bodyHash } = readUnsigned(cbor);
  return snapshot(tx, bodyCbor, bodyHash);
}

function same<T>(actual: readonly T[], expected: readonly T[]) {
  return (
    actual.length === expected.length &&
    actual.every((item, index) => item === expected[index])
  );
}

function sameRefs(actual: readonly TxRef[], expected: readonly TxRef[]) {
  return same(
    actual.map(referenceKey).sort(),
    expected.map(referenceKey).sort(),
  );
}

export function verifyUnsigned(
  cbor: string,
  plan: PreparedPlan,
  expected: BalancedPlan,
  budgets: BudgetMap,
) {
  const { tx, bodyCbor, bodyHash } = readUnsigned(cbor);
  const view = snapshot(tx, bodyCbor, bodyHash);
  const body = tx.body();
  const bodyOutputs = body.outputs().map((output) => output.toCbor());
  if (
    !sameRefs(view.inputs, spendingRefs(plan, expected)) ||
    !sameRefs(view.referenceInputs, plan.referenceInputs)
  )
    throw new Error("Unexpected transaction input.");
  if (view.fee !== expected.fee || view.fee > plan.intent.maxFee)
    throw new Error("Unexpected transaction fee.");
  if (
    !sameRefs(
      view.collateral,
      expected.collateral.map(({ ref }) => ref),
    ) ||
    view.totalCollateral !== expected.totalCollateral ||
    body.collateralReturn()?.toCbor() !==
      (expected.collateralReturn &&
        sdkOutput(expected.collateralReturn).toCbor())
  ) {
    throw new Error("Unexpected collateral or collateral return.");
  }
  if (
    view.lowerSlot !== plan.intent.validity.lowerSlot ||
    view.upperSlot !== plan.intent.validity.upperSlot ||
    !same(view.signers, [...plan.intent.requiredSigners].sort())
  )
    throw new Error("Unexpected validity or signer requirement.");
  if (
    !same(
      bodyOutputs,
      expected.outputs.map((spec) => sdkOutput(spec).toCbor()),
    )
  ) {
    throw new Error("Unexpected output, address, asset, datum or change.");
  }
  if (
    view.mint.length !== plan.mint.size ||
    view.mint.some(({ unit, quantity }) => plan.mint.get(unit) !== quantity)
  )
    throw new Error("Unexpected mint or burn.");
  if (
    view.withdrawals.some(([, amount]) => amount !== 0n) ||
    !same(
      view.withdrawals.map(([address]) => address).sort(),
      [...plan.rewardAccounts].sort(),
    )
  )
    throw new Error("Unexpected authorization withdrawal.");
  const witness = expectedWitnesses(plan, expected, budgets);
  if (
    view.integrity !== expectedIntegrity(plan, witness) ||
    tx.witnessSet().toCbor() !== witness.toCbor()
  ) {
    throw new Error(
      "Unexpected script, redeemer, datum witness or integrity hash.",
    );
  }
  return view;
}
