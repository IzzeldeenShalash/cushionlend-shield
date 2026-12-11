// Direct repayment exit through the off-chain CLI, with no Shield API or
// database: the borrower reads the agreement and its own outputs from a chain
// provider, asks the CLI to prepare the exact body, signs it, and submits it
// through the CLI, which re-verifies the body hash and the witness first.
// Proves the settlement guarantee "exit works without the API/DB". See
// docs/operations/direct-exit.md. The borrower seed arrives as
// SHIELD_SIGNER_SEED from direct-exit.ps1 and is never printed.
//
// Usage: node --import tsx scripts/direct-exit.ts <loanRef> <loanId> [repay|default] [out.json]
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createConnection } from "node:net";
import {
  bytesToHex,
  encodeAddress,
  hexToBytes,
} from "@cushionlend/shared/xray";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import manifest from "../deployments/preprod.json" with { type: "json" };

const [loanRef, loanId, action = "repay", out] = process.argv.slice(2);
if (
  !loanRef?.includes("#") ||
  !/^[0-9a-f]{64}$/.test(loanId ?? "") ||
  !["repay", "default"].includes(action)
)
  throw new Error(
    "usage: direct-exit.ts <txHash#index> <loanId> [repay|default] [out.json]",
  );
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";
const seed = process.env.SHIELD_SIGNER_SEED ?? "";
if (!/^[0-9a-f]{64}$/.test(seed))
  throw new Error("SHIELD_SIGNER_SEED is not set.");
const keyHash = bytesToHex(
  blake2b(ed25519.getPublicKey(hexToBytes(seed)), { dkLen: 28 }),
);
const address = encodeAddress(Uint8Array.from([0x60, ...hexToBytes(keyHash)]));

/** True when something listens on a loopback port. */
const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

// The outage is real: neither the Shield API nor MongoDB answers.
const outage = {
  api4000: await listening(4000),
  api4011: await listening(4011),
  mongodb27017: await listening(27017),
};
if (Object.values(outage).some(Boolean))
  throw new Error(`Stop the API and MongoDB first: ${JSON.stringify(outage)}`);

async function post(path: string, body: unknown) {
  const response = await fetch(new URL(path, gateway), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.json();
}
const [tip] = (await (await fetch(new URL("tip", gateway))).json()) as {
  abs_slot: number;
}[];
if (!tip) throw new Error("No chain tip from the provider.");
const rows = (
  (await post("address_utxos", { _addresses: [address], _extended: true })) as {
    tx_hash: string;
    tx_index: number;
    value: string;
    asset_list?: unknown[];
    inline_datum?: unknown;
  }[]
).filter((u) => !u.inline_datum);
const pure = rows
  .filter((u) => !u.asset_list?.length)
  .sort((a, b) => Number(BigInt(b.value) - BigInt(a.value)));
const collateral = pure[0];
if (!collateral) throw new Error("No pure-ADA output for collateral.");
const ref = (u: { tx_hash: string; tx_index: number }) => ({
  txHash: u.tx_hash,
  outputIndex: u.tx_index,
});
const [txHash, index] = loanRef.split("#");
const request = {
  chain: { network: "preprod", fingerprint: manifest.chain.fingerprint },
  lane: "Native",
  request: {
    agreement: { txHash, outputIndex: Number(index) },
    expectedId: loanId,
    maxPayoutTopUp: "12000000",
  },
  wallet: {
    changeAddress: address,
    validity: { lowerSlot: tip.abs_slot, upperSlot: tip.abs_slot + 90 },
    funding: rows
      .filter((u) => u !== collateral)
      .slice(0, 20)
      .map(ref),
    collateral: [ref(collateral)],
    maxFee: "3000000",
    maxCollateral: "5000000",
  },
};

const env = {
  ...process.env,
  CARDANO_NETWORK: "preprod",
  INDEXER_URL: "",
  DEPLOYMENT_MANIFEST: "deployments/preprod.json",
  PREPROD_GATEWAY_URL: gateway,
  SHIELD_SIGNER_SEED: "",
};
function cli(mode: string, input: unknown) {
  const run = spawnSync(
    process.execPath,
    ["off-chain/dist/cli.js", action, mode],
    {
      input: JSON.stringify(input),
      env,
      encoding: "utf8",
      cwd: process.cwd(),
    },
  );
  if (run.status !== 0)
    throw new Error(
      `CLI ${action} ${mode} failed: ${(run.stderr || run.stdout).slice(-600)}`,
    );
  const line = run.stdout.trim().split("\n").at(-1) ?? "";
  return JSON.parse(line) as Record<string, string>;
}

const prepared = cli("prepare", request);
const signer = spawnSync(
  process.execPath,
  ["--import", "tsx", "scripts/sign-witness.ts"],
  {
    input: prepared.unsignedCbor,
    env: { ...process.env, SHIELD_SIGNER_SEED: seed },
    encoding: "utf8",
  },
);
if (signer.status !== 0)
  throw new Error(`Signing failed: ${signer.stderr.slice(-300)}`);
const submitted = cli("submit", {
  ...request,
  bodyHash: prepared.bodyHash,
  witnessSetCbor: signer.stdout.trim(),
});
const record = {
  observedAt: new Date().toISOString(),
  action,
  agreement: loanRef,
  loanId,
  outage,
  provider:
    "loopback Preprod gateway (relay + Ogmios), no Shield API or database",
  prepared: {
    status: prepared.status,
    bodyHash: prepared.bodyHash,
    fee: prepared.fee,
  },
  submitted,
};
console.log(JSON.stringify(record, null, 2));
if (out) appendFileSync(out, `${JSON.stringify(record)}\n`);
