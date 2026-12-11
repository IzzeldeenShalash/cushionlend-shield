# Transaction kernel

The off-chain exports expose the generated v1 data codecs, direct ledger queries, the unsigned transaction builder, and an independent CBOR inspector. The builder accepts an approved description and a chain-bound provider. Signing, submission, and protocol action dispatch remain separate operations. The devnet fixture signs only with its disposable local issuer to verify the kernel.

## ABI and reads

The [ABI blueprint](../blueprint/shield-abi.json) is generated from the compiled Aiken CIP-57 export. The [shared Mesh codec](../packages/shared/src/domain/codec.ts) uses the same constructor indices, fields and byte encoding. The [off-chain codec](../off-chain/src/codec/index.ts) exposes those codecs and domain-specific hashes. Agreement identity hashes the actual lender offer reference, terms use the ABI domain/version prefix, and the settlement tag hash covers its canonical full inline data. [CIP-57](https://cips.cardano.org/cip/CIP-0057)

The [query export](../off-chain/src/query/index.ts) distinguishes a spent or absent output from an invalid candidate and validates the returned reference and value before reading authenticated state. The Yaci implementation supplies ledger-specific params, exact asset quantities, costs, and execution prices. Network ID 0 alone cannot distinguish Preprod from a devnet. The intent and provider must agree on the network, its 32-byte fingerprint and slot length, and the provider must verify its ledger and current tip before building.

## Funds, fees and execution

| Field | Kernel rule |
| --- | --- |
| Locked inputs | Resolve each live ref against the approved address, full value, datum and script identity. Debit only explicit outputs or policy burns. |
| Wallet funding | Use approved key UTxOs from the exact change address. Choose inputs deterministically around native-asset deficits and ADA needs. Explicit wallet seed inputs can be made mandatory. |
| Transfer outputs | Preserve the approved address, amount, inline datum/hash and reference script. Additional wallet ADA must fit the per-output cap and is quoted separately. |
| Minimum ADA | Measure the serialized output and 160-byte overhead with live coins-per-byte. Recompute if the value encoding grows. Reject a change or collateral return that cannot meet the same rule from its own funds. |
| Fee and change | Size the fully witnessed transaction using the expected key count. Compute integer fee contributions from serialized size, current prices, actual execution and reference script bytes. Keep fee within the approved ceiling and send exact remaining assets to the approved change address. |
| Phase-2 collateral | Use disjoint ADA-only wallet inputs. Charge only the ledger minimum for the quoted fee, keep it within the approved cap and return any excess to the wallet in the explicit collateral return output. |
| Scripts and reference inputs | Use approved native minting scripts or Plutus V3 spend and mint scripts. Resolve an explicitly selected reference script from its live output and check its hash. A direct witness is supported through its own declared source. |
| Evaluation | Commit script data and cost models, evaluate the exact candidate and require budgets for all and only the intended redeemer pointers. Rebalance to convergence before returning the final evaluated body. Compare execution and signed-size estimates with current ledger limits. |

Phase-2 collateral, network fees, change and min-ADA top-ups come from the approved wallet pool outside locked inputs. All value movement and fee arithmetic use bigint. Execution prices are converted from the provider's decimal representation to integer fractions. Per-tier reference script fees are rounded conservatively. [CIP-55 minimum UTxO funding](https://cips.cardano.org/cip/CIP-0055)

## Independent inspection

The [inspector](../off-chain/src/tx/inspect.ts) reads the original CBOR envelope and hashes the exact body bytes. It compares the decoded inputs, reference and collateral inputs, required signers, time, mint/burn, fee, output bytes, collateral return, script integrity, and witnesses to the prepared intent and verified budgets. It rejects unsupported body fields, auxiliary data, duplicate keys, unsigned envelopes already carrying key witnesses, and discrepancies in payouts or change. The returned verification function also pins the final evaluated body hash.

The v1 kernel supports one exact wallet funding/change address with a separate approved collateral pool and optional extra required signer credentials. The direct script path and the reference script path are tested on the real local ledger. The action-specific builders establish role approvals and economic intent before constructing a kernel plan. `just test-codec` reruns the byte-for-byte kernel regression.
