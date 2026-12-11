import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  type DeploymentIdentity,
  decodeAbi,
  vaultAddress,
} from "@cushionlend/shared";

export type LaneName = "native" | "programmable";
export type Lane = {
  name: LaneName;
  /** Address where this lane's vault outputs actually sit (custody address). */
  custodyAddress: string;
  /** Logical script address the domain inspector validates against. */
  logicalAddress: string;
  identity: DeploymentIdentity;
};
export type Deployment = {
  deploymentId: string;
  lanes: Lane[];
  /** Transactions whose blocks bound the start of index coverage. */
  originTxs: string[];
};

type Manifest = {
  chain: { network: string };
  native: {
    vaultAddress: string;
    loanAuthPolicy: string;
    configCbor: string;
    reference: { txHash: string };
  };
  programmable?: {
    vaultAddress: string;
    loanAuthPolicy: string;
    configCbor: string;
    genesis: { params: { txHash: string } };
  };
};

/**
 * Lanes come from the verified deployment manifest, never from a vault datum.
 * The deployment ID is the manifest digest, so a new deployment gets a new
 * index rather than mixing with an old one.
 */
export function loadDeployment(root: string, manifestPath: string): Deployment {
  const bytes = readFileSync(resolve(root, manifestPath));
  const manifest = JSON.parse(bytes.toString("utf8")) as Manifest;
  const lane = (
    name: LaneName,
    entry: Manifest["native"] | NonNullable<Manifest["programmable"]>,
  ): Lane => {
    const identity: DeploymentIdentity = {
      scriptHash: entry.loanAuthPolicy,
      config: decodeAbi("config", entry.configCbor, "ledger"),
    };
    return {
      name,
      custodyAddress: entry.vaultAddress,
      logicalAddress: vaultAddress(identity),
      identity,
    };
  };
  const lanes = [lane("native", manifest.native)];
  if (manifest.programmable)
    lanes.push(lane("programmable", manifest.programmable));
  return {
    deploymentId: createHash("sha256").update(bytes).digest("hex"),
    lanes,
    originTxs: [
      manifest.native.reference.txHash,
      ...(manifest.programmable
        ? [manifest.programmable.genesis.params.txHash]
        : []),
    ],
  };
}
