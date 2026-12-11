<div align="center">

# 🛡️ CushionLend Shield

### *Credit, with a cushion.*
**Non-custodial, fixed-term, eUTxO-isolated lending with independently funded default protection on Cardano.**

[![Cardano](https://img.shields.io/badge/Cardano-Preprod_%7C_Plutus_V3-0033AD?style=for-the-badge&logo=cardano&logoColor=white)](https://cardano.org/)
[![Aiken](https://img.shields.io/badge/On--Chain-Aiken_v1.1.24-6B4FBB?style=for-the-badge)](https://aiken-lang.org/)
[![MeshJS](https://img.shields.io/badge/Off--Chain-MeshJS_%2B_TypeScript-1E88E5?style=for-the-badge&logo=typescript&logoColor=white)](https://meshjs.dev/)
[![Cardano DevX](https://img.shields.io/badge/Cardano_DevX-Hackathon_2026-00A86B?style=for-the-badge)](https://alwaystrue.io/hackathon)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-orange?style=for-the-badge)](./LICENSE)

*Built by **Team SOLUS** for the **Cardano DevX Hackathon ("Build DeFi on Cardano", Dec 10–15, 2026)** targeting [`cardano-init`](https://github.com/input-output-hk/cardano-init) and [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library).*

[TL;DR](#tldr) · [Architecture](#architecture) · [Business Model](./BUSINESS_MODEL.md) · [Product Experience](#product-experience) · [Security Policy](./SECURITY.md) · [Timeline](#timeline) · [Team](#team)

</div>

---

<a id="tldr"></a>
## ⚡ 30-Second TL;DR

| The Problem | The Protocol | Why It Makes Money |
| :--- | :--- | :--- |
| **USD 54.35M** in Cardano stablecoins sits idle (exceeding **USD 37.86M** total DeFi TVL by **43.5%**) while pooled lending lost **-25% to -48%** TVL in 30 days due to bad-debt socialization, oracle lag, and UTxO batcher contention. | **Isolated per-loan eUTxOs** pairing borrowers and lenders with **1–3 independent protection providers** who lock upfront default reserves for a fixed premium—with **zero pools, zero price oracles, zero batchers, and independent CLI exits**. | **The Shield Multiplier:** Protected loans unlock sidelined stablecoin liquidity and generate **4 monetizable lifecycle events** (origination, protection matching, atomic refinance, secondary assignment) alongside **B2B Treasury Desk SaaS** and **Telemetry APIs**. |

> **Protocol Scope:** Protection is a **capped contractual default payout** locked on-chain at origination. Current release target: **Cardano Preprod testnet** (Phases 1–3); mainnet deployment follows independent third-party audit.

---

## 🎯 What Is CushionLend Shield?

Every loan is an **isolated, authenticated eUTxO** uniting up to three distinct economic roles atomically in a single origination transaction:

| Role | What They Supply | What They Receive | Risk Profile |
| :--- | :--- | :--- | :--- |
| **Borrower** | Locks `ADA` collateral + upfront protection premium (`Q`) | Immediate settlement-asset principal (`P0`) with **zero price-triggered mid-term liquidations** | Forfeits remaining collateral if unpaid at maturity `T` |
| **Lender** | Supplies fixed-term principal (`P0`) | Fixed repayment (`P0 + I0`) if performing, **or** locked `ADA` collateral **+ prefunded protection reserves** on default | Counterparty default, ADA volatility/slippage, smart-contract risk |
| **Protection Provider (1–3)** | Locks a bounded reserve (`R0[i]`) at origination | Earns fixed upfront premium (`Q[i]`) immediately at origination (non-refundable) | Loses remaining reserve (`R[i]`) if the borrower defaults |

---

<a id="architecture"></a>
## ⚙️ How It Works

![CushionLend Shield Architecture](./docs/assets/architecture.svg)

### Core On-Chain Guarantees
- **Atomic Multi-Party Activation:** A protected loan activates only when principal `P0`, collateral `C0`, reserves `R0[1..3]`, and premiums `Q[1..3]` all settle in the **same transaction** (explicit `0`-protector origination is also supported).
- **Anti-Rounding Partial Repayment:** Partial repayment of integer amount `x` (`0 < x < D`) computes remaining collateral and reserves cumulatively from original terms (`D' = D - x`, `C' = ceil(C0 * D' / D0)`, `R'[i] = floor(R0[i] * D' / D0)`), preventing rounding extraction while keeping `C' > 0` and `sum(R') <= D'`.
- **Composable `ContractsLibrary` Integration:** Zero global transaction-shape assertions (`list.length(tx.inputs)`, `list.length(tx.outputs)`, or exact `extra_signatories` equality). Uses `Credential`-based pluggable authorization (`contracts_library/authorization`) so actors can be single keys, multisigs, DAOs, or `ContractsLibrary` smart wallets.
- **Independent Exit (Zero Admin Lock-In):** Active agreements remain 100% repayable and claimable via documented CLI builders + user wallet even if the backend, database, or frontend host disappears.

<details>
<summary><strong>📐 Worked Economic Example & Competitive Matrix (Click to Expand)</strong></summary>

### Worked Economic Example
*Scenario assuming a USD 1.00 settlement asset:*
- **Terms:** Principal `P0 = 1,000`, Fixed Interest `I0 = 50` (`D0 = 1,050`), Collateral `C0 = 10,000 ADA`.
- **Protection Layer:** 2 independent protectors lock `R0 = 150 + 100 = 250` in reserves for upfront premiums `Q = 9 + 6 = 15` paid by the borrower at origination.
- **Performing Repayment (`< T`):** Lender receives `1,050` (`+50` fixed interest); Borrower reclaims `10,000 ADA`; Protectors reclaim `250` reserves and keep `15` premiums.
- **Default at Maturity (`>= T`):** Lender claims **`10,000 ADA + 250 reserve`** directly on-chain (no oracle, no auction, no keeper bot). At **USD 0.07/ADA**, unprotected recovery is `USD 700` (`-350` shortfall) while CushionLend Shield recovers **USD 950** (**71% shortfall reduction**). At **USD 0.15/ADA**, fixed in-kind payout exceeds debt—this trade-off and strategic-default moral hazard are modeled in **Risk Lab**.
- **Incentive Alignment:** Borrowers without extra liquid ADA pay a small upfront premium (`1.5%` in this example) to unlock higher-LTV liquidity without margin-call liquidation, while protectors price `Q` above their break-even default probability (`Q / R0`) and diversify across short-term loans.

### How CushionLend Shield Compares

| Capability | Liqwid | FluidTokens | Lenfi | Yamfore | **CushionLend Shield** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Isolated Per-Loan eUTxO (Zero Pool Bad Debt)** | No (Pooled) | Partial | V1 P2P / V2 Pools | Yes | **Yes** |
| **Zero Price Oracles for Core Settlement** | No | Partial | No | Yes | **Yes** |
| **Zero Off-Chain Batchers / Liquidation Bots** | No | No | No | Yes | **Yes** |
| **Fixed-Term Deterministic Maturity** | No | Yes | Yes | No (Indefinite) | **Yes** |
| **Prefunded Per-Loan 3rd-Party Protection Reserves** | No | No | No | No | **Yes (1–3 Providers)** |
| **Partial Repay + Atomic Refinance + Position Market** | Partial | Refinance | Debt NFTs | No | **Yes (Unified)** |
| **Built on `cardano-init` + `ContractsLibrary`** | No | No | No | No | **Yes** |

</details>

---

## 💰 Business Model — How CushionLend Shield Makes Money

Credit is already the highest-monetizing DeFi vertical on Cardano (per DeFiLlama Dec 5, 2026, **Liqwid generates USD 20,276/day on USD 4.93M TVL**—nearly double Minswap's daily fees on half the TVL). Full unit economics and GTM details are in [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md).

### Why CushionLend Shield Earns More Than Standard P2P Lending ("The Shield Multiplier")
1. **Unlocks Sidelined Stablecoins:** Prefunded protection reserves (`R0[i]`) give risk-averse `USDCx` / `USDM` / `USDA` holders an explicit downside cushion, expanding addressable lending volume beyond aggressive borrowers/lenders.
2. **4 Revenue Events per Dollar of TVL:** Unlike static P2P loans (1 event), CushionLend Shield monetizes **origination**, **protection reserve matching**, **atomic refinancing rollovers**, and **dual-signed secondary position assignments**.
3. **Zero Liquidation Leakage:** Eliminates the 5–10% collateral haircut typically lost to third-party liquidation bots in pooled protocols.

### Four-Stream Commercialization Model
> Core V1 contracts remain **100% permissionless, zero-fee, and free of any speculative governance token**; independent CLI exits never depend on paid infrastructure.

| Revenue Stream | Target Customer | Monetization Mechanism |
| :--- | :--- | :--- |
| **1. V2 Snapshotted Protocol Fee** | Lenders & Borrowers (Opt-In V2) | `15–30 bps` on origination + `15–25 bps` on matched protection reserves, immutably snapshotted into each loan datum at creation |
| **2. Institutional & DAO Treasury Desk (SaaS / SDK)** | Cardano DAOs, Stablecoin Issuers, Market Makers | White-label Risk Lab, CBOR Transaction X-Ray, and automated fixed-term credit/underwriting routing (`USD 1,500–5,000/month`) |
| **3. Protection Telemetry & Matching API** | Institutional Underwriters | Indexed order-book telemetry, break-even default pricing feeds, and automated multi-offer matching (`USD 299–1,500/month`) |
| **4. Secondary Position & Refinance Routing** | Fixed-Income Traders & Active Borrowers | `5–15 bps` routing fee on dual-signed position assignments and 1-tx atomic loan rollovers |

| Market Capture Scenario | Active Credit | Annual Volume | Estimated Annual Revenue (Fees + SaaS/API) |
| :--- | :---: | :---: | :---: |
| **Conservative** (5% of Cardano idle stablecoins) | USD 2.7M | USD 16.2M | **~USD 75K – 95K / yr** |
| **Base Case** (15% stablecoin capture) | USD 8.1M | USD 64.8M | **~USD 280K – 380K / yr** |
| **Growth Case** (30% capture + native tokens) | USD 18.0M | USD 180.0M | **~USD 800K – 1.2M+ / yr** |

For full evidence and research see [`BUSINESS_MODEL_EVIDENCE.md`](./BUSINESS_MODEL_EVIDENCE.md).

---

<a id="product-experience"></a>
## 💡 Product Experience (28-Feature Spec)

![CushionLend Shield Conceptual Interface](./docs/assets/ui-preview.svg)

Defined in full across `F01–F28` in [`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md) (MERN + TypeScript + MeshJS):
- **Marketplaces & Advanced Lifecycle (`F01–F13`):** CIP-30 Preprod wallet flow with strict wrong-network rejection, 0–3 provider origination, cumulative partial repayments, 1-tx atomic refinance, CIP-8 dual-signed secondary position market, address-scoped Credit Passport, and a constrained CIP-113 programmable asset lane.
- **Verification & Transparency Suite (`F15–F19`):** **Transaction X-Ray** (pre-sign CBOR decoder), **Risk Lab** (ADA shock & break-even default calculator), **Security Inspector** (live test artifacts, script hashes, measured ExUnits), and **3D Protocol View** (React Three Fiber + accessible 2D fallback).

<details>
<summary><strong>🔐 Security by Construction — Vulnerability Matrix & Policy (Click to Expand)</strong></summary>

Every validator transition maps directly to the **Cardano Developer Portal Vulnerability Reference (2026)** and public **GitHoney** / **Asteria** Aiken audit benchmarks (full policy in [`SECURITY.md`](./SECURITY.md)):

| Vulnerability Class | Stable ID / Benchmark | CushionLend Shield Mitigation |
| :--- | :--- | :--- |
| **Double Satisfaction** | `double-satisfaction` / `GH-001` | Globally unique `LoanAuth` token (`blake2b_256` of offer ref) + exact tagged settlement outputs `(deployment, entity, stateVersion, action, role, ordinal)`. |
| **Missing UTxO Authentication** | `missing-utxo-authentication` | Spending validators reject any state UTxO missing its authentic `LoanAuth` token; no untrusted datum can select its own authenticating policy. |
| **Time Handling** | `time-handling` | Bounded finite validity windows on origination; strict `< T` for repayment/refinance and `>= T` for default claims. |
| **Token & Asset Spoofing** | `other-token-name` / `GH-002` / `AST-002` | Full policy-level mint/burn inspection (`length == 1`, exact `+1`/`-1`) + exact `(policy_id, asset_name)` value verification. |
| **Resource Exhaustion** | `unbounded-value` / `unbounded-datum` / `utxo-contention` | Zero global singleton UTxO; flat bounded datums; max 3 protectors; explicit min-ADA deposit tracking separate from collateral. |
| **Admin Lock-In** | `GH-101` | Zero runtime dependency on mutable admin/settings UTxOs; independent CLI exit path guaranteed. |
| **Signing Integrity** | CIP-30 / CIP-8 | **Transaction X-Ray** decodes final unsigned CBOR before signing and reconciles inputs, outputs, mints, fees, and validity bounds. |

</details>

---

<a id="timeline"></a>
## 🗓️ When — Execution Timeline & Preprod Manifest

| Phase | Window (UTC) | Scope & Deliverable | Status |
| :--- | :--- | :--- | :--- |
| **Phase 0: Research & Spec** | Dec 6 – Dec 10 | Market data, competitive audit deep dive, 28-feature master spec & economic invariants | **Completed (in this repo)** |
| **Phase 1: On-Chain & Security** | Dec 10 – Dec 11 | `cardano-init` scaffold + `ContractsLibrary` integration, Aiken V3 validators, property fuzzing & adversarial test suite (`aiken check`) | Planned |
| **Phase 2: Off-Chain & Preprod** | Dec 11 – Dec 12 | MeshJS tx builders, Yaci Devnet E2E (`just build && just test`), **Cardano Preprod** deployment | Planned |
| **Phase 3: Frontend, Demo & Freeze** | Dec 12 – Dec 13 (18:00 UTC) | One-command Preprod frontend (`.env.example` + user-supplied Blockfrost/Koios key), Risk Lab, Transaction X-Ray, final commit SHA | Planned |
| **Phase 4: Live Walkthrough & Architecture Review** | Dec 14 – Dec 15 | End-to-end Preprod demonstration and protocol walkthrough | Planned |

- **Network:** Cardano Preprod (`networkMagic = 1`) — *Script addresses, policy IDs, and one-command frontend run instructions will be recorded here upon Phase 2–3 completion.*

<details>
<summary><strong>📂 Complete Repository Map (Spec, Visuals, Business Model & Research Docs)</strong></summary>

| Path | Description |
| :--- | :--- |
| [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md) | Standalone business model, Shield Multiplier thesis, 4 revenue streams, illustrative unit economics, and 3-phase GTM. |
| [`BUSINESS_MODEL_EVIDENCE.md`](./BUSINESS_MODEL_EVIDENCE.md) | Verified DeFiLlama benchmarks, competitor fee/TVL data, audit references, and model assumptions. |
| [`SECURITY.md`](./SECURITY.md) | Supported networks, vulnerability mitigations, Preprod deployment scope, and vulnerability disclosure process. |
| [`LICENSE`](./LICENSE) | Apache License 2.0. |
| [`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md) | Complete 1,547-line master specification: economic math, 28-feature register, fail-closed security rules, and gated stages. |
| [`docs/assets/`](./docs/assets) | Custom SVG architecture (`architecture.svg`) and conceptual interface wireframe (`ui-preview.svg`). |
| [`docs/research/EXECUTIVE_SUMMARY.md`](./docs/research/EXECUTIVE_SUMMARY.md) | Market context, eUTxO engineering principles, and CushionLend Shield protocol thesis. |
| [`docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md`](./docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md) | Architectural breakdown of Liqwid, FluidTokens, Lenfi, Yamfore, reference Aiken audits (GitHoney & Asteria), and `ContractsLibrary` Aiken/MeshJS integration. |
| [`docs/research/SECURITY_AND_THREAT_MODEL.md`](./docs/research/SECURITY_AND_THREAT_MODEL.md) | Vulnerability matrix mapped to Cardano Developer Portal IDs, economic attack analysis, and verification pyramid. |
| [`docs/research/CARDANO_ECOSYSTEM_MAP.md`](./docs/research/CARDANO_ECOSYSTEM_MAP.md) | DeFiLlama Dec 5, 2026 metrics, Cardano L1/L2 roadmap, and DevX stack. |
| [`docs/research/DEFI_PROBLEM_MAP.md`](./docs/research/DEFI_PROBLEM_MAP.md) | Seven evidence-backed eUTxO and Cardano DeFi structural bottlenecks. |
| [`docs/research/EXISTING_PROTOCOLS.md`](./docs/research/EXISTING_PROTOCOLS.md) | Live Cardano DeFi leaderboard and market whitespace analysis. |
| [`docs/research/MAINNET_READINESS.md`](./docs/research/MAINNET_READINESS.md) | Four-tier pre-mainnet launch checklist and testnet-vs-mainnet scope boundaries. |
| [`docs/research/SOURCES.md`](./docs/research/SOURCES.md) | Primary source bibliography with direct URLs and dates. |

</details>

---

<a id="team"></a>
## 👥 Team SOLUS

| Member | Role & Focus |
| :--- | :--- |
| **Adnan Al-Hmoud** | Protocol Architecture, Security Engineering & Threat Modeling |
| **Izzeldeen Shalash** | Smart Contracts, Off-Chain & Full-Stack Engineering |
| **Sameer Abo Hommos** | Protocol Engineering, Research & Full-Stack Development |
