# CushionLend Shield product scope

Revision 2.0 of the [master specification](../MCP.md) governs this release, with the [user’s Docker-free and D: override](DECISIONS.md). CushionLend Shield is a non-custodial, fixed-term credit marketplace with isolated ADA collateral and optional prefunded default payouts. All F01–F28 are release requirements, including the separate programmable asset lane, actual local AI inference, independent exits and a reproducible demo.

## Roles and journeys

| Role | Journey | Authority |
| --- | --- | --- |
| Lender | Fund an offer, cancel while unspent, inspect an agreement, receive repayment, claim after maturity or assign the position | Authorizes cancellation and mature claim. Consents as seller when assigning their position. Posting the funded offer pre-authorizes a compatible acceptance. |
| Borrower | Compare total cost, accept with an explicit choice of 0–3 compatible protectors, inspect and sign the final body, monitor, repay in full or part, or refinance | Authorizes origination, repayment and refinance. Consents to position assignment. Borrower rights stay with the borrower. A third party may fund a repayment with borrower consent. |
| Protector | Review a specific offer, commit a funded reserve and premium, cancel when still unspent, monitor exposure or assign the position | Authorizes cancellation and consents to a sale of their position. The commitment pre-authorizes compatible origination and contractual reserve disposition. |
| Incoming position owner | Inspect price, rights, immutable terms and live agreement, sign the same body as borrower and seller | Receives only the approved role and specifically agreed deposit refund rights after confirmed assignment. |
| Public reader / developer | Explore current chain data, learn the roles, simulate risk, inspect test artifacts or reproduce the release | Read-only without a compatible signing wallet. Direct CLI access uses the authorized role and live chain state. |

Roles within an agreement use distinct payment credentials. MongoDB, listings, the UI, the indexer and the assistant have no authority over locked funds.

## Terms and boundaries

| Term | Product meaning |
| --- | --- |
| Lender offer / protection commitment | A funded script UTxO. A commitment is bound to the exact lender output reference, canonical terms hash and asset. An expired or orphaned commitment remains owner-refundable while unspent. An offer is fully consumed to originate a loan. |
| Agreement / LoanAuth | One authenticated live agreement UTxO identified by its genuine policy and asset name. The agreement ID identifies its history, while the current ref and state version identify the spendable state. |
| Protection / reserve / premium | A protector locks a fixed amount of the principal asset. The borrower pays the premium upfront and the protector keeps it after early repayment. On default the current lender receives the remaining reserve in kind along with remaining ADA collateral. Recovery can fall short of or exceed marked-to-market debt. |
| Debt / collateral / deposits | Fixed debt starts at principal plus fixed interest. Economic ADA collateral is measured in lovelace. Refundable deposits, output ADA funding, fees and phase-2 collateral are separately accounted. No locked obligation funds a fee. |
| Maturity / default | The ledger validity interval is finite and normalized to `[lo, hi)`. Repay, partial, refinance and assignment require `hi <= T`. Claim requires `lo >= T` and the current lender. Eligibility at maturity is derived, while a confirmed claim is a terminal settlement. |
| Position listing / assignment | A listing is nonbinding metadata. An assignment requires seller, incoming owner and borrower consent to the same transaction body, with exact tagged payment. A stale listing never represents authority over current state. |
| Credit passport | Public address-scoped chain history with provenance, window and sample size. It carries no identity, underwriting score or rating guarantee. A record summary card states, in a few sentences built by code from the same record, the loans taken and how they ended, partial repayments, refinances, average and largest principal, and the first and latest activity block. An optional "Word this with the local AI" control, off on every visit, sends only those aggregate counts and amounts to the loopback model (never the address, transaction hashes or per-loan history). The wording is shown only when every number in it equals a value of the record and it adds no judgement, score, advice or prediction; otherwise the code-built sentences are shown with the rule-based label. |
| Pricing history | Beside the lending offer form and the protection commitment form, the interest rates (and, for protectors, premium rates) that indexed agreements with the same principal asset and a similar term actually used, split into repaid, defaulted, refinanced and still open, each as 25th percentile, median and 75th percentile with its sample size. A group with fewer than three agreements shows "Not enough history". The server computes every figure from the index without any model; the screens present it as history and never suggest or fill in a value. |
| X-Ray / confirmation | X-Ray independently decodes the exact final unsigned body. Before signing, a plain-language summary states what the transaction does, written by code from the same expectation the X-Ray checks; it is marked as matching only when that check finds no mismatch, and an optional local-model rewording may use only its figures. Witnesses bind to that body. User statuses distinguish draft, awaiting signature, submitted, observed, confirmed, rejected, expired, rolled back and unknown. Confirmation depth is configurable; only verified chain observations can confirm. |

- Public execution targets Cardano **Preprod only**. The isolated local devnet exists for development and reproducible tests. Mainnet is disabled throughout. Use disposable test wallets and test assets. Verify the provider’s chain, wallet UTxOs and manifest independently of the wallet’s CIP-30 testnet identifier.
- Standard lane deployments support one configured test-only native principal asset identified by policy ID and asset-name bytes. Use ADA for collateral. Asset identity and decimals come from a verified manifest. The separate CIP-113 deployment must prove its custody and authorization rules and independent exits. An incompatible asset is refused before funds lock.
- Amounts and on-chain timestamps use canonical bounded integers. Keep the exact cumulative partial-release formulas, atomic refinance accounting, deposit refunds, unique obligation tags, and explicitly verified terminal batching from the master specification. Pin exact measurable bounds and artifact IDs only once they are measured and verified.
- Keep the release isolated from pooled liquidity, price-triggered liquidation, custody, oracle-dependent exits, token sales and identity scoring. Docker-free build, devnet, database and CI reproduce the same acceptance checks, with project downloads and writes on D:.

## Acceptance scenarios

Each row in the [feature matrix](acceptance/FEATURES.md) and [route matrix](acceptance/ROUTES.md) specifies a setup, action and observable success or failure. Reuse the master’s economic vectors and T01–T50 requirements. A scenario here is a test definition. Its tests execute the stated checks against the appropriate ledger, wallet, process, browser or runtime and record actual results. Read-only scenarios may use labeled illustrative data only where the product explicitly supports illustrations. Ledger cases require real ledger results.

For every write journey, verify fresh inputs, the configured asset and chain, output accounting, exact final body, explicit consent, and genuine confirmation. Exercise rejected consent, state races, time boundaries and rollback where relevant. For public read journeys, exercise empty, loading, stale and unavailable states as applicable, with safe recovery and no false confirmations.

## Competitive comparison

The [competitor matrix](../docs/research/COMPETITORS.md) compares documented mechanics. Shield’s hypothesis is the combination of independently prefunded reserves tied to a particular loan, atomic multi-party settlement and readable verification. The release demonstrates that combination on the real Preprod ledger. Existing partial payments, refinancing and lender position transfers are acknowledged explicitly.
