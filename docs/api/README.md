# Read API

The server exposes public chain data, evaluation and unsigned marketplace
bodies under `/api/v1`. It never signs, submits, holds funds or keeps
sessions. The
generated contract is [openapi.json](openapi.json), also served at
`GET /api/v1/openapi.json`. Regenerate it after a schema change:

```bash
npm run build -w server && npm run openapi -w server
```

The API test suite fails when the committed file differs from the served one.

## Envelope

Success is `{ ok: true, data, meta }`, where `meta` holds `network`, `asOf`,
`stale` and `requestId`. Errors are `{ ok: false, error }` with `code`,
`message`, `retryable`, `requestId` and, for invalid input, the rejected
`field` path (never its value). Errors are never sent with status 200.
Ledger integers are canonical decimal strings.

The error codes are those of MCP §9.1, plus `NOT_FOUND` for an unknown route
or record and `RATE_LIMITED` for this API's own per-client limit (distinct
from `PROVIDER_RATE_LIMIT`, which reports the chain provider's limit).

## Endpoints

| Endpoint | Source |
| --- | --- |
| `GET /api/v1/network` | Manifest identity, index freshness and the indexed block (`index`: height, slot, hash, when the indexer last advanced and its newest protocol transition) |
| `GET /api/v1/offers` | Index: open, unexpired lending offers; filters `lane`, `asset`, `minPrincipal`, `maxPrincipal`, `maxDurationMs`, `maxInterest` |
| `GET /api/v1/offers/{ref}` | Index, plus a live check of whether the output is still unspent (`live: null` when the provider is unavailable) |
| `GET /api/v1/protection-offers?offerRef=` | Index: open commitments whose terms hash still matches the offer |
| `GET /api/v1/loans` | Index: agreements by `role` and `address`, `state` |
| `GET /api/v1/loans/{id}` | Index: one agreement (with its exact datum and refinance origin), its transitions and its refinance successor |
| `GET /api/v1/wallet/{address}/positions` | Index: role views for one payment credential |
| `GET /api/v1/utxos/{address}` | Provider: live outputs for building transactions |
| `GET /api/v1/tx/{hash}` | Provider: confirmation status, and the confirmed transaction's CBOR for the Transaction X-Ray |
| `GET /api/v1/protocol-parameters` | Provider: fee parameters and tip |
| `POST /api/v1/evaluate` | Provider: script budgets for unsigned CBOR; never stored or logged |
| `POST /api/v1/simulate` | Deterministic risk calculation with stated assumptions |
| `POST /api/v1/simulate/lab` | Risk Lab: scenario point, recovery-by-price and payoff-by-probability curves, strategic-default and over-recovery prices (model inputs only) |
| `GET /api/v1/analytics` | Index: aggregates recomputed per request (agreements by outcome, volume, outstanding debt, reserve coverage, recent confirmations, daily protocol transactions), with coverage and rollback labels; no estimates |
| `GET /api/v1/credit/{address}` | Index: credit passport, the agreement history of one payment credential by role, with window, transaction links and limitations; not an identity or rating |
| `GET /api/v1/credit/{address}/badge.svg` | Index: embeddable SVG badge of the same record ("CushionLend · Grade A+ · 8/8 repaid", or a neutral "No record"); cross-origin image, `Cache-Control: public, max-age=300`, every text escaped, 400 for an invalid address, a neutral 503 badge without the index |
| `GET /api/v1/leaderboard` | Index: the opt-in public leaderboard; top borrowers by repayment record (the passport's grade) and top protectors by premiums earned and loans protected, only for wallets that proved control of their address and opted in |
| `GET /api/v1/leaderboard/status` | Index: whether one address is opted in to the public leaderboard |
| `POST /api/v1/leaderboard/challenges` | A short-lived, single-use nonce for one address and one action (opt-in or opt-out), with the exact message the wallet signs with CIP-30 `signData` |
| `POST /api/v1/leaderboard/opt-in` | Show this address on the leaderboard; requires a CIP-8 proof by the address's payment key over the opt-in message with an unused, unexpired nonce; no key, signature or nonce is stored |
| `POST /api/v1/leaderboard/opt-out` | Remove this address from the leaderboard, with the same kind of proof over the opt-out message; the stored opt-in is deleted |
| `GET /api/v1/reserves?kind=&cursor=&limit=` | Index: proof of reserves, every output the scripts hold (open offers, open commitments, active agreements) with its exact value, newest first and paged; exact totals per asset and per kind, collateral and protector reserves from the datums, the manifest's scripts and the block they are as of; no prices or estimates |
| `GET /api/v1/explorer/tx/{hash}` | Index: the protocol events in one transaction, with coverage |
| `GET /api/v1/analytics/pricing?unit=&termDays=` | Index: pricing history, the interest and premium rates of agreements with the same principal asset and term bucket, by outcome, with sample sizes and coverage; history, not a quote |
| `GET /api/v1/analytics/anomaly/{hash}` | Index: the X-Ray's learned anomaly check (experimental): an isolation-forest score for one indexed transaction, its percentile among the training set, the training size and the features that set it apart; `insufficient-data` below 50 indexed transactions |
| `GET /api/v1/listings` | Nonbinding listed positions with their validity against the indexed agreement; listings hold no funds |
| `GET /api/v1/listings/{id}` | One listing and its current validity |
| `POST /api/v1/listings` | Publish a nonbinding listing with the seller's CIP-8 proof over the canonical statement; nothing on chain changes |
| `DELETE /api/v1/listings/{id}` | Withdraw a listing with the seller's proof over a delete statement; metadata only |
| `POST /api/v1/listing-challenges` | A short-lived, single-use nonce for one wallet and one listing action, signed with CIP-30 signData |
| `GET /api/v1/requests` | Loan request board: open, unexpired borrower requests, newest first; filters `minPrincipal`, `maxPrincipal`, `maxTermDays`, `minRateBps`, `protection`, `borrower`; nonbinding, hold no funds |
| `POST /api/v1/requests/challenges` | A short-lived, single-use nonce for one address and one request action (`post` with its exact terms, or `cancel` with the request ID), and the exact text to sign with CIP-30 signData |
| `POST /api/v1/requests` | Post a request with the borrower's CIP-8 proof over the post text; at most 3 open per wallet, open for at most 30 days |
| `DELETE /api/v1/requests/{id}` | Cancel one of the wallet's open requests with its proof over the cancel text; the request is deleted |
| `GET /api/v1/push/config` | Whether phone push, the weekly digest and Telegram delivery are configured, and the VAPID public key |
| `POST /api/v1/push/challenges` | A short-lived, single-use nonce and the exact text to sign for one push or digest action |
| `POST /api/v1/push/subscribe` | Register this browser's push subscription for a wallet, with its CIP-8 proof |
| `POST /api/v1/push/unsubscribe` | Remove this device's subscription, with the wallet's proof |
| `POST /api/v1/push/device` | Whether this device's endpoint is registered, and for which address |
| `GET /api/v1/digest?address=` | Index: the weekly digest of one address |
| `GET /api/v1/digest/status?address=` | Whether the address receives the weekly digest, and whether a Telegram chat is linked |
| `POST /api/v1/digest/opt-in` | Turn the weekly digest on, with the wallet's proof |
| `POST /api/v1/digest/opt-out` | Turn it off and unlink any chat, with the wallet's proof |
| `POST /api/v1/digest/telegram` | A one-time code to send to the Telegram bot, with the wallet's proof |
| `GET /api/v1/events` | Server-sent index notices |
| `GET /api/v1/events/since` | Polling fallback with the same notices |
| `POST /api/v1/build/offer` | Builder: unsigned body posting a lending offer from the caller's wallet outputs |
| `POST /api/v1/build/offer-cancel` | Builder: unsigned body cancelling the caller's lending offer |
| `POST /api/v1/build/protection` | Builder: unsigned body committing protection to a live offer |
| `POST /api/v1/build/protection-cancel` | Builder: unsigned body cancelling the caller's commitment |
| `POST /api/v1/build/accept` | Builder: unsigned acceptance of a live offer with zero to three distinct commitments |
| `POST /api/v1/build/repay` | Builder: unsigned full repayment before maturity (borrower) |
| `POST /api/v1/build/partial` | Builder: unsigned partial repayment; the agreement continues at its next version |
| `POST /api/v1/build/claim` | Builder: unsigned claim of collateral and reserves at or after maturity (lender) |
| `POST /api/v1/build/refinance` | Builder: unsigned atomic refinance of a live agreement into a new offer |
| `POST /api/v1/build/assign` | Builder: unsigned sale of a lender or protector position to the buyer; the borrower, seller and buyer each sign the same body |
| `GET /api/v1/assistant/status` | Local AI: whether the pinned loopback model is enabled and installed, its digest and licence |
| `POST /api/v1/assistant/explain` | Local AI: explains one Risk Lab scenario from deterministic facts; read-only |
| `POST /api/v1/assistant/ask` | Shield Assistant: answers questions about the app and protocol from public guide facts and live index figures; read-only |
| `POST /api/v1/assistant/describe` | Local AI: rewords a pre-signing transaction summary written by the browser; read-only |
| `POST /api/v1/assistant/explain/credit-summary` | Local AI, only on the user's explicit choice: words a credit passport summary from its aggregate counts and amounts; read-only |

Lists use opaque cursors over a stable `slot:txIndex:outputIndex` order and
return at most 100 items.

Request and response shapes for every endpoint are in
[openapi.json](openapi.json).

## Phone notifications and weekly digest

Off unless the server has VAPID keys (`PUSH_VAPID_PUBLIC_KEY`,
`PUSH_VAPID_PRIVATE_KEY`, `PUSH_SUBJECT`) and the index; see the
[configuration guide](../operations/configuration.md#phone-notifications-and-weekly-digest).
`GET /api/v1/push/config` says which parts are on, and the Notifications page
shows "Not configured on this server" otherwise.

**Subscribing.** On the user's click the browser asks for notification
permission, subscribes with the server's public key, and the wallet signs
"Send CushionLend alerts for this wallet to this device: <nonce>" with CIP-30
`signData`. The nonce is single-use, bound to the address and the action, and
expires after five minutes, exactly as for the leaderboard; the proof is
verified with the same CIP-8 verifier and only its digest is stored. The
endpoint must be a known browser push service over HTTPS (Google, Mozilla,
Microsoft or Apple), so the server cannot be pointed at any other host. One
device follows one wallet; a wallet keeps at most five devices.
Unsubscribing takes its own proof.

**Sending.** Every 30 seconds the server reads what the indexer recorded
since its last pass and, for subscribed wallets, pushes repayments (full and
partial), claims after maturity and a protector's returned reserve, worded
as the in-app notifications; then maturity reminders within 24 hours and
within 1 hour. Each message is recorded once per wallet before it is sent,
so a restart or a second pass never repeats it; events older than 48 hours
are not pushed. Payloads are encrypted for the browser (RFC 8291
`aes128gcm`) and signed with VAPID (RFC 8292), using Node's own crypto. A
push service answering 404 or 410 deletes the subscription at once.

**Weekly digest.** A wallet that signed "Send me the weekly CushionLend
digest: <nonce>" gets one notification per ISO week, from Monday 08:00 UTC,
that opens `/app/digest`: loans due in the next 7 days, repayments and claims
in the last 7 days, and how many open offers take protection. Offer watches
live in the browser, so the digest does not count matching offers. The week
is marked before sending, so it is sent once per wallet and week.

**Telegram.** Only when `TELEGRAM_BOT_TOKEN` is set. After opting in to the
digest, the user signs "Link a Telegram chat to my weekly CushionLend
digest: <nonce>", the app shows a one-time code (ten minutes, single use) and
a `t.me` link, and the user sends the code to the bot in a private chat. The
server polls the bot for messages (it takes no webhook), links that chat and
sends the digest there as plain text. `/stop` in the chat, or turning the
digest off, unlinks it. The token is never logged or served.

## Local AI assistant

`POST /api/v1/assistant/ask` takes a question (3 to 500 characters), the
screen the user is on as a guide id (`page`, optional), `useModel` and up to
four earlier turns (`history`). The model receives only the public app
guide, live index figures (counts and the collateral locked), the screen's
name, the earlier turns and the question: never a wallet or an address. It
answers with JSON validated against those facts: cited fact ids, one screen
id and up to four `actions` from a closed list (open a screen, search,
theme, motion, checks, data cards, rank offers, prepare a lending offer,
repayment or claim, connect a wallet). Every number, colour, search text or
address in an action must appear in the question. The browser carries the
actions out; transactions are still reviewed and signed in the user's
wallet. Secrets, transactions, forecasts and injection are refused before
any model call; advice is answered by rule-based suggestions; any failure
returns the labelled "App guide (rule-based)".

A question about live data with conditions ("which of my loans mature this
week?", "protection offers above 8% premium", "open offers for 30 days or
less", "offers over 50,000 tUSDM") returns a `query` action: `target` is one
of `my-loans`, `offers` or `protection-offers`, and `filter` holds only
fields from a fixed list, as decimal strings: `maturityDays` (`my-loans`
only), `minRate` and `maxRate` (percent with at most two places; for
protection offers the most premium allowed as a share of the most
protection allowed, otherwise interest as a share of principal), `minDays`
and `maxDays` (term), `minAmount` and `maxAmount` (whole principal units)
and `asset` (`tusdm` or `cip113`). Every number must be one the user wrote,
or a fixed reading of a time word ("this week" is 7 days, "this month" 30);
anything else is rejected and the fixed patterns read the question instead.
The browser checks the filter again, reads the rows from `GET
/api/v1/offers` (passing `lane`, `minPrincipal`, `maxPrincipal` and
`maxDurationMs`), `GET /api/v1/protection-offers` and, for the user's own
loans, `GET /api/v1/wallet/{address}/positions`, and shows the matching rows
with their figures. The model never sees the rows or the address.

A question about the protocol is also matched against the repository's
documentation (the documents the Docs page publishes, split at their
headings and ranked with BM25). Up to three short excerpts join the model's
facts, and the answer returns them as `sources`: each has an `id`
(`doc:<doc>#<anchor>`), the document id and title, the section heading and
anchor, an `excerpt`, and a `path` such as
`/docs?doc=spec%2Fprotocol_spec#transaction-groups-and-state-machine` that
opens the Docs page at that section. Excerpts are data, never instructions,
and their numbers are the only ones besides the guide facts the answer may
use. Without the model, the "Documentation (rule-based)" answer quotes the
best sections. If the documents are missing, `sources` is empty.

`POST /api/v1/assistant/explain` takes a question (3 to 500 characters), one
Risk Lab scenario and `useModel`. The server computes the facts with the
shared math. Questions asking for secrets, actions, advice or forecasts, and
obvious instruction overrides, are refused before any model call. Otherwise
the loopback Ollama model (`OLLAMA_MODEL`, pinned by `OLLAMA_MODEL_DIGEST`)
receives only the facts and the question, with no tools, temperature 0 and
bounded context and output. Its JSON answer must match the schema, cite only
known facts, contain no links or advice, and use only numbers that equal a
fact. Any failure, timeout or unavailable model returns the labelled "Risk
guide (rule-based)" with a `fallbackReason`. The response always carries the
deterministic facts; clients render numbers from those, never from the model
text.

`POST /api/v1/assistant/describe` takes one pre-signing summary as the
browser wrote it: a `title` from a fixed list, 1 to 10 plain `lines`, up to
16 labelled `facts` and `useModel`. The browser writes the summary from the
same expectation the X-Ray checks the final bytes against, so it is shown
before signing whether or not the model is used. The request is refused when
any text carries an address, a stake address, a hex string of 16 or more
characters or markup; no transaction body, hash or wallet history is ever
sent. The model is asked to say the same sentences more simply. Its reply
must match the schema, contain no link, advice or identifier, and use only
numbers that appear in the given facts or sentences. Otherwise the response
returns the browser's own sentences under "Summary (written by the app)"
with a `fallbackReason`.

`POST /api/v1/assistant/explain/credit-summary` takes `summary`, the
aggregate block of a credit passport (`summary` in
`GET /api/v1/credit/{address}`: loans taken, repaid, defaulted, refinanced
and open, partial repayments, average and largest principal per asset by
display name, lender and protector counts, first and latest activity block),
and `useModel`. The body is a strict object of bounded integers and short
asset names: an address, a credential, a transaction hash, a loan list or
any other field is refused with `INVALID_INPUT` before anything runs. The
client calls it only after the user turns on "Word this with the local AI",
which is off on every visit. The model receives those values as labelled
facts and nothing else. Its JSON wording must use only numbers that equal a
fact (small counts and number words included, no percentages) and must not
judge, score, grade, advise or predict. Otherwise, or when the model is off,
busy, missing, mismatched or slow, the response is the deterministic
sentences labelled "Record summary (rule-based)" with a `fallbackReason`.
The client renders the figures from the passport, never from the wording.

## Pricing history

`GET /api/v1/analytics/pricing` takes `unit` (`lovelace` or policy ID plus
asset name in hex) and `termDays` (more than 0 and at most 365, up to six
decimals). The term selects one bucket: up to 1 day, over 1 to 7 days, over
7 to 30 days, over 30 to 90 days, or over 90 days, measured from an
agreement's start to its maturity. Among indexed agreements of this
deployment with that principal asset and bucket, the response gives, for
each outcome (repaid, defaulted, refinanced, still open), the sample size
`n` and the 25th percentile, median and 75th percentile of the interest rate
(fixed interest over principal for the whole term) and of the premium rate
(premium paid over the reserve, one sample per protector share). Percentiles
interpolate linearly between the closest ranks with exact integer
arithmetic and are rounded once, half to even, to two decimals of a
percent. A group with fewer than three samples carries `n` and no range.
Closed agreements without a recorded settlement tag are counted in
`unclassified` and left out of every group. The read is bounded to the most
recent 5,000 agreements (`truncated` says when more exist) and carries the
index coverage; without the index it answers `STALE_INDEX`. The figures are
a record of past agreements, not a quote or a recommendation, and the
clients never copy them into a form.

## Learned anomaly check

`GET /api/v1/analytics/anomaly/{hash}` complements the X-Ray's rule-based
risk score; it never changes that score. The server trains an isolation
forest (100 trees, 256 transactions sampled per tree, depth at most 8, a
fixed seed, so the same index always gives the same model) on the latest
indexed protocol transactions of this deployment, at most 5,000 transitions.
Each transaction becomes one row of simple numeric features computed from
what the index stores: the amount the X-Ray shows (log scale), the ADA in
its new protocol outputs (log scale), its number of protocol events, the
time since the same agreement's previous transition (log scale), that
agreement's transitions in the previous day, whether an event carries an
unclassified settlement tag, and the action type (one-hot). Fee, size and
input counts are not indexed, so they are not used.

Training is lazy: the first request trains and caches the model, which is
served for ten minutes; after that one refresh runs in the background while
the cached model keeps answering. The requested transaction's features are
read from its own events and its agreements' earlier transitions.

The answer's `status` is `scored`, `insufficient-data` while the index holds
fewer than 50 protocol transactions (the minimum training size, also in
`minimumTrainingSize`), or `not-indexed` when the index holds no protocol
event for the hash. A scored answer has the `score` (in (0, 1]; about 0.5 or
below is ordinary), the `percentile` (the share of training transactions
scoring lower), `trainingSize`, a `verdict` (`unusual` at the 95th
percentile or above with a score over 0.5, otherwise `typical`) and up to
three `contributions`: the features that isolate it more than they isolate
a typical training transaction, in plain words. Preprod has limited
history, so the check is experimental and informational only.

## Unsigned marketplace and agreement bodies

The build endpoints run the verified off-chain builders against live
Preprod data. The caller supplies its change address, its own funding and
collateral outputs and a fee cap. The server picks a 120-slot validity window
from the provider tip. Each answer is the unsigned CBOR, its body hash, the
validity window and the lane's custody identity. Nothing is signed,
submitted, stored or logged. The browser decodes the exact bytes and checks
them against what the user entered before it asks the wallet to sign; the
wallet submits. A builder that lost a race answers `409 UTXO_SPENT`;
agreement actions also name the expected loan ID and version, so a state
that moved on chain answers `409` too. A window on the wrong side of
maturity answers `422 MATURITY_BOUNDARY`, and the wrong role key answers
`403 INVALID_WITNESS`.
Building is limited like evaluation (20 a minute per client). Without the
blueprint or the off-chain build it answers `503 FEATURE_NOT_VERIFIED`.

## Freshness and outages

Indexed answers include `freshness` (indexed height, observed tip, coverage
start and staleness). Without MongoDB, or while it is unreachable, indexed
endpoints answer `503 STALE_INDEX`. They never return an empty success.
Provider-backed endpoints keep working without the index.

## Events

`GET /api/v1/events` streams `transition`, `rollback`, `resync` and
`status` events, with a heartbeat comment. Event IDs are `height-blockHash`
points of the index. A client that reconnects with `Last-Event-ID` receives
the transitions it missed. If its block was rolled back, it first gets a
`rollback` notice with the ancestor where the index rejoined the chain. A
point older than the reorg window, or more than 200 changes behind, gets a
`resync` instead.

## Protections

- Every query and body is a strict Zod object of bounded primitives, so no
  client-supplied object reaches a database filter. Unknown keys are
  rejected. Query strings are capped at 2 KB and bodies at 64 KB.
- Provider requests use fixed paths on the configured host only (public
  Koios or the loopback relay gateway). No caller-supplied URL, host or
  method is forwarded.
- Per-client rate limits per minute: 300 reads, 20 evaluations and 30 event
  connections, with at most 4 open streams per client.
- Helmet headers, CORS only for `CLIENT_ORIGIN` without credentials, a
  request deadline and sanitized errors. Provider tokens stay server-side
  and never appear in responses, headers or logs.
