// Prints a fresh 24-word test mnemonic and its first Preprod base address as
// JSON for the caller to protect at once (the wallet helper script stores
// the words with DPAPI and prints only the address). Test wallets only.
import { MeshWallet } from "@meshsdk/core";

const words = MeshWallet.brew();
if (!Array.isArray(words) || words.length !== 24)
  throw new Error("Expected 24 words.");
const wallet = new MeshWallet({
  networkId: 0,
  key: { type: "mnemonic", words },
});
await wallet.init();
process.stdout.write(
  JSON.stringify({ words, address: await wallet.getChangeAddress() }),
);
