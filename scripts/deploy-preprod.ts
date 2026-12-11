import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeAbi, PROTOCOL_VERSION } from "@cushionlend/shared";
import { KoiosProvider, MeshWallet } from "@meshsdk/core";
import {
  pinnedCoreDigest,
  verifyDeployment,
} from "../off-chain/src/deployment/preprod.js";
import {
  PREPROD_NATIVE_PRINCIPAL,
  PreprodLedgerProvider,
} from "../off-chain/src/provider/preprod.js";
import { LenderOfferVault } from "../off-chain/src/tx/offers.js";
import { scriptOutput } from "../off-chain/src/tx/programmable/core.js";
import { deriveVaultScripts } from "../off-chain/src/tx/programmable/vault.js";
import { runProgrammable } from "../tests/e2e/cip113/lifecycle.js";
import {
  publishProgrammable,
  runShieldLifecycle,
  type SettlementProof,
} from "../tests/e2e/cip113/shield.js";
import {
  fixtureDeployment,
  publishShieldScript,
} from "../tests/e2e/origination/lifecycle.js";

const stringify = (data: unknown) =>
  JSON.stringify(
    data,
    (_key, value) => (typeof value === "bigint" ? value.toString() : value),
    2,
  );

function proveSettlement(
  manifest: string,
  chain: PreprodLedgerProvider["chain"],
  lane: "Native" | "Programmable",
): SettlementProof {
  return async ({ action, bodyHash, signedCbor, wallet, request }) => {
    const invoke = (mode: "prepare" | "submit", approvals = {}) =>
      new Promise<Record<string, unknown>>((done, fail) => {
        const child = spawn(
          process.execPath,
          [
            "--import",
            "tsx",
            fileURLToPath(new URL("../off-chain/src/cli.ts", import.meta.url)),
            action,
            mode,
          ],
          {
            env: {
              ...process.env,
              CARDANO_NETWORK: "preprod",
              INDEXER_URL: "",
              DEPLOYMENT_MANIFEST: manifest,
            },
            stdio: ["pipe", "pipe", "ignore"],
            windowsHide: true,
            timeout: 120_000,
          },
        );
        let stdout = "";
        child.stdout.setEncoding("utf8").on("data", (data: string) => {
          stdout += data;
          if (stdout.length > 65_536) {
            child.kill();
            fail(new Error("Settlement CLI response exceeds its limit."));
          }
        });
        child.on("error", fail);
        child.stdin.on("error", fail);
        child.on("close", (status) => {
          if (status !== 0) {
            fail(new Error(`${lane} ${action} CLI ${mode} exited ${status}.`));
            return;
          }
          try {
            done(JSON.parse(stdout) as Record<string, unknown>);
          } catch (error) {
            fail(error);
          }
        });
        child.stdin.end(
          stringify({ chain, lane, wallet, request, ...approvals }),
        );
      });
    const approval = await invoke("prepare");
    assert.equal(approval.status, "awaiting-signature");
    assert.equal(approval.bodyHash, bodyHash);
    const submitted = await invoke("submit", { bodyHash, signedCbor });
    assert.equal(submitted.status, "submitted");
    assert.equal(submitted.txHash, bodyHash);
    return bodyHash;
  };
}

