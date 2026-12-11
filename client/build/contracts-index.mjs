import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Build-time registry of the deployed Preprod scripts for /app/contracts.
 * Hashes and reference outputs come from deployments/preprod.json, code sizes
 * and purposes from the blueprints (blueprint/plutus.json may be absent: then
 * they are null), and verification from the latest release run of
 * `just verify-deployment`, which recomputes every hash from the pinned
 * blueprints and checks the scripts on the live ledger.
 *
 * Each entry: [id, name, kind, manifest hash path, manifest reference path or
 * null, blueprint ("shield" | "cip113"), validator, source file or null, role].
 * The names follow off-chain/src/tx/programmable/{core,vault}.ts.
 */
export const CONTRACTS = [
  ["shield", "Shield Validator", "Core", "native.loanAuthPolicy", "native.reference", "shield", "offer_vault.shield", "on-chain/validators/offer_vault.ak", "Native-lane vault and loan authority: offers, protection, agreements, repayment, default, refinance and assignment."],
  ["vault", "Programmable Vault", "Core", "programmable.scriptHashes.primary", "programmable.scripts.primary", "shield", "programmable_vault.programmable_vault", "on-chain/validators/programmable_vault.ak", "Programmable-lane loan authority for the CIP-113 asset; it defers to the economics and refinance modules."],
  ["economics", "Programmable Economics", "Module", "programmable.scriptHashes.economics", "programmable.scripts.economics", "shield", "programmable_vault.programmable_economics", "on-chain/validators/programmable_vault.ak", "Checks amounts, interest and reserve splits for programmable-lane agreements."],
  ["refinance", "Programmable Refinance", "Module", "programmable.scriptHashes.refinance", "programmable.scripts.refinance", "shield", "programmable_vault.programmable_refinance", "on-chain/validators/programmable_vault.ak", "Checks programmable-lane refinancing: the old agreement closes as the new one opens."],
  ["module", "Immutable Transfer", "Module", "programmable.scriptHashes.module", "programmable.scripts.module", "shield", "programmable_adapter.immutable_transfer", "on-chain/validators/programmable_adapter.ak", "The asset's transfer module, registered once and never changed."],
  ["guard", "Parameters Authority", "Authority", "programmable.coreHashes.guard", null, "shield", "programmable_adapter.one_shot_authority", "on-chain/validators/programmable_adapter.ak", "One-shot authority over the CIP-113 parameters, retired after genesis."],
  ["issuer", "Issuance Authority", "Authority", "programmable.coreHashes.issuer", null, "shield", "programmable_adapter.one_shot_authority", "on-chain/validators/programmable_adapter.ak", "One-shot authority over issuance, retired after genesis."],
  ["base", "Programmable Logic Base", "Standard", "programmable.scriptHashes.base", "programmable.scripts.base", "cip113", "programmable_logic_base.programmable_logic_base", null, "Holds programmable tokens; spending defers to the global logic."],
  ["global", "Programmable Logic Global", "Standard", "programmable.scriptHashes.global", "programmable.scripts.global", "cip113", "programmable_logic_global.programmable_logic_global", null, "Checks every programmable-token movement against the registry."],
  ["transfer", "Transfer Logic", "Standard", "programmable.scriptHashes.transfer", "programmable.scripts.transfer", "cip113", "transfer.transfer", null, "Registry-checked transfer rules for programmable tokens."],
  ["issuance", "Issuance Logic", "Standard", "programmable.coreHashes.issuanceLogic", null, "cip113", "issuance_logic.issuance_logic", null, "Rules for minting and burning programmable tokens."],
  ["policy", "Issuance Policy", "Standard", "programmable.coreHashes.policy", null, "cip113", "issuance_mint.issuance_mint", null, "Minting policy of the programmable test asset."],
  ["params", "Protocol Parameters", "Standard", "programmable.coreHashes.params", null, "cip113", "protocol_params.protocol_params", null, "One-shot policy of the token that fixes the CIP-113 parameters."],
  ["template", "Issuance Template", "Standard", "programmable.coreHashes.template", null, "cip113", "issuance_cbor_hex_mint.issuance_cbor_hex_mint", null, "One-shot policy of the published issuance template."],
  ["registry", "Registry", "Standard", "programmable.coreHashes.registry", null, "cip113", "registry.registry", null, "Policy of the registry's linked-list nodes."],
  ["denied", "Locked Output", "Standard", "programmable.coreHashes.denied", null, "cip113", "always_fail.always_fail", null, "Always-fail address that holds the published reference scripts for good."],
];

const at = (object, path) =>
  path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), object);
const read = (root, path) =>
  existsSync(join(root, path)) ? readFileSync(join(root, path)) : null;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
/** The pinned CIP-113 digest is taken over CRLF text (see deployment/preprod.ts). */
const crlf = (bytes) =>
  sha256(
    Buffer.from(
      bytes.toString("utf8").replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"),
      "utf8",
    ),
  );

/**
 * The Shield ABI's redeemer schemas in the shared codec's shape
 * (packages/shared/src/domain/schema.generated.ts): untitled fields are
 * `value`. Null when the blueprint has not been built.
 */
function abiSchema(bytes) {
  if (!bytes) return null;
  const abi = JSON.parse(bytes);
  const name = (ref) => ref.replace("#/definitions/", "").replace(/~1/g, "/");
  const schemas = {};
  for (const [key, d] of Object.entries(abi.definitions)) {
    if (d.dataType === "integer" || d.dataType === "bytes")
      schemas[key] = d.dataType;
    else if (d.dataType === "list") schemas[key] = { items: name(d.items.$ref) };
    else if (d.anyOf)
      schemas[key] = {
        variants: d.anyOf.map((v) => ({
          kind: v.title,
          index: v.index,
          fields: (v.fields ?? []).map((f) => [f.title ?? "value", name(f.$ref)]),
        })),
      };
  }
  const roots = Object.fromEntries(
    abi.parameters.map((p) => [p.title, name(p.schema.$ref)]),
  );
  return { roots: { spend: roots.spend, mint: roots.mint }, schemas };
}

