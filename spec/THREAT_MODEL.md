# Shield v1 threat model

Ledger enforcement is the custody boundary. Wallet owners, counterparties, collaborators, builders, issuers, frontend, backend, indexers and provider observations are independently untrusted. A datum, payout address, API response, listing or apparent local confirmation cannot grant authority. Current chain observation and a verified immutable deployment are inputs to off-chain decisions. Losing the server, wallet frontend, indexer or operator cannot take away an authorized owner's independent exit.

## Invariant review

The controls below are the protocol's design requirements. The ABI suite exercises codec and candidate rules. Ledger rejections and execution budgets are checked by the validator and integration tests and reported per MCP test in the Security Inspector's T01–T50 report.

| ID | Transitions and mandatory checks | MCP tests |
| --- | --- | --- |
| I01 | Origin/refinance +1 from an actual consumed lender ref at the deployment vault only. LoanAuth under the policy recovered from ledger purpose and correct derived name required for every agreement spend. | T01–T05, T25, T39 |
| I02 | One exact continuing output, version +1 for partial/assignment. Full/default/old refi have none. Origination and the fresh side of refinance have exactly one version-zero state at the pinned address. | T05, T06, T31, T32 |
| I03 | Lender principal matches exact asset and quantity; borrower receives P or old lender receives D plus borrower receives only P_new−D. | T07, T08, T30 |
| I04 | All origination, repayment, reserve and refinance arithmetic is bounded and exact. Repeated partials use remaining debt and original balances. | T09, T26–T28, T30, T43 |
| I05 | Match each nonzero obligation to a unique exact tag including ID, input version, action, role, ordinal and output address. No extra tags in its namespace or reused output. | T12, T13, T30, T32, T35 |
| I06 | Disjoint input groups account for each relevant consumed vault input. Each consumed protector delegates to one matched coordinator, never a datum-only or reference input. | T09, T14 |
| I07 | Entire finite normalized validity range for acceptance/refinance/repay/assign is on the allowed side of every deadline. Default starts at maturity. Cancellation remains authorized after expiry. | T09, T15–T17 |
| I08 | Required key signer membership and address binding. Borrower signs controlled loan actions. Seller, buyer and borrower sign assignment. Lender signs default; offer owner signs cancellation. | T10, T18, T19, T33, T42 |
| I09 | Fees, min ADA and phase-2 collateral use external wallet funds. Exact contract refunds and principal never fund change or fees. | T11, T20, T29, T44 |
| I10 | Partial preserves all original terms, role keys and deadline. Assignment changes only the selected owner, explicit refund rights and version. A refinance starts a fresh contract. | T06, T21, T33–T35 |
| I11 | Return exact economic collateral, reserves and deposits independently, skip zero payments, and pay premiums from borrower wallet funds. | T11, T22–T24, T27, T44 |
| I12 | Financial settlement depends on the applied validator, required participant keys and current ledger. No updater, static service key, database, liquidation bot or price feed. | T38, T49 |
| I13 | Cap datum sizes, quantities, groups, time and lists. Match exact address credentials and exact asset IDs; recognize malformed offers without making them matchable. | T02, T08, T10, T17, T36, T37, T40, T50 |
| I14 | Exact IDs, group disjointness and payout namespaces preserve composition with other loans, unrelated inputs and extra signers. | T12–T14, T19, T32 |
| I15 | All names and quantities under own policy match a derived complete map. A refinance has the old −1 and new +1 with different IDs. No arbitrary receipt authority. | T03, T04, T24, T25, T31 |
| I16 | Keep principal asset identity and lane immutable in both handlers. Transfer/assignment cannot carry auth out of the successor. Programmable configuration requires issuer restriction and recovery proof before enabling writes. | T40, T41 |
| I17 | Strict exact state value, bounded refunds/top-ups, immutable parameters and no unrelated assets. Offer cancellation refunds actual input value when owner is recognized. | T29, T36, T50 |
| I18 | lovelace and principal never share units. Bigint valuation and accounting, separate declared output funding and external fee/collateral handling. | T20, T29, T43 |

## Trust and residual risk

- Borrowers, lenders and protectors can collude even when keys differ. Position transfers require the specified consent, a fresh spent state reference and exact seller payout. Off-chain listings can become stale and may be misleading. Duplicate client submissions compete for the same UTxO.
- Prices at default are outside the contract. The lender can recover less than principal plus interest or receive an over-recovery. A borrower may rationally default. Reserve liquidity and an issuer's restrictions affect exit value. A programmable issuer cannot be accepted through the native lane.
- Compromised builders, APIs and wallets may present different transaction bodies. Confirm network, applied script identity, every input and tagged payout from independently inspected CBOR. Require witness signatures over that body; invalidate state based on chain evidence, including rollback.
- Untrusted data can cause resource pressure. Readers cap CBOR, shape and quantities. On-chain validation must enforce bounded groups and datums and reject unrelated assets in genuine state. Invalid offer posts are excluded from matching. A recoverable recognized owner can cancel even where admission rejects the offer. Undecodable posts may be unrecoverable.
- Maximum-size flows require actual ledger execution-budget tests. A passing static size/minimum-ADA estimate establishes only output fit under the observed parameters.
