import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { decodeAbi, encodeAbi, PROTOCOL_VERSION } from "@cushionlend/shared";
import { bundledBlueprint } from "../contract.js";
import type { TxRef } from "../provider/index.js";
import {
  PREPROD_CHAIN,
  PREPROD_NATIVE_PRINCIPAL,
  PreprodReader,
} from "../provider/preprod.js";
import {
  integer,
  record,
  responseCbor,
  responseHash,
} from "../provider/schema.js";
import { referenceKey, requireLiveOutput } from "../query/index.js";
import { LenderOfferVault, refData } from "../tx/offers.js";
import {
  deriveProgrammableCore,
  scriptOutput,
} from "../tx/programmable/core.js";
import {
  deriveVaultScripts,
  openProgrammableVault,
} from "../tx/programmable/vault.js";

const operation = "Preprod deployment manifest";
const obj = (value: unknown) => record(value, operation);
const hash = (value: unknown, bytes: 28 | 32) =>
  responseHash(value, bytes, operation);
const digest = (value: Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

/**
 * The digest the Preprod manifest records for the pinned CIP-113 core
 * blueprint: SHA-256 of its text with CRLF line endings. The deployment hashed
 * a Windows working copy (CRLF) while Git stores the file with LF, so the
 * digest is taken over one fixed line-ending form and every checkout, on any
 * platform, reproduces it. The manifest is not rewritten: its own hash is the
 * deployment ID.
 */
export function pinnedCoreDigest(bytes: Uint8Array) {
  const text = Buffer.from(bytes).toString("utf8").replace(/\r\n/g, "\n");
  return digest(Buffer.from(text.replace(/\n/g, "\r\n"), "utf8"));
}
const ref = (data: unknown): TxRef => {
  const value = obj(data);
  const result = {
    txHash: hash(value.txHash, 32),
    outputIndex: integer(value.outputIndex, operation),
  };
  referenceKey(result);
  return result;
};

function applied(payload: unknown, lane: "Native" | "Programmable") {
  const entry = obj(payload);
  const configCbor = responseCbor(entry.configCbor, operation);
  const config = decodeAbi("config", configCbor);
  const anchor = ref(entry.anchor);
  const encodedAnchor = refData(anchor);
  if (
    encodeAbi("config", config) !== configCbor ||
    config.asset_lane.kind !== lane ||
    config.network_profile.kind !== "Preprod" ||
    config.deployment_anchor.transaction_id !== encodedAnchor.transaction_id ||
    config.deployment_anchor.output_index !== encodedAnchor.output_index
  )
    throw new Error(`Invalid applied configuration for the ${lane} lane.`);
  const unit =
    config.principal_asset.policy_id + config.principal_asset.asset_name;
  if (entry.principalUnit !== unit)
    throw new Error(
      `The ${lane} principal unit disagrees with the applied configuration.`,
    );
  if (typeof entry.vaultAddress !== "string")
    throw new Error(`Missing ${lane} vault address.`);
  return {
    entry,
    config,
    unit,
    anchor,
    vaultAddress: entry.vaultAddress,
    policy: hash(entry.loanAuthPolicy, 28),
  };
}

export async function verifyDeployment(manifestPath: string) {
  if ((await stat(manifestPath)).size > 65_536)
    throw new Error("Deployment manifest exceeds its input limit.");
  const manifest = obj(JSON.parse(await readFile(manifestPath, "utf8")));
  if (!manifest.chain)
    throw new Error(
      "Manifest network, chain fingerprint or protocol version mismatch.",
    );
  const chain = obj(manifest.chain);
  if (
    manifest.schemaVersion !== 1 ||
    String(manifest.protocolVersion) !== String(PROTOCOL_VERSION) ||
    chain.network !== PREPROD_CHAIN.network ||
    chain.fingerprint !== PREPROD_CHAIN.fingerprint ||
    chain.slotLengthMs !== PREPROD_CHAIN.slotLengthMs ||
    chain.networkMagic !== 1
  )
    throw new Error(
      "Manifest network, chain fingerprint or protocol version mismatch.",
    );

  const [blueprint, abi, pinnedCore] = await Promise.all(
    ["plutus.json", "shield-abi.json", "cip113-core.json"].map((name) =>
      readFile(new URL(`../../../blueprint/${name}`, import.meta.url)),
    ),
  );
  if (!blueprint || !abi || !pinnedCore || !bundledBlueprint)
    throw new Error("Build the local Shield blueprints first.");
  const hashes = obj(manifest.sha256);
  if (
    hash(hashes.blueprint, 32) !== digest(blueprint) ||
    hash(hashes.abi, 32) !== digest(abi) ||
    hash(hashes.cip113, 32) !== pinnedCoreDigest(pinnedCore) ||
    JSON.stringify(JSON.parse(blueprint.toString("utf8"))) !==
      JSON.stringify(bundledBlueprint)
  )
    throw new Error(
      "Manifest digests or bundled blueprint disagree with the local build.",
    );

  const native = applied(manifest.native, "Native");
  const programmable = applied(manifest.programmable, "Programmable");
  if (
    native.unit !== PREPROD_NATIVE_PRINCIPAL ||
    referenceKey(native.anchor) === referenceKey(programmable.anchor)
  )
    throw new Error(
      "The two lanes require their exact asset and separate anchors.",
    );

  const nativeRef = ref(native.entry.reference);
  const nativeVault = new LenderOfferVault(
    PREPROD_CHAIN,
    native.config,
    nativeRef,
  );
  if (
    nativeVault.address !== native.vaultAddress ||
    nativeVault.scriptHash !== native.policy
  )
    throw new Error(
      "Native vault and applied LoanAuth disagree with the manifest.",
    );

  const gen = obj(programmable.entry.genesis);
  const refs = obj(programmable.entry.references);
  const scripts = obj(programmable.entry.scripts);
  const deployment = {
    genesis: {
      params: ref(gen.params),
      registry: ref(gen.registry),
      template: ref(gen.template),
      issuance: ref(gen.issuance),
    },
    references: {
      params: ref(refs.params),
      template: ref(refs.template),
      node: ref(refs.node),
    },
    scripts: {
      primary: ref(scripts.primary),
      economics: ref(scripts.economics),
      refinance: ref(scripts.refinance),
      base: ref(scripts.base),
      global: ref(scripts.global),
      transfer: ref(scripts.transfer),
      module: ref(scripts.module),
    },
  };
  if (
    referenceKey(programmable.anchor) !==
    referenceKey(deployment.references.params)
  )
    throw new Error(
      "Programmable deployment anchor must be its parameters output.",
    );
  const core = deriveProgrammableCore(deployment.genesis);
  const programHashes = obj(programmable.entry.scriptHashes);
  const coreHashes = obj(programmable.entry.coreHashes);
  for (const [name, script] of Object.entries(
    deriveVaultScripts(core, programmable.config),
  )) {
    if (hash(programHashes[name], 28) !== script.hash)
      throw new Error(`Applied programmable script hash mismatch for ${name}.`);
  }
  for (const [name, script] of Object.entries(core.scripts)) {
    if (hash(coreHashes[name], 28) !== script.hash)
      throw new Error(`Pinned CIP-113 core hash mismatch for ${name}.`);
  }
  const provider = new PreprodReader();
  await provider.verifyIdentity();
  const [anchorOutput, publication, actual, live] = await Promise.all([
    provider.getTransactionOutput(native.anchor),
    requireLiveOutput(provider, nativeRef),
    provider.getScriptRef(nativeRef),
    openProgrammableVault(provider, programmable.config, deployment),
  ]);
  if (
    !anchorOutput ||
    publication.output.address !== scriptOutput(core.scripts.denied) ||
    actual !== nativeVault.referenceScript ||
    live.address !== programmable.vaultAddress ||
    live.scriptHash !== programmable.policy
  )
    throw new Error(
      "Live Preprod scripts or custody addresses disagree with the manifest.",
    );
  return {
    chain: PREPROD_CHAIN,
    native: {
      config: native.config,
      reference: nativeRef,
      address: nativeVault.address,
    },
    programmable: {
      config: programmable.config,
      runtime: live,
      address: live.address,
    },
  };
}
