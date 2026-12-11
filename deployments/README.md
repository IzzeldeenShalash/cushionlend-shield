# Deployments

The programmable lane derives its devnet deployment from four distinct one-shot inputs and one exact test asset. The manifest consumed by `openProgrammableVault` contains those inputs, the protocol parameters, issuance template and registry node references, and the references for seven applied scripts. The loader derives all script hashes from the pinned blueprint and the deployment configuration, validates those against the live ledger, and checks that the one-shot authorities are retired.

Use the deployment printed by the real local fixture for its corresponding ledger. Its confirmed policy hashes and UTxOs are a historical verification record after teardown. [Observed programmable-lane devnet deployment](programmable-devnet.json) · [Programmable adapter fixture](../tests/e2e/cip113/shield.ts)

## Preprod

[preprod.json](preprod.json) is the live Preprod deployment, checked with `just verify-deployment deployments/preprod.json`.
