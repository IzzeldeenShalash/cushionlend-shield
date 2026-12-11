import { applyAuthorization } from "@contracts-library/meshjs";
import {
  getUtxoMinLovelace,
  MeshTxBuilder,
  type MeshWallet,
  resolvePaymentKeyHash,
} from "@meshsdk/core";
import {
  deserializeTx,
  Ed25519PublicKey,
  Ed25519Signature,
  HexBlob,
  resolveTxHash,
  TransactionWitnessSet,
} from "@meshsdk/core-cst";
import { expect } from "vitest";
import type { YaciProvider } from "../../src/yaci-provider.js";

export async function checkMeshAuthorization(
  wallet: MeshWallet,
  provider: YaciProvider,
): Promise<void> {
  expect(await wallet.getNetworkId()).toBe(0);
  const address = await wallet.getChangeAddress();
  const keyHash = resolvePaymentKeyHash(address);
  const fundedOutputs = await wallet.getUtxos();
  expect(fundedOutputs.length).toBeGreaterThan(0);

  const builder = new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
    evaluator: provider,
  });
  applyAuthorization(builder, { kind: "key", hash: keyHash }, undefined, 0);
  const unsigned = await builder
    .txOut(address, [{ unit: "lovelace", quantity: "2000000" }])
    .changeAddress(address)
    .selectUtxosFrom(fundedOutputs)
    .complete();

  const decoded = deserializeTx(unsigned);
  expect(
    decoded
      .body()
      .requiredSigners()
      ?.values()
      .map((hash) => hash.value()),
  ).toContain(keyHash);
  expect(decoded.body().outputs().length).toBeGreaterThan(0);
  const bodyHash = resolveTxHash(unsigned);
  const witnesses = TransactionWitnessSet.fromCbor(
    HexBlob(await wallet.signTx(unsigned, true, false)),
  );
  const witness = witnesses
    .vkeys()
    ?.values()
    .find(
      (entry) =>
        Ed25519PublicKey.fromHex(entry.vkey()).hash().hex() === keyHash,
    );
  if (!witness) throw new Error("Mesh omitted the required key witness.");
  expect(
    Ed25519PublicKey.fromHex(witness.vkey()).verify(
      Ed25519Signature.fromHex(witness.signature()),
      HexBlob(bodyHash),
    ),
  ).toBe(true);

  const signed = await wallet.signTx(unsigned, true, true);
  expect(resolveTxHash(signed)).toBe(bodyHash);
  expect(
    deserializeTx(signed).body().toCbor() === decoded.body().toCbor(),
  ).toBe(true);

  const funded = fundedOutputs.find(({ output }) =>
    output.amount.some(({ unit }) => unit === "lovelace"),
  );
  if (!funded) throw new Error("The devnet faucet did not fund an ADA output.");
  const ada = funded.output.amount.find(({ unit }) => unit === "lovelace");
  if (!ada) throw new Error("Missing devnet faucet output amount.");
  const protocol = await provider.fetchProtocolParameters();
  const minimum = getUtxoMinLovelace(funded.output, protocol.coinsPerUtxoSize);
  expect(minimum).toBeGreaterThan(0n);
  expect(BigInt(ada.quantity)).toBeGreaterThanOrEqual(minimum);
  console.info(
    `Compatibility: required signer, both witness modes and live min-ADA (${minimum} lovelace) verified.`,
  );
}

export async function checkEvaluation(
  provider: YaciProvider,
  tx: string,
  tag: "MINT" | "SPEND",
): Promise<void> {
  const actions = await provider.evaluateTx(tx);
  const expected = actions.find(({ tag: purpose }) => purpose === tag);
  if (!expected)
    throw new Error(`Yaci omitted the ${tag} purpose from evaluation.`);
  expect(expected.budget.mem).toBeGreaterThan(0);
  expect(expected.budget.steps).toBeGreaterThan(0);
  console.info(
    `Compatibility: Yaci evaluated ${tag} with ${expected.budget.mem} memory units and ${expected.budget.steps} steps.`,
  );
}
