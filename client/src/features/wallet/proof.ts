import {
  decodeWalletBalance,
  decodeWalletUtxo,
  encodeAddress,
  hexToBytes,
  type WalletUtxo,
} from "@cushionlend/shared/xray";
import {
  type Cip30Api,
  HEX,
  hexList,
  WalletError,
  walletError,
  withTimeout,
} from "./cip30";

export type WalletSnapshot = {
  networkId: number;
  changeAddress: string;
  changeAddressHex: string;
  lovelace: bigint;
  assetCount: number;
  utxos: WalletUtxo[];
  collateral: WalletUtxo[];
};

/**
 * Why spending is off. Only `ready` permits building or signing. CIP-30
 * reports a single network ID for every testnet, so Preprod is proven by the
 * provider recognizing the wallet's own outputs.
 */
export type Readiness =
  | { state: "ready" }
  | { state: "wrong-network"; reason: "mainnet" | "other-testnet" | "address" }
  | { state: "empty" }
  | { state: "unverified" };

const READ_MS = 30_000;

export async function readSnapshot(api: Cip30Api): Promise<WalletSnapshot> {
  try {
    const [networkId, change, balance, rawUtxos, rawCollateral] =
      await withTimeout(
        Promise.all([
          api.getNetworkId(),
          api.getChangeAddress(),
          api.getBalance(),
          api.getUtxos(),
          (
            api.getCollateral?.({ amount: "5000000" }) ??
            api.experimental?.getCollateral?.() ??
            Promise.resolve([])
          ).catch(() => []),
        ]),
        READ_MS,
        "a balance request",
      );
    if (networkId !== 0 && networkId !== 1)
      throw new WalletError(
        "INVALID_RESPONSE",
        "The wallet returned an invalid network ID.",
      );
    if (typeof change !== "string" || !HEX.test(change) || change.length > 228)
      throw new WalletError(
        "INVALID_RESPONSE",
        "The wallet returned an invalid address.",
      );
    if (typeof balance !== "string" || !HEX.test(balance))
      throw new WalletError(
        "INVALID_RESPONSE",
        "The wallet returned an invalid balance.",
      );
    const { lovelace, assetCount } = decodeWalletBalance(balance);
    return {
      networkId,
      changeAddress: encodeAddress(hexToBytes(change)),
      changeAddressHex: change.toLowerCase(),
      lovelace,
      assetCount,
      utxos: hexList(rawUtxos, 500).map(decodeWalletUtxo),
      collateral: hexList(rawCollateral, 10).map(decodeWalletUtxo),
    };
  } catch (error) {
    if (error instanceof WalletError) throw error;
    if (error instanceof Error && error.name === "CborError")
      throw new WalletError(
        "INVALID_RESPONSE",
        "The wallet returned data that could not be decoded.",
      );
    throw walletError(error, "read");
  }
}

/** Refs the provider reports at the wallet's change address. */
export type ProviderView = { refs: ReadonlySet<string> };

export function readiness(
  snapshot: WalletSnapshot,
  provider: ProviderView | null,
): Readiness {
  if (snapshot.networkId !== 0)
    return { state: "wrong-network", reason: "mainnet" };
  if (!snapshot.changeAddress.startsWith("addr_test1"))
    return { state: "wrong-network", reason: "address" };
  // A wallet that reports no outputs while Preprod holds outputs at its own
  // change address is reading another testnet (same seed, same address).
  if (!snapshot.utxos.length)
    return provider?.refs.size
      ? { state: "wrong-network", reason: "other-testnet" }
      : { state: "empty" };
  if (!provider) return { state: "unverified" };
  const known = snapshot.utxos.some((u) =>
    provider.refs.has(`${u.ref.txHash}#${u.ref.outputIndex}`),
  );
  const atChange = snapshot.utxos.filter(
    (u) => u.output.address === snapshot.changeAddress,
  );
  // Outputs the wallet holds at its change address must exist on Preprod.
  if (!known && atChange.length)
    return { state: "wrong-network", reason: "other-testnet" };
  return known ? { state: "ready" } : { state: "unverified" };
}
