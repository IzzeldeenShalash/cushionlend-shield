# Architecture

The repository keeps the `cardano-init` component layout. Components compose
through two seams only: the CIP-57 blueprint (`blueprint/plutus.json`, plus
the derived `blueprint/shield-abi.json`) and the root `.env`. See
[AGENTS.md](../../AGENTS.md) for the golden rules.

```
on-chain/ (Aiken) ──build──▶ blueprint/plutus.json ──▶ off-chain/ (Mesh builders)
                                       │                     │
                                       ▼                     ▼
                            packages/shared (ABI codecs,   server/ (Express API, indexer)
                            economics, Transaction X-Ray)        │        │
                                       │                  MongoDB rs0   Preprod provider
                                       ▼                                (relay gateway or Koios)
                                 client/ (React PWA) ──CIP-30──▶ user wallet (signs, submits)
```

## On-chain

Plutus V3 validators compiled by Aiken 1.1.24
([PROTOCOL_SPEC.md](../../spec/PROTOCOL_SPEC.md)):

- `offer_vault.shield`: one multi-purpose script per native deployment.
  Its spend handler holds lender offers, protection commitments and
  agreement states at one vault address; its mint handler is the LoanAuth
  policy. Every agreement spend requires the LoanAuth token named after the
  agreement ID, recovered from the ledger purpose, never from a datum.
- Transition modules under `on-chain/lib/shield` (origination, protected
  origination, partial and full repayment, default claim, refinance,
  assignment, cancellation) are dispatched from that handler
  (`vault_dispatch.ak`).
- `programmable_vault.*` and `programmable_adapter.*`: the CIP-113
  programmable-principal lane, with an immutable transfer stance and a
  one-shot bootstrap authority ([COMPATIBILITY.md](../../spec/COMPATIBILITY.md)).
- `giftcard.*`: the scaffold's worked example, kept for the devnet baseline.

Payouts are matched to unique `SettlementTag` inline datums (agreement ID,
input version, action, role, ordinal), which is what lets several
agreements settle in one transaction without double satisfaction
([THREAT_MODEL.md](../../spec/THREAT_MODEL.md), I05 and I14).

## Off-chain

- `off-chain/`: Mesh 1.9.2 builders (`LenderOfferVault`, `ProtectionVault`,
  `AgreementVault`, `RepaymentVault`, `PartialRepaymentVault`, `DefaultVault`,
  `RefinanceVault`, `AssignmentVault` and the programmable lane).
  They load the blueprint, verify the deployment manifest against the chain
  and build balanced unsigned bodies. They never sign for users.
- `packages/shared`: the ABI codecs generated from the blueprint, exact
  bigint economics ([ECONOMICS.md](../../spec/ECONOMICS.md)) and the
  **Transaction X-Ray**: a CBOR decoder and checkers (`checkMarketTx`,
  `checkLoanTx`) that the browser runs on the exact body before the wallet
  signs.

## Server

`server/` is an Express API and a chain indexer.

- The API serves reads, Ogmios evaluation, and unsigned bodies from the
  builders (`/api/v1/build/*`). It has no submit route, no signing key and
  no session. Inputs are strict Zod schemas; provider calls use fixed paths
  on one configured host. See [API](../api/README.md).
- The indexer follows the vault from the deployment block, authenticates
  every state by policy and validator, writes each block's events,
  snapshots and checkpoint in one MongoDB transaction, and rebuilds on
  rollback. Staleness is reported, never hidden
  ([indexer.md](../operations/indexer.md)).
- The local AI Risk Assistant calls a loopback Ollama model with refusal
  and number-grounding guards, and falls back to a rule-based guide.
  The Shield Assistant turns data questions into a filter from a fixed
  list that the browser runs against the read API, and answers protocol
  questions from a small BM25 index of the documentation, loaded at
  startup and cited as Docs page links; without the files that index is
  off.
- The X-Ray's learned anomaly check is an isolation forest (in
  `packages/shared`, seeded and bounded) that the server trains lazily on
  the indexed protocol transactions and caches for ten minutes. It shows
  whether one transaction looks typical or unusual among them, with its
  percentile and the training size, beside the rule-based risk score, which
  stays the primary explanation and is never changed by it. Below 50
  indexed transactions it answers that there is not enough data. Preprod has
  limited history, so the check is experimental and informational
  ([API](../api/README.md#learned-anomaly-check)).

## Client

`client/` is a React 19 / Vite 8 installable PWA with lazy routes for
the market, borrowing, repayment, refinance, portfolio, secondary market,
explorer, Risk Lab, 3D visualizer, assistant, activity, settings and the
Security Inspector. It talks to the same-origin API and a CIP-30 wallet.
The service worker caches only the static shell; API responses are never
cached.

## Trust boundaries

The ledger and the applied validator decide every outcome. The server,
indexer, database, provider, client and AI are untrusted for custody:
losing any of them cannot block an authorized owner's exit
([direct-exit.md](../operations/direct-exit.md)). The browser re-checks the
server's body; the wallet's signature binds to that body hash.
