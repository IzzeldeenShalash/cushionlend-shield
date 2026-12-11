import { parseQuantity, quantity } from "@cushionlend/shared";
import type { IEvaluator, UTxO } from "@meshsdk/common";
import { serializeRewardAddress } from "@meshsdk/core";
import { CredentialType, HexBlob, PlutusData, Script } from "@meshsdk/core-cst";
import type {
  ChainTip,
  LocalProtocolParameters,
  TxRef,
} from "../provider/index.js";
import {
  type LiveOutputReader,
  referenceKey,
  requireLiveOutput,
} from "../query/index.js";
import {
  addValue,
  balances,
  cborItem,
  hex,
  type OutputSpec,
  outputsWithMinAda,
  paymentAddress,
  type Units,
} from "./value.js";

export type ChainIdentity = {
  readonly network: "devnet" | "preprod";
  readonly fingerprint: string;
  readonly slotLengthMs: number;
};
export interface LedgerReader extends LiveOutputReader, IEvaluator {
  readonly chain: ChainIdentity;
  verifyIdentity(): Promise<void>;
  getTip(): Promise<ChainTip>;
  getProtocolParameters(): Promise<LocalProtocolParameters>;
  getScriptRef(ref: TxRef): Promise<string | null>;
}

export type PlutusSource =
  | { readonly kind: "direct"; readonly script: string }
  | { readonly kind: "reference"; readonly ref: TxRef; readonly hash: string };
export type PlutusWitness = {
  readonly source: PlutusSource;
  readonly redeemer: string;
};
export type ProtectedSpend = {
  readonly ref: TxRef;
  readonly address: string;
  readonly value: Units;
  readonly attachedScriptHash?: string;
  readonly datum:
    | { readonly kind: "none" }
    | { readonly kind: "inline" | "provided"; readonly cbor: string };
  readonly witness: PlutusWitness;
};
export type MintPolicy = {
  readonly policy: string;
  readonly witness:
    | PlutusWitness
    | { readonly kind: "native"; readonly script: string };
};
export type ScriptWithdrawal = {
  readonly credential: string;
  readonly witness: PlutusWitness;
};

export type TransactionPlan = {
  readonly chain: ChainIdentity;
  readonly validity: { readonly lowerSlot: number; readonly upperSlot: number };
  readonly lockedInputs: readonly ProtectedSpend[];
  readonly funding: readonly TxRef[];
  readonly requiredFunding?: readonly TxRef[];
  /** Live inputs read by the ledger without spending or funding the plan. */
  readonly referenceInputs?: readonly TxRef[];
  readonly collateral: readonly TxRef[];
  readonly changeAddress: string;
  readonly outputs: readonly OutputSpec[];
  readonly mint: Units;
  readonly mintPolicies: readonly MintPolicy[];
  /** Script authorization only, encoded as withdrawals of exactly zero. */
  readonly withdrawals?: readonly ScriptWithdrawal[];
  readonly requiredSigners: readonly string[];
  readonly maxFee: bigint;
  readonly maxCollateral: bigint;
};

export type ResolvedInput = {
  readonly ref: TxRef;
  readonly address: string;
  readonly value: ReadonlyMap<string, bigint>;
  readonly key?: string;
};
export type ResolvedScript = {
  readonly script: Script;
  readonly reference?: TxRef;
};
export type Execution = {
  readonly tag: "SPEND" | "MINT" | "REWARD";
  readonly id: TxRef | string;
  readonly data: string;
  readonly script: ResolvedScript;
};
export type PreparedPlan = {
  readonly intent: TransactionPlan;
  readonly parameters: LocalProtocolParameters;
  readonly locked: readonly ResolvedInput[];
  readonly wallet: readonly ResolvedInput[];
  readonly collateral: readonly ResolvedInput[];
  readonly forced: readonly ResolvedInput[];
  readonly outputs: readonly OutputSpec[];
  readonly need: ReadonlyMap<string, bigint>;
  readonly mint: ReadonlyMap<string, bigint>;
  readonly executions: readonly Execution[];
  readonly rewardAccounts: readonly string[];
  readonly native: readonly Script[];
  readonly datums: readonly string[];
  readonly referenceInputs: readonly TxRef[];
  readonly referenceBytes: number;
};

