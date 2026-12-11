# Route acceptance matrix

Exercise UI routes in the browser and API endpoints through the real HTTP server. For write routes, check the underlying feature and ledger result as well as the visible result. For API failures, assert the documented error envelope and status when the failure is returned as an error. Use the shared network and deployment context, bounded inputs and established freshness semantics.

## UI routes

| Route | Feature coverage | Positive scenario | Negative scenario |
| --- | --- | --- | --- |
| `/` | F23 | Follow each role card to guidance and testnet app or docs. | At mobile width without a wallet bridge, guidance remains accessible and the illustrative flow carries its label. |
| `/app` | F01, F14 | Connect Preprod and reconcile balances, countdowns, activity and provider health. | Disconnect or lose provider access and show safe empty/stale state. |
| `/app/market` | F02 | Search, filter and paginate funded offers, then inspect full cost in the detail drawer. | Spent, expired and invalid offers are absent from actionable results. |
| `/app/market/new` | F02, F16 | Enter all terms, approve X-Ray and see the live funded offer after confirmation. | Invalid reserve bounds, wrong asset or canceled approval creates no offer. |
| `/app/protection` | F03 | Use the exposure calculator, confirm a commitment and cancel as its owner. | A stale or incompatible target cannot be selected for origination. |
| `/app/borrow/:offerRef` | F04, F05, F08 | Choose 0, 1 or 3 compatible protectors as terms allow, review costs and sign. Observe a real confirmed agreement. | A concurrently consumed offer forces refresh and never shows success. |
| `/app/portfolio` | F02, F03, F14 | Inspect open through closed positions on all three tabs and cancel an unused owner commitment. | Switch wallet and assert the prior wallet’s positions and pending actions clear. |
| `/app/loans/:id` | F06, F07, F14 | See verified terms, current UTxO, history, roles and matching actions. As current lender, claim a mature agreement. | Invalid ID, wrong role or early claim has no actionable spend. |
| `/app/loans/:id/repay` | F06, F09 | Inspect exact full and partial accounting and confirm a repayment before maturity. | At maturity, with insufficient balance or with stale state, block the action. |
| `/app/loans/:id/refinance` | F10 | Select a compatible fresh offer and see old/new flows and one confirmed lineage. | Reject insufficient replacement principal and show unchanged old loan after canceled signing. |
| `/app/positions` | F11 | Publish a verified nonbinding listing with live ref, expiry and price. | Reject an expired or replayed proof, and never advertise a stale listing as available. |
| `/app/positions/:id` | F11, F16 | All required parties inspect the same body and join verified witnesses before submission. | Disable submit after expiry, cancellation, changed body or missing witness. |
| `/app/risk` | F15, F21 | Adjust scenarios and compare recovery, reserves, shortfall and payoff. Ask the local guide about the calculated facts. | Reject invalid inputs and label the guide correctly when inference is unavailable. |
| `/app/explorer` | F17 | Use all supported search inputs and filter results, then follow matching external chain links. | Malformed queries fail safely and unauthenticated state is excluded. |
| `/app/explorer/:id` | F19 | Inspect verified state and timeline in 3D and the equivalent 2D view. | With WebGL disabled, retain equivalent interaction. Mark synthetic mode illustrative. |
| `/app/security` | F18 | Inspect and export current commit-bound evidence with measured budgets. | A missing or stale run cannot count as passed. |
| `/app/credit/:address` | F12 | Match history counts, sample window and links to confirmed address events. | Wrong-network or empty input cannot imply a person’s identity or creditworthiness. |
| `/app/analytics` | F20 | Verify counts, debt, reserves, defaults and freshness against known indexed history. | Show incomplete coverage or stale status during an outage or rollback. |
| `/app/activity` | F22 | Receive maturity and confirmed-tx notices, then mark read and dismiss. | After reconnect and rollback, deduplicate and correct the previous confirmation. |
| `/app/settings` | F01, F21, F25 | Check network/provider guidance, persist motion preference, disable AI and disconnect. | Disconnect clears wallet-scoped data, and disabled AI makes no inference calls. |
| `/docs` | F24, F27 | Find published hashes, ABI, API docs and the independent exit workflow. | If verified deployment data is unavailable, disclose that state without fabricated identifiers. |
| `*` | F25 | From a safe not-found page, use keyboard-accessible recovery navigation. | An invalid path or thrown route error never exposes an exception stack or secret. |

