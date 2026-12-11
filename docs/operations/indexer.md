# Chain indexer and read cache

The indexer copies authenticated CushionLend Shield vault activity from the
chain into MongoDB so the app can list offers, protection and agreements
quickly. The ledger stays authoritative: every collection here can be
deleted and rebuilt, and nothing in it moves funds.

## Requirements

- MongoDB 9.0 as a single-node replica set (transactions need one), bound to
  loopback. The project setup keeps its data under
  `D:\Projects\.cushionlend-shield-tools\mongodb-data` and listens on
  `127.0.0.1:27017` with replica set `rs0`.
- A Preprod provider: the self-hosted relay gateway (`PROVIDER=gateway`) or
  public Koios (`PROVIDER=koios`). See [Preprod operations](preprod.md).
- In `.env`: `MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=rs0` and
  optionally `MONGODB_DB`. Only loopback URIs without credentials are
  accepted.

## Running

```bash
npm run build -w server
node --env-file=.env server/dist/indexer/main.js          # follow the chain
node --env-file=.env server/dist/indexer/main.js --once   # sync to the tip, then exit
node --env-file=.env server/dist/indexer/main.js --once --reconcile
node scripts/reset-index.mjs --rebuild                     # delete and rebuild
```

Coverage starts at the block before the deployment's first transaction
(the native reference script and the programmable genesis). Each block's
events, snapshots and checkpoint commit in one transaction, so a crash never
leaves the checkpoint ahead of the data.

## Freshness

- **Confirmed depth.** An event counts as confirmed once the observed tip is
  six blocks past it, including its own block. Newer state is provisional.
- **Rollback.** The checkpoint keeps the last 64 block hashes. When the chain
  no longer has the checkpoint block, the indexer drops the orphaned events
  and rebuilds snapshots from the transitions log. A rollback deeper than 64
  blocks marks the index stale and needs a reset.
- **Stale flags.** A provider 429 or outage marks the index stale without
  advancing it, and reaching the tip again clears that. A reconciliation
  mismatch with live vault outputs stays stale until the index is rebuilt.
  The API reports staleness in every indexed answer.

Reset deletes only chain-derived collections for the configured deployment;
listings and challenges are kept.
