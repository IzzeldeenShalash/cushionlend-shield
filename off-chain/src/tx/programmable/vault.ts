import { type AbiRoot, decodeAbi, encodeAbi } from "@cushionlend/shared";
import type { UTxO } from "@meshsdk/common";
import {
  applyParamsToScript,
  mConStr0,
  mConStr1,
  resolveScriptHash,
  scriptAddress,
  serializeAddressObj,
  serializeData,
} from "@meshsdk/core";
import { HexBlob, PlutusData, PlutusMap, toScriptRef } from "@meshsdk/core-cst";
import { bundledBlueprint } from "../../blueprint.generated.js";
import { findValidator } from "../../contract.js";
import type { TxRef } from "../../provider/index.js";
import { referenceKey, requireLiveOutput } from "../../query/index.js";
import type { LedgerReader, PlutusWitness, TransactionPlan } from "../plan.js";
import { balances, units } from "../value.js";
import {
  type GenesisInputs,
  nonceData,
  type ProgrammableCore,
  type ProgrammableReferences,
  programmableAddress,
  registryBounds,
  type Script,
  scriptOutput,
  verifyProgrammableCore,
} from "./core.js";

type Config = AbiRoot<"config">;
type ProgramName =
  | "primary"
  | "economics"
  | "refinance"
  | "base"
  | "global"
  | "transfer"
  | "module";

export type ProgrammableDeployment = {
  readonly genesis: GenesisInputs;
  readonly references: ProgrammableReferences;
  readonly scripts: Readonly<Record<ProgramName, TxRef>>;
};

const verifiedDeployments = new WeakSet<object>();
export function isVerifiedProgrammableVault(vault: ProgrammableVault) {
  return verifiedDeployments.has(vault);
}

const mesh = (value: Parameters<typeof serializeData>[0]) =>
  serializeData(value, "Mesh");
const policyOf = (unit: string) => unit.slice(0, 56);

export function deriveVaultScripts(core: ProgrammableCore, config: Config) {
  const blueprint = bundledBlueprint;
  if (
    !blueprint ||
    !["Devnet", "Preprod"].includes(config.network_profile.kind) ||
    config.asset_lane.kind !== "Programmable" ||
    config.principal_asset.policy_id + config.principal_asset.asset_name !==
      core.assets.unit
  )
    throw new TypeError(
      "Configuration must select the pinned programmable asset.",
    );
  const { base, global, transfer, module } = core.scripts;
  const parameters = [
    encodeAbi("config", config),
    mesh(mConStr0([base.hash, global.hash, transfer.hash, module.hash])),
  ];
  const apply = (title: string, extra: readonly string[] = []): Script => {
    const code = applyParamsToScript(
      findValidator(blueprint, title),
      [...parameters, ...extra],
      "CBOR",
    );
    return { code, hash: resolveScriptHash(code, "V3") };
  };
  const economics = apply("programmable_vault.programmable_economics.withdraw");
  const refinance = apply("programmable_vault.programmable_refinance.withdraw");
  const primary = apply("programmable_vault.programmable_vault.mint", [
    mesh(economics.hash),
    mesh(refinance.hash),
  ]);
  return { primary, economics, refinance, base, global, transfer, module };
}

