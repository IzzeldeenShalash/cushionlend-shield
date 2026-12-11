import {
  AssetId,
  CborSet,
  CostModel,
  Costmdls,
  Ed25519KeyHashHex,
  Ed25519PublicKeyHex,
  Ed25519SignatureHex,
  ExUnits,
  Hash,
  HexBlob,
  hashScriptData,
  NativeScript,
  NetworkId,
  PlutusData,
  PlutusV3Script,
  Redeemer,
  Redeemers,
  RedeemerTag,
  RewardAccount,
  Slot,
  Transaction,
  TransactionBody,
  TransactionId,
  TransactionInput,
  TransactionWitnessSet,
} from "@meshsdk/core-cst";
import type { TxRef } from "../provider/index.js";
import { referenceKey } from "../query/index.js";
import type { BalancedPlan } from "./balance.js";
import type { PreparedPlan } from "./plan.js";
import { sdkOutput } from "./value.js";

export type Budget = { readonly mem: bigint; readonly steps: bigint };
export type BudgetMap = ReadonlyMap<string, Budget>;
const zero = { mem: 0n, steps: 0n };

function refOrder(a: TxRef, b: TxRef) {
  return a.txHash === b.txHash
    ? a.outputIndex - b.outputIndex
    : a.txHash < b.txHash
      ? -1
      : 1;
}

export function expectedSigners(
  plan: PreparedPlan,
  balanced: BalancedPlan,
): string[] {
  return [
    ...new Set([
      ...plan.intent.requiredSigners,
      ...[...balanced.funding, ...balanced.collateral].flatMap(({ key }) =>
        key ? [key] : [],
      ),
    ]),
  ].sort();
}

export function spendingRefs(
  plan: PreparedPlan,
  balanced: BalancedPlan,
): TxRef[] {
  return [...plan.locked, ...balanced.funding]
    .map(({ ref }) => ref)
    .sort(refOrder);
}

export function expectedRedeemers(plan: PreparedPlan, balanced: BalancedPlan) {
  const inputs = spendingRefs(plan, balanced).map(referenceKey);
  const policies = [
    ...new Set([...plan.mint.keys()].map((unit) => unit.slice(0, 56))),
  ].sort();
  const rewards = plan.executions
    .filter(({ tag }) => tag === "REWARD")
    .map(({ id }) => String(id))
    .sort();
  return plan.executions.map(({ tag, id, data }) => {
    const index =
      typeof id === "string"
        ? (tag === "MINT" ? policies : rewards).indexOf(id)
        : inputs.indexOf(referenceKey(id));
    if (index < 0) throw new Error("Missing redeemer purpose.");
    return { tag, index, data, key: `${tag}:${index}` };
  });
}

function inputSet(refs: readonly TxRef[]) {
  return CborSet.fromCore(
    refs.map((ref) =>
      new TransactionInput(
        TransactionId(ref.txHash),
        BigInt(ref.outputIndex),
      ).toCore(),
    ),
    TransactionInput.fromCore,
  );
}

export function expectedWitnesses(
  plan: PreparedPlan,
  balanced: BalancedPlan,
  budgets: BudgetMap,
): TransactionWitnessSet {
  const witness = new TransactionWitnessSet();
  const direct = new Map(
    plan.executions
      .filter(({ script }) => !script.reference)
      .map(({ script }) => [script.script.hash(), script.script.asPlutusV3()]),
  );
  const v3 = [...direct.values()].flatMap((script) => (script ? [script] : []));
  if (v3.length)
    witness.setPlutusV3Scripts(
      CborSet.fromCore(
        v3.map((script) => script.toCore()),
        PlutusV3Script.fromCore,
      ),
    );
  const native = plan.native.flatMap((script) => script.asNative() ?? []);
  if (native.length)
    witness.setNativeScripts(
      CborSet.fromCore(
        native.map((script) => script.toCore()),
        NativeScript.fromCore,
      ),
    );
  if (plan.datums.length)
    witness.setPlutusData(
      CborSet.fromCore(
        plan.datums.map((data) => PlutusData.fromCbor(HexBlob(data)).toCore()),
        PlutusData.fromCore,
      ),
    );
  const redeemers = expectedRedeemers(plan, balanced).map(
    ({ key, tag, index, data }) => {
      const budget = budgets.get(key) ?? zero;
      return new Redeemer(
        {
          SPEND: RedeemerTag.Spend,
          MINT: RedeemerTag.Mint,
          REWARD: RedeemerTag.Reward,
        }[tag],
        BigInt(index),
        PlutusData.fromCbor(HexBlob(data)),
        new ExUnits(budget.mem, budget.steps),
      ).toCore();
    },
  );
  if (redeemers.length) witness.setRedeemers(Redeemers.fromCore(redeemers));
  return witness;
}

