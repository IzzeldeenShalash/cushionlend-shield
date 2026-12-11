# Upstream interface compatibility

## Builds and interface checks

| Interface | Verified source or execution | Boundary |
| --- | --- | --- |
| Aiken and ContractsLibrary | Shield's Aiken 1.1.24, stdlib 4.0.0 and Plutus V3 compiled ContractsLibrary Aiken v0.1.0. Its key predicate accepts the correct signer and rejects missing and unrelated signers in the Shield helper. | The helper covers role membership. State authentication, transaction topology and settlement proofs are enforced by the protocol validators and tested there. [Library integration](LIBRARY_INTEGRATION.md) |
| Mesh and ContractsLibrary | Core, core-cst and provider 1.9.2 with Node 22.23.5 satisfy the installed `@contracts-library/meshjs@0.1.0` peers. The compatibility case calls `applyAuthorization` with a funded Yaci wallet, checks the body’s required signer, and verifies the Ed25519 witness and unchanged signed body. The negative builder case rejects missing script authorization. | This is disposable local signing, using `MeshWallet.signTx(unsigned, partialSign, returnFullTx)`. A real CIP-30 extension and application integration are covered by the wallet connection suite. [Mesh BrowserWallet reference](https://meshjs.dev/apis/wallets/browserwallet), [CIP-30](https://cips.cardano.org/cip/CIP-0030) |
| CBOR and evaluator | Core-cst `deserializeTx`, `resolveTxHash` and `TransactionWitnessSet.fromCbor` check the exact body and separate witnesses. The Yaci-compatible Mesh provider fetches cost models, evaluates actual unsigned mint/spend transaction bodies, and looks up the confirmed outputs after submission. | The local check is against standalone Yaci 0.12.0 with its Cardano node, indexer and Ogmios. Canonical Shield datum/redeemer encoding follows the protocol ABI. |
| Minimum ADA | `getUtxoMinLovelace` from Mesh is exercised on a funded devnet output using the current provider `coinsPerUtxoSize`. | Measure min ADA for each final output shape. A representative ordinary ADA output doesn’t establish the cost of a larger inline datum or reference script. |
| CIP-113 | The unmodified v0.0.1 reference passed all 618 tests in D:-resident WSL using its declared Aiken 1.1.23 and stdlib 3.1.0. The chosen transfer and upgrade-authority profile is described in the integration note. | Reference validators and ContractsLibrary's older CIP-113 builder have separate ABIs. Live Shield programmable custody, authority and branch coverage are tested separately on the programmable lane. [Reference source](https://github.com/cardano-foundation/cip113-programmable-tokens/tree/6b75ba3286b4692ca23059ff51285db357fb09c6) |

Use `just build`, `just lint`, and `just test` from the Docker-free setup to rerun the local checks. The main scaffold stays on its pinned Aiken 1.1.24 compiler and uses the one npm workspace lock. For the separately installed CIP-113 reference, run `aiken check` using Aiken 1.1.23 in its D:-resident Ubuntu copy. The reference run used a 65,536 KiB shell stack and `RUST_MIN_STACK=67108864`. Shield's compiler rejected an ambiguous empty-list datum in the reference suite, and the declared compiler on native Windows hit a stack overflow.

## Preprod public smoke

`just compat-preprod` exercises Koios `GET /genesis`, `GET /tip`, `GET /epoch_params` and read-only `POST /asset_info` and `POST /tx_utxos`. The reported network magic is `1`. A CIP-30 network ID of `0` identifies a test network and cannot by itself distinguish Preprod from Preview. The pinned Mesh slot clock reports Shelley era anchor slot `86400` at POSIX `1655769600000` milliseconds, with 1,000 ms slots and 432,000 slots per epoch. Converting the live absolute slot matched its block timestamp exactly. Treat Cardano validity bounds as lower-inclusive and upper-exclusive, converting each endpoint from chain slots rather than relying on wall-clock time. [Cardano network guide](https://developers.cardano.org/docs/get-started/testnets-and-devnets/), [Koios API reference](https://koios.rest/api.html)

The probe observed protocol 11.0, 16,384 maximum transaction bytes, 17,500,000 memory units, 10,000,000,000 execution steps, 4,310 lovelace per UTxO byte, 150% collateral, up to three collateral inputs, and 350 reported Plutus V3 cost-model entries. These values are epoch observations. Read live parameters before evaluating transactions.

Koios returned `Content-Range: 0-0/*` for the tip. Its public tier lists 5,000 daily requests and 100 requests per 10 seconds, and its API documents pagination at 1,000 rows. The probe uses bounded requests and exercised no load limits. The Blockfrost Preprod endpoint returned HTTP 403 to a request without a project key, as expected for that credentialed service. Public Preprod data was verified through Koios. Authenticated Blockfrost calls require a network-scoped key. [Koios tier limits](https://koios.rest/tiers.html), [Koios pagination and API semantics](https://koios.rest/api.html), [Blockfrost project credentials](https://blockfrost.dev/overview/getting-started)

### Asset and faucet

The native lane candidate is the published six-decimal Preprod tUSDM test asset under policy `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9` and name `0014df10745553444d`. The live asset record returned a nonzero supply, and an output of its recorded issuance transaction carries the exact policy and name. The faucet page responded HTTP 200. The smoke made read queries and did not fund or sign with a public-network wallet. Test ADA for fees is available separately from Cardano's testnet faucet. Configure an exact deployment asset identity and never infer it from a ticker. [Preprod tUSDM descriptor](https://github.com/x402-foundation/x402/blob/main/docs/core-concepts/network-and-token-support.mdx), [Moneta tUSDM faucet](https://tusdm.moneta.global/), [Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet/)

The workspace reproducibility checks (`just setup`, `just build`, `just lint`) cover npm, Just, Aiken, Node, Biome and strict TypeScript. React, the React-based interface libraries, Express and MongoDB, local AI, browser tooling and hosting were outside this compatibility run; the local AI and installable shell sections below and the operations guides cover them.

## Economic calculator dependencies

| Package and license | Installed requirements | Interfaces exercised |
| --- | --- | --- |
| Decimal.js 10.6.0, MIT | No engine or peer declared | Named ESM import, local `Decimal.clone` precision, string inputs, arithmetic and plain `toFixed()` output. [Decimal.js API](https://mikemcl.github.io/decimal.js/) |
| fast-check 4.11.0, MIT | Node ≥12.17.0, no peer declared | Seeded `assert` and `property` with bounded bigint and array arbitraries. [fast-check configuration](https://fast-check.dev/docs/configuration/) |
| Vitest 5.1.2, MIT | The installed Node 22.23.5 satisfies the supported Node 22 range beginning at 22.12. Its Node type and Vite peers are satisfied by the locked workspace. | Vitest Node runner executes the shared package's TypeScript golden vectors and properties on Windows and in the isolated WSL environment. |

Use `just test-math` to rerun the dependency smoke and the shared economics checks. `npm audit` reported no vulnerabilities with these packages installed, and the full suite passed.

## ABI compatibility

Aiken 1.1.24 exports the CIP-57 definitions from the ABI display function in `shield/types`. Mesh `@meshsdk/core-cst` 1.9.2 provides PlutusData, CBOR item boundaries, the BLAKE2b adapter and ledger output serialization. The shared package declares this existing locked package as an explicit dependency. The cross-language runner evaluates the Aiken exports directly and compares CBOR and hashes against Mesh. The exported verification functions are test tools and the lending protocol ABI types. They do not publish a validator.

`just test-abi` checks schema drift, fixtures, reader behavior and measured output limits against [observed Preprod parameters](../tests/fixtures/preprod-parameters.json).

## Aiken property tests

The Aiken lock pins `aiken-lang/fuzz` v2.2.0, Apache-2.0. Its package declares Plutus V3 and Aiken 1.1.17. Shield compiles its test APIs with Aiken 1.1.24 and the existing stdlib v4.0.0. `just test-primitives` exercises bounded bigint fuzzers and composed dependent inputs with a fixed seed. The parity harness evaluates compiled Aiken exports and uses the existing Mesh PlutusData encoding to compare against the shared economic calculator. [Aiken property testing](https://aiken-lang.org/language-tour/tests), [Math parity vectors](../on-chain/tests/math-parity.json)

## Standalone devnet provider

The fixture uses Yaci DevKit 0.12.0, Cardano Node 11.0.1, Yaci Store 2.0.7, Ogmios 7.0.0 and Yano 0.1.0-pre17. The applied profile uses testnet magic 42, one-second slots and 600-slot epochs. It reuses the established D:-resident installation without a container. [Pinned DevKit component versions](https://github.com/bloxbean/yaci-devkit/blob/092380cb5c027f4f7473c72b99cb7f4fc5744b66/applications/cli/config/download.properties)

The adapter binds the indexer to the generated local Shelley genesis and its first indexed block. It resolves transaction block hashes through height and slot because the pinned Store maps that response differently from Blockfrost. Confirmation combines indexed inclusion with live outputs. A Store transaction record by itself does not establish phase-2 success. The read-only Preprod public smoke remains separate. [Pinned transaction mapping](https://github.com/bloxbean/yaci-store/blob/4bca8bf8b766982ca6fc5468cfb4a25876e7623c/stores-api/transaction-api/src/main/java/com/bloxbean/cardano/yaci/store/api/transaction/service/TransactionService.java)

## Local AI

| Component | Version and licence | Interfaces exercised |
| --- | --- | --- |
| Ollama for Windows | 0.40.21, MIT. Installed at `D:\Ollama`, models under `D:\OLLAMA_MODELS`, loopback `127.0.0.1:11434`. | `GET /api/tags` (installed name and digest), `POST /api/show` (licence), `GET /api/version`, `POST /api/chat` with `stream: false`, `think: false`, a JSON-schema `format`, and `temperature 0`, `seed 7`, `num_ctx 4096`, `num_predict 400`. No tools are sent. [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs) |
| qwen3:8b (Ollama library) | Apache-2.0, as `ollama show --license` reports. 8.2B parameters, Q4_K_M. Digest `500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41`, pinned with `OLLAMA_MODEL_DIGEST`. | Actual inference on an RTX 3060: a cold load took about 80 s, then about 1–2 s per answer, measured by `tests/ai/run-real.ps1` and the browser real run (`SHIELD_ASSISTANT_REAL=1`). |
| Decimal.js 10.6.0 (server) | MIT, the same pinned version as the shared package | Numeric fact parity between model text and deterministic facts |

The clean WSL regression has no Ollama, so `tests/ai/inference.test.mjs` is skipped there by design, like the live-gateway read test. It runs with `tests/ai/run-real.ps1` on the Windows host, where the model is installed.

## Installable shell (PWA)

| Component | Version and licence | Interfaces exercised |
| --- | --- | --- |
| vite-plugin-pwa | 2.0.0, MIT. Its peers list Vite `^8.0.0`, and it builds with the pinned Vite 8.4.2 (rolldown). | `generateSW` mode, `virtual:pwa-register` (`registerSW`), the web app manifest, `globIgnores` and `navigateFallbackDenylist` |
| workbox-build and workbox-window | 7.4.1, MIT, the versions the plugin's peers require | Precache of the static build, `CacheFirst` for hashed lazy chunks, `cleanupOutdatedCaches`, `skipWaiting` and `clientsClaim` |
| glob (under workbox-build only) | 14.0.9, BlueOak-1.0.0, with minimatch 11.0.12. A scoped `overrides` entry replaces glob 11.1.0, which has two moderate advisories (GHSA AbortSignal traversal, and absolute `ignore` with braces). | `globSync(pattern, { cwd, follow, ignore })`, the only call workbox-build makes. 14.x keeps that API, and `npm audit` reports 0 vulnerabilities. |
| Chromium 1255 (Playwright) | The pinned test browser | `Page.getAppManifest` and `Page.getInstallabilityErrors` (the installability audit), Cache Storage, `context.setOffline` |

API and health requests have no service-worker route, so they always go to the network, the event stream included. The worker caches only the build's static files.
