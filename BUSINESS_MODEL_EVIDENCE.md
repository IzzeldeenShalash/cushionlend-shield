# Business Model Evidence & Market Benchmarks

**Research Date:** December 6, 2026  
**Primary On-Chain Data Source:** [DeFiLlama — Cardano Chain Dashboard](https://defillama.com/chain/cardano) (snapshot December 5, 2026)

This document separates **verified empirical market data** from **commercial model assumptions** backing [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md).

---

## 1. Verified Market Evidence (DeFiLlama, Dec 5, 2026)

| Metric | Verified Value | Primary Source | What It Establishes |
| :--- | :---: | :--- | :--- |
| **Cardano Stablecoins Market Cap** | **USD 54.35M** *(65.31% USDC/USDCx)* | [DeFiLlama Cardano](https://defillama.com/chain/cardano) | Existing on-chain stablecoin supply ready for fixed-term yield |
| **Total Cardano DeFi TVL** | **USD 37.86M** | [DeFiLlama Cardano](https://defillama.com/chain/cardano) | Idle stablecoin capital exceeds total chain TVL by **43.5%** |
| **24h DEX Spot Volume** | **USD 2.26M** *(Rank #50 of 170 chains)* | [DeFiLlama Cardano](https://defillama.com/chain/cardano) | Shallow spot liquidity amplifies liquidation slippage & oracle risk |
| **24h Chain Fees vs. App Fees** | **USD 2,165** / **USD 30,520** | [DeFiLlama Cardano](https://defillama.com/chain/cardano) | Applications capture **14x** more fees than the Cardano L1 base layer |
| **ADA Price** | **USD 0.12** | [DeFiLlama Cardano](https://defillama.com/chain/cardano) | High collateral volatility driving pooled TVL contraction |

---

## 2. Verified Cardano Lending & DEX Fee Benchmarks

Credit is the highest fee-generating DeFi vertical on Cardano per DeFiLlama (Dec 5, 2026):

| Protocol | Category | TVL | 30d TVL Change | 24h Fees | 24h Revenue | Evidence & Architectural Takeaway |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Liqwid** | Pooled Lending | USD 4.93M | **-47.98%** | **USD 20,276** | USD 1,579 | Highest daily fee generator on Cardano (~1.7x Minswap on half the TVL), but pooled exposure lost ~48% TVL in 30d |
| **Minswap** | DEX (AMM) | USD 9.81M | -29.65% | USD 11,765 | USD 4,410 | Largest DEX by TVL; requires off-chain batchers |
| **Indigo** | CDP | USD 1.72M | **-48.39%** | USD 5,936 | USD 5,936 | High revenue efficiency, but oracle/stability-pool CDP model contracted ~48% |
| **Surf Lending** | Pooled Lending | USD 2.12M | -30.10% | USD 0 | USD 0 | Pooled lending competitor experiencing similar TVL drawdown |
| **FluidTokens** | P2P / Static Pools | USD 1.82M | -25.33% | USD 737 | USD 737 | P2P NFT/token lending + `PoolManager` static pools + external liquidation bots ([GitHub](https://github.com/FluidTokens)) |
| **Lenfi** | P2P / Isolated Pools | USD 82.7K | -36.97% | USD 0 | USD 0 | Demonstrated tokenized Debt Bond NFTs (V1) and isolated pools (V2) |
| **Yamfore** | No-Margin-Call Lending | USD 32.5K | -38.35% | USD 0 | USD 0 | Validates appetite for oracle-free, non-margin-call lending; indefinite term limits lender exit predictability |

---

## 3. Evidence Behind Design & Commercial Mechanics

- **Zero Admin Lock-In & Value Safety:** Public Aiken security audits of TxPipe's **GitHoney** ([alwaystrue.io/case-studies/githoney](https://alwaystrue.io/case-studies/githoney)) and **Asteria** ([alwaystrue.io/case-studies/asteria](https://alwaystrue.io/case-studies/asteria)) documented critical/major vulnerabilities (`GH-001` duplicate satisfaction, `GH-002` dummy tokens, `GH-101` admin settings lock-in, `AST-001`/`AST-002` token spoofing). Eliminating runtime admin settings UTxOs removes institutional custody/freeze objections.
- **Cold-Start Resilience (`0`-Protector Origination):** CushionLend Shield explicitly supports `0`-protector unprotected fixed-term loans from Day 1 (`F05` in [`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md)), so borrowers and lenders can transact immediately without waiting for third-party protection liquidity; institutional/DAO desks can then layer short-duration protected offers onto existing demand.
- **Composable Ecosystem Integration:** [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library) provides `Credential`-based pluggable authorization (`contracts_library/authorization`), enabling DAO treasuries and `smart_wallet` contracts to act directly as lenders or protection underwriters in a single atomic transaction.

---

## 4. Model Assumptions vs. Verified Data

- **Verified Facts (Section 1 & 2):** All TVL, stablecoin market cap, 24h DEX volume, 30-day TVL changes, and protocol fee figures are directly observed from DeFiLlama (Dec 5, 2026) and official protocol repositories/audit reports.
- **Commercial Capacity Assumptions (in [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md)):** The V2 protocol fee range (`15–30 bps`), B2B SaaS desk pricing (`USD 1,500–5,000/month`), API subscription tiers (`USD 299–1,500/month`), secondary routing fees (`5–15 bps`), and `5% / 15% / 30%` stablecoin capture scenarios are **capacity-model assumptions** anchored to Cardano's verified `USD 54.35M` stablecoin supply—not historical revenue.

For full ecosystem and competitive research, see [`docs/research/EXISTING_PROTOCOLS.md`](./docs/research/EXISTING_PROTOCOLS.md), [`docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md`](./docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md), and [`docs/research/SOURCES.md`](./docs/research/SOURCES.md).