## API endpoints

| Method | Route | Feature coverage | Positive scenario | Negative scenario |
| --- | --- | --- | --- | --- |
| GET | `/health` | F26 | Get liveness and independently evaluate readiness. | Dependency outage must not report ready. |
| GET | `/api/v1/network` | F01, F26 | Return tip, verified network, supported assets and actual identifiers. | Mismatched provider/manifest cannot report a verified writable network. |
| GET | `/api/v1/offers` | F02 | Apply valid term, interest, asset and cursor filters and preserve sort order. | Reject excessive limit or malformed cursor and exclude invalid candidates. |
| GET | `/api/v1/offers/:ref` | F02 | Resolve a live ref and verify decoded terms. | A spent or malformed ref cannot be returned as live. |
| GET | `/api/v1/protection-offers` | F03 | Query an exact lender ref and page its compatible commitments. | Exclude an expired or mismatched commitment. |
| GET | `/api/v1/loans` | F14, F17 | Page authenticated agreements by address, role and state. | Reject invalid filters and exclude unauthenticated states. |
| GET | `/api/v1/loans/:id` | F14, F17 | Return matching current ref, history and freshness for a known ID. | Reject a malformed ID or return safe absence for an unknown ID. |
| GET | `/api/v1/wallet/:address/positions` | F14 | Reconcile confirmed role views for a valid address. | Reject a wrong-network or undecodable address. |
| GET | `/api/v1/tx/:hash` | F16, F17 | Compare confirmed status and decoded obligations to the ledger. | Return appropriate unknown status for valid unseen hash and omit private metadata. |
| GET | `/api/v1/utxos/:address` | F16, F27 | Read bounded wallet UTxOs from the configured provider. | Reject unsupported address, oversized limit and arbitrary remote URLs. |
| GET | `/api/v1/protocol-parameters` | F16, F26 | Return chain-matched era, tip, params and freshness. | Provider outage must not produce fabricated fresh parameters. |
| POST | `/api/v1/evaluate` | F16 | Evaluate a valid bounded unsigned transaction and return actual provider results. | Reject malformed or oversized CBOR; do not log, persist, sign or submit it. |
| POST | `/api/v1/simulate` | F15 | Return deterministic known vector and its inputs and assumptions. | Reject invalid units, numbers or probability. |
| GET | `/api/v1/analytics` | F20 | Reconcile time-window aggregates and coverage metadata. | Reject invalid range/cursor or mark incomplete data explicitly. |
| GET | `/api/v1/credit/:address` | F12 | Return address-scoped counts with verified sample dates. | Reject invalid address and disclose no coverage for empty history. |
| POST | `/api/v1/listing-challenges` | F11 | Issue a short-lived nonce bound to supported wallet and listing action. | Reject invalid action/network and enforce issuance rate limits. |
| POST | `/api/v1/listings` | F11 | Verify exact CIP-8/30 proof and consume a challenge once while creating metadata. | Reject wrong domain, stale state, missing proof or reused nonce. |
| GET | `/api/v1/listings` | F11 | Page nonbinding listings with current state and expiry. | Do not report an expired or changed version as tradeable. |
| DELETE | `/api/v1/listings/:id` | F11 | Verify the owner's separate cancellation proof and remove the listing metadata. | Reject a creation proof or another wallet and leave chain state untouched. |
| GET | `/api/v1/evidence` | F18 | Filter sanitized runs by commit and suite. | Exclude secrets, raw witnesses and mismatched runs from current passing results. |
| GET | `/api/v1/events` | F20, F22 | Receive heartbeat, resume after event ID and reconcile rollback. | Reject invalid filters and bound excessive streams. Polling fallback preserves accurate status. |
| POST | `/api/v1/assistant/explain` | F21 | Use actual local inference with deterministic facts when enabled. | Reject invalid requests and time out safely with no remote, wallet or signing call. |
| GET | `/api/v1/openapi.json` | F24 | Parse generated OpenAPI and reconcile routes and schemas with the service. | Assert the schema never exposes private keys, provider tokens or internal stack traces. |
