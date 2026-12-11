# Security Policy

## Scope & Network Status

- **Active Target Environment:** Cardano **Preprod** testnet (`networkMagic = 1`) and local **Yaci DevKit** devnet.
- **Mainnet Status:** **Mainnet transaction submission is disabled in every layer.** This repository currently holds the protocol specification and research baseline; no unaudited testnet MVP should be used with real mainnet funds.
- **Pre-Mainnet Requirements:** See [`docs/research/MAINNET_READINESS.md`](./docs/research/MAINNET_READINESS.md) for the four-tier checklist (including independent third-party eUTxO audit, Lean 4 formal verification, and monitoring) required prior to any mainnet deployment.

---

## Threat Model & Invariants

CushionLend Shield is engineered against the **Cardano Developer Portal Vulnerability Reference (2026)** and public Cardano Aiken security audit findings (`GitHoney` & `Asteria`):

- `double-satisfaction` / `GH-001` — Prevented via unique one-shot `LoanAuth` tokens and globally unique `(deployment, entity, stateVersion, action, role, ordinal)` settlement output tags.
- `missing-utxo-authentication` — Spending validators verify authentic `LoanAuth` token presence and reject untrusted datum-selected policies.
- `time-handling` — Finite bounded origination windows; strict `< T` repayment/refinance and `>= T` default intervals.
- `other-token-name` / `GH-002` / `AST-002` — Full policy-level mint/burn inspection and exact `(policy_id, asset_name)` value checks.
- `unbounded-value` / `unbounded-datum` / `utxo-contention` — Isolated per-loan UTxOs, bounded flat datums, max 3 protection providers, and separate tracked min-ADA deposits.
- `GH-101` (Admin Lock-In) — Zero runtime dependency on mutable admin/settings UTxOs; independent CLI exit path supported.

Full details: [`docs/research/SECURITY_AND_THREAT_MODEL.md`](./docs/research/SECURITY_AND_THREAT_MODEL.md) and [`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md).

---

## Reporting a Vulnerability

If you discover a security issue in the specification, threat model, or upcoming on-chain/off-chain implementation:

1. **Do not** open a public GitHub issue with exploit details against live test deployments.
2. Report privately via GitHub Security Advisories on this repository or reach out directly to the maintainers listed in [`README.md`](./README.md).
3. Include reproduction steps, affected component (`spec`, `on-chain`, `off-chain`, or `api`), and expected vs. actual behavior.
