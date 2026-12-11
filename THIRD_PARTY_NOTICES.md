# Third-party notices

The [cardano-init scaffold](https://github.com/input-output-hk/cardano-init/tree/v0.5.0) is preserved as the first commit of this repository. Its upstream license is Apache-2.0. The gift-card example and generated recipes come from that scaffold. CushionLend Shield retains the upstream attribution.

| Component | Pinned version | Upstream license or notices |
| --- | --- | --- |
| Node.js | 22.23.5 | [MIT and bundled notices](https://github.com/nodejs/node/blob/v22.23.5/LICENSE) |
| npm | 10.9.9 | [Artistic-2.0 and bundled notices](https://github.com/npm/cli/blob/v10.9.9/LICENSE) |
| Just | 1.59.0 | [CC0-1.0](https://github.com/casey/just/blob/1.59.0/LICENSE) |
| Aiken | 1.1.24 | [Apache-2.0](https://github.com/aiken-lang/aiken/tree/v1.1.24) |
| Aiken standard library | 4.0.0 | [Apache-2.0](https://github.com/aiken-lang/stdlib/tree/v4.0.0) |
| ContractsLibrary Aiken and MeshJS | v0.1.0 and 0.1.0 | [Apache-2.0 Aiken license](https://github.com/input-output-hk/contracts-library-aiken/blob/v0.1.0/LICENSE), [Apache-2.0 MeshJS license](https://github.com/input-output-hk/contracts-library/blob/v0.1.0/LICENSE) |
| Cardano Foundation CIP-113 reference | v0.0.1, `6b75ba3286b4692ca23059ff51285db357fb09c6` | [Upstream Apache-2.0 license](blueprint/cip113-core.LICENSE). The [pinned subset](blueprint/cip113-core.json) retains the selected upstream compiled programs and hashes. CushionLend Shield applies the parameters and supplies its own custody validators. |
| MeshJS core, common and core-cst | 1.9.2 | [Apache-2.0](https://github.com/MeshJS/mesh) |
| dotenv | 16.6.1 | [BSD-2-Clause](https://github.com/motdotla/dotenv/tree/v16.6.1) |
| TypeScript | 5.9.3 | [Apache-2.0](https://github.com/microsoft/TypeScript/tree/v5.9.3) |
| Node type declarations and tsx | 22.20.7 and 4.23.15 | [MIT](https://www.npmjs.com/package/@types/node/v/22.20.7), [MIT](https://www.npmjs.com/package/tsx/v/4.23.15) |
| Vitest and Vite | See the [workspace lockfile](package-lock.json) | [MIT](https://github.com/vitest-dev/vitest), [MIT](https://github.com/vitejs/vite) |
| Biome | 2.6.10 | [MIT or Apache-2.0](https://github.com/biomejs/biome) |
| Standalone Yaci DevKit | 0.12.0 | [MIT](https://github.com/bloxbean/yaci-devkit/tree/v0.12.0) |
| Cardano node | 11.0.1 | [Apache-2.0](https://github.com/IntersectMBO/cardano-node/tree/11.0.1) |
| Yaci Store and Yano | 2.0.7 and 0.1.0-pre17 | [MIT](https://github.com/bloxbean/yaci-store/tree/rel-native-2.0.7), [MIT](https://github.com/bloxbean/yano) |
| Ogmios and Kupo | 7.0.0 and 2.12.0 | [MPL-2.0](https://github.com/CardanoSolutions/ogmios), [MPL-2.0](https://github.com/CardanoSolutions/kupo) |

Exact npm package versions and integrity hashes reside in `package-lock.json`. Third-party dependencies installed by npm retain the licenses and notices distributed with their packages. The Aiken standard library lock is `on-chain/aiken.lock`.
