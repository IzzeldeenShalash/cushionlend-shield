import {
  applyParamsToScript,
  type Data,
  mConStr0,
  mConStr1,
  resolveScriptHash,
  scriptAddress,
  serializeAddressObj,
  serializeData,
  serializeRewardAddress,
  type UTxO,
} from "@meshsdk/core";
import {
  blake2b,
  bytesToHex,
  CborReader,
  HexBlob,
  PlutusData,
} from "@meshsdk/core-cst";
import { bundledBlueprint, pinnedCip113 } from "../../blueprint.generated.js";
import { findValidator } from "../../contract.js";
import type { TxRef } from "../../provider/index.js";
import {
  type LiveOutputReader,
  referenceKey,
  requireLiveOutput,
} from "../../query/index.js";

export type GenesisInputs = {
  readonly params: TxRef;
  readonly registry: TxRef;
  readonly template: TxRef;
  readonly issuance: TxRef;
};

export type Script = { readonly code: string; readonly hash: string };
const unitName = "534849454c442d434950313133";
const paramsName = "50726f746f636f6c506172616d73";
const templateName = "49737375616e636543626f72486578";
const sentinel = "ff".repeat(30);
const assetKey = (script: Script, name: string) => script.hash + name;
const scriptCredential = (script: Script) => mConStr1([script.hash]);
const absentCredential = mConStr0([""]);
export const reward = (script: Script) =>
  serializeRewardAddress(script.hash, true, 0);
export const scriptOutput = (script: Script) =>
  serializeAddressObj(scriptAddress(script.hash), 0);
export const programmableAddress = (base: Script, ownerKey: string) =>
  serializeAddressObj(scriptAddress(base.hash, ownerKey, false), 0);
export const nonceData = (ref: TxRef) =>
  mConStr0([ref.txHash, ref.outputIndex]);

function fixedValidator(title: string): string {
  const script = pinnedCip113.validators.find(
    (candidate) => candidate.title === title,
  );
  if (
    !script ||
    blake2b.hash(HexBlob(`03${script.compiledCode}`), 28) !== script.hash
  )
    throw new Error(
      "The pinned CIP-113 blueprint failed script hash validation.",
    );
  return script.compiledCode;
}

function apply(code: string, parameters: Data[]): Script {
  const applied = applyParamsToScript(code, parameters, "Mesh");
  return { code: applied, hash: resolveScriptHash(applied, "V3") };
}

/** Derive the fixed, test-only graph from four distinct disposable genesis inputs. */
export function deriveProgrammableCore(inputs: GenesisInputs) {
  if (new Set(Object.values(inputs).map(referenceKey)).size !== 4)
    throw new Error("The CIP-113 genesis references must be distinct.");
  if (!bundledBlueprint)
    throw new Error("Build the programmable adapter validators first.");
  const ownGuard = findValidator(
    bundledBlueprint,
    "programmable_adapter.one_shot_authority.withdraw",
  );
  const guard = apply(ownGuard, [nonceData(inputs.params)]);
  const issuer = apply(ownGuard, [nonceData(inputs.issuance)]);
  const denied = apply(fixedValidator("always_fail.always_fail.spend"), [
    inputs.template.txHash,
  ]);
  const params = apply(fixedValidator("protocol_params.protocol_params.mint"), [
    nonceData(inputs.params),
  ]);
  const template = apply(
    fixedValidator("issuance_cbor_hex_mint.issuance_cbor_hex_mint.mint"),
    [nonceData(inputs.template), denied.hash],
  );
  const registry = apply(fixedValidator("registry.registry.mint"), [
    nonceData(inputs.registry),
    template.hash,
  ]);
  const base = apply(
    fixedValidator("programmable_logic_base.programmable_logic_base.spend"),
    [params.hash],
  );
  const transfer = apply(fixedValidator("transfer.transfer.withdraw"), [
    scriptCredential(base),
    registry.hash,
    2048,
  ]);
  const issuanceLogic = apply(
    fixedValidator("issuance_logic.issuance_logic.withdraw"),
    [scriptCredential(base), registry.hash, params.hash, 2048],
  );
  const global = apply(
    fixedValidator(
      "programmable_logic_global.programmable_logic_global.withdraw",
    ),
    [transfer.hash, denied.hash, denied.hash],
  );
  const policy = apply(fixedValidator("issuance_mint.issuance_mint.mint"), [
    scriptCredential(issuer),
    params.hash,
  ]);
  const module = apply(
    findValidator(
      bundledBlueprint,
      "programmable_adapter.immutable_transfer.withdraw",
    ),
    [policy.hash],
  );
  const policyContent = bytesToHex(
    new CborReader(HexBlob(policy.code)).readByteString(),
  );
  const marker = `d87a9f581c${issuer.hash}`;
  const start = policyContent.indexOf(marker);
  if (start < 0 || policyContent.lastIndexOf(marker) !== start)
    throw new Error("Cannot derive the pinned issuance credential template.");
  const split = start + "d87a9f581c".length;
  const prefix = policyContent.slice(0, split);
  const postfix = policyContent.slice(split + issuer.hash.length);
  if (
    blake2b.hash(HexBlob(`03${prefix}${issuer.hash}${postfix}`), 28) !==
    policy.hash
  )
    throw new Error(
      "CIP-113 issuance template does not derive the selected policy.",
    );

  const paramsDatum = mConStr0([
    scriptCredential(global),
    scriptCredential(issuanceLogic),
    scriptCredential(transfer),
    scriptCredential(denied),
    scriptCredential(guard),
    mConStr1([]),
  ]);
  const origin = (next: string) =>
    mConStr0([
      "",
      next,
      absentCredential,
      absentCredential,
      absentCredential,
      absentCredential,
      "",
    ]);
  const nodeDatum = (next: string) =>
    mConStr0([
      policy.hash,
      next,
      scriptCredential(issuer),
      scriptCredential(module),
      scriptCredential(denied),
      scriptCredential(denied),
      "",
    ]);
  return {
    inputs: structuredClone(inputs),
    provenance: {
      repository: pinnedCip113.repository,
      commit: pinnedCip113.commit,
      blueprintSha256: pinnedCip113.originalBlueprintSha256,
    },
    scripts: {
      guard,
      issuer,
      denied,
      params,
      template,
      registry,
      base,
      transfer,
      issuanceLogic,
      global,
      policy,
      module,
    },
    assets: {
      unit: assetKey(policy, unitName),
      params: assetKey(params, paramsName),
      template: assetKey(template, templateName),
      registry: registry.hash,
      node: registry.hash + policy.hash,
    },
    names: { unit: unitName, params: paramsName, template: templateName },
    data: {
      params: paramsDatum,
      template: mConStr0([prefix, postfix]),
      origin: origin(sentinel),
      advancedOrigin: origin(policy.hash),
      node: nodeDatum(sentinel),
      continuedNode: nodeDatum,
    },
  };
}