function utxoValue(utxo: UTxO) {
  return balances(
    utxo.output.amount.map(({ unit, quantity }) => ({
      unit,
      quantity: parseQuantity(quantity),
    })),
  );
}

function paymentCredential(address: string) {
  const decoded = paymentAddress(address);
  return (decoded.asBase() ?? decoded.asEnterprise())?.getPaymentCredential();
}

function walletInput(
  utxo: UTxO,
  approvedAddress: string,
  collateral: boolean,
): ResolvedInput {
  const value = utxoValue(utxo);
  const { address, dataHash, plutusData, scriptHash, scriptRef } = utxo.output;
  const key = paymentCredential(address);
  if (
    !key ||
    key.type !== CredentialType.KeyHash ||
    address !== approvedAddress ||
    dataHash ||
    plutusData ||
    scriptHash ||
    scriptRef ||
    (collateral && (value.size !== 1 || !value.has("lovelace")))
  ) {
    throw new TypeError(
      "Input is outside the approved wallet funding or collateral profile.",
    );
  }
  return { ref: utxo.input, address, value, key: key.hash };
}

function checkBoundary(plan: TransactionPlan, provider: LedgerReader) {
  hex(plan.chain.fingerprint, 32);
  if (
    !["devnet", "preprod"].includes(plan.chain.network) ||
    plan.chain.network !== provider.chain.network ||
    plan.chain.fingerprint !== provider.chain.fingerprint ||
    plan.chain.slotLengthMs !== provider.chain.slotLengthMs ||
    !Number.isSafeInteger(plan.chain.slotLengthMs) ||
    plan.chain.slotLengthMs <= 0
  ) {
    throw new TypeError("Plan is for another ledger.");
  }
  const { lowerSlot, upperSlot } = plan.validity;
  if (
    !Number.isSafeInteger(lowerSlot) ||
    !Number.isSafeInteger(upperSlot) ||
    lowerSlot < 0 ||
    lowerSlot >= upperSlot ||
    (upperSlot - lowerSlot) * plan.chain.slotLengthMs > 120_000
  ) {
    throw new RangeError("Invalid bounded validity interval.");
  }
  const change = paymentCredential(plan.changeAddress);
  if (!change || change.type !== CredentialType.KeyHash)
    throw new TypeError("Change requires a wallet key address.");
  quantity(plan.maxFee);
  quantity(plan.maxCollateral);
  if (
    !plan.outputs.length ||
    plan.outputs.length > 64 ||
    plan.funding.length > 128 ||
    plan.collateral.length > 16 ||
    plan.lockedInputs.length > 20 ||
    (plan.referenceInputs?.length ?? 0) > 20 ||
    plan.mintPolicies.length > 16 ||
    (plan.withdrawals?.length ?? 0) > 16 ||
    plan.requiredSigners.length > 32
  )
    throw new RangeError("Plan exceeds transaction kernel bounds.");
  const refs = [
    ...plan.lockedInputs.map(({ ref }) => ref),
    ...plan.funding,
    ...plan.collateral,
    ...(plan.referenceInputs ?? []),
  ].map(referenceKey);
  if (new Set(refs).size !== refs.length)
    throw new TypeError("Input roles overlap.");
  if (
    new Set(plan.requiredSigners.map((key) => hex(key, 28))).size !==
    plan.requiredSigners.length
  ) {
    throw new TypeError("Duplicate required signer.");
  }
}

export function ensureCurrent(plan: TransactionPlan, tip: ChainTip) {
  if (tip.slot < plan.validity.lowerSlot || tip.slot >= plan.validity.upperSlot)
    throw new RangeError("Plan is outside its live slot interval.");
}

