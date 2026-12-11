# Business Model Evidence & Market Benchmarks

**Research Date:** December 6, 2026 (verified through December 11, 2026)  
**Primary On-Chain Analytics Source:** [DeFiLlama — Cardano Chain Dashboard](https://defillama.com/chain/cardano) (snapshot December 5, 2026)

This document strictly separates **verified empirical facts and primary documentation** from **commercial model assumptions** backing [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md).

---

## Summary

- **Verified Market Wedge:** Cardano holds **USD 54.35M** in stablecoins (65.31% USDC/USDCx)—**43.5% larger** than total chain DeFi TVL (**USD 37.86M**)—and lending generates the chain's highest daily protocol fees (**Liqwid: USD 20,276/day** vs. **Minswap: USD 11,765/day**).
- **Verified Supply-Side Gap:** Pooled lending and CDPs lost **-25% to -48%** TVL in 30 days during ADA volatility, while Yamfore (the main no-margin-call lending protocol) has transitioned into **maintenance mode**—leaving active demand for fixed-term, oracle-free credit with prefunded downside protection.
- **Verified Safety & Cold-Start Design:** Eliminating runtime admin/settings UTxOs directly addresses recurring eUTxO audit failures (`GitHoney` / `Asteria`), `ContractsLibrary` `Credential` auth enables DAO/smart-wallet participation, and `0`-protector loans (`F05`) operate from Day 1 without waiting on third-party protection reserves.
- **Fact vs. Assumption Boundary:** Market TVL, fee benchmarks, protocol statuses, and audit findings in Sections 1–3 come directly from the 13 primary sources in Section 5; the revenue tiers (`15–30 bps`, B2B SaaS, API pricing) and `5% / 15% / 30%` capture scenarios in [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md) are **capacity-model assumptions**, not historical revenue.

---

## 1. Verified Market Evidence (DeFiLlama, Dec 5, 2026)

| Metric | Verified Value | Primary Source | What It Establishes |
| :--- | :---: | :--- | :--- |
| **Cardano Stablecoins Market Cap** | **USD 54.35M** *(65.31% USDC/USDCx)* | [DeFiLlama — Cardano](https://defillama.com/chain/cardano) | Existing on-chain stablecoin capital ready for fixed-term credit deployment |
| **Total Cardano DeFi TVL** | **USD 37.86M** *(-11.71% 24h)* | [DeFiLlama — Cardano](https://defillama.com/chain/cardano) | Idle stablecoins exceed total Cardano DeFi TVL by **43.5%** |
| **24h DEX Spot Volume** | **USD 2.26M** *(Rank #50 of 170 chains)* | [DeFiLlama — Cardano](https://defillama.com/chain/cardano) | Shallow spot liquidity amplifies liquidation slippage and oracle latency risk |
| **24h Chain Fees vs. App Fees** | **USD 2,165** / **USD 30,520** | [DeFiLlama — Cardano](https://defillama.com/chain/cardano) | Cardano applications capture **14x** more fees than the L1 base layer |
| **ADA Price / Market Cap** | **USD 0.12** / **USD 4.428B** | [DeFiLlama — Cardano](https://defillama.com/chain/cardano) | High collateral volatility driving pooled TVL contraction |

---

## 2. Verified Cardano Lending & DEX Benchmarks

Credit is the highest fee-generating DeFi vertical on Cardano per [DeFiLlama (Dec 5, 2026)](https://defillama.com/chain/cardano):

| Protocol | Category | TVL | 30d TVL Change | 24h Fees | 24h Revenue | Verified Sources & Architectural Evidence |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Liqwid** | Pooled Lending | USD 4.93M | **-47.98%** | **USD 20,276** | USD 1,579 | Pooled liquidity markets using off-chain batchers, `qTokens`, Agora governance, and Pyth/Orcfax oracles; highest daily fee generator on Cardano (~1.7x Minswap on half the TVL), yet pooled TVL contracted ~48% in 30d. Sources: [DeFiLlama](https://defillama.com/chain/cardano), [liqwid.finance](https://liqwid.finance/) |
| **Minswap** | DEX (AMM) | USD 9.81M | -29.65% | USD 11,765 | USD 4,410 | Largest Cardano DEX by TVL; uses off-chain batchers to resolve pool UTxO contention. Source: [DeFiLlama](https://defillama.com/chain/cardano) |
| **Indigo** | CDP | USD 1.72M | **-48.39%** | USD 5,936 | USD 5,936 | Synthetic asset CDP relying on stability pools and oracle feeds; contracted ~48% in 30d. Source: [DeFiLlama](https://defillama.com/chain/cardano) |
| **Surf Lending** | Pooled Lending | USD 2.12M | -30.10% | USD 0 | USD 0 | Pooled lending market subject to pooled liquidity and oracle constraints. Source: [DeFiLlama](https://defillama.com/chain/cardano) |
| **FluidTokens** | P2P / Static Pools | USD 1.82M | -25.33% | USD 737 | USD 737 | P2P NFT/token lending, `PoolManager` static pools, and external liquidation bots. Sources: [DeFiLlama](https://defillama.com/chain/cardano), [docs.fluidtokens.com](https://docs.fluidtokens.com/) |
| **Lenfi** | P2P / Isolated Pools | USD 82.7K | -36.97% | USD 0 | USD 0 | Tokenized Debt Bond NFTs (V1 P2P) and isolated pool markets (V2) with UTxO fan-out/batching. Sources: [DeFiLlama](https://defillama.com/chain/cardano), [lenfi.io](https://lenfi.io/) |
| **Yamfore** | No-Margin-Call Lending | USD 32.5K | -38.35% | USD 0 | USD 0 | Indefinite-term, non-margin-call Aiken lending model; protocol has officially transitioned into **maintenance mode** (repay/reclaim only). Sources: [DeFiLlama](https://defillama.com/chain/cardano), [yamfore.com](https://yamfore.com/) |

---

## 3. Verified Technical, Audit & Design Evidence

- **Recurring eUTxO Vulnerabilities & Zero Admin Lock-In:**
  - Public Aiken audits of TxPipe's **GitHoney** ([alwaystrue.io/case-studies/githoney](https://alwaystrue.io/case-studies/githoney), May 29, 2025 — 21 findings: 3 Critical, 1 Major) and **Asteria** ([alwaystrue.io/case-studies/asteria](https://alwaystrue.io/case-studies/asteria) — 9 findings: 2 Critical) documented duplicate satisfaction (`GH-001`), dummy token acceptance (`GH-002`), initialization lock (`GH-003`), admin settings lock-in (`GH-101`), and token spoofing (`AST-001`, `AST-002`).
  - The [Cardano Developer Portal Vulnerability Reference](https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/vulnerabilities/overview/) (updated July 30, 2026) standardizes the corresponding audit classes (`double-satisfaction`, `missing-utxo-authentication`, `time-handling`, `other-token-name`, `unbounded-value`, `utxo-contention`, `missed-input`, `insufficient-staking-control`, `certificate-deregistration`).
  - Eliminating runtime dependency on mutable admin/settings UTxOs ensures institutional lenders and borrowers can always settle or exit independently.
- **Composable DAO & Smart-Wallet Integration:**
  - Inspected directly in [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library) ([`docs/PRD.md`](https://github.com/input-output-hk/contracts-library/blob/main/docs/PRD.md), [`docs/ARCHITECTURE.md`](https://github.com/input-output-hk/contracts-library/blob/main/docs/ARCHITECTURE.md)): validators avoid global transaction-shape assertions and support `Credential`-based pluggable authorization (`contracts_library/authorization`), allowing DAO treasuries and `smart_wallet` contracts to participate atomically as lenders or protection providers.
- **Cold-Start Resilience (`0`-Protector Origination):**
  - Specified in [`spec/CUSHIONLEND_SHIELD_SPEC.md`](./spec/CUSHIONLEND_SHIELD_SPEC.md) (`F05`): unprotected (`0`-protector) fixed-term loans operate from Day 1 without requiring third-party reserve liquidity, while `1–3` protector offers layer on top of active credit demand (`F03`, `F04`, `F08`).

---

## 4. Verified Data vs. Commercial Model Assumptions

| Category | Status | Scope |
| :--- | :--- | :--- |
| **Chain TVL, stablecoin supply, 24h DEX volume, app vs. L1 fees, 30d drawdowns, protocol fee benchmarks** | **Verified Fact** | Observed directly in DeFiLlama (Dec 5, 2026) and official protocol documentation/audits listed in Section 5. |
| **V2 protocol fee (`15–30 bps`), B2B SaaS (`USD 1,500–5,000/mo`), API tiers (`USD 299–1,500/mo`), secondary routing (`5–15 bps`), `5%/15%/30%` capture scenarios** | **Design & Capacity Assumption** | Internal pricing and capacity-modeling targets in [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md) anchored to Cardano's verified `USD 54.35M` stablecoin supply—not historical revenue or financial guarantees. |

---

## 5. Complete Primary Source Bibliography

| # | Source | Direct URL | Date / Snapshot |
| :- | :--- | :--- | :--- |
| 1 | **DeFiLlama — Cardano Chain Dashboard** | https://defillama.com/chain/cardano | Dec 5, 2026 |
| 2 | **Liqwid Finance — Official Site** | https://liqwid.finance/ | Verified Dec 2026 |
| 3 | **FluidTokens — Official Documentation** | https://docs.fluidtokens.com/ | Verified Dec 2026 |
| 4 | **Lenfi — Official Site** | https://lenfi.io/ | Verified Dec 2026 |
| 5 | **Yamfore — Official App (Maintenance Mode)** | https://yamfore.com/ | Verified Dec 2026 |
| 6 | **Always True — GitHoney Security Audit Case Study** | https://alwaystrue.io/case-studies/githoney | May 29, 2025 |
| 7 | **Always True — Asteria Security Audit Case Study** | https://alwaystrue.io/case-studies/asteria | 2025–2026 |
| 8 | **Always True — ContractsLibrary Case Study** | https://alwaystrue.io/case-studies/contracts-library | 2026 |
| 9 | **GitHub — `input-output-hk/contracts-library`** | https://github.com/input-output-hk/contracts-library | Nov–Dec 2026 |
| 10 | **GitHub — `input-output-hk/cardano-init`** | https://github.com/input-output-hk/cardano-init | 2026 |
| 11 | **Cardano Developer Portal — Smart Contract Vulnerability Reference** | https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/vulnerabilities/overview/ | July 30, 2026 |
| 12 | **Cardano Developer Portal — Yaci DevKit Local Testing** | https://developers.cardano.org/docs/get-started/networks/development-networks/yaci-devkit/ | 2026 |
| 13 | **Cardano Foundation — Monthly Updates** | https://cardanofoundation.org/blog/october-2026-activities | Nov 2026 |

For additional technical deep dives, see [`docs/research/EXISTING_PROTOCOLS.md`](./docs/research/EXISTING_PROTOCOLS.md), [`docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md`](./docs/research/RELEVANT_PROJECTS_DEEP_DIVE.md), and [`docs/research/SOURCES.md`](./docs/research/SOURCES.md).