export function expectedIntegrity(
  plan: PreparedPlan,
  witness: TransactionWitnessSet,
) {
  if (!plan.executions.length) return undefined;
  const costs = plan.parameters.costModels[2];
  if (!costs?.length) throw new Error("Missing Plutus V3 cost model.");
  const models = new Costmdls();
  models.insert(CostModel.newPlutusV3([...costs]));
  return hashScriptData(models, witness.redeemers(), witness.plutusData());
}

export function assemble(
  plan: PreparedPlan,
  balanced: BalancedPlan,
  budgets: BudgetMap,
): Transaction {
  const body = new TransactionBody(
    inputSet(spendingRefs(plan, balanced)),
    balanced.outputs.map(sdkOutput),
    balanced.fee,
    Slot(plan.intent.validity.upperSlot),
  );
  body.setValidityStartInterval(Slot(plan.intent.validity.lowerSlot));
  body.setNetworkId(NetworkId.Testnet);
  const signers = plan.intent.requiredSigners.map(Ed25519KeyHashHex).sort();
  if (signers.length)
    body.setRequiredSigners(CborSet.fromCore(signers, Hash.fromCore));
  if (plan.mint.size)
    body.setMint(
      new Map([...plan.mint].map(([unit, amount]) => [AssetId(unit), amount])),
    );
  if (plan.rewardAccounts.length)
    body.setWithdrawals(
      new Map(
        plan.rewardAccounts.map((address) => [RewardAccount(address), 0n]),
      ),
    );
  if (plan.referenceInputs.length)
    body.setReferenceInputs(inputSet([...plan.referenceInputs].sort(refOrder)));
  if (balanced.collateral.length) {
    body.setCollateral(
      inputSet(balanced.collateral.map(({ ref }) => ref).sort(refOrder)),
    );
    if (balanced.totalCollateral !== undefined)
      body.setTotalCollateral(balanced.totalCollateral);
    if (balanced.collateralReturn)
      body.setCollateralReturn(sdkOutput(balanced.collateralReturn));
  }
  const witness = expectedWitnesses(plan, balanced, budgets);
  const integrity = expectedIntegrity(plan, witness);
  if (integrity !== undefined) body.setScriptDataHash(integrity);
  return new Transaction(body, witness);
}

export function signedSize(tx: Transaction, count: number): number {
  if (!count) return tx.toCbor().length / 2;
  // Only for byte sizing. These stand-ins are never returned or submitted.
  const signatures = new Map(
    Array.from({ length: count }, (_, index) => [
      Ed25519PublicKeyHex(index.toString(16).padStart(64, "0")),
      Ed25519SignatureHex("00".repeat(64)),
    ]),
  );
  const witness = TransactionWitnessSet.fromCbor(tx.witnessSet().toCbor());
  const vkeys = TransactionWitnessSet.fromCore({ signatures }).vkeys();
  if (!vkeys) throw new Error("Cannot size expected key witnesses.");
  witness.setVkeys(vkeys);
  return new Transaction(tx.body(), witness).toCbor().length / 2;
}