export async function preparePlan(
  request: TransactionPlan,
  provider: LedgerReader,
): Promise<PreparedPlan> {
  const intent = structuredClone(request);
  checkBoundary(intent, provider);
  await provider.verifyIdentity();
  ensureCurrent(intent, await provider.getTip());
  const parameters = await provider.getProtocolParameters();
  if (
    parameters.coinsPerUtxoByte <= 0n ||
    parameters.minFeeA < 0n ||
    parameters.minFeeB < 0n ||
    !Number.isSafeInteger(parameters.maxValSize) ||
    parameters.maxValSize <= 0 ||
    !Number.isSafeInteger(parameters.maxTxSize) ||
    parameters.maxTxSize <= 0
  ) {
    throw new TypeError("Invalid live ledger parameters.");
  }
  const outputs = intent.outputs.map((spec) =>
    outputsWithMinAda(spec, parameters.coinsPerUtxoByte, parameters.maxValSize),
  );
  const mint = balances(intent.mint, true);
  const policies = new Set([...mint.keys()].map((unit) => unit.slice(0, 56)));
  if (
    policies.size !== intent.mintPolicies.length ||
    intent.mintPolicies.some(({ policy }) => !policies.delete(hex(policy, 28)))
  )
    throw new TypeError("Mint policy coverage mismatch.");

  const executions: Execution[] = [];
  const native: Script[] = [];
  const datums = new Set<string>();
  const references = new Map<string, ResolvedScript>();
  const dataReferences = intent.referenceInputs ?? [];
  for (const ref of dataReferences) {
    const { output } = await requireLiveOutput(provider, ref);
    if (output.scriptHash || output.scriptRef)
      throw new TypeError(
        "A data reference cannot carry an unapproved reference script.",
      );
  }
  const occupied = new Set(
    [
      ...intent.lockedInputs.map(({ ref }) => ref),
      ...intent.funding,
      ...intent.collateral,
      ...dataReferences,
    ].map(referenceKey),
  );
  async function script(source: PlutusSource): Promise<ResolvedScript> {
    if (source.kind === "direct") {
      const direct = Script.fromCbor(HexBlob(cborItem(source.script)));
      if (!direct.asPlutusV3())
        throw new TypeError("Expected a Plutus V3 script.");
      return { script: direct };
    }
    const id = referenceKey(source.ref);
    if (occupied.has(id))
      throw new TypeError("Reference and spending input roles overlap.");
    let cached = references.get(id);
    if (!cached) {
      const bytes = await provider.getScriptRef(source.ref);
      if (!bytes) throw new Error("Referenced script is unavailable.");
      const resolved = Script.fromCbor(HexBlob(cborItem(bytes)));
      cached = { script: resolved, reference: source.ref };
      references.set(id, cached);
    }
    if (
      !cached.script.asPlutusV3() ||
      cached.script.hash() !== hex(source.hash, 28)
    )
      throw new Error("Reference script identity mismatch.");
    return cached;
  }

  const locked: ResolvedInput[] = [];
  let attachedScriptBytes = 0;
  for (const item of intent.lockedInputs) {
    const utxo = await requireLiveOutput(provider, item.ref);
    const value = utxoValue(utxo);
    const expected = balances(item.value);
    if (
      utxo.output.address !== item.address ||
      value.size !== expected.size ||
      [...value].some(([unit, amount]) => expected.get(unit) !== amount) ||
      (utxo.output.scriptHash ?? undefined) !== item.attachedScriptHash
    )
      throw new Error("Locked input differs from approved state.");
    if (item.attachedScriptHash) {
      const bytes = await provider.getScriptRef(item.ref);
      if (!bytes) throw new Error("Attached script is unavailable.");
      const attached = Script.fromCbor(HexBlob(cborItem(bytes)));
      if (attached.hash() !== hex(item.attachedScriptHash, 28))
        throw new Error("Attached script identity mismatch.");
      attachedScriptBytes += scriptBytes(attached);
    } else if (utxo.output.scriptRef) {
      throw new Error("Unapproved script on a locked input.");
    }
    const resolved = await script(item.witness.source);
    const credential = paymentCredential(item.address);
    if (
      !credential ||
      credential.type !== CredentialType.ScriptHash ||
      credential.hash !== resolved.script.hash()
    ) {
      throw new Error("Spend script identity mismatch.");
    }
    if (item.datum.kind === "none") {
      if (utxo.output.plutusData || utxo.output.dataHash)
        throw new Error("Unexpected datum on a locked input.");
    } else if (item.datum.kind === "inline") {
      cborItem(item.datum.cbor);
      if (utxo.output.plutusData !== item.datum.cbor)
        throw new Error("Inline input datum changed.");
    } else {
      const data = PlutusData.fromCbor(HexBlob(cborItem(item.datum.cbor)));
      if (utxo.output.plutusData || utxo.output.dataHash !== data.hash())
        throw new Error("Input datum hash mismatch.");
      datums.add(item.datum.cbor);
    }
    locked.push({ ref: item.ref, address: item.address, value });
    executions.push({
      tag: "SPEND",
      id: item.ref,
      data: cborItem(item.witness.redeemer),
      script: resolved,
    });
  }
  for (const { policy, witness } of intent.mintPolicies) {
    if ("kind" in witness) {
      const resolved = Script.fromCbor(HexBlob(cborItem(witness.script)));
      if (!resolved.asNative() || resolved.hash() !== policy)
        throw new Error("Native mint policy mismatch.");
      native.push(resolved);
    } else {
      const resolved = await script(witness.source);
      if (resolved.script.hash() !== policy)
        throw new Error("Mint policy mismatch.");
      executions.push({
        tag: "MINT",
        id: policy,
        data: cborItem(witness.redeemer),
        script: resolved,
      });
    }
  }
  const withdrawals = new Set<string>();
  for (const { credential, witness } of intent.withdrawals ?? []) {
    const hash = hex(credential, 28);
    if (withdrawals.has(hash))
      throw new TypeError("Duplicate authorization withdrawal.");
    withdrawals.add(hash);
    const resolved = await script(witness.source);
    if (resolved.script.hash() !== hash)
      throw new Error("Withdrawal script identity mismatch.");
    executions.push({
      tag: "REWARD",
      id: hash,
      data: cborItem(witness.redeemer),
      script: resolved,
    });
  }
  const wallet: ResolvedInput[] = [];
  for (const ref of intent.funding)
    wallet.push(
      walletInput(
        await requireLiveOutput(provider, ref),
        intent.changeAddress,
        false,
      ),
    );
  const collateral: ResolvedInput[] = [];
  for (const ref of intent.collateral)
    collateral.push(
      walletInput(
        await requireLiveOutput(provider, ref),
        intent.changeAddress,
        true,
      ),
    );
  const forced: ResolvedInput[] = [];
  const mandatory = (intent.requiredFunding ?? []).map(referenceKey);
  if (new Set(mandatory).size !== mandatory.length)
    throw new TypeError("Duplicate required wallet input.");
  for (const key of mandatory) {
    const match = wallet.find(({ ref }) => referenceKey(ref) === key);
    if (!match)
      throw new TypeError("Required wallet input is outside the funding pool.");
    forced.push(match);
  }
  const need = new Map<string, bigint>();
  for (const { value } of intent.outputs) addValue(need, balances(value));
  for (const input of locked) addValue(need, input.value, -1n);
  addValue(need, mint, -1n);
  if ([...need.values()].some((amount) => amount < 0n))
    throw new Error(
      "Locked or newly minted value is missing an explicit output.",
    );
  for (let index = 0; index < outputs.length; index++) {
    const funded = outputs[index];
    const economic = intent.outputs[index];
    if (!funded || !economic) throw new Error("Missing approved output.");
    addValue(need, balances(funded.value));
    addValue(need, balances(economic.value), -1n);
  }
  return {
    intent,
    parameters,
    locked,
    wallet,
    collateral,
    forced,
    outputs,
    need,
    mint,
    executions,
    rewardAccounts: [...withdrawals]
      .sort()
      .map((hash) => serializeRewardAddress(hash, true, 0)),
    native,
    datums: [...datums],
    referenceInputs: [
      ...dataReferences,
      ...[...references.values()].flatMap(({ reference }) =>
        reference ? [reference] : [],
      ),
    ],
    referenceBytes: [...references.values()].reduce(
      (sum, item) => sum + scriptBytes(item.script),
      attachedScriptBytes,
    ),
  };
}

function scriptBytes(script: Script): number {
  const code =
    script.asPlutusV1()?.rawBytes() ??
    script.asPlutusV2()?.rawBytes() ??
    script.asPlutusV3()?.rawBytes() ??
    script.asNative()?.toCbor();
  if (!code) throw new TypeError("Unsupported reference script language.");
  return code.length / 2;
}