export type ProgrammableCore = ReturnType<typeof deriveProgrammableCore>;
export type ProgrammableReferences = {
  readonly params: TxRef;
  readonly template: TxRef;
  readonly node: TxRef;
};

/** Read the linked-list bounds of a node carrying its registry NFT. */
export function registryBounds(core: ProgrammableCore, utxo: UTxO) {
  const { output } = utxo;
  if (
    output.address !== scriptOutput(core.scripts.registry) ||
    !output.plutusData ||
    output.scriptHash ||
    output.scriptRef
  )
    return undefined;
  const node = PlutusData.fromCbor(
    HexBlob(output.plutusData),
  ).asConstrPlutusData();
  const fields = node?.getData();
  if (node?.getAlternative() !== 0n || fields?.getLength() !== 7)
    return undefined;
  const head = fields.get(0).asBoundedBytes();
  const tail = fields.get(1).asBoundedBytes();
  if (!head || !tail) return undefined;
  const key = bytesToHex(head);
  const next = bytesToHex(tail);
  const nonAda = output.amount.filter(({ unit }) => unit !== "lovelace");
  if (
    (key.length !== 0 && key.length !== 56) ||
    (next !== sentinel && next.length !== 56) ||
    next <= key ||
    nonAda.length !== 1 ||
    nonAda[0]?.unit !== core.assets.registry + key ||
    nonAda[0].quantity !== "1"
  )
    return undefined;
  return { key, next };
}

export async function verifyProgrammableCore(
  provider: LiveOutputReader & { getUtxos(address: string): Promise<UTxO[]> },
  inputs: GenesisInputs,
  refs: ProgrammableReferences,
) {
  const core = deriveProgrammableCore(inputs);
  const evidence = [
    [refs.params, core.scripts.params, core.assets.params, core.data.params],
    [
      refs.template,
      core.scripts.denied,
      core.assets.template,
      core.data.template,
    ],
  ] as const;
  const [params, template] = await Promise.all(
    evidence.map(async ([ref, script, unit, datum]) => {
      const utxo = await requireLiveOutput(provider, ref);
      if (
        utxo.output.address !== scriptOutput(script) ||
        utxo.output.scriptHash ||
        utxo.output.scriptRef ||
        utxo.output.plutusData !== serializeData(datum, "Mesh") ||
        utxo.output.amount.filter((item) => item.unit !== "lovelace").length !==
          1 ||
        !utxo.output.amount.some(
          (item) => item.unit === unit && item.quantity === "1",
        )
      )
        throw new Error(
          "CIP-113 reference disagrees with the immutable deployment.",
        );
      return utxo;
    }),
  );
  const consumed = await Promise.all(
    Object.values(inputs).map((ref) => provider.getUtxoByRef(ref)),
  );
  if (consumed.some((input) => input !== null))
    throw new Error("CIP-113 genesis authorities are still live.");
  const originalNode = await provider.getUtxoByRef(refs.node);
  const matches = (utxo: UTxO) => {
    const bounds = registryBounds(core, utxo);
    return (
      bounds?.key === core.scripts.policy.hash &&
      utxo.output.plutusData ===
        serializeData(core.data.continuedNode(bounds.next), "Mesh")
    );
  };
  const node =
    originalNode && matches(originalNode)
      ? originalNode
      : (await provider.getUtxos(scriptOutput(core.scripts.registry))).find(
          matches,
        );
  if (!params || !template || !node)
    throw new Error("Missing immutable CIP-113 references.");
  return { core, params, template, node };
}
