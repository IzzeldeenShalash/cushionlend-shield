# Development environment

## Requirements

- A Windows x64 host with PowerShell. The checkout lives at `D:\Projects\CushionLend Shield`.
- Project files, tool downloads, installs, caches, temporary files and service data stay on D:. Tools live under `D:\Projects\.cushionlend-shield-tools`.
- Docker, Docker Desktop and Docker Compose are not used anywhere: not for setup, development, tests, CI or release.
- A dedicated Ubuntu WSL distribution named `CushionLend-Shield`, whose filesystem is stored on D: at `D:\Projects\.cushionlend-shield-tools\wsl\ext4.vhdx`. Its Linux tool installation, package cache, downloaded node and indexer, and disposable devnet state reside there.

Windows runs the native build, lint, unit checks and browser tests. The WSL distribution runs Aiken, the Yaci devnet, the full regression and the Preprod relay. Yaci DevKit 0.12.0 has no Windows CLI package: the official npm wrapper returns `Unsupported platform: win32`, and its documented native platforms are Linux and macOS. [Yaci DevKit release](https://github.com/bloxbean/yaci-devkit/releases/tag/v0.12.0), [Cardano Developer Portal](https://developers.cardano.org/docs/developers/curriculum/start-building/local-testing/), [native Yaci CLI documentation](https://cardano-client.dev/learn/test-with-yaci-devkit/).

## Pinned toolchain

Use the [root package manifest](../../package.json) and [toolchain pins](../../toolchain.json).

| Tool | Version |
| --- | --- |
| Node.js and its bundled npm | 22.23.5 and 10.9.9, on both hosts |
| Aiken | 1.1.24 |
| Just | 1.59.0 |
| Yaci DevKit | 0.12.0 (cardano-node 11.0.1, Yaci Store 2.0.7, Yano 0.1.0-pre17, Ogmios 7.0.0, Kupo 2.12.0) |
| Git for Windows | Supplies `sh` and the shell utilities that `just` uses to run recipes on Windows |

## Windows session

The portable Node.js distribution and the pinned Windows Aiken and Just directories must be on the session's PATH, together with the Git for Windows shell utilities. Point `TEMP`, `TMP` and `npm_config_cache` at directories on D:.

```powershell
$tools = 'D:\Projects\.cushionlend-shield-tools'
$env:PATH = "$tools\node-v22.23.5-win-x64;$tools\aiken-windows\aiken-x86_64-pc-windows-msvc;$tools\just-windows;$env:PATH"
$env:TEMP = "$tools\temp"; $env:TMP = "$tools\temp"
$env:npm_config_cache = "$tools\npm-cache"
```

## WSL session

Enter the distribution from PowerShell:

```powershell
wsl -d CushionLend-Shield -u shield
```

Then use the provisioned tools inside the WSL filesystem on D:.

```sh
export PATH="$HOME/.local/bin:/opt/shield-tools/node-22.23.5/bin:/opt/shield-tools/just:/opt/shield-tools/aiken/aiken-x86_64-unknown-linux-musl:/usr/bin:/bin"
just doctor
just setup
just build
just lint
just test
```

Shell scripts are declared LF in the repository. A checkout or archive exported with CRLF line endings produces shell scripts that POSIX `sh` cannot parse, so export with `git -c core.autocrlf=false` when copying a commit into the Linux filesystem.

On a cold installation, run `sh devnet/scripts/fetch-components.sh` first. It reads the versions from the installed DevKit's `download.properties`, downloads the node, Yaci Store, Ogmios and Yano release archives with curl (in parallel, resumable and retried) and unpacks them into DevKit's layout under `~/.yaci-cli`. Without it, the first start downloads them inside the test's 150-second readiness window, and DevKit's own downloader can take far longer than that. It needs `curl`, `unzip` and `tar`. `DEVNET_READY_SECONDS` raises the window (CI uses 300).

## Commands

`just setup` calls `npm ci --no-fund` using the root lockfile. `just lint` checks Aiken formatting, runs Biome and compiles all TypeScript workspace sources and off-chain tests in strict checking mode. `just test` uses the standalone Yaci runner and requires successful devnet readiness and ledger test results; the devnet recipes set `CARDANO_INIT_REQUIRE_DEVNET=1`, so the generated integration test fails instead of skipping when no devnet is available. `just check-env` validates environment syntax and writes no provider credentials to output. Provider handshake and deployment verification are separate checks (`just verify-deployment deployments/preprod.json`).
