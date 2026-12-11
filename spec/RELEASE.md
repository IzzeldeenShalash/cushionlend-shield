# Release process

A release is one exact commit that passes both profiles of `just test-release` from a fresh checkout. It also needs the operator-host Preprod checks below, with their results recorded. A step that did not run is reported as not run, never as passed. Publishing (push, public repository, hosted demo) needs the owner's explicit authorization and is not part of this process.

## 1. Fresh-checkout gate

`scripts/test-release.mjs` runs every step even after a failure, and writes `NN-step.log` per step plus `release.json` (commit, host, profile, exit codes, durations) into `--out`, by default a new `shield-release-<time>` folder in the system temporary directory.

| Profile | Host | Steps |
| --- | --- | --- |
| `ledger` | Linux (the D:-resident Ubuntu WSL on the operator host) with Yaci DevKit 0.12.0 and a throwaway MongoDB replica set | setup, build, lint, `just test` (Aiken, unit, API, indexer, every real Yaci lifecycle), npm audit |
| `browser` | Windows with Playwright's browsers, the self-hosted relay, the gateway and the live Preprod index | setup, build, lint, Aiken and contract checks, app unit tests, the 13 mocked browser suites (including the dashboard), the five-browser route sweep over the live index, `verify-deployment` against Preprod |
| both | | security manifest against the sources (`node scripts/export-evidence.mjs --check`), secret scan |

Fresh checkout: a `git clone` at the commit, with history, because the security-manifest check compares the contract sources with the tested commit; an unpacked `git archive` has no history and fails that check. On the Linux host the checkout is cloned from a `git bundle` of the commit (the bundle is a plain file, so no repository on a Windows mount is shared), with MongoDB's data kept outside the checkout so it stays clean. Windows clones have CRLF line endings; every check reads files independently of line endings. The two `release.json` files must name the same commit.

## 2. Operator-host Preprod checks

These need the test-wallet keys (DPAPI-protected, decrypted in memory by the launchers) and the relay, so they run outside CI:

- deployed hashes: `just verify-deployment deployments/preprod.json` (also in the browser profile);
- both asset lanes: `node scripts/check-preprod-lifecycle.mjs deployments/preprod.lifecycle.json <gateway> <out>` re-reads every recorded lifecycle transaction of the native and programmable lanes on chain;
- product walkthrough: `tests/e2e/repayment/run-real.ps1`, which runs protected and unprotected borrowing, full and partial repayment, partial then default, the lender claim, and early, late and wrong-role ledger rejections, all through the UI;
- independent exit: `tests/e2e/repayment/direct-exit.ps1` on the agreement the walkthrough leaves open, with the API and MongoDB stopped;
- real wallet: `run-wallet-e2e.ps1` (the CIP-30 wallet suite);
- Preprod ledger attacks: `scripts/adversarial/run-preprod-ledger.ps1` (the `stage37` base suite and the `followup` suite), when the contracts or the attack set change.

## 3. Release record

The operator keeps the release record outside the published repository. It holds:

- each MCP §16 definition-of-done item with its result;
- F01–F28 with status and proof;
- the two gate runs (`NN-step.log` files and `release.json` per profile);
- the operator-host checks: the walkthrough, the lifecycle re-read and the `verify-deployment` output;
- the security report, regenerated from the ledger-profile log by `just evidence <log> <commit>`;
- the commands, exit codes and the final commit SHA.

The security report names the tested commit. `just evidence` also writes the Inspector's `client/public/security-manifest.json`, and `just export-evidence-check` confirms later that it still matches the contract sources and the deployment.
