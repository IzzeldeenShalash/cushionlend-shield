# CushionLend Shield

> *Credit, with a cushion.* — A non-custodial, fixed-term, eUTxO-isolated lending protocol with independently funded default protection on Cardano Preprod.

**Event:** Cardano DevX Hackathon ("Build DeFi on Cardano", Dec 10–14, 2026)

---

## Overview

**CushionLend Shield** is a non-custodial fixed-term credit marketplace built natively for Cardano's eUTxO model:

- **Isolated Per-Loan UTxOs:** Zero global liquidity pools, zero off-chain batchers, zero price oracles, and zero mid-term margin-call liquidations.
- **Independently Funded Default Protection:** Borrowers lock ADA collateral, lenders supply principal (`USDCx` / configured test asset), and 1–3 independent protection providers can lock bounded reserves for an upfront premium—all settled atomically at origination.
- **Independent Exits:** Active agreements remain 100% repayable and claimable without relying on an admin key, backend server, or database.
- **Composable by Design:** Built to integrate `cardano-init` (`aiken` + `meshjs` + `yaci`) and `ContractsLibrary` (`input-output-hk/contracts-library`) without global transaction-shape assertions.

---

## Repository Contents

- [`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md) — Complete master build specification, economic formulas, 28-feature register, and execution stages.
- [`docs/research/`](./docs/research) — Ecosystem research, competitive analysis, organization profiles, security threat model, and mainnet readiness checklist:
  - [`EXECUTIVE_SUMMARY.md`](./docs/research/EXECUTIVE_SUMMARY.md)
  - [`ORGANIZATIONS.md`](./docs/research/ORGANIZATIONS.md)
  - [`CARDANO_ECOSYSTEM_MAP.md`](./docs/research/CARDANO_ECOSYSTEM_MAP.md)
  - [`DEFI_PROBLEM_MAP.md`](./docs/research/DEFI_PROBLEM_MAP.md)
  - [`EXISTING_PROTOCOLS.md`](./docs/research/EXISTING_PROTOCOLS.md)
  - [`RELEVANT_PROJECTS_DEEP_DIVE.md`](./docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md)
  - [`HACKATHON_EXPECTATIONS.md`](./docs/research/HACKATHON_EXPECTATIONS.md)
  - [`SECURITY_AND_THREAT_MODEL.md`](./docs/research/SECURITY_AND_THREAT_MODEL.md)
  - [`MAINNET_READINESS.md`](./docs/research/MAINNET_READINESS.md)
  - [`PREVIOUS_PROJECTS.md`](./docs/research/PREVIOUS_PROJECTS.md)
  - [`SOURCES.md`](./docs/research/SOURCES.md)

---

## Team Members

- Adnan Al-Hmoud
- Izzeldeen Shalash
