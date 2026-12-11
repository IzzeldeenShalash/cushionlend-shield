# Independent loan exit CLI

Build the workspace with `just build`. Start the configured standalone devnet so its published `INDEXER_URL` is available from the workspace environment. The CLI uses a saved devnet identity and the public ledger interfaces of that indexer. On Preprod the same CLI runs against the public deployment manifest; see [direct exit](../docs/operations/direct-exit.md).

All three modes take a JSON object on stdin. From the repository root on Windows, the external-wallet flow starts with this command.

```powershell
Get-Content -Raw D:/path/to/repayment-plan.json | node off-chain/dist/cli.js repay prepare
```

The request has these fields.

| Field | Value |
| --- | --- |
| `chain` | Trusted devnet identity from deployment, including `network`, `networkMagic`, `slotLength`, `epochLength`, `systemStart`, `genesisHash`, and `blockOne`. |
| `deploymentCbor` | Canonical hex of the applied deployment config encoded using the Shield ABI. |
| `scriptRef` | Live reference-script output as an object with `txHash` and `outputIndex`. The kernel verifies the script's hash against the configured deployment. |
| `request` | `agreement` as a live output reference, `expectedId` as the hash of its original offer reference, and `maxPayoutTopUp` as a lovelace decimal string. |
| `wallet` | `changeAddress`, disjoint `funding` and `collateral` lists of output references, `validity` with numeric `lowerSlot` and exclusive `upperSlot`, and lovelace strings `maxFee` and `maxCollateral`. |

`prepare` returns `unsignedCbor`, `bodyHash`, `fee`, and the required key hashes. Review the transaction in your wallet and sign it within the approved slot interval. Add the returned `bodyHash` and either the wallet's full `signedCbor` or its CIP-30 `witnessSetCbor` to the same plan. Send that JSON to `node off-chain/dist/cli.js repay submit`. The CLI rebuilds the plan from live data, checks the exact approved body, verifies the required signatures, and returns `submitted` with the transaction hash. Check the transaction on the ledger for confirmation.

The local fixture uses `node off-chain/dist/cli.js repay local` with an additional `mnemonic` array for its disposable devnet wallet passed through stdin. Its signing key stays in process memory. The test fixture verifies ledger confirmation, exact payout refs, the consumed agreement and the absence of a LoanAuth successor.

## Lender default claim

`node off-chain/dist/cli.js default status` accepts the same `chain`, `deploymentCbor`, `scriptRef` and `request` keys. The status request uses `agreement` and `expectedId`. It returns `active` before maturity or `eligible-unclaimed` for a live mature agreement. The status `spent-or-missing` conveys that the current output is unavailable. A confirmed claim can be observed using `DefaultVault.observeClaim` with the approved build and the connected provider.

Use `default prepare` and `default submit` with the lender's wallet and the same signing exchange described above. The lower slot must correspond to maturity or a later time. The wallet supplies fees, any approved payout top-up, and separate phase-2 collateral. The submit response carries the transaction hash. Check that transaction for ledger confirmation. `default local` supports the same disposable test-signer input as `repay local`.