/**
 * The release verification recorded in the committed security report: every
 * check passed, and the report was made for the blueprint this deployment
 * uses. Null when there is no report.
 */
function releaseCheck(root, manifest) {
  const file = join(root, "client/public/security-manifest.json");
  if (!existsSync(file)) return null;
  const report = JSON.parse(readFileSync(file, "utf8"));
  const s = report.summary ?? {};
  return {
    passed:
      s.total > 0 &&
      s.pass === s.total &&
      !s.fail &&
      report.deployment?.blueprintSha256 === manifest.sha256?.blueprint,
    commit: String(report.tested?.commit ?? "").slice(0, 7),
    command: "just verify-deployment deployments/preprod.json",
  };
}

export function buildContracts(root) {
  const manifest = JSON.parse(read(root, "deployments/preprod.json"));
  const plutus = read(root, "blueprint/plutus.json");
  const abi = read(root, "blueprint/shield-abi.json");
  const core = read(root, "blueprint/cip113-core.json");
  const blueprints = {
    shield: plutus ? JSON.parse(plutus) : null,
    cip113: core ? JSON.parse(core) : null,
  };
  const digests = {
    blueprint: plutus ? sha256(plutus) === manifest.sha256.blueprint : null,
    abi: abi ? sha256(abi) === manifest.sha256.abi : null,
    cip113: core ? crlf(core) === manifest.sha256.cip113 : null,
  };
  const release = releaseCheck(root, manifest);
  const contracts = CONTRACTS.map(
    ([id, name, kind, hashPath, refPath, from, validator, source, role]) => {
      const lane = hashPath.split(".")[0];
      const entries = (blueprints[from]?.validators ?? []).filter(
        (v) =>
          v.title.startsWith(`${validator}.`) && !v.title.endsWith(".else"),
      );
      const code = entries[0]?.compiledCode;
      const reference = refPath ? at(manifest, refPath) : null;
      const verified =
        Boolean(release?.passed) &&
        digests[from === "shield" ? "blueprint" : "cip113"] !== false;
      return {
        id,
        name,
        kind,
        lane,
        role,
        hash: at(manifest, hashPath),
        reference: reference
          ? { txHash: reference.txHash, outputIndex: reference.outputIndex }
          : null,
        /** Where the script was created: its reference output, else genesis. */
        origin:
          reference?.txHash ??
          (lane === "native"
            ? manifest.native.anchor.txHash
            : manifest.programmable.genesis.params.txHash),
        address:
          id === "shield"
            ? manifest.native.vaultAddress
            : id === "vault"
              ? manifest.programmable.vaultAddress
              : null,
        blueprint: from,
        validator,
        purposes: entries.map((v) => v.title.split(".").at(-1)),
        parameters: (entries[0]?.parameters ?? []).map((p) => p.title),
        size: code ? code.length / 2 : null,
        source,
        version:
          from === "shield"
            ? `v${manifest.protocolVersion}`
            : `CIP-113 ${String(blueprints.cip113?.commit ?? "").slice(0, 7)}`,
        verified,
      };
    },
  );
  return {
    network: manifest.chain.network,
    protocolVersion: manifest.protocolVersion,
    compiler: blueprints.shield?.preamble?.compiler ?? null,
    plutusVersion: blueprints.shield?.preamble?.plutusVersion ?? null,
    cip113: blueprints.cip113
      ? {
          repository: blueprints.cip113.repository ?? null,
          commit: blueprints.cip113.commit ?? null,
        }
      : null,
    digests,
    release,
    abi: abiSchema(abi),
    contracts,
    genesis: manifest.programmable?.genesis ?? null,
    nativeAnchor: manifest.native.anchor,
  };
}

/** Static files the page offers: blueprints to download, sources to read. */
export const CONTRACTS_BASE = "/contracts-files/";
const FILES = [
  "blueprint/plutus.json",
  "blueprint/cip113-core.json",
  ...new Set(CONTRACTS.map((c) => c[7]).filter(Boolean)),
];

/**
 * Vite plugin: `virtual:contracts-index` is the registry above. Blueprints
 * and validator sources are published as plain files under CONTRACTS_BASE
 * (emitted at build when present, served from the checkout in development).
 */
export function contractsIndex(root) {
  const id = "virtual:contracts-index";
  const allowed = new Set(FILES);
  return {
    name: "shield-contracts-index",
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load: (resolved) =>
      resolved === `\0${id}`
        ? `export default ${JSON.stringify(buildContracts(root))};`
        : null,
    configureServer(server) {
      server.middlewares.use(CONTRACTS_BASE, (req, res, next) => {
        const path = decodeURIComponent(
          (req.url ?? "").replace(/^\//, "").split("?")[0],
        );
        const bytes = allowed.has(path) ? read(root, path) : null;
        if (!bytes) return next();
        res.setHeader(
          "Content-Type",
          path.endsWith(".json")
            ? "application/json; charset=utf-8"
            : "text/plain; charset=utf-8",
        );
        res.end(bytes);
      });
    },
    generateBundle() {
      for (const path of allowed) {
        const bytes = read(root, path);
        if (bytes)
          this.emitFile({
            type: "asset",
            fileName: `${CONTRACTS_BASE.slice(1)}${path}`,
            source: bytes,
          });
      }
    },
  };
}
