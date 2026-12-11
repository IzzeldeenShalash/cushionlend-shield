# Reproducible test fixtures

Every fixture is either committed data with a stated source and the tests that read it, or generated afresh by the run that uses it. No fixture holds a key, a seed or a provider token. The release gate's secret scan covers them.

## Committed data

| Fixture | Content | Source | Read by |
| --- | --- | --- | --- |
| [economics/vectors.json](../../tests/fixtures/economics/vectors.json) | Debt, premium, partial-release, refinance and risk vectors in base units | Hand-derived from MCP §6 formulas; cross-checked by the independent Python model in [tests/risk/golden.py](../../tests/risk/golden.py) | `just test-math` (Vitest), `on-chain/tests/check-math-parity.mjs` (the same vectors through the Aiken math, so TypeScript and Aiken agree) |
| [multiparty/vectors.json](../../tests/fixtures/multiparty/vectors.json) | One to three protector shares, deposits and ordering | Multi-protector accounting rules ([PROTOCOL_SPEC.md](../../spec/PROTOCOL_SPEC.md)) | shared and off-chain unit tests |
| [abi/v1.json](../../tests/fixtures/abi/v1.json), [samples.mjs](../../tests/fixtures/abi/samples.mjs) | Datum and redeemer vectors, agreement id and terms hash | Encoded with the blueprint's ABI ([blueprint/shield-abi.json](../../blueprint/shield-abi.json)) | `just test-abi`, `scripts/check-shield-abi.mjs` |
| [kernel/unsigned.json](../../tests/fixtures/kernel/unsigned.json), [tag-hashes.json](../../tests/fixtures/kernel/tag-hashes.json) | An exact unsigned body with its hash, fee and minimum ADA; settlement tag hashes | Built by the transaction kernel and frozen | `just test-codec` (byte-for-byte regression) |
| [xray/preprod-transactions.json](../../tests/fixtures/xray/preprod-transactions.json) | 42 confirmed Preprod transactions (CBOR and metadata) | Read from the self-hosted relay through Ogmios chain-sync | X-Ray parity with the Mesh SDK (`off-chain/tests/xray/parity.test.ts`) |
| [indexer/fixtures/preprod-chain.json](../../tests/indexer/fixtures/preprod-chain.json) | Confirmed blocks from the Preprod deployment lifecycle runs | `node tests/indexer/build-fixture.mjs <gateway> <hashes.txt>` | `just test-indexer` (T47: duplicates, reorder, crash, rollback, rebuild) |
| [tests/risk/golden.json](../../tests/risk/golden.json) | 11 Risk Lab scenarios at 12 places | `python tests/risk/golden.py` (independent implementation) | Risk Lab unit, API and browser tests |
| Mocked API answers in each browser suite's spec (`page.route` handlers) | `/api/v1` answers in the real response envelope | Written against the API schemas ([openapi.json](../api/openapi.json)) | `just test-ui <suite>` |

Regenerating any committed fixture is a reviewed change: rerun its generator, commit the new data and the run's output, and expect every reader above to pass unchanged unless the change is intended.

## Generated per run

| Fixture | How it is made | Isolation |
| --- | --- | --- |
| Yaci devnet chain and wallets | [scripts/seed-devnet/index.ts](../../scripts/seed-devnet/index.ts) creates a fresh genesis in a temporary `LOCAL_CLUSTER_HOME`, one issuer and disposable role wallets in memory, and the `SHIELD-DEVNET` test asset under an expiring native policy | Lock file and port checks protect an existing Yaci; the genesis and logs are deleted on exit. `just test-ledger <suite>` runs one lifecycle. |
| MongoDB for the indexer tests | A throwaway single-node replica set in a temporary directory (regression script, CI job) | `REQUIRE_MONGODB=1` makes the indexer suite fail instead of skipping without it. |
| Preprod agreements for real runs | Created by the run itself through the server's builders (offers, commitments, acceptance) with the operator's test wallets | Each run records its controls; leftovers are cancelled through the UI or `SHIELD_CANCEL` ([preprod.md](preprod.md)). |

## Determinism

- The ledger lifecycles assert exact values (amounts, versions, tags, budgets) rather than snapshots, so a fresh devnet gives the same verdicts.
- Validity windows come from ledger time (120 s), not the host clock.
- The security report records the run log's SHA-256, the blueprint and ABI digests and the commit, and `node scripts/export-evidence.mjs --check` refuses a report that no longer matches the sources.