/** Revalidates the ledger anchors and supplies the physical CIP-113 witnesses. */
export async function openProgrammableVault(
  provider: Pick<
    LedgerReader,
    "chain" | "verifyIdentity" | "getUtxoByRef" | "getScriptRef"
  > & { getUtxos(address: string): Promise<UTxO[]> },
  config: Config,
  deployment: ProgrammableDeployment,
) {
  const network = provider.chain.network === "preprod" ? "Preprod" : "Devnet";
  if (config.network_profile.kind !== network)
    throw new TypeError("Programmable deployment network mismatch.");
  await provider.verifyIdentity();
  const pinned = structuredClone(deployment);
  const safeConfig = structuredClone(config);
  const verified = await verifyProgrammableCore(
    provider,
    pinned.genesis,
    pinned.references,
  );
  const scripts = deriveVaultScripts(verified.core, safeConfig);
  const names = Object.keys(scripts) as ProgramName[];
  if (
    new Set(names.map((name) => referenceKey(pinned.scripts[name]))).size !==
    names.length
  )
    throw new Error("Programmable script references must be distinct.");
  await Promise.all(
    names.map(async (name) => {
      const published = await requireLiveOutput(provider, pinned.scripts[name]);
      if (
        published.output.address !==
          scriptOutput(verified.core.scripts.denied) ||
        (await provider.getScriptRef(pinned.scripts[name])) !==
          toScriptRef({ version: "V3", code: scripts[name].code }).toCbor()
      )
        throw new Error(`Programmable reference script mismatch: ${name}.`);
    }),
  );
  const core = verified.core;
  const principal = core.assets.unit;
  const scriptHash = scripts.primary.hash;
  const address = serializeAddressObj(
    scriptAddress(scripts.base.hash, scriptHash, true),
    0,
  );
  const source = (name: ProgramName) => ({
    kind: "reference" as const,
    ref: pinned.scripts[name],
    hash: scripts[name].hash,
  });
  const witness = (name: ProgramName, redeemer: string): PlutusWitness => ({
    source: source(name),
    redeemer,
  });
  const holder = (key: string) => programmableAddress(scripts.base, key);

  async function prepare(
    intent: TransactionPlan,
    funding: readonly TxRef[],
    owner: string,
  ): Promise<TransactionPlan> {
    await provider.verifyIdentity();
    if (intent.chain.fingerprint !== provider.chain.fingerprint)
      throw new Error("Programmable plan belongs to another ledger.");
    const actions = new PlutusMap();
    let refinance = false;
    for (const item of intent.lockedInputs) {
      if (item.address !== address)
        throw new Error("Expected a locked input at the programmable vault.");
      const data = decodeAbi("spend", item.witness.redeemer);
      refinance ||= data.action.kind === "Refinance";
      actions.insert(
        PlutusData.fromCbor(HexBlob(mesh(nonceData(item.ref)))),
        PlutusData.fromCbor(HexBlob(item.witness.redeemer)),
      );
    }

    const outputs = [...intent.outputs];
    const locked = [...intent.lockedInputs];
    const required = outputs.reduce(
      (sum, out) => sum + (balances(out.value).get(principal) ?? 0n),
      0n,
    );
    const held = locked.reduce(
      (sum, item) => sum + (balances(item.value).get(principal) ?? 0n),
      0n,
    );
    let acquired = 0n;
    let reserve = 0n;
    for (const ref of funding) {
      if (held + acquired >= required) break;
      const { output } = await requireLiveOutput(provider, ref);
      if (
        output.address !== holder(owner) ||
        output.scriptHash ||
        (output.dataHash && !output.plutusData)
      )
        throw new Error("Input is outside the approved programmable holder.");
      const value = output.amount.map(({ unit, quantity }) => ({
        unit,
        quantity: BigInt(quantity),
      }));
      const balancesByUnit = balances(value);
      const amount = balancesByUnit.get(principal) ?? 0n;
      if (
        balancesByUnit.size !== 2 ||
        !balancesByUnit.has("lovelace") ||
        amount <= 0n
      )
        throw new Error(
          "Programmable funding must hold only ADA and principal.",
        );
      acquired += amount;
      reserve += balancesByUnit.get("lovelace") ?? 0n;
      locked.push({
        ref,
        address: output.address,
        value,
        datum: output.plutusData
          ? { kind: "inline", cbor: output.plutusData }
          : { kind: "none" },
        witness: witness("base", mesh(0)),
      });
    }
    if (held + acquired < required)
      throw new Error("Insufficient approved programmable principal.");
    if (acquired > 0n) {
      const rest = held + acquired - required;
      const refund = new Map([["lovelace", reserve]]);
      if (rest) refund.set(principal, rest);
      outputs.push({
        address: rest ? holder(owner) : intent.changeAddress,
        value: units(refund),
      });
    }
    if (!locked.length) return intent;

    const { params, node } = await verifyProgrammableCore(
      provider,
      pinned.genesis,
      pinned.references,
    );
    const dataRefs = new Map(
      [...(intent.referenceInputs ?? []), params.input, node.input].map(
        (ref) => [referenceKey(ref), ref] as const,
      ),
    );
    const policies = new Set(
      locked.flatMap(({ value }) =>
        value
          .filter(({ unit }) => unit !== "lovelace")
          .map(({ unit }) => policyOf(unit)),
      ),
    );
    const registry =
      policies.size > 1 || !policies.has(core.scripts.policy.hash)
        ? await provider.getUtxos(scriptOutput(core.scripts.registry))
        : [node];
    const nodes = registry.flatMap((utxo) => {
      const bounds = registryBounds(core, utxo);
      return bounds ? [{ ...bounds, ref: utxo.input }] : [];
    });
    const proofs = [...policies].sort().map((policy) => {
      const exists = policy === core.scripts.policy.hash;
      const bounds = nodes.find(({ key, next }) =>
        exists ? key === policy : key < policy && policy < next,
      );
      if (
        !bounds ||
        (exists && referenceKey(bounds.ref) !== referenceKey(node.input))
      )
        throw new Error("No pinned registry proof for a spent asset policy.");
      dataRefs.set(referenceKey(bounds.ref), bounds.ref);
      return { ref: bounds.ref, exists };
    });
    const delegate = refinance ? "refinance" : "economics";
    const rewardScripts: ProgramName[] = ["global", "transfer"];
    if (policies.has(core.scripts.policy.hash)) rewardScripts.push("module");
    if (actions.getLength()) {
      if (!rewardScripts.includes("module")) rewardScripts.push("module");
      rewardScripts.push("primary", delegate);
    }
    const refTable = new Map(dataRefs);
    for (const name of new Set<ProgramName>(["base", ...rewardScripts])) {
      const ref = pinned.scripts[name];
      refTable.set(referenceKey(ref), ref);
    }
    const refOrder = [...refTable.values()].sort((a, b) =>
      a.txHash === b.txHash
        ? a.outputIndex - b.outputIndex
        : a.txHash < b.txHash
          ? -1
          : 1,
    );
    const indexOf = (ref: TxRef) =>
      refOrder.findIndex((item) => referenceKey(item) === referenceKey(ref));
    const rewardOrder = rewardScripts.map((name) => scripts[name].hash).sort();
    const base = witness(
      "base",
      mesh(
        mConStr0([
          indexOf(params.input),
          rewardOrder.indexOf(scripts.global.hash),
        ]),
      ),
    );
    const withdrawalData = {
      primary: PlutusData.newMap(actions).toCbor(),
      economics: mesh(scriptHash),
      refinance: mesh(scriptHash),
      global: mesh(mConStr0([])),
      transfer: mesh(
        mConStr0([
          proofs.map(({ exists, ref }) =>
            (exists ? mConStr0 : mConStr1)([indexOf(ref)]),
          ),
        ]),
      ),
      module: mesh(0),
    };
    return {
      ...intent,
      outputs,
      lockedInputs: locked.map((item) => ({ ...item, witness: base })),
      referenceInputs: [...dataRefs.values()],
      withdrawals: rewardScripts.map((name) => {
        if (name === "base") throw new Error("Base has no withdrawal.");
        return {
          credential: scripts[name].hash,
          witness: witness(name, withdrawalData[name]),
        };
      }),
      requiredSigners:
        acquired > 0n
          ? [...new Set([...intent.requiredSigners, owner])]
          : intent.requiredSigners,
    };
  }

  const vault = Object.freeze({
    configCbor: encodeAbi("config", safeConfig),
    chain: provider.chain,
    address,
    scriptHash,
    referenceScript: toScriptRef({
      version: "V3",
      code: scripts.primary.code,
    }).toCbor(),
    mintSource: source("primary"),
    holder,
    prepare,
  });
  verifiedDeployments.add(vault);
  return vault;
}

export type ProgrammableVault = Awaited<
  ReturnType<typeof openProgrammableVault>
>;
