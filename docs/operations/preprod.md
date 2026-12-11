# Preprod deployment and verification

Preprod uses test ADA and the exact tUSDM principal identified in the compatibility record. The programmable lane derives a separate CIP-113 deployment from one-shot inputs. Both lanes use Cardano network magic 1 and the published Preprod genesis and slot clock. Deployers use disposable test-only wallet accounts. [Preprod network configuration](https://book.world.dev.cardano.org/environments/preprod/config.json) · [Asset compatibility record](../../spec/COMPATIBILITY.md)

## Run from D:

```powershell
just build
just compat-preprod
just deploy-preprod deployments/preprod.json exercise
just verify-deployment deployments/preprod.json
```

The deployment command reads a JSON mnemonic array from standard input. Use the dedicated test wallet and the local secret store to supply it in memory. The command checks funding before building a publication. The full run budgets for both lanes' script deposits, role funding and collateral. The `deploy` mode publishes the references and runs the independent manifest check. The `exercise` mode also runs the native and programmable lifecycle fixtures and records the confirmed hashes. Use `exercise-existing` with a verified manifest and the same test wallet to exercise an existing deployment.

The independent verifier uses Preprod Koios reads, checks the local blueprint and ABI digests, derives both applied vault identities and compares the live script references byte for byte. It checks the exact tUSDM unit, the programmable registry and parameters, and the consumed one-shot authority inputs. It exits nonzero on any required mismatch or missing reference.

## CLI settlement

Use `repay prepare`, `repay submit`, `default status`, `default prepare` or `default submit` with the verified manifest in `DEPLOYMENT_MANIFEST`, the Preprod profile in `CARDANO_NETWORK`, and no local `INDEXER_URL`. The request includes a Preprod chain fingerprint, a lane, the approved agreement reference and wallet funding. The programmable wallet can include `programmableFunding` references from its verified holder address. Obtain witnesses for the exact prepared body, then submit the approval with its body hash. The CLI rebuilds and verifies the approved body before submitting it.

The lifecycle test records naturally mature defaults using Preprod chain time. Its public validity ranges and durations differ from the short standalone Yaci fixtures. The manifest and lifecycle record exist only after real publication and confirmation.

## Self-hosted Preprod relay

Public Koios limits each IP to about 5,000 requests per day, which is less than one full two-lane run. The lifecycle can run through a self-hosted relay in the D:-resident WSL instance instead. Docker is not used.

1. Install cardano-node 11.1.3, Ogmios v7.0.0 and the Mithril client under `/opt/shield-tools/preprod`, then restore the latest certified Preprod snapshot with `mithril-client cardano-db download latest --include-ancillary`.
2. Start the node with the bundled Preprod configuration and topology, then Ogmios with `--include-transaction-cbor` on port 1337.
3. Start the gateway on Windows: `node --import tsx scripts/preprod-gateway.ts http://127.0.0.1:1337 <slot> <block-id> 4888`. The point must precede every deployment transaction. Its block ID can be read from the node's ImmutableDB secondary index.
4. Set `PREPROD_GATEWAY_URL=http://127.0.0.1:4888/api/v1/` for `deploy-preprod`, `verify-deployment` and the settlement CLI.

The gateway answers 503 until the node and its chain follower are at the Preprod tip. The reader's identity, clock, body hash and block checks apply unchanged.

The gateway scans an address once, then keeps its outputs current from the chain follower. It remembers tracked public addresses in `scripts/.preprod-gateway-addresses.json` (ignored by Git) and rescans them one at a time after a restart. A cold by-address read scans the whole ledger UTxO set and can take about a minute on this relay; the Preprod reader allows 60 seconds per request. Preprod can go several minutes without a block, so the gateway reports ready until the follower is 15 minutes behind the tip.

## Recorded deployment

`deployments/preprod.json` is the verified public manifest. `deployments/preprod.lifecycle.json` records both lanes' 30 confirmed lifecycle transactions with block hashes, signers, sizes and execution budgets; the per-lane files let an interrupted run resume against the same manifest digest. Check them independently against the chain:

```bash
just verify-deployment deployments/preprod.json
node scripts/check-preprod-lifecycle.mjs deployments/preprod.lifecycle.json "$PREPROD_GATEWAY_URL" chain-check.json
```

The second command confirms every transaction in its recorded block and the four settlements submitted through the standalone CLI.
