# Operations

All files, tools and data live on D:. Docker is not used. Windows runs the
native build, lint and browser tests; the D:-resident Ubuntu WSL instance runs
Aiken, the Yaci devnet and the full regression. Paths and versions are in the
[development environment guide](environment.md).

## Build and test

```sh
just doctor          # pinned tools and configuration presence (no values)
just setup           # install the single npm workspace lockfile
just build           # on-chain blueprint first, then off-chain, shared, server, client
just lint            # Aiken format, Biome and strict TypeScript
just test            # Aiken, off-chain, shared, client, server and the live Yaci ledger lifecycles
just clean
```

Targeted recipes (MCP §13.5): `just test-ledger <suite>` (one Yaci lifecycle),
`just test-api`, `just test-indexer`, `just test-ui <suite>` (a Playwright
suite over the production build), `just test-wallet`, `just test-ai`,
`just frontend` (API and client in one command), `just evidence <log> <commit>`
and `just test-release [ledger|browser]`, the clean-checkout release gate
([spec/RELEASE.md](../../spec/RELEASE.md)). Suites that need the real chain
take an opt-in variable (`SHIELD_PWA_REAL=1`, `SHIELD_SECURITY_REAL=1`, …) and
the services below; their launchers decrypt the test wallets in memory.

Configuration: [configuration.md](configuration.md). Test fixtures and how
they are regenerated: [fixtures.md](fixtures.md). CI:
[.github/workflows/ci.yml](../../.github/workflows/ci.yml).

## Services

| Service | How it runs | Page |
| --- | --- | --- |
| Yaci devnet | `just -f devnet/Justfile dev` in WSL; writes `.env` | [README](../../README.md) |
| Preprod relay and Ogmios | cardano-node 11.1.3 + Ogmios v7.0.0 in WSL | [preprod.md](preprod.md) |
| Loopback gateway | `scripts/preprod-gateway.ts` on 127.0.0.1:4888 | [preprod.md](preprod.md) |
| MongoDB 9.0.9 | single-node replica set `rs0` on loopback | [indexer.md](indexer.md) |
| Indexer | `node server/dist/indexer/main.js` | [indexer.md](indexer.md) |
| API server | `node server/dist/index.js` | [API](../api/README.md) |
| Local model | Ollama on loopback (optional; the assistant falls back without it) | [environment.md](environment.md) |

`just check-env` validates network, provider, origins and the manifest path
without printing values. A network or provider mismatch is fatal at start.

## Quality checks

Bundle, API latency, the browser matrix, outage and recovery, and the
security scans: [quality.md](quality.md).

## Exits without Shield

Settlement does not depend on the API, indexer or database:
[direct-exit.md](direct-exit.md).

## Security report

The T01–T50 report is generated, never written by hand:

1. Run the clean WSL regression on a commit; it writes one log with the
   Aiken results, node and Vitest output, the Yaci ledger lifecycle records
   and the artifact digests.
2. With the Preprod services and API up, run the ledger attacks:
   `scripts/adversarial/run-preprod-ledger.ps1 [-Suite stage37|followup]`
   (it decrypts the test wallet seeds into the child process only) or
   `just test-adversarial` with the seeds already in the environment. The
   follow-up suite needs a fourth key (the position buyer). `SHIELD_RESUME=1`
   continues an interrupted run in the same record, and
   `SHIELD_CANCEL=offer:<ref>,protection:<ref>` returns outputs an
   interrupted attempt left open.
3. `just evidence <log> <commit>` (or `just export-evidence`) evaluates
   [spec/threat-matrix.json](../../spec/threat-matrix.json) against that
   data and both Preprod runs and writes the security report and the
   Inspector's `client/public/security-manifest.json`. It exits non-zero on
   a failing contract-critical test or a digest that does not match the
   deployment.
4. `just export-evidence-check` tells whether the committed manifest still
   matches the contract sources and the deployment.
