# Devnet — Yaci DevKit

[Yaci DevKit](https://devkit.yaci.xyz) runs a private Cardano **devnet** on your
machine: a local node plus the **Yaci Store** indexer, which exposes a
**Blockfrost-compatible API** (`http://localhost:8080/api/v1/`). You deploy and
exercise your contracts against it end-to-end — no public testnet, no real
funds. A built-in faucet tops up test wallets on demand.

It is a development/testing tool, never deployed, which is why it fills the
**devnet** role rather than infrastructure.

## Shield isolated fixture

From the repository root, `just devnet` builds the required artifacts, starts the standalone devnet, runs the local provider and funding checks, and tears it down. `just test` also runs these checks and the existing scaffold ledger suite. Both recipes require the D:-resident Ubuntu WSL environment on the Windows host. They use no Docker.

The launcher uses the pinned toolchain and [fixture profile](config/shield-fixture.json). It creates a fresh working directory and overrides Yaci's `LOCAL_CLUSTER_HOME` there, preserving the user's existing cluster. The CLI's fixed `default` admin target therefore resolves only to this run's test genesis. A launcher lock and port/PID checks protect an existing Yaci process. The isolated genesis and temporary component logs are deleted on exit, and only sanitized lifecycle logs and public records are retained. Ports 8080 and 10000 provide the local indexer and DevKit admin endpoints.

The [fixture runner](../scripts/seed-devnet/index.ts) generates one issuer and five disposable role wallets in process memory. It verifies the local genesis against the running node and indexer before using the faucet. A native policy controlled by the disposable issuer and expiring on this chain issues the clearly named `SHIELD-DEVNET` test asset. The borrower, lender and three protectors receive indexed ADA and assets. The test then spends one funded output, evaluates a real Plutus mint body and restarts Yaci Store, confirming that the same-chain UTxOs remain visible afterward. Retained records carry public refs and identities only.

## Tasks

| Command | What it does |
|---|---|
| `just test` | Spins up the isolated devnet, runs the integration test and tears down the devnet. The test requires the standalone Yaci CLI and fails if it is missing. |
| `just dev` | Start a **persistent** devnet (for iterating on transactions with the off-chain `create`/`redeem`) and write its connection details into `../.env`. Long-running — Ctrl-C to stop. |
| `just clean` | Stop the devnet and clear the connection details from `../.env`. |
| `just build` | No-op (a devnet has nothing to build). |

`just test` drives the devnet lifecycle in `scripts/devnet-test.sh` (start →
wait until the chain is advancing and the faucet can fund an address → run
`integration.test.mjs` → always tear down). `just dev` is only for interactive
work where you want a devnet to stay up.

## How off-chain connects to it

`just dev` writes the standard connection keys into the shared `../.env`:

```
CARDANO_NETWORK=devnet
INDEXER_URL=http://localhost:8080/api/v1/
INDEXER_PORT=8080
YACI_ADMIN_URL=http://localhost:10000
```

Off-chain components read `INDEXER_URL` and, when it is set, talk to this local
devnet (MeshJS uses its `YaciProvider`); when it is absent they fall back to a
public provider such as Blockfrost for the scaffold. The off-chain
`./provider` package subpath exposes a chain-bound Yaci adapter that also
requires the fixture identity. The connection variables still come from the
component that provisions the local endpoint.

## Installing Yaci DevKit

`just dev` uses the npm-distributed CLI:

```bash
npm install -g @bloxbean/yaci-devkit@0.12.0
```

Use the D:-resident Ubuntu WSL environment on this host. See the
[development environment guide](../docs/operations/environment.md) for the installed tool paths.

## Funding test wallets

Inside the running devnet shell you can top up any address:

```
devnet:default> topup addr_test1... 1000
```

or fund programmatically from off-chain via the admin API at `YACI_ADMIN_URL`
(MeshJS: `await provider.addressTopup(address, lovelace)`).

## Extending the test

`integration.test.mjs` is dependency-free (Node's built-in `fetch`). It checks
that the devnet serves protocol parameters and that the on-chain blueprint (if
built) loads. Grow it into real deploy/spend round-trips as your protocol takes
shape — add a `package.json` and a richer test runner if you outgrow plain Node.
