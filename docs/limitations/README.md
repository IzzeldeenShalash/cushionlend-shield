# Limitations and risks

CushionLend Shield is a **Preprod testnet** build. Its assets have no
monetary value. Nothing here is a security audit, a formal proof or an
offer of a financial product.

## What the tests establish

- The Security Inspector's T01–T50 report comes from tests that ran on a
  named commit and blueprint digest. A test proves the case it builds. The
  Aiken suite builds complete invalid transaction contexts; the Yaci and
  Preprod runs submit balanced malicious transactions to a real ledger.
  Each check states its layer: a ledger rejection, a node evaluation, an
  off-chain builder refusal, a reading of chain state, or an acceptance.
  Every contract-critical rejection test has at least one ledger rejection;
  T27 and T50 expect acceptance or an equal result instead. A builder
  refusal is reported as a builder refusal, never as a ledger result.
- An attack set is finite. The Preprod runs change one thing in an honest
  body per attack; they do not enumerate every malformed transaction.
- Execution budgets were measured on the transactions the suites build,
  including three-protector, refinance, batch and assignment flows. A
  larger real-world transaction (more unrelated inputs, bigger wallets) has
  less headroom.
- Upstream libraries (ContractsLibrary, the CIP-113 reference) are pinned;
  their audits or specifications do not cover Shield's settlement design
  ([provenance](../provenance/README.md)).

## Protocol and economic risks

From [THREAT_MODEL.md](../../spec/THREAT_MODEL.md):

- Prices at default are outside the contract. A lender can recover less
  than principal plus interest; a borrower may rationally default. There is
  no oracle, liquidation or margin call by design.
- Borrowers, lenders and protectors can collude even with different keys.
  Transfers need the stated consents and a fresh state, but listings are
  off-chain, nonbinding and can be stale.
- A programmable (CIP-113) issuer's rules affect exit value, and such a
  principal cannot use the native lane.
- Duplicate submissions compete for the same UTxO; one wins.
- Malformed offers are excluded from matching; an undecodable post may be
  unrecoverable even by its owner.

## Product limits

- Preprod only. Mainnet, Preview and unknown networks are refused.
- One verified native principal asset per deployment (tUSDM, shown in base
  units because the manifest has no decimals).
- At most three protectors per agreement.
- The server builds bodies but never signs or submits; a user needs a CIP-30
  wallet. Eternl was verified; Lace's connector did not load in testing
  ([DECISIONS.md](../../spec/DECISIONS.md), wallet connection). Phones get a
  read-only view.
- The indexer reports coverage and staleness; analytics, credit passports
  and notifications are only as complete as the index. Notifications are
  delivered while the app is open (no push service).
- The AI Risk Assistant is local, explains figures already on the page, and
  refuses advice, forecasts, actions and secrets. It can still be wrong.
- Public Koios is rate-limited; long Preprod runs used a self-hosted relay.
- CI runs the checks that need no keys (both release profiles without the
  live index). The real-wallet suite, the Preprod attack runs and the
  product walkthrough need the operator's test wallets and relay; they
  run on the operator's host and feed the security report, not CI. The workflow has not run on
  GitHub, because nothing was pushed.
- There is no hosted demo; the product runs locally against Preprod.
