# Provenance

## Pinned sources

| Source | Version and identity | Used for |
| --- | --- | --- |
| [cardano-init](https://github.com/input-output-hk/cardano-init) | generated scaffold, first commit kept | Component layout, blueprint and `.env` seams |
| Aiken | 1.1.24 ([toolchain.json](../../toolchain.json)) | Validators, blueprint |
| `input-output-hk/contracts-library-aiken` | v0.1.0, commit `f0c7a3bba85ef7f03bac46b0ed697465236604e7`, Apache-2.0 | `authorization.is_authorized` behind the role helper |
| `@contracts-library/meshjs` | 0.1.0, commit `97284637a1dde710704b211da69a3a7d28ed360e`, Apache-2.0 | `applyAuthorization` compatibility test |
| CIP-113 reference | `cardano-foundation/cip113-programmable-tokens` v0.0.1, commit `6b75ba3286b4692ca23059ff51285db357fb09c6` | Programmable-principal lane |
| MeshJS core / core-cst | 1.9.2 | Off-chain builders and serialization |
| Yaci DevKit | 0.12.0 (cardano-node 11.0.1, Ogmios 7.0.0, Kupo 2.12.0) | Isolated devnet ledger |
| Preprod relay | cardano-node 11.1.3, Ogmios v7.0.0, Mithril-certified snapshot | Preprod reads, evaluation and submission |

Details and the checks behind each choice are in
[LIBRARY_INTEGRATION.md](../../spec/LIBRARY_INTEGRATION.md) and
[COMPATIBILITY.md](../../spec/COMPATIBILITY.md). Upstream audits and
specifications are not inherited as claims about Shield.

## Deployment

The public manifest [deployments/preprod.json](../../deployments/preprod.json)
was produced by a real Preprod deployment and is verified against the chain
by `just verify-deployment deployments/preprod.json`.

| Item | Value |
| --- | --- |
| Network | Preprod, magic 1 |
| Blueprint SHA-256 | `f0eb4594f061e318f8f983b876b1bdf888ff4446a044cd3a570bcc429e12af75` |
| ABI SHA-256 | `7a004ebc2993ca91e469bd214e0913d82346360cbb13f5ad7536b1389887cc0c` |
| Native vault | `addr_test1wp44ser7lsufzdmn6wnlazxc0c83ka9am7fvm9m98rkzwcstr60nk` |
| LoanAuth policy | `6b58647efc38913773d3a7fe88d87e0f1b74bddf92cd976538ec2762` |
| Native reference script | `754799a313404e4445c7beaefb5823f03cdf48d8e94ce3a31d1f09a337d28b8c#0` |
| Principal (tUSDM) | `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c90014df10745553444d` |

The blueprint script hashes are of unapplied validators; the deployment
applies its parameters, so the vault and policy hashes differ from them.

## Test results

- The regression runs on a clean WSL checkout of the tested commit and
  prints the commit and the blueprint and ABI digests in its log.
- The security report is keyed by the tested commit, the blueprint and ABI
  digests, the SHA-256 of the regression log and the UUID of the Preprod
  ledger run. Preprod transactions are linked by hash and can be checked on
  any Preprod explorer.
- The release gate's secret scan checks committed records for keys, seeds,
  provider tokens and personal data. Test wallets are disposable and Preprod-only.