type Mode = "deploy" | "exercise" | "exercise-existing";
async function deploy(path: string, mode: Mode) {
  const output = resolve(path);
  if (process.platform === "win32" && !/^D:\\/i.test(output))
    throw new Error("Store the Preprod deployment under D:\\.");
  const existing = async (path: string) =>
    lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
  const reuse = mode === "exercise-existing";
  if (reuse !== Boolean(await existing(output)))
    throw new Error(
      reuse
        ? "The verified Preprod manifest is missing."
        : "The Preprod manifest path already exists.",
    );
  const evidencePath = `${output.replace(/\.json$/i, "")}.lifecycle.json`;
  if (await existing(evidencePath))
    throw new Error("The lifecycle evidence path already exists.");
  const input = readFileSync(0, "utf8");
  if (!input || input.length > 4_096)
    throw new Error("Expected the disposable Preprod test wallet on stdin.");
  let words: unknown;
  try {
    words = JSON.parse(input) as unknown;
  } catch {
    throw new Error(
      "Expected a JSON array for the disposable Preprod test wallet.",
    );
  }
  if (
    !Array.isArray(words) ||
    ![15, 24].includes(words.length) ||
    !words.every((word) => typeof word === "string" && /^[a-z]+$/.test(word))
  )
    throw new Error("Expected the disposable Preprod test wallet on stdin.");

  const provider = new PreprodLedgerProvider();
  const compatibility = new KoiosProvider("preprod");
  await provider.verifyIdentity();
  const accounts = await Promise.all(
    Array.from({ length: 7 }, async (_, accountIndex) => {
      const wallet = new MeshWallet({
        networkId: 0,
        accountIndex,
        key: { type: "mnemonic", words },
      });
      await wallet.init();
      return { wallet, address: await wallet.getChangeAddress() };
    }),
  );
  assert.equal(new Set(accounts.map(({ address }) => address)).size, 7);
  const [issuer, lender, borrower, a, b, c, buyer] = accounts;
  assert.ok(issuer && lender && borrower && a && b && c && buyer);
  const funding = await provider.getUtxos(issuer.address);
  const balance = (unit: string) =>
    funding.reduce(
      (total, { output }) =>
        total +
        BigInt(
          output.amount.find((item) => item.unit === unit)?.quantity ?? "0",
        ),
      0n,
    );
  // Bound launch by both lanes' reference deposits, the funded role fixtures,
  // the genesis deposit and space for measured fees.
  const minimumAda =
    mode === "deploy" ? 400_000_000n : reuse ? 1_650_000_000n : 2_000_000_000n;
  if (
    balance("lovelace") < minimumAda ||
    balance(PREPROD_NATIVE_PRINCIPAL) < 6_000_000n
  )
    throw new Error(
      `The disposable Preprod wallet needs ${minimumAda / 1_000_000n} test ADA and 6 tUSDM before this run.`,
    );
  const setStep = (step: string) => console.log(`Preprod · ${step}`);
  async function runLifecycles(
    verified: Awaited<ReturnType<typeof verifyDeployment>>,
  ) {
    if (!issuer || !lender || !borrower || !a || !b || !c || !buyer)
      throw new Error("Missing disposable Preprod actors.");
    // Record each finished lane against this exact manifest, so a public
    // network failure in a later lane does not discard confirmed evidence.
    const manifestSha256 = createHash("sha256")
      .update(await readFile(output))
      .digest("hex");
    async function lane(
      name: "native" | "programmable",
      run: () => ReturnType<typeof runShieldLifecycle>,
    ) {
      const path = `${evidencePath.replace(/\.json$/i, "")}.${name}.json`;
      if (await existing(path)) {
        const recorded = JSON.parse(await readFile(path, "utf8")) as {
          manifestSha256?: string;
          evidence?: unknown;
        };
        if (recorded.manifestSha256 !== manifestSha256 || !recorded.evidence)
          throw new Error(
            `The recorded ${name} lane belongs to another manifest.`,
          );
        setStep(`reusing the recorded ${name} lane evidence`);
        return recorded.evidence;
      }
      const evidence = await run();
      await writeFile(path, `${stringify({ manifestSha256, evidence })}\n`, {
        flag: "wx",
      });
      return evidence;
    }
    const native = await lane("native", () =>
      runShieldLifecycle(
        provider,
        { ...verified.native, unit: PREPROD_NATIVE_PRINCIPAL },
        issuer,
        lender,
        borrower,
        [a, b, c],
        buyer,
        setStep,
        proveSettlement(output, provider.chain, "Native"),
      ),
    );
    const programmableConfig = verified.programmable.config;
    const principal = programmableConfig.principal_asset;
    const programmable = await lane("programmable", () =>
      runShieldLifecycle(
        provider,
        {
          ...verified.programmable,
          unit: principal.policy_id + principal.asset_name,
        },
        issuer,
        lender,
        borrower,
        [a, b, c],
        buyer,
        setStep,
        proveSettlement(output, provider.chain, "Programmable"),
      ),
    );
    await writeFile(
      evidencePath,
      `${stringify({ manifestSha256, native, programmable })}\n`,
      { flag: "wx" },
    );
  }
  if (reuse) {
    await runLifecycles(await verifyDeployment(output));
    return;
  }
  const nativeAnchor = funding.find(({ output }) =>
    output.amount.some(({ unit }) => unit === PREPROD_NATIVE_PRINCIPAL),
  )?.input;
  if (!nativeAnchor)
    throw new Error("Missing the funded native deployment anchor.");
  const config = fixtureDeployment(
    PREPROD_NATIVE_PRINCIPAL,
    nativeAnchor,
    "preprod",
  );
  const core = await runProgrammable(
    provider,
    compatibility,
    issuer,
    borrower,
    setStep,
    [
      { account: lender, quantity: 400_000 },
      ...[a, b, c, buyer].map((account) => ({ account, quantity: 75_000 })),
    ],
  );
  setStep(
    "publishing the native Shield reference at the immutable storage address",
  );
  const native = await publishShieldScript(
    provider,
    issuer,
    PREPROD_NATIVE_PRINCIPAL,
    nativeAnchor,
    scriptOutput(core.graph.scripts.denied),
  );
  const nativeVault = new LenderOfferVault(provider.chain, config, native.ref);
  const programmable = await publishProgrammable(
    provider,
    core,
    issuer,
    setStep,
  );
  const sha = async (name: string) =>
    createHash("sha256")
      .update(await readFile(new URL(`../blueprint/${name}`, import.meta.url)))
      .digest("hex");
  const hashScripts = (scripts: Record<string, { hash: string }>) =>
    Object.fromEntries(
      Object.entries(scripts).map(([name, script]) => [name, script.hash]),
    );
  const manifest = {
    schemaVersion: 1,
    protocolVersion: Number(PROTOCOL_VERSION),
    chain: { ...provider.chain, networkMagic: 1 },
    sha256: {
      blueprint: await sha("plutus.json"),
      abi: await sha("shield-abi.json"),
      cip113: pinnedCoreDigest(
        await readFile(
          new URL("../blueprint/cip113-core.json", import.meta.url),
        ),
      ),
    },
    native: {
      anchor: nativeAnchor,
      configCbor: encodeAbi("config", config),
      principalUnit: PREPROD_NATIVE_PRINCIPAL,
      reference: native.ref,
      vaultAddress: nativeVault.address,
      loanAuthPolicy: nativeVault.scriptHash,
    },
    programmable: {
      ...programmable.deployment,
      anchor: core.references.params,
      configCbor: programmable.runtime.configCbor,
      principalUnit: programmable.unit,
      vaultAddress: programmable.runtime.address,
      loanAuthPolicy: programmable.runtime.scriptHash,
      scriptHashes: hashScripts(
        deriveVaultScripts(core.graph, programmable.config),
      ),
      coreHashes: hashScripts(core.graph.scripts),
    },
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${stringify(manifest)}\n`, { flag: "wx" });
  const verified = await verifyDeployment(output);
  if (mode === "exercise") await runLifecycles(verified);
}

try {
  const path = process.argv[2];
  const mode = process.argv[3];
  if (
    !path?.endsWith(".json") ||
    (mode !== "deploy" && mode !== "exercise" && mode !== "exercise-existing")
  )
    throw new Error(
      "Provide the Preprod manifest path and a mode of deploy, exercise or exercise-existing.",
    );
  await deploy(path, mode);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Preprod deployment failed.",
  );
  process.exitCode = 1;
}
