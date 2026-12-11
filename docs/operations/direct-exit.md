# Direct exit without the Shield API or database

A borrower can repay, and a lender can claim at maturity, without the Shield
web app, API server, indexer or MongoDB. Settlement needs only:

- a Preprod chain provider (the loopback gateway over your own relay and
  Ogmios, or public Koios),
- the public deployment manifest `deployments/preprod.json`,
- the off-chain CLI `off-chain/dist/cli.js` (built by `just build`), and
- the role key's own signature, from any wallet or signer.

The validator, not the server, decides what is valid. The CLI rebuilds the
exact transaction from the live agreement output, checks it against the
manifest, and refuses to submit a signed body that differs from the one it
prepared.

## What you need to know about the agreement

The agreement's current output reference (`txHash#index`) and its loan ID.
Both are on chain; any explorer or the provider's `address_utxos` for the
vault address shows the output, and its inline datum carries the ID. Keep
them from the loan page while the app is up, or read them from the chain.

## Steps

1. Set the environment for this command only:
   `CARDANO_NETWORK=preprod`, an empty `INDEXER_URL`,
   `DEPLOYMENT_MANIFEST=deployments/preprod.json`, and optionally
   `PREPROD_GATEWAY_URL=http://127.0.0.1:4888/api/v1/`.
2. Write a request (JSON) with `chain` (`network: "preprod"` and the
   manifest's `chain.fingerprint`), `lane: "Native"`, `request`
   (`agreement`, `expectedId`, `maxPayoutTopUp`) and `wallet`
   (`changeAddress`, `validity` slots from the current tip to at most 90
   slots ahead, plain `funding` outputs, one pure-ADA `collateral` output,
   `maxFee`, `maxCollateral`).
3. Prepare: `node off-chain/dist/cli.js repay prepare < request.json`
   (lender at or after maturity: `default prepare`). It prints the unsigned
   body, its hash, the fee and the required witnesses.
4. Inspect and sign the unsigned body with the role key. A CIP-30 wallet's
   `signTx(cbor, true)` returns a key witness set.
5. Submit: add `bodyHash` and `witnessSetCbor` to the request and run
   `node off-chain/dist/cli.js repay submit < signed-request.json`. It
   rebuilds, verifies the witness against the same body hash, submits, and
   prints the transaction hash.

`node off-chain/dist/cli.js default status < request.json` reports whether
an agreement is active or eligible for the lender's claim, by ledger time.

## Rehearsed on Preprod

`tests/e2e/repayment/direct-exit.ps1` runs these steps through
`scripts/direct-exit.ts` with the API server and MongoDB stopped: it first
checks that nothing listens on the API ports or 27017, then prepares, signs
and submits through the CLI. Each run appends one JSON line with the outage
check and the confirmed transaction.

The repayment window ends at maturity (the transaction's upper slot must not
pass it). From maturity on, only the lender's claim is valid; the ledger
rejects both an early claim and a late repayment, as
`tests/e2e/repayment/ledger-rejection.ps1` shows by submitting both to the
Preprod ledger.
