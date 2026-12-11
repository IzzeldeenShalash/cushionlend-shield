# Business Model Evidence & Market Benchmarks

**Research Date:** December 6, 2026 (verified through December 11, 2026)  
**Primary On-Chain Analytics Source:** [DeFiLlama — Cardano Chain Dashboard](https://defillama.com/chain/cardano) (snapshot December 5, 2026)

This document grounds [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md) in **verified empirical market data, primary protocol documentation, published Medium/technical articles, and public security audit reports**, separated cleanly from commercial model assumptions.

---

## Summary

- **Verified Market Wedge:** Cardano holds **USD 54.35M** in stablecoins (65.31% USDC/USDCx)—**43.5% larger** than total chain DeFi TVL (**USD 37.86M**)—and lending generates the chain's highest daily protocol fees (**Liqwid: USD 20,276/day** vs. **Minswap: USD 11,765/day**) per [DeFiLlama](https://defillama.com/chain/cardano).
- **Verified Supply-Side Gap:** Pooled lending and CDPs lost **-25% to -48%** TVL in 30 days during ADA volatility, while [Yamfore](https://yamfore.com/) (the main no-margin-call lending protocol) has transitioned into **maintenance mode**—leaving active demand for fixed-term, oracle-free credit with prefunded downside protection.
- **Verified Safety & Cold-Start Design:** Eliminating runtime admin/settings UTxOs addresses recurring eUTxO audit failures documented in Always True's [GitHoney](https://alwaystrue.io/case-studies/githoney) and [Asteria](https://alwaystrue.io/case-studies/asteria) audits; `ContractsLibrary` [`Credential` authorization](https://github.com/input-output-hk/contracts-library/blob/main/docs/ARCHITECTURE.md) enables DAO/smart-wallet participation; and `0`-protector loans (`F05`) operate from Day 1 without waiting on third-party protection reserves.
- **Fact vs. Assumption Boundary:** Market TVL, fee benchmarks, protocol statuses, and audit findings in Sections 1–3 come directly from the 23 primary websites, articles, docs, and repos in Section 5; the revenue tiers (`15–30 bps`, B2B SaaS, API pricing) and `5% / 15% / 30%` capture scenarios in [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md) are **capacity-model assumptions**, not historical revenue.

---

## 1. Verified Market Evidence (DeFiLlama, Dec 5, 2026)

| Metric | Verified Value | Primary Source | What It Establishes |
| :--- | :---: | :--- | :--- |
| **Cardano Stablecoins Market Cap** | **USD 54.35M** *(65.31% USDC/USDCx)* | [DeFiLlama — Cardano Dashboard](https://defillama.com/chain/cardano) | Existing on-chain stablecoin capital ready for fixed-term credit deployment |
| **Total Cardano DeFi TVL** | **USD 37.86M** *(-11.71% 24h)* | [DeFiLlama — Cardano Dashboard](https://defillama.com/chain/cardano) | Idle stablecoins exceed total Cardano DeFi TVL by **43.5%** |
| **24h DEX Spot Volume** | **USD 2.26M** *(Rank #50 of 170 chains)* | [DeFiLlama — Cardano Dashboard](https://defillama.com/chain/cardano) | Shallow spot liquidity amplifies liquidation slippage and oracle latency risk |
| **24h Chain Fees vs. App Fees** | **USD 2,165** / **USD 30,520** | [DeFiLlama — Cardano Dashboard](https://defillama.com/chain/cardano) | Cardano applications capture **14x** more fees than the L1 base layer |
| **ADA Price / Market Cap** | **USD 0.12** / **USD 4.428B** | [DeFiLlama — Cardano Dashboard](https://defillama.com/chain/cardano) | High collateral volatility driving pooled TVL contraction |

---

## 2. Verified Cardano Lending & DEX Benchmarks

Credit is the highest fee-generating DeFi vertical on Cardano per [DeFiLlama (Dec 5, 2026)](https://defillama.com/chain/cardano):

| Protocol | Category | TVL | 30d TVL Change | 24h Fees | 24h Revenue | Verified Articles, Docs & Architectural Evidence |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Liqwid** | Pooled Lending | USD 4.93M | **-47.98%** | **USD 20,276** | USD 1,579 | Pooled liquidity markets using off-chain batching queues, `qTokens`, Agora DAO governance, and oracle-driven liquidations; highest daily fee generator on Cardano (~1.7x Minswap on half the TVL), yet pooled TVL contracted ~48% in 30d. Sources: [DeFiLlama](https://defillama.com/chain/cardano), [Liqwid V2 Liquidations Docs](https://docs.liqwid.finance/docs/v2/concepts/liquidations/), [Liqwid Medium](https://medium.com/liqwid-finance), [liqwid.finance](https://liqwid.finance/) |
| **Minswap** | DEX (AMM) | USD 9.81M | -29.65% | USD 11,765 | USD 4,410 | Largest Cardano DEX by TVL; uses off-chain batchers to resolve pool UTxO contention. Source: [DeFiLlama](https://defillama.com/chain/cardano) |
| **Indigo** | CDP | USD 1.72M | **-48.39%** | USD 5,936 | USD 5,936 | Synthetic asset CDP relying on stability pools and oracle feeds; contracted ~48% in 30d. Source: [DeFiLlama](https://defillama.com/chain/cardano) |
| **Surf Lending** | Pooled Lending | USD 2.12M | -30.10% | USD 0 | USD 0 | Pooled lending market subject to pooled liquidity and oracle constraints. Source: [DeFiLlama](https://defillama.com/chain/cardano) |
| **FluidTokens** | P2P / Static Pools | USD 1.82M | -25.33% | USD 737 | USD 737 | P2P NFT/token lending, static & dynamic lending pools, refinance/recast, and external liquidation bots. Sources: [DeFiLlama](https://defillama.com/chain/cardano), [FluidTokens Lending Docs](https://docs.fluidtokens.com/cardano/lending/), [ft-cardano-loans-v4](https://github.com/FluidTokens/ft-cardano-loans-v4), [FluidTokens Medium](https://medium.com/@fluidtokens) |
| **Lenfi** | P2P / Isolated Pools | USD 82.7K | -36.97% | USD 0 | USD 0 | Tokenized Debt Bond NFTs (V1 P2P) and permissionless isolated pool markets with Pool Manager NFTs (V2). Sources: [DeFiLlama](https://defillama.com/chain/cardano), [Lenfi V2 Launch Article](https://medium.com/@lenfi/lenfi-v2-a-new-chapter-in-cardanos-defi-ecosystem-1f2cde99712a), [Pool Managers Article](https://medium.com/@lenfi/lending-pools-unleashing-a-new-standard-with-pool-managers-950c410915f0), [Lenfi Docs](https://lenfi.gitbook.io/docs/) |
| **Yamfore** | No-Margin-Call Lending | USD 32.5K | -38.35% | USD 0 | USD 0 | Indefinite-term, non-margin-call Aiken lending model; protocol has officially transitioned into **maintenance mode** (as-is loan repayment/collateral recovery only). Sources: [DeFiLlama](https://defillama.com/chain/cardano), [yamfore.com](https://yamfore.com/), [Catalyst Fund 13 Audit Proposal](https://projectcatalyst.io/funds/13/cardano-use-cases-product/yamfore-v1-smart-contract-security-audit-i-big-blymp) |
| **Cardano-Loans** | Open-Source P2P Credit | — | — | — | — | Reference open-source Cardano P2P loan design covering loan payments, credit histories, and transferable lender positions. Source: [`fallen-icarus/cardano-loans`](https://github.com/fallen-icarus/cardano-loans) |

---

## 3. Verified Technical, Audit & Design Evidence

- **Recurring eUTxO Vulnerabilities & Zero Admin Lock-In:**
  - Public Aiken security audit reports of TxPipe's **GitHoney** ([alwaystrue.io/case-studies/githoney](https://alwaystrue.io/case-studies/githoney), May 29, 2025 — 21 findings: 3 Critical, 1 Major) and **Asteria** ([alwaystrue.io/case-studies/asteria](https://alwaystrue.io/case-studies/asteria) — 9 findings: 2 Critical) documented duplicate satisfaction (`GH-001`), dummy token acceptance (`GH-002`), initialization lock (`GH-003`), admin settings lock-in (`GH-101`), and token spoofing (`AST-001`, `AST-002`).
  - The [Cardano Developer Portal Vulnerability Reference](https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/vulnerabilities/overview/) (updated July 30, 2026) standardizes the corresponding exploit classes, including [Missing UTxO Authentication](https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/vulnerabilities/missing-utxo-authentication/), [Token Security](https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/vulnerabilities/token-security/), and [Unchecked Inputs](https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/vulnerabilities/unchecked-inputs/).
  - Eliminating runtime dependency on mutable admin/settings UTxOs ensures institutional lenders and borrowers can always settle or exit independently.
- **Composable DAO, Smart-Wallet & Standards Integration:**
  - Inspected directly in [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library) ([`PRD.md`](https://github.com/input-output-hk/contracts-library/blob/main/docs/PRD.md), [`ARCHITECTURE.md`](https://github.com/input-output-hk/contracts-library/blob/main/docs/ARCHITECTURE.md), and the [ContractsLibrary Case Study](https://alwaystrue.io/case-studies/contracts-library)): validators avoid global transaction-shape assertions and support `Credential`-based pluggable authorization (`contracts_library/authorization`), allowing DAO treasuries and `smart_wallet` contracts to participate atomically as lenders or protection providers.
  - Tooling and standards references: [`cardano-init` Quick Start](https://input-output-hk.github.io/cardano-init/user-guide/quick-start.html), [CIP-57 Plutus Blueprints](https://cips.cardano.org/cip/CIP-57), [CIP-113 Programmable Tokens](https://cips.cardano.org/cip/CIP-0113), [Cardano Programmable Token Developer Guide](https://developers.cardano.org/programmable-tokens/), and [Yaci DevKit Testing Docs](https://developers.cardano.org/docs/get-started/networks/development-networks/yaci-devkit/).
- **Cold-Start Resilience (`0`-Protector Origination):**
  - Specified in [`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md) (`F05`): unprotected (`0`-protector) fixed-term loans operate from Day 1 without requiring third-party reserve liquidity, while `1–3` protector offers layer on top of active credit demand (`F03`, `F04`, `F08`).

---

## 4. Verified Data vs. Commercial Model Assumptions

| Category | Status | Scope |
| :--- | :--- | :--- |
| **Chain TVL, stablecoin supply, 24h DEX volume, app vs. L1 fees, 30d drawdowns, protocol fee benchmarks** | **Verified Fact** | Observed directly in DeFiLlama (Dec 5, 2026) and official protocol documentation, articles, and audits listed in Section 5. |
| **V2 protocol fee (`15–30 bps`), B2B SaaS (`USD 1,500–5,000/mo`), API tiers (`USD 299–1,500/mo`), secondary routing (`5–15 bps`), `5%/15%/30%` capture scenarios** | **Design & Capacity Assumption** | Internal pricing and capacity-modeling targets in [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md) anchored to Cardano's verified `USD 54.35M` stablecoin supply—not historical revenue or financial guarantees. |

---

## 5. Complete Primary Source Bibliography

### Market Data & Ecosystem Benchmarks
| # | Source | Direct URL | Date / Snapshot |
| :- | :--- | :--- | :--- |
| 1 | **DeFiLlama — Cardano Chain Dashboard** | https://defillama.com/chain/cardano | Dec 5, 2026 |
| 2 | **Cardano Foundation — Monthly Updates** | https://cardanofoundation.org/blog/october-2026-activities | Nov 2026 |
| 3 | **Ouroboros Leios Roadmap** | https://leios.cardano-scaling.org/docs/roadmap/ | 2026 |

### Competitor & Reference Protocol Docs, Articles & Repositories
| # | Source | Direct URL | Type |
| :- | :--- | :--- | :--- |
| 4 | **Liqwid Finance — Official Site** | https://liqwid.finance/ | Protocol App |
| 5 | **Liqwid Docs — V2 Liquidations** | https://docs.liqwid.finance/docs/v2/concepts/liquidations/ | Technical Docs |
| 6 | **Liqwid Finance — Medium Publication (Batching & Architecture)** | https://medium.com/liqwid-finance | Engineering Articles |
| 7 | **FluidTokens — Cardano Lending Docs** | https://docs.fluidtokens.com/cardano/lending/ | Technical Docs |
| 8 | **FluidTokens — Cardano Loans V4 Repository** | https://github.com/FluidTokens/ft-cardano-loans-v4 | Open-Source Repo |
| 9 | **FluidTokens — Medium Publication** | https://medium.com/@fluidtokens | Protocol Articles |
| 10 | **Lenfi — V2 Launch Announcement** | https://medium.com/@lenfi/lenfi-v2-a-new-chapter-in-cardanos-defi-ecosystem-1f2cde99712a | Protocol Article |
| 11 | **Lenfi — Lending Pools & Pool Managers** | https://medium.com/@lenfi/lending-pools-unleashing-a-new-standard-with-pool-managers-950c410915f0 | Protocol Article |
| 12 | **Lenfi — Official GitBook Docs** | https://lenfi.gitbook.io/docs/ | Technical Docs |
| 13 | **Yamfore — Official App (Maintenance Mode)** | https://yamfore.com/ | Protocol App |
| 14 | **Project Catalyst F13 — Yamfore V1 Audit Proposal** | https://projectcatalyst.io/funds/13/cardano-use-cases-product/yamfore-v1-smart-contract-security-audit-i-big-blymp | Catalyst Record |
| 15 | **Cardano-Loans — Open-Source P2P Credit Reference** | https://github.com/fallen-icarus/cardano-loans | Open-Source Repo |

### Security Audits, Developer Portal & Tooling Documentation
| # | Source | Direct URL | Date / Type |
| :- | :--- | :--- | :--- |
| 16 | **Always True — GitHoney Security Audit Case Study** | https://alwaystrue.io/case-studies/githoney | May 29, 2025 |
| 17 | **Always True — Asteria Security Audit Case Study** | https://alwaystrue.io/case-studies/asteria | 2025–2026 |
| 18 | **Always True — ContractsLibrary Case Study** | https://alwaystrue.io/case-studies/contracts-library | 2026 |
| 19 | **GitHub — `input-output-hk/contracts-library` (`PRD.md` & `ARCHITECTURE.md`)** | https://github.com/input-output-hk/contracts-library/blob/main/docs/ARCHITECTURE.md | Nov–Dec 2026 |
| 20 | **`cardano-init` Documentation — Quick Start** | https://input-output-hk.github.io/cardano-init/user-guide/quick-start.html | 2026 |
| 21 | **Cardano Developer Portal — Vulnerability Reference** | https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/vulnerabilities/overview/ | July 30, 2026 |
| 22 | **Cardano Developer Portal — Yaci DevKit Local Testing** | https://developers.cardano.org/docs/get-started/networks/development-networks/yaci-devkit/ | 2026 |
| 23 | **Cardano CIP-57 & CIP-113 Specifications** | https://cips.cardano.org/cip/CIP-57 · https://cips.cardano.org/cip/CIP-0113 | Standards |

For additional technical deep dives, see [`docs/research/EXISTING_PROTOCOLS.md`](./docs/research/EXISTING_PROTOCOLS.md), [`docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md`](./docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md), and [`docs/research/SOURCES.md`](./docs/research/SOURCES.md).
