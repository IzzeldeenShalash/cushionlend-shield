// Funds the CIP-30 test wallet from the disposable Preprod treasury.
// The treasury mnemonic arrives on stdin as a JSON word array and is never
// printed. Usage: node --import tsx scripts/fund-test-wallet.ts <addr_test1...> <ada-per-output> <outputs> [tusdm-units]
// The optional last argument adds that many tUSDM base units to the first output.
import { readFileSync } from "node:fs";
import { MeshTxBuilder, MeshWallet } from "@meshsdk/core";
import {
  PREPROD_NATIVE_PRINCIPAL,
  PreprodLedgerProvider,
} from "../off-chain/src/provider/preprod.js";
import { waitForTransaction } from "../tests/e2e/fixtures/wallets.js";

const [address, perOutputAda, countText, tokenText] = process.argv.slice(2);
if (
  !address?.startsWith("addr_test1") ||
  !/^\d{1,4}$/.test(perOutputAda ?? "") ||
  !/^[1-9]$/.test(countText ?? "") ||
  (tokenText !== undefined && !/^[1-9]\d{0,12}$/.test(tokenText))
)
  throw new Error(
    "Usage: fund-test-wallet.ts <addr_test1...> <ada-per-output> <outputs 1-9>",
  );
// Never let a parse error echo the input: it is a mnemonic.
let words: unknown;
try {
  words = JSON.parse(readFileSync(0, "utf8").replace(/^\uFEFF/, ""));
} catch {
  throw new Error("Expected the disposable Preprod test wallet on stdin.");
}
if (
  !Array.isArray(words) ||
  ![15, 24].includes(words.length) ||
  !words.every((w) => typeof w === "string" && /^[a-z]+$/.test(w))
)
  throw new Error("Expected the disposable Preprod test wallet on stdin.");

const provider = new PreprodLedgerProvider();
await provider.verifyIdentity();
const treasury = new MeshWallet({
  networkId: 0,
  accountIndex: 0,
  key: { type: "mnemonic", words },
});
await treasury.init();
const change = await treasury.getChangeAddress();
const all = await provider.getUtxos(change);
// Pure-ADA outputs, plus outputs holding only ADA and tUSDM when tokens are sent.
const utxos = all.filter(
  (u) =>
    !u.output.plutusData &&
    !u.output.dataHash &&
    u.output.amount.every(
      (a) =>
        a.unit === "lovelace" ||
        (tokenText !== undefined && a.unit === PREPROD_NATIVE_PRINCIPAL),
    ),
);
const builder = new MeshTxBuilder();
for (let i = 0; i < Number(countText); i++)
  builder.txOut(address, [
    {
      unit: "lovelace",
      quantity: String(BigInt(perOutputAda as string) * 1_000_000n),
    },
    ...(i === 0 && tokenText
      ? [{ unit: PREPROD_NATIVE_PRINCIPAL, quantity: tokenText }]
      : []),
  ]);
const unsigned = await builder
  .changeAddress(change)
  .selectUtxosFrom(utxos)
  .complete();
const hash = await provider.submitTx(await treasury.signTx(unsigned));
console.log(`Submitted funding ${hash}`);
await waitForTransaction(provider, hash);
console.log(`Confirmed funding ${hash}`);
