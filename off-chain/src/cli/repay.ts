import { readFileSync } from "node:fs";
import { decodeAbi, parseQuantity } from "@cushionlend/shared";
import { MeshWallet } from "@meshsdk/core";
import { addVKeyWitnessSetToTransaction } from "@meshsdk/core-cst";
import { verifyDeployment } from "../deployment/preprod.js";
import { loadEnv } from "../node.js";
import {
  type DevnetIdentity,
  type TxRef,
  YaciLedgerProvider,
} from "../provider/index.js";
import { PreprodLedgerProvider } from "../provider/preprod.js";
import { referenceKey } from "../query/index.js";
import { DefaultVault } from "../tx/default.js";
import { verifySignedTransaction } from "../tx/multisig.js";

function record(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new TypeError("Expected a JSON object.");
  return raw as Record<string, unknown>;
}

function string(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0)
    throw new TypeError("Expected a nonempty string.");
  return raw;
}

function integer(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0)
    throw new TypeError("Expected a nonnegative safe integer.");
  return raw;
}

function reference(raw: unknown): TxRef {
  const fields = record(raw);
  const ref = {
    txHash: string(fields.txHash),
    outputIndex: integer(fields.outputIndex),
  };
  referenceKey(ref);
  return ref;
}

function refs(raw: unknown): TxRef[] {
  if (!Array.isArray(raw) || raw.length > 128)
    throw new TypeError("Invalid wallet references.");
  return raw.map(reference);
}

function identity(raw: unknown): DevnetIdentity {
  const pin = record(raw);
  if (pin.network !== "devnet" || pin.networkMagic !== 42)
    throw new TypeError("The settlement CLI requires a pinned local devnet.");
  return {
    network: "devnet",
    networkMagic: 42,
    slotLength: integer(pin.slotLength),
    epochLength: integer(pin.epochLength),
    systemStart: integer(pin.systemStart),
    genesisHash: string(pin.genesisHash),
    blockOne: string(pin.blockOne),
  };
}

async function settlementLedger(data: Record<string, unknown>) {
  loadEnv();
  const requested = record(data.chain).network;
  if (requested === "preprod") {
    if (
      process.env.CARDANO_NETWORK !== "preprod" ||
      process.env.INDEXER_URL?.trim()
    )
      throw new Error(
        "Preprod settlement requires the Preprod profile and an empty local indexer URL.",
      );
    const manifest = await verifyDeployment(
      string(process.env.DEPLOYMENT_MANIFEST),
    );
    const provider = new PreprodLedgerProvider();
    if (record(data.chain).fingerprint !== manifest.chain.fingerprint)
      throw new Error(
        "Settlement request does not match the Preprod manifest.",
      );
    const lane = data.lane;
    if (lane === "Native")
      return {
        provider,
        vault: new DefaultVault(
          provider.chain,
          manifest.native.config,
          manifest.native.reference,
        ),
      };
    if (lane === "Programmable")
      return {
        provider,
        vault: new DefaultVault(
          provider.chain,
          manifest.programmable.config,
          undefined,
          manifest.programmable.runtime,
        ),
      };
    throw new Error("Select a verified Preprod settlement lane.");
  }
  const indexerUrl = process.env.INDEXER_URL?.trim();
  if (
    !indexerUrl ||
    (process.env.CARDANO_NETWORK && process.env.CARDANO_NETWORK !== "devnet")
  )
    throw new Error("Connect INDEXER_URL to the pinned standalone devnet.");
  const provider = new YaciLedgerProvider(
    { indexerUrl, independentlyAnchored: true },
    identity(data.chain),
  );
  return {
    provider,
    vault: new DefaultVault(
      provider.chain,
      decodeAbi("config", string(data.deploymentCbor)),
      reference(data.scriptRef),
    ),
  };
}

/** Read JSON from stdin. Output a quote or a freshly verified submission. */
export async function settlementCommand(
  action: "repay" | "default",
  mode: string | undefined,
) {
  if (
    mode !== "prepare" &&
    mode !== "submit" &&
    mode !== "local" &&
    !(mode === "status" && action === "default")
  )
    throw new Error(
      "usage: repay prepare | submit | local, or default status | prepare | submit | local (JSON on stdin)",
    );
  const input = readFileSync(0, "utf8");
  if (input.length > 200_000)
    throw new RangeError("Settlement request is too large.");
  const data = record(JSON.parse(input));
  if (mode === "local" && record(data.chain).network === "preprod")
    throw new Error("Preprod settlement uses prepare and external witnesses.");
  const { provider, vault } = await settlementLedger(data);
  const terms = record(data.request);
  const agreement = reference(terms.agreement);
  const expectedId = string(terms.expectedId);
  if (mode === "status") {
    const observed = await vault.readEligibility(
      provider,
      agreement,
      expectedId,
    );
    const detail =
      observed.status === "active" || observed.status === "eligible-unclaimed"
        ? {
            observedAtMs: observed.observedAtMs.toString(),
            maturityMs: observed.state.maturity_ms.toString(),
          }
        : {};
    console.log(JSON.stringify({ status: observed.status, ...detail }));
    return;
  }
  const plan = record(data.wallet);
  const range = record(plan.validity);
  const walletPlan = {
    changeAddress: string(plan.changeAddress),
    validity: {
      lowerSlot: integer(range.lowerSlot),
      upperSlot: integer(range.upperSlot),
    },
    funding: refs(plan.funding),
    collateral: refs(plan.collateral),
    programmableFunding:
      plan.programmableFunding === undefined
        ? undefined
        : refs(plan.programmableFunding),
    maxFee: parseQuantity(plan.maxFee),
    maxCollateral: parseQuantity(plan.maxCollateral),
  };
  const request = {
    agreement,
    expectedId,
    maxPayoutTopUp: parseQuantity(terms.maxPayoutTopUp),
  };
  const { transaction } = await (action === "default"
    ? vault.buildDefault(provider, walletPlan, request)
    : vault.buildRepay(provider, walletPlan, request));
  const bodyHash = transaction.inspection.bodyHash;
  if (mode === "prepare") {
    console.log(
      JSON.stringify({
        status: "awaiting-signature",
        bodyHash,
        unsignedCbor: transaction.unsignedCbor,
        fee: transaction.inspection.fee.toString(),
        requiredWitnesses: transaction.requiredWitnesses,
      }),
    );
    return;
  }
  let signed: string;
  if (mode === "local") {
    const words = data.mnemonic;
    if (
      !Array.isArray(words) ||
      !words.every((word) => typeof word === "string")
    )
      throw new TypeError(
        "Pass a disposable devnet mnemonic on stdin for local testing.",
      );
    const wallet = new MeshWallet({
      networkId: 0,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    signed = await wallet.signTx(transaction.unsignedCbor, false, true);
  } else {
    if (data.bodyHash !== bodyHash)
      throw new Error("The settlement plan changed or the approval is stale.");
    if ((data.signedCbor === undefined) === (data.witnessSetCbor === undefined))
      throw new TypeError(
        "Provide either a full signed transaction or a CIP-30 key witness set.",
      );
    signed =
      data.signedCbor === undefined
        ? addVKeyWitnessSetToTransaction(
            transaction.unsignedCbor,
            string(data.witnessSetCbor),
          )
        : string(data.signedCbor);
  }
  verifySignedTransaction(transaction, signed);
  const txHash = await provider.submitTx(signed);
  if (txHash !== bodyHash)
    throw new Error("Ledger response differs from the approved body hash.");
  console.log(JSON.stringify({ status: "submitted", txHash }));
}
