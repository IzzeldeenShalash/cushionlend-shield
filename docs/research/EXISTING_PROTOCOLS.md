# Existing Cardano DeFi Protocol Analysis (December 2026)

**Research Date:** December 6, 2026  
**Primary Data Source:** [DeFiLlama — Cardano](https://defillama.com/chain/cardano) (snapshot Dec 5, 2026)

---

## 1. Live Cardano DeFi Protocol Leaderboard [VERIFIED FACT]

| Protocol | Category | TVL (Dec 5, 2026) | 30d TVL Change | 24h Fees | 24h Revenue | Architectural Notes & Known Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Minswap** | DEX | $9.81M | -29.65% | $11,765 | $4,410 | Largest AMM; relies on off-chain batchers to resolve pool UTxO contention; shallow depth for large trades. |
| **SundaeSwap** | DEX | $6.35M | +10.34% | $1,405 | $180 | V3 improved throughput/scooper model, still relies on scooper/batcher infrastructure. |
| **Liqwid** | Lending | $4.93M | -47.98% | $20,276 | $1,579 | Top revenue generator; pooled money market exposed to utilization volatility, oracle dependency, and liquidation cascades during ADA drawdowns. |
| **Dano Finance** | DEX | $4.09M | -23.23% | $2,258 | $284 | Active DEX/yield player; still subject to fragmented chain-wide liquidity. |
| **Djed** | Dual-Token Stablecoin | $2.52M | -48.06% | $0 | $0 | Crypto-backed algorithmic/overcollateralized stablecoin; mint/burn halts when reserve ratio breaches bounds during sharp ADA drops. |
| **Surf Lending** | Lending | $2.12M | -30.10% | $0 | $0 | Pooled lending competitor; faces similar pooled liquidity/oracle challenges. |
| **FluidTokens** | Lending | $1.82M | -25.33% | $737 | $737 | Strong P2P NFT/token lending & boosted staking; custom legacy/bespoke contracts rather than open `ContractsLibrary`-composable institutional credit primitives. |
| **Indigo** | CDP | $1.72M | -48.39% | $5,936 | $5,936 | Synthetic assets (iUSD, iBTC, iETH); high revenue efficiency, but CDPs rely on stability pools & oracle feeds; suffered severe 30d TVL contraction. |
| **Strike Finance** | Derivatives (Perps) | $1.47M | +7.61% | $0 | $0 | Multi-chain perpetuals; one of the few positive 30d TVL movers, proving demand for structured risk/hedging products. |
| **Splash Protocol** | DEX | $1.20M | -39.57% | $9.60 | $0.05 | Order-book/AMM hybrid; strong engineering, low current fee capture. |
| **WingRiders** | DEX | $598K | -43.12% | $106 | $0 | Early AMM; losing share to Minswap/SundaeSwap. |
| **Clarity** | DAO Services | $219K | -40.63% | $0 | $0 | Governance tooling; limited programmable DeFi treasury streaming/escrow composability. |
| **Lenfi** | Lending | $82.7K | -36.97% | $0 | $0 | Pioneer in P2P/pooled lending; TVL has contracted dramatically since earlier cycles. |
| **Yamfore** | Lending | $32.5K | -38.35% | $0 | $0 | Indefinite-term, non-margin-call lending model; very small current TVL, validating demand for liquidation-free lending while leaving massive room for a clean, composable, Aiken + `ContractsLibrary` fixed-term stablecoin credit primitive. |
| **Orcfax** | Oracle | N/A | N/A | $0 | $0 | Cardano-native decentralized oracle network; essential infrastructure, though oracle-minimal designs remain safer in thin markets. |

---

## 2. Structural Whitespace & Unsolved Opportunities

1. **Red Ocean (Avoid Duplicating):** Basic AMM DEXs (Minswap, SundaeSwap, Dano, Splash, WingRiders, VyFinance, CSWAP, MuesliSwap, Saturn, Astarter), generic pooled lending clones, basic NFT marketplaces (JPG Store), generic staking dashboards.
2. **High-Value Whitespace:**
   - **Oracle-Minimal, Liquidation-Cascade-Free Fixed-Term Credit:** Liqwid ($4.93M) generates **$20,276/day in fees** (nearly 2x Minswap!) despite much lower TVL—proving **credit is the highest-monetizing DeFi vertical on Cardano**. Yet pooled lending lost ~48% TVL in 30 days. An eUTxO-isolated fixed-term credit protocol directly captures this demand without pooled liquidation risk.
   - **Zero-Slippage Atomic OTC / Block-Trade Intent Settlement:** Bridges Cardano's $54.35M stablecoin base and thin $2.26M daily DEX volume without AMM batchers.
   - **Composable Security & Risk-Guardrail Modules:** Reusable withdraw-zero circuit breakers and malicious-operator-safe escrow/treasury rails built directly on `ContractsLibrary`.
