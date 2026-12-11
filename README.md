<div align="center">

# 🛡️ CushionLend Shield

### *Credit, with a cushion.*
**Non-custodial, fixed-term, eUTxO-isolated lending with independently funded default protection on Cardano.**

[![Cardano](https://img.shields.io/badge/Cardano-Preprod_%7C_Plutus_V3-0033AD?style=for-the-badge&logo=cardano&logoColor=white)](https://cardano.org/)
[![Aiken](https://img.shields.io/badge/On--Chain-Aiken_v1.1.24-6B4FBB?style=for-the-badge)](https://aiken-lang.org/)
[![MeshJS](https://img.shields.io/badge/Off--Chain-MeshJS_%2B_TypeScript-1E88E5?style=for-the-badge&logo=typescript&logoColor=white)](https://meshjs.dev/)
[![Cardano DevX](https://img.shields.io/badge/Cardano_DevX-Hackathon_2026-00A86B?style=for-the-badge)](https://alwaystrue.io/hackathon)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-orange?style=for-the-badge)](./LICENSE)

*Built by **Team SOLUS** for the **Cardano DevX Hackathon ("Build DeFi on Cardano")** targeting [`cardano-init`](https://github.com/input-output-hk/cardano-init) and [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library).*

[TL;DR](#tldr) · [Architecture](#architecture) · [Business Model](./BUSINESS_MODEL.md) · [Product Experience](#product-experience) · [Security Policy](./SECURITY.md) · [Timeline](#timeline) · [Team](#team) · [Developer Guide](#developer-guide)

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

| Phase | Scope & Deliverable | Status |
| :--- | :--- | :--- |
| **Phase 0: Research & Spec** (December 6) | Market data, competitive audit deep dive, 28-feature master spec & economic invariants | **Completed** |
| **Phase 1: On-Chain & Security** | `cardano-init` scaffold + `ContractsLibrary` integration, Aiken V3 validators, property fuzzing & adversarial test suite (`aiken check`) | **Completed** |
| **Phase 2: Off-Chain & Preprod** | MeshJS tx builders, Yaci Devnet E2E (`just build && just test`), **Cardano Preprod** deployment | **Completed** |
| **Phase 3: Frontend, Demo & Freeze** | One-command Preprod frontend (`.env.example` + user-supplied Blockfrost/Koios key), Risk Lab, Transaction X-Ray, final commit SHA | **Completed** |
| **Phase 4: Live Walkthrough & Architecture Review** | End-to-end Preprod demonstration and protocol walkthrough | Planned |

- **Network:** Cardano Preprod (`networkMagic = 1`). Script addresses, policy IDs and run instructions are in the [Developer Guide](#developer-guide) ([Preprod deployment](#preprod-deployment), [Setup](#setup)).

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

---

<a id="developer-guide"></a>
## 🛠️ Developer guide

CushionLend Shield is a fixed-term lending protocol on Cardano **Preprod**. A lender posts an offer, up to three protectors lock reserves against default, and the borrower accepts with ADA collateral in one atomic transaction. The resulting agreement supports full and partial repayment, a lender claim at maturity, atomic refinancing and the sale of lender and protector positions. Every exit works from a wallet and the off-chain CLI alone, without this project's server or database.

It is a **testnet build**. Its assets have no value, and nothing here is an audit, a formal proof or a financial product. [MCP.md](MCP.md) is the specification, refined by [spec/DECISIONS.md](spec/DECISIONS.md).

### Getting started

New to Cardano development? The [Cardano Developer Portal](https://developers.cardano.org/) covers the basics (this project follows its [Get started](https://developers.cardano.org/docs/developers/onboarding/get-started/overview/) path), and its [smart-contract security guide](https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/) is the checklist this protocol was built against.

**1. Install cardano-init.** This repository was scaffolded with [cardano-init](https://github.com/input-output-hk/cardano-init) 0.5.0. Its [installation guide](https://input-output-hk.github.io/cardano-init/user-guide/installation.html) has every method; the installer scripts are:

```sh
# Linux and macOS
curl --proto '=https' --tlsv1.2 -LsSf https://github.com/input-output-hk/cardano-init/releases/latest/download/cardano-init-installer.sh | sh
```

```powershell
# Windows (PowerShell); open a new terminal afterwards so it is on PATH
powershell -ExecutionPolicy Bypass -c "irm https://github.com/input-output-hk/cardano-init/releases/latest/download/cardano-init-installer.ps1 | iex"
```

Without installing, `npx cardano-init help` runs it once. Check it with `cardano-init --version`.

**2. How this project was generated.** The untouched scaffold is the first commit in history. It came from:

```sh
cardano-init --name cushionlend-shield --on-chain aiken --off-chain meshjs --devnet yaci
```

**3. Get this project running.** Clone the repository, then from its root:

```sh
cardano-init doctor    # finds the components and prints the install command for any missing toolchain
just doctor            # this project's pinned versions (Node.js 22.23.5, Aiken 1.1.24, just 1.59.0)
just setup             # install the npm workspace
cp .env.example .env   # then add a Preprod provider key; see the configuration guide
just build && just test
just frontend          # the app on http://127.0.0.1:5173
```

[Setup](#setup) below has the details, including MongoDB, Yaci DevKit and Windows notes. Docker is not needed. With no wallet, choose **Explore the demo account** on Home to look around with made-up data.

#### Cardano tooling used

| Tool | How it is used here |
| --- | --- |
| [cardano-init](https://github.com/input-output-hk/cardano-init) 0.5.0 | Generated the scaffold (first commit); its component layout, `blueprint/` and `.env` seams are kept |
| [contracts-library](https://github.com/input-output-hk/contracts-library) v0.1.0 | The deployed validators authorize every owner through its `is_authorized` predicate ([integration record](spec/LIBRARY_INTEGRATION.md)); its own logic is not re-tested |
| [Cardano Dev Skills](https://github.com/cardano-foundation/cardano-dev-skills) | Enabled for this project: `AGENTS.md` carries its `/cardano-context` directive. Its `review-contract` skill was run over the validators after release ([review](docs/security/cardano-dev-skills-review.md)) |
| [Cardano Developer Portal](https://developers.cardano.org/docs/developers/onboarding/get-started/overview/) | The stack follows its Get started path: cardano-init with Aiken, MeshJS and Yaci DevKit, then `just build` and `just test`, on Preprod |

To use the skills, install the plugin from `cardano-foundation/cardano-dev-skills` with your agent's plugin manager, as `AGENTS.md` describes.

### Scope and status

The protocol in MCP.md is complete: features F01–F28, invariants I01–I18 and threat checks T01–T50 are implemented and tested, and the release is verified on a clean checkout. The security report is machine-made from the test runs and fails the release gate if it no longer matches the contract code and deployment.

| Area | Features | Verified by |
| --- | --- | --- |
| Lending core: offers, protection, protected and unprotected origination, full repayment, default claim | F02–F07 | Aiken suite, real Yaci lifecycles, UI journeys on Preprod |
| Extensions: up to three protectors, partial repayment, refinance, position sales | F08–F11 | The same three layers, plus three-party consent on Preprod |
| Programmable (CIP-113) asset lane | F13 | Yaci and Preprod, 30 confirmed transactions on that lane |
| App: wallet, dashboards, explorer, credit passport, analytics, Risk Lab, X-Ray, 3D view, notifications, PWA | F01, F12, F14–F17, F19, F20, F22, F23, F25 | Browser suites, the live Preprod index, a five-browser accessibility sweep |
| Security Inspector and docs | F18, F24 | T01–T50 report; Preprod runs of balanced malicious transactions, every one rejected in phase 2 |
| Local AI Risk Assistant | F21 | Real local inference (pinned model, loopback only) |
| Tooling, independent exit, live demo | F26–F28 | Clean-checkout release gate, CLI exit with the API and database stopped, the end-to-end walkthrough on Preprod |

Read the [limitations](docs/limitations/README.md) before relying on any of it.

### Preprod deployment

The [manifest](deployments/preprod.json) is checked against the chain by `just verify-deployment deployments/preprod.json` (script hashes, policy, reference outputs and digests). [Provenance](docs/provenance/README.md) has the full list.

| Item | Value |
| --- | --- |
| Native vault | `addr_test1wp44ser7lsufzdmn6wnlazxc0c83ka9am7fvm9m98rkzwcstr60nk` |
| Native LoanAuth policy | `6b58647efc38913773d3a7fe88d87e0f1b74bddf92cd976538ec2762` |
| Native principal (tUSDM, base units) | `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9` `0014df10745553444d` |
| Native reference script | `754799a313404e4445c7beaefb5823f03cdf48d8e94ce3a31d1f09a337d28b8c#0` |
| Programmable vault | `addr_test1xqeymh0sjprh596mx3579yjv0yx8hc4t2ft5nzyx2t3jxdzlf2mwqdxq02l8eku64js39erflgql3p0eusa4dkzw69ysr3tnpn` |
| Programmable LoanAuth policy | `5f4ab6e034c07abe7cdb9aaca112e469fa01f885f9e43b56d84ed149` |
| Blueprint / ABI sha256 | `f0eb4594…e12af75` / `7a004ebc…9887cc0c` |

### Setup

Requirements: Node.js 22.23.5 and npm (from [package.json](package.json)), and Aiken 1.1.24 and just 1.59.0 ([toolchain.json](toolchain.json)). The real ledger tests need Yaci DevKit 0.12.0 on Linux; on Windows, use WSL (see [environment](docs/operations/environment.md)). The index needs MongoDB as a single-node replica set on loopback. On Windows, `just` runs its recipes with `sh`, so Git for Windows' `usr\bin` (which provides `sh.exe`) must be on `PATH`; Git Bash has it already. Docker is not used.

```sh
just doctor            # pinned tool versions; reports which settings are set, never values
just setup             # frozen install of the npm workspace lockfile
cp .env.example .env   # then edit; see the configuration guide
just check-env         # validate the configuration as the server does
just build             # Aiken blueprint, off-chain package, shared, server and client
just frontend          # API on PORT and the client on http://127.0.0.1:5173
```

The [configuration guide](docs/operations/configuration.md) documents every variable. Provider tokens stay on the server; the client bundle gets only the network name and the same-origin API path.

### Tests

| Command | What runs |
| --- | --- |
| `just lint` | Aiken format check, Biome, strict TypeScript in every workspace |
| `just test` | Aiken tests, contract checks, math parity, every unit and API suite, the indexer suite (with `REQUIRE_MONGODB=1`) and every real Yaci lifecycle (Linux) |
| `just test-math`, `just test-abi`, `just test-codec` | Economics vectors, ABI encodings, exact transaction bytes |
| `just test-ledger <suite>` | One Yaci lifecycle: `offers protection origination protected repay default multiparty partial refinance assignment cip113` |
| `just test-api`, `just test-indexer` | API schemas, limits, proofs and failures; indexer rollback, duplicates, crash recovery and rebuild |
| `just test-ui <suite>` | A browser suite: `market borrow repay refinance positions explorer risk visualizer ai pwa security shell quality` |
| `just test-wallet` | X-Ray decoding tests, then the real CIP-30 wallet suite (needs a funded Preprod test wallet) |
| `just test-ai` | Assistant boundary tests, then real local inference (needs Ollama with the pinned model) |
| `just test-adversarial` | The Preprod ledger attack run (operator host, test wallets) |
| `just verify-deployment deployments/preprod.json` | The manifest against the configured Preprod provider |
| `just evidence <log> <commit>` | The T01–T50 security report and Inspector manifest from a regression log |
| `just test-release [ledger\|browser]` | The release gate in a fresh checkout ([spec/RELEASE.md](spec/RELEASE.md)) |

[CI](.github/workflows/ci.yml) runs the ledger and browser profiles that need no keys. The real-wallet, Preprod-attack and walkthrough runs need the operator's test wallets and self-hosted relay ([preprod.md](docs/operations/preprod.md)). Their results feed the security report. Test fixtures and how to regenerate them are in [fixtures.md](docs/operations/fixtures.md).

### Security report

In the app, the Security Inspector (`/app/security`) shows the T01–T50 report with each check's layer and the Preprod attack runs.

### Demo

There is no hosted instance. To run the product against Preprod, configure `.env` as above (public Koios works without an index) and run `just frontend`. Then connect a CIP-30 wallet set to Preprod (Eternl was verified). Create a lending offer, add protection, accept it as the borrower and repay; each step shows its Transaction X-Ray before signing and links its confirmed Preprod transaction afterwards.

### Architecture

```
cushionlend-shield/
├── on-chain/      Aiken validators: offer, protection and agreement vaults, LoanAuth, origination, partial, default, refinance, assignment, programmable lane (produces blueprint/)
├── blueprint/     CIP-57 blueprint and Shield ABI, the only on-chain → off-chain contract
├── off-chain/     MeshJS builders, provider adapters, X-Ray kernel and the independent CLI
├── packages/shared/  Exact economics, ABI and X-Ray decoding shared by server and client
├── server/        Express API (reads, evaluation, unsigned builds, events) and the MongoDB indexer
├── client/        React/Vite app: marketplaces, borrowing, positions, explorer, Risk Lab, 3D, Inspector
├── devnet/        Yaci DevKit isolated ledger for the real lifecycle tests
├── deployments/   Verified Preprod manifest and lifecycle record
├── spec/          Decisions, stage record, traceability, threat matrix, feature register
└── docs/          Architecture, API, operations, limitations, provenance
```

Components meet only through `blueprint/` and `.env` ([AGENTS.md](AGENTS.md)). The server builds unsigned bodies; the user's wallet signs and submits after the in-browser X-Ray reconciles the exact body. Details are in [docs/architecture](docs/architecture/README.md) and the [API reference](docs/api/README.md).

### Limitations

The main ones are listed here; the [limitations page](docs/limitations/README.md) has the rest.

- Preprod only, one native principal asset per deployment, and at most three protectors.
- No price oracle or liquidation: recovery at default depends on collateral value.
- Lace's connector did not load in testing; Eternl was verified. Phones are read-only.
- Notifications arrive while the app is open; there is no push delivery.

This project was generated by [cardano-init](https://github.com/input-output-hk/cardano-init) (Aiken, MeshJS, Yaci DevKit); the original scaffold commit is preserved in history.
