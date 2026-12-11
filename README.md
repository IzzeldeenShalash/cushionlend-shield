<div align="center">

# 🛡️ CushionLend Shield

### *Credit, with a cushion.*
**Non-custodial, fixed-term, eUTxO-isolated lending with independently funded default protection on Cardano.**

[![Cardano](https://img.shields.io/badge/Cardano-Preprod_%7C_Plutus_V3-0033AD?style=for-the-badge&logo=cardano&logoColor=white)](https://cardano.org/)
[![Aiken](https://img.shields.io/badge/On--Chain-Aiken_v1.1.24-6B4FBB?style=for-the-badge)](https://aiken-lang.org/)
[![MeshJS](https://img.shields.io/badge/Off--Chain-MeshJS_%2B_TypeScript-1E88E5?style=for-the-badge&logo=typescript&logoColor=white)](https://meshjs.dev/)
[![Cardano DevX](https://img.shields.io/badge/Cardano_DevX-Hackathon_2026-00A86B?style=for-the-badge)](https://alwaystrue.io/hackathon)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-orange?style=for-the-badge)](https://www.apache.org/licenses/LICENSE-2.0)

*Built for the **Cardano DevX Hackathon ("Build DeFi on Cardano", Dec 10–15, 2026)** targeting [`cardano-init`](https://github.com/input-output-hk/cardano-init) and [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library).*

[What It Is](#-what-is-cushionlend-shield) · [Why Now](#-why-cardano-needs-this-now) · [How It Works](#-how-it-works) · [Worked Example](#-worked-economic-example) · [Comparison](#-how-cushionlend-shield-compares) · [Security](#-security-by-construction) · [Product & Business](#-product-experience-28-feature-spec) · [When](#-when--execution-timeline) · [Team](#-team)

</div>

---

## 🎯 What Is CushionLend Shield?

**CushionLend Shield** is a **peer-to-peer, fixed-term, overcollateralized credit marketplace** engineered natively for Cardano's Extended UTxO (eUTxO) model—introducing **prefunded, per-loan default protection** without global liquidity pools, price oracles, off-chain batchers, or admin lock-in.

Instead of forcing lenders and borrowers into fragile pooled money markets, every loan is an **isolated, authenticated eUTxO** uniting up to three distinct economic roles atomically at origination:

| Role | What They Supply | What They Receive | Core Risk Disclosed |
| :--- | :--- | :--- | :--- |
| **Borrower** | Locks `ADA` collateral + upfront protection premium (`Q`) | Immediate settlement-asset principal (`P0`) with **zero price-triggered mid-term liquidations** | Forfeits remaining collateral if unpaid at maturity `T` |
| **Lender** | Supplies fixed-term principal (`P0`) | Fixed repayment (`P0 + I0`) if performing, **or** locked `ADA` collateral **+ prefunded protection reserves** on default | Counterparty default, ADA volatility/slippage, smart-contract risk |
| **Protection Provider (1–3)** | Locks a bounded reserve (`R0[i]`) at origination | Earns fixed upfront premium (`Q[i]`) immediately at origination (non-refundable) | Loses remaining reserve (`R[i]`) if the borrower defaults |

> **Honest Scope & Risk Disclosure:** Protection is a **capped contractual default payout** locked on-chain at origination—not price-based loss insurance, guaranteed yield, or a risk-free asset. This repository currently holds the complete protocol specification and research baseline; on-chain implementation and Preprod testnet deployment are scheduled for Phases 1–3, and a testnet deployment is not an independent security audit.

---

## 🔥 Why Cardano Needs This Now

Verified on-chain market data from **DeFiLlama (December 5, 2026)** exposes a structural gap in Cardano DeFi:

| Cardano DeFi Metric (Dec 5, 2026) | Value | What It Means |
| :--- | :---: | :--- |
| **Stablecoins Market Cap** | **USD 54.35M** *(65.31% USDC/USDCx)* | Significant stablecoin capital sitting **idle** on the sidelines |
| **Total DeFi TVL** | **USD 37.86M** | Idle stablecoins exceed total chain TVL by **43.5%** |
| **24h DEX Spot Volume** | **USD 2.26M** *(Rank #50)* | Shallow liquidity amplifies liquidation slippage & oracle risk |
| **30-Day Lending / CDP TVL Drawdowns** | **-25% to -48%** | Liqwid (`-47.98%`), Indigo (`-48.39%`), Djed (`-48.06%`), Surf (`-30.10%`) |

**Why existing pooled lending struggles during ADA drawdowns:**
1. **Liquidation cascades & oracle lag:** Thin spot DEX depth + ~20s blocks cause delayed liquidations and bad-debt socialization across pooled lenders.
2. **Global UTxO contention:** Shared lending pools rely on off-chain **batchers**, introducing fees, latency, and coordination overhead.
3. **All-or-nothing lender tail risk:** Standard P2P fixed-term loans eliminate oracles, but leave lenders exposed if collateral drops sharply before maturity.

**CushionLend Shield's answer:** Preserve eUTxO isolation (zero pools, zero oracles, zero batchers) **and** add an open, prefunded **Protection Marketplace** so lenders can secure an explicit on-chain reserve cushion before a loan originates.

---

## ⚙️ How It Works

### Protocol State Machine & Lifecycle

```mermaid
flowchart LR
    LO["Lender Offer UTxO\n(Principal P0 + Terms)"] --> AO["Atomic Origination\n(1 Transaction)"]
    PO["1–3 Protection Offers\n(Reserves R0[i] + Premium Q[i])"] --> AO
    BW["Borrower\n(ADA Collateral C0 + Q)"] --> AO

    AO -->|"Mints Unique LoanAuth\nDelivers P0 to Borrower\nPays Q[i] to Protectors"| AL["Authenticated Active Loan UTxO\n(C + Reserves R[i] + LoanAuth)"]

    AL -->|"Before Maturity T\nPartial Payment x"| PR["Partial Repay\nProportional C & R[i] Release\n(Ceiling / Floor Math)"]
    PR --> AL

    AL -->|"Before Maturity T\nFull Remaining Debt D"| FR["Full Repay\nD → Lender · C → Borrower\nR[i] → Protectors · Burn LoanAuth"]

    AL -->|"Before Maturity T\nAtomic Rollover"| RF["Atomic Refinance\nNew Loan Closes Old Debt D\nBurn Old Auth · Mint New Auth"]

    AL -->|"At / After Maturity T\nUnpaid"| DF["Default Settlement\nC + R[i] → Lender\nBurn LoanAuth · Zero Oracles"]

    AL -.->|"Dual-Signed Transfer"| SM["Secondary Position Market\nLender / Protector Assignment"]
```

### Core On-Chain Guarantees
- **Atomic Multi-Party Activation:** A protected loan cannot activate unless principal `P0`, collateral `C0`, reserves `R0[1..3]`, and premiums `Q[1..3]` all settle in the **exact same transaction** (unprotected origination with 0 protectors is also supported explicitly).
- **Anti-Rounding Partial Repayment:** Partial repayment of integer amount `x` (`0 < x < D`) computes remaining collateral and reserves cumulatively from original terms:
  - `D' = D - x`
  - `C' = ceil(C0 * D' / D0)`
  - `R'[i] = floor(R0[i] * D' / D0)`
  - Prevents repeated-rounding extraction and preserves `C' > 0` and `sum(R') <= D'` until full repayment.
- **Composable `ContractsLibrary` Integration:** Zero global transaction-shape assertions (`list.length(tx.inputs)`, `list.length(tx.outputs)`, or exact `extra_signatories` equality). Uses `Credential`-based pluggable authorization (`contracts_library/authorization`) so lenders, borrowers, and protectors can be single keys, multisigs, DAOs, or `ContractsLibrary` smart wallets.
- **Independent Exit (Zero Admin Lock-In):** Every active loan can be repaid or claimed directly on-chain via documented CLI builders + user wallet even if the backend, MongoDB index, or frontend host goes offline.

---

## 📐 Worked Economic Example

*Illustrative example assuming a USD 1 settlement asset (not a live price quote):*

- **Loan Terms:** Principal `P0 = 1,000`, Fixed Interest `I0 = 50` (`D0 = 1,050`), Collateral `C0 = 10,000 ADA`.
- **Protection Layer:** 2 independent protectors lock `R0 = 150 + 100 = 250` in reserves for upfront premiums `Q = 9 + 6 = 15` paid by the borrower at origination.
- **Scenario A — Performing Repayment (Before Maturity `T`):**
  - Lender receives `1,050` (`+50` fixed interest).
  - Borrower reclaims all `10,000 ADA`.
  - Protectors reclaim their `250` reserves and keep their `15` upfront premiums.
- **Scenario B — Default at Maturity `T`:**
  - Lender claims **`10,000 ADA + 250 reserve`** directly on-chain (no oracle, no auction, no keeper bot).
  - If ADA drops to **USD 0.07**, an unprotected lender recovers `USD 700` (`-350` shortfall); with CushionLend Shield, recovery rises to **USD 950** (reducing shortfall by **71%**).
  - If ADA rises to **USD 0.15**, fixed in-kind payout exceeds debt—this trade-off and strategic-default moral hazard are explicitly modeled in the interactive **Risk Lab**.

---

## 🏆 How CushionLend Shield Compares

| Capability | Liqwid | FluidTokens | Lenfi | Yamfore | **CushionLend Shield** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Isolated Per-Loan eUTxO (Zero Pool Bad Debt)** | No (Pooled) | Partial | V1 P2P / V2 Pools | Yes | **Yes** |
| **Zero Price Oracles for Core Settlement** | No | Partial | No | Yes | **Yes** |
| **Zero Off-Chain Batchers / Liquidation Bots** | No | No | No | Yes | **Yes** |
| **Fixed-Term Deterministic Maturity** | No | Yes | Yes | No (Indefinite) | **Yes** |
| **Prefunded Per-Loan 3rd-Party Protection Reserves** | No | No | No | No | **Yes (1–3 Providers)** |
| **Partial Repay + Atomic Refinance + Position Market** | Partial | Refinance | Debt NFTs | No | **Yes (Unified)** |
| **Built on `cardano-init` + `ContractsLibrary`** | No | No | No | No | **Yes** |

---

## 🔐 Security by Construction

Every validator transition is designed against the **Cardano Developer Portal Vulnerability Reference (2026)** and findings from **Always True's** published Aiken audits (**GitHoney** & **Asteria**):

| Vulnerability Class | Stable ID / Benchmark | CushionLend Shield Mitigation |
| :--- | :--- | :--- |
| **Double Satisfaction** | `double-satisfaction` / `GH-001` | Globally unique `LoanAuth` token (`blake2b_256` of offer ref) + exact tagged settlement outputs `(deployment, entity, stateVersion, action, role, ordinal)`. |
| **Missing UTxO Authentication** | `missing-utxo-authentication` | Spending validators reject any state UTxO missing its authentic `LoanAuth` token; no untrusted datum can select its own authenticating policy. |
| **Time Handling** | `time-handling` | Bounded finite validity windows on origination; strict `< T` for repayment/refinance and `>= T` for default claims. |
| **Token & Asset Spoofing** | `other-token-name` / `GH-002` / `AST-002` | Full policy-level mint/burn inspection (`length == 1`, exact `+1`/`-1`) + exact `(policy_id, asset_name)` value verification. |
| **Resource Exhaustion** | `unbounded-value` / `unbounded-datum` / `utxo-contention` | Zero global singleton UTxO; flat bounded datums; max 3 protectors; explicit min-ADA deposit tracking separate from collateral. |
| **Admin Lock-In** | `GH-101` | Zero runtime dependency on mutable admin/settings UTxOs; independent CLI exit path guaranteed. |
| **Signing Integrity** | CIP-30 / CIP-8 | **Transaction X-Ray** decodes final unsigned CBOR before signing and reconciles inputs, outputs, mints, fees, and validity bounds. |

---

## 💡 Product Experience (28-Feature Spec)

Beyond the on-chain Aiken Plutus V3 validators, the full **MERN + TypeScript + MeshJS** dApp specification ([`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md)) defines 28 mandatory release capabilities (`F01–F28`):

- **Lending, Borrowing & Protection Marketplaces (`F01–F08`):** Full CIP-30 wallet integration on Cardano Preprod with strict wrong-network rejection, unprotected and 1–3 provider protected origination.
- **Advanced Lifecycle (`F09–F13`):** Cumulative-math partial repayment, single-tx atomic refinancing, dual-signed secondary position transfers (CIP-8 listing proofs), address-scoped Credit Passport, and a constrained CIP-113 programmable asset adapter lane.
- **Transparency & Verification Suite (`F15–F19`):**
  - **Transaction X-Ray:** Decodes raw unsigned CBOR so users verify every input, output, mint/burn, and fee before signing.
  - **Risk Lab:** Interactive stress-testing of ADA price drops, reserve cushions, break-even default probability, and moral-hazard payoff curves.
  - **Security Inspector:** Displays real `aiken check` & Yaci devnet adversarial test artifacts, script hashes, and measured Plutus ExUnits.
  - **3D Protocol View (+ Accessible 2D Fallback):** React Three Fiber visualization of live multi-party loan flows tied to decoded on-chain UTxOs.

---

## 💰 Business Model & Path to Sustainability

While V1 core validators remain **100% permissionless, non-custodial, and free of a speculative governance token or protocol fee**, CushionLend Shield supports three clear commercialization paths post-hackathon:

1. **Institutional & DAO Treasury Desk (B2B SaaS / Integration):** Licensing the Risk Lab, Transaction X-Ray, and automated fixed-term credit/protection routing SDK to Cardano DAOs, stablecoin issuers, and market makers deploying idle `USDCx` / `USDM` / `USDA`.
2. **Protection Market Routing & Analytics API:** Paid real-time indexing, underwriter pricing telemetry, and secondary-market order-matching infrastructure (while keeping core on-chain exits 100% free and open).
3. **Optional Opt-In Protocol Origination Fee (V2 Deployment):** A transparent basis-point origination fee (e.g., 15–30 bps) snapshotted immutably at origination into new V2 loan datums—never affecting existing V1 loans and never creating admin exit risk.

---

## 🗓️ When — Execution Timeline & Preprod Manifest

| Phase | Window (UTC) | Scope & Deliverable | Status |
| :--- | :--- | :--- | :--- |
| **Phase 0: Research & Spec** | Dec 6 – Dec 10 | Market data, competitive audit deep dive, 28-feature master spec & economic invariants | **Completed (in this repo)** |
| **Phase 1: On-Chain & Security** | Dec 10 – Dec 11 | `cardano-init` scaffold + `ContractsLibrary` integration, Aiken V3 validators, property fuzzing & adversarial test suite (`aiken check`) | Planned |
| **Phase 2: Off-Chain & Preprod** | Dec 11 – Dec 12 | MeshJS tx builders, Yaci Devnet E2E (`just build && just test`), **Cardano Preprod** deployment | Planned |
| **Phase 3: Frontend, Demo & Freeze** | Dec 12 – Dec 13 (18:00 UTC) | One-command Preprod frontend (`.env.example` + user-supplied Blockfrost/Koios key), Risk Lab, Transaction X-Ray, final commit SHA | Planned |
| **Phase 4: Pre-Screening & Pitch** | Dec 14 – Dec 15 | Pre-screening (Dec 14) and live pitch / Pitch PDF submission (Dec 15) | Planned |

### Cardano Preprod Deployment Manifest *(To Be Populated in Phases 2–3)*
- **Network:** Cardano Preprod (`networkMagic = 1`)
- **Script Addresses & Policy IDs:** *Pending Phase 2 Preprod deployment (will be recorded here before the Dec 13, 18:00 UTC submission freeze).*
- **One-Command Frontend Run:** *Pending Phase 3 implementation (will include `.env.example` accepting a user-supplied Blockfrost or Koios provider key).*

---

## 📂 Repository Map

| Path | Description |
| :--- | :--- |
| [`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md) | Complete 1,547-line master specification: economic math, 28-feature register, fail-closed security rules, and gated implementation stages. |
| [`docs/research/EXECUTIVE_SUMMARY.md`](./docs/research/EXECUTIVE_SUMMARY.md) | High-level strategic thesis and Cardano December 2026 DeFi intelligence. |
| [`docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md`](./docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md) | Architectural breakdown of Liqwid, FluidTokens, Lenfi, Yamfore, Always True audits (GitHoney & Asteria), and `ContractsLibrary` Aiken/MeshJS code-level integration. |
| [`docs/research/SECURITY_AND_THREAT_MODEL.md`](./docs/research/SECURITY_AND_THREAT_MODEL.md) | Vulnerability matrix mapped to Cardano Developer Portal IDs, economic attack analysis, and verification pyramid. |
| [`docs/research/CARDANO_ECOSYSTEM_MAP.md`](./docs/research/CARDANO_ECOSYSTEM_MAP.md) | DeFiLlama Dec 5, 2026 metrics, Cardano L1/L2 roadmap, and DevX stack. |
| [`docs/research/DEFI_PROBLEM_MAP.md`](./docs/research/DEFI_PROBLEM_MAP.md) | Seven evidence-backed eUTxO and Cardano DeFi structural bottlenecks. |
| [`docs/research/EXISTING_PROTOCOLS.md`](./docs/research/EXISTING_PROTOCOLS.md) | Live Cardano DeFi leaderboard and market whitespace analysis. |
| [`docs/research/ORGANIZATIONS.md`](./docs/research/ORGANIZATIONS.md) | Profiles of IOG, Always True, Delta Lab, and TxPipe engineering philosophy. |
| [`docs/research/HACKATHON_EXPECTATIONS.md`](./docs/research/HACKATHON_EXPECTATIONS.md) | Judging criteria and mandatory `cardano-init` / `ContractsLibrary` principles. |
| [`docs/research/MAINNET_READINESS.md`](./docs/research/MAINNET_READINESS.md) | Four-tier pre-mainnet launch checklist and honest hackathon scope boundaries. |
| [`docs/research/PREVIOUS_PROJECTS.md`](./docs/research/PREVIOUS_PROJECTS.md) | Competitive landscape and overused hackathon patterns avoided. |
| [`docs/research/SOURCES.md`](./docs/research/SOURCES.md) | Primary source bibliography with direct URLs and dates. |

---

## 👥 Team

| Member | Role & Focus |
| :--- | :--- |
| **Adnan Al-Hmoud** | Protocol Architecture, Security Engineering & Threat Modeling |
| **Izzeldeen Shalash** | Smart Contracts, Off-Chain & Full-Stack Engineering |
| **Sameer Abo Hommos** | Protocol Engineering, Research & Full-Stack Development |
