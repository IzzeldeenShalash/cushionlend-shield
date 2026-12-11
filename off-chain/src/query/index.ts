import {
  type DeploymentIdentity,
  inspectVaultCandidate,
  parseQuantity,
} from "@cushionlend/shared";
import type { UTxO } from "@meshsdk/common";
import type { TxRef } from "../provider/index.js";
import { balances, hex } from "../tx/value.js";

export function referenceKey(ref: TxRef): string {
  hex(ref.txHash, 32);
  if (
    !Number.isInteger(ref.outputIndex) ||
    ref.outputIndex < 0 ||
    ref.outputIndex > 65535
  ) {
    throw new RangeError("Invalid output index.");
  }
  return `${ref.txHash}#${ref.outputIndex}`;
}

export interface LiveOutputReader {
  getUtxoByRef(ref: TxRef): Promise<UTxO | null>;
}

export async function requireLiveOutput(
  provider: LiveOutputReader,
  ref: TxRef,
): Promise<UTxO> {
  const expected = referenceKey(ref);
  const output = await provider.getUtxoByRef(ref);
  if (!output || referenceKey(output.input) !== expected)
    throw new Error("Planned UTxO is unavailable or spent.");
  return output;
}

export async function readVaultCandidate(
  provider: LiveOutputReader,
  identity: DeploymentIdentity,
  ref: TxRef,
) {
  const item = await provider.getUtxoByRef(ref);
  if (!item) return { status: "spent-or-missing" } as const;
  if (referenceKey(item.input) !== referenceKey(ref))
    throw new Error("Provider returned a mismatched UTxO.");
  return inspectVaultCandidate(identity, {
    address: item.output.address,
    inlineDatum: item.output.plutusData ?? "",
    value: Object.fromEntries(
      balances(
        item.output.amount.map(({ unit, quantity }) => ({
          unit,
          quantity: parseQuantity(quantity),
        })),
      ),
    ),
    hasReferenceScript: Boolean(
      item.output.scriptHash || item.output.scriptRef,
    ),
  });
}
