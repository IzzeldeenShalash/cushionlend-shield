# Previous Hackathons, Audited Benchmarks & Competitive Landscape

**Research Date:** December 6, 2026  

---

## 1. Related Cardano Hackathons & Programs [VERIFIED FACT]

1. **Cardano DevX Hackathon (Dec 10–14, 2026) — Inaugural DevX Edition:**
   - First online hackathon explicitly built around IOG & Always True's new late-2026 DevX stack (`cardano-init` + `ContractsLibrary`).
   - Runs alongside the **$50,000 Cardano DevX Bounty Program** (Nov 2026 – Feb 2027).
2. **Cardano Buidler Fest Buenos Aires 2026 & LATAM Builder Events:**
   - Co-organized by **TxPipe** and LATAM Cardano builders with support from IOG, Intersect, Cardano Foundation, and Midnight. Focused heavily on open-source infrastructure, Aiken, and practical developer tooling.
3. **TOKEN2049 Origins Hackathon (Sept 2026) & Cardano Hackathon Asia IBW (Dec 2025):**
   - Ecosystem hackathons emphasizing real-world utility, developer onboarding, and end-to-end prototypes rather than slide decks.
4. **Always True Audited Reference Protocols (Critical Benchmarks for What Judges Respect):**
   - **GitHoney (TxPipe):** On-chain GitHub issue bounty escrow in Aiken. Audited by Always True (May 2025). Demonstrated strong protocol-level decentralization (honest users can recover locked funds even if global settings are deleted), while revealing how easy it is to fall into `double-satisfaction` (`GH-001`), dummy-token bypass (`GH-002`), and burn-path lock-in (`GH-101`).
   - **Asteria (TxPipe):** On-chain eUTxO game/bot challenge in Aiken. Audited by Always True (9 findings, 2 critical). Demonstrated state-machine UTxO transitions and adversarial transaction testing.

---

## 2. Overused Hackathon Ideas (High-Risk / Predictable Competition)

Based on recurring patterns across Web3 and Cardano hackathons, expect 70%+ of the 50 participants to submit variations of:

| Overused Category | Why Competitors Will Build It | Why It Fails to Win This Hackathon |
| :--- | :--- | :--- |
| **Basic AMM / Token Swap** | Easy to conceptualize from Uniswap | Red ocean (10+ live Cardano DEXs); hits UTxO contention immediately; fails Innovation criterion. |
| **Gift-Card Wrapper / Simple Escrow** | `cardano-init` ships a gift-card demo out of the box | Looks like a thin reskin of the starter template; fails "only new functionality is judged". |
| **Generic Pooled Lending (Aave Clone)** | Familiar EVM DeFi pattern | Poor fit for eUTxO (global pool contention + oracle/liquidation complexity impossible to secure in 78h). |
| **AI Crypto Chatbot / Portfolio Dashboard** | Flashy UI demo | Weak on-chain substance; fails Technical Execution, Security, and `ContractsLibrary` composition. |
| **Simple Staking / Yield Farm / Launchpad** | Fast to scaffold | Speculative hype; low utility. |
| **Generic DAO Voting UI** | Straightforward CRUD + multisig | Saturated by Clarity/GovTool unless solving a concrete financial/treasury execution bottleneck. |

---

## 3. Winning Differentiation Pattern

To stand apart from the other ~49 participants, our submission must combine:
1. **Cardano-Native eUTxO Architecture** (isolated UTxOs, zero global contention, atomic multi-party settlement).
2. **Genuine `ContractsLibrary` Composition** (importing/composing predicates rather than copying a template).
3. **Audit-Grade Security Artifact** (an explicit Threat Model + failing-exploit Aiken test suite mapped to Cardano Developer Portal IDs).
4. **Malicious-Operator-Safe Exit Guarantee** (mirroring Always True's exact praise in the GitHoney audit).
5. **Working End-to-End Execution** (`just test` green on Yaci devnet + live Preview testnet transactions).
