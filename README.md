<div align="center">

<img src="./docs/images/logo.png" alt="CushionLend Shield logo" width="112"/>

# CushionLend Shield

### *Credit, with a cushion.*

**Non-custodial, fixed-term, eUTxO-isolated lending with independently funded default protection on Cardano.**

[![Cardano](https://img.shields.io/badge/Cardano-Preprod_%7C_Plutus_V3-9e0f2c?style=for-the-badge&labelColor=2a0710&logo=cardano&logoColor=white)](./deployments/preprod.json)
[![On-Chain](https://img.shields.io/badge/On--Chain-Aiken_v1.1.24-7c0a22?style=for-the-badge&labelColor=2a0710)](https://aiken-lang.org/)
[![Off-Chain](https://img.shields.io/badge/Off--Chain-MeshJS_%2B_TypeScript-b3123a?style=for-the-badge&labelColor=2a0710&logo=typescript&logoColor=white)](https://meshjs.dev/)
[![License](https://img.shields.io/badge/License-Apache_2.0-d13f63?style=for-the-badge&labelColor=2a0710)](./LICENSE)

[![Threat Checks](https://img.shields.io/badge/Threat_Checks-50%2F50_pass-5c0a1c?style=for-the-badge&labelColor=2a0710)](./client/public/security-manifest.json)
[![Critical on Ledger](https://img.shields.io/badge/Critical_on_Ledger-35%2F35_rejected-7c0a22?style=for-the-badge&labelColor=2a0710)](#security)
[![Preprod Attacks](https://img.shields.io/badge/Preprod_Attacks-47%2F47_refused-9e0f2c?style=for-the-badge&labelColor=2a0710)](#security)
[![Lifecycle Txs](https://img.shields.io/badge/Lifecycle_Txs-60_confirmed-b3123a?style=for-the-badge&labelColor=2a0710)](#live-on-preprod)
[![Oracles](https://img.shields.io/badge/Oracles-0-c2264d?style=for-the-badge&labelColor=2a0710)](#the-math)

[![Scripts](https://img.shields.io/badge/Scripts-16%2F16_verified-3d0613?style=for-the-badge&labelColor=2a0710)](./on-chain/validators)
[![API](https://img.shields.io/badge/API-62_operations-5c0a1c?style=for-the-badge&labelColor=2a0710)](#api-surface)
[![Local AI](https://img.shields.io/badge/Local_AI-Ollama_%7C_loopback_only-c2264d?style=for-the-badge&labelColor=2a0710&logo=ollama&logoColor=white)](#ai-layer)
[![AI Agent](https://img.shields.io/badge/AI_Agent-13_checked_actions-9e0f2c?style=for-the-badge&labelColor=2a0710)](#the-ai-agent-shield-assistant)
[![Cardano DevX](https://img.shields.io/badge/Cardano_DevX-Hackathon_2026-3d0613?style=for-the-badge&labelColor=2a0710)](https://alwaystrue.io/hackathon)

[![React](https://img.shields.io/badge/React-19-7c0a22?style=for-the-badge&labelColor=2a0710&logo=react&logoColor=white)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-9e0f2c?style=for-the-badge&labelColor=2a0710&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind](https://img.shields.io/badge/Tailwind-4-b3123a?style=for-the-badge&labelColor=2a0710&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Three.js](https://img.shields.io/badge/Three.js-3D_explorer-c2264d?style=for-the-badge&labelColor=2a0710&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Express](https://img.shields.io/badge/Express-5-5c0a1c?style=for-the-badge&labelColor=2a0710&logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-replica_set-7c0a22?style=for-the-badge&labelColor=2a0710&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Node.js](https://img.shields.io/badge/Node.js-22-9e0f2c?style=for-the-badge&labelColor=2a0710&logo=nodedotjs&logoColor=white)](https://nodejs.org/)

[![Yaci DevKit](https://img.shields.io/badge/Yaci_DevKit-devnet-3d0613?style=for-the-badge&labelColor=2a0710)](https://devkit.yaci.xyz/)
[![Playwright](https://img.shields.io/badge/Playwright-5_browsers-b3123a?style=for-the-badge&labelColor=2a0710&logo=playwright&logoColor=white)](#testing)
[![Biome](https://img.shields.io/badge/Biome-lint_%2B_format-c2264d?style=for-the-badge&labelColor=2a0710&logo=biome&logoColor=white)](https://biomejs.dev/)
[![PWA](https://img.shields.io/badge/PWA-installable-d13f63?style=for-the-badge&labelColor=2a0710&logo=pwa&logoColor=white)](#product-tour)
[![Standards](https://img.shields.io/badge/Standards-CIP--30_%7C_CIP--57_%7C_CIP--113-5c0a1c?style=for-the-badge&labelColor=2a0710)](#architecture)

[![Features](https://img.shields.io/badge/Features-46_new-9e0f2c?style=for-the-badge&labelColor=2a0710)](./FEATURES.md)
[![Languages](https://img.shields.io/badge/Languages-20_%2B_on--device-7c0a22?style=for-the-badge&labelColor=2a0710)](#languages)
[![Right to left](https://img.shields.io/badge/RTL-Arabic_%7C_Persian_%7C_Hebrew_%7C_Urdu-b3123a?style=for-the-badge&labelColor=2a0710)](#languages)
[![Browser tests](https://img.shields.io/badge/Browser_tests-255_pass-c2264d?style=for-the-badge&labelColor=2a0710&logo=playwright&logoColor=white)](#testing)
[![Unit tests](https://img.shields.io/badge/Unit_tests-558_pass-5c0a1c?style=for-the-badge&labelColor=2a0710)](#testing)
[![Demo](https://img.shields.io/badge/Demo-guided_tour-d13f63?style=for-the-badge&labelColor=2a0710)](#features)

[![CI](https://img.shields.io/github/actions/workflow/status/IzzeldeenShalash/cushionlend-shield/ci.yml?branch=main&style=for-the-badge&label=CI&labelColor=2a0710&logo=githubactions&logoColor=white)](https://github.com/IzzeldeenShalash/cushionlend-shield/actions/workflows/ci.yml)
[![Last commit](https://img.shields.io/github/last-commit/IzzeldeenShalash/cushionlend-shield?style=for-the-badge&labelColor=2a0710&color=9e0f2c&label=Last_commit)](https://github.com/IzzeldeenShalash/cushionlend-shield/commits/main)
[![Code size](https://img.shields.io/github/languages/code-size/IzzeldeenShalash/cushionlend-shield?style=for-the-badge&labelColor=2a0710&color=7c0a22&label=Code_size)](https://github.com/IzzeldeenShalash/cushionlend-shield)
[![Top language](https://img.shields.io/github/languages/top/IzzeldeenShalash/cushionlend-shield?style=for-the-badge&labelColor=2a0710&color=b3123a)](https://github.com/IzzeldeenShalash/cushionlend-shield)

*Built by **Team SOLUS** for the **Cardano DevX Hackathon ("Build DeFi on Cardano")**, on [`cardano-init`](https://github.com/input-output-hk/cardano-init) and [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library).*

[TL;DR](#tldr) · [Overview](#overview) · [How it works](#how-it-works) · [The math](#the-math) · [Product tour](#product-tour) · [Features](#features) · [AI layer](#ai-layer) · [Architecture](#architecture) · [Network](#network-topology) · [Security](#security) · [Testing](#testing) · [Business](#business-model) · [Team](#team-solus) · [Developer guide](#developer-guide)

</div>

<br/>

<img src="./docs/images/banner.png" alt="CushionLend Shield: protected fixed-term lending on Cardano" width="100%"/>

<div align="center">

### 🎬 Watch the launch film (1:35)

<a href="./docs/film/CushionLend-Shield-Launch-Film.mp4"><img src="./docs/film/poster.jpg" alt="Play the CushionLend Shield launch film" width="80%"/></a>

*The problem with pooled lending, how a protected loan forms, what happens at default, and the proof on Cardano Preprod. [Play or download the MP4](./docs/film/CushionLend-Shield-Launch-Film.mp4).*

</div>

<a id="tldr"></a>
## 30-second TL;DR

| Question | Answer |
| :--- | :--- |
| **What is it?** | A lending protocol where every loan is its own UTxO, with a fixed term, ADA collateral and up to three independent protectors whose reserves are locked before the loan starts. |
| **Who is it for?** | Borrowers who want liquidity without selling ADA, lenders and treasuries who want fixed yield with a known worst case, and protectors who want to underwrite a specific loan for a premium. |
| **What is different?** | No pools, no price oracles, no batchers, no liquidation bots and no admin keys in settlement. Time is the only trigger, enforced to the slot. |
| **What happens at default?** | At maturity the lender claims the collateral **plus** the protectors' reserves in one transaction. In the worked example that turns a USD 700 recovery into USD 950. |
| **How is it proven?** | 50 of 50 threat checks pass, balanced malicious transactions were refused by the real Preprod ledger, and 60 lifecycle transactions are confirmed on chain. |
| **Where does AI fit?** | A local model explains transactions and answers questions in plain words, and an in-app agent opens screens, ranks offers, filters your loans and drafts offers for review. It never signs, never invents numbers, and falls back to rules when its output fails a check. |
| **How does it make money?** | The core contracts stay free and token-free. Revenue comes from an opt-in V2 fee fixed in each loan (15 to 30 bps), a Treasury Desk for DAOs, a protection pricing API and secondary routing: about USD 280K to 380K a year in the base case. See [Business model](#business-model). |
| **Where can I see it?** | The app is live at [cushionlend.pages.dev](https://cushionlend.pages.dev): add `?demo=1` for a two-minute tour with no wallet. The pitch deck is here as an animated [PowerPoint](docs/pitch/CushionLend-Shield-Pitch.pptx) and a [PDF](docs/pitch/CushionLend-Shield-Pitch.pdf), and the [launch film](docs/film/CushionLend-Shield-Launch-Film.mp4) runs 1:35. |

<br/>

<img src="./docs/images/at-a-glance.png" alt="Threat checks passed, critical checks rejected by the real ledger, malicious transactions refused on Preprod, confirmed lifecycle transactions, and no oracles, pools, batchers or admin UTxOs" width="100%"/>

---

<a id="overview"></a>
## Overview

| The problem | The protocol | Why it earns |
| :--- | :--- | :--- |
| **USD 54.35M** of Cardano stablecoins sits idle, more than the **USD 37.86M** in all Cardano DeFi TVL, while pooled lenders lost **25% to 48%** of TVL in 30 days to bad-debt socialization, oracle lag and batcher contention. | Every loan is its own **isolated, authenticated eUTxO**. Borrower, lender and **0 to 3 independent protectors** settle atomically in one transaction. Protectors lock a reserve upfront for a fixed premium. No pools, no price oracles, no batchers, and an independent CLI exit. | **The Shield Multiplier.** Protection unlocks sidelined stablecoin liquidity, and each loan has **four monetizable events**: origination, protection matching, atomic refinance and position sales. B2B Treasury Desk SaaS and telemetry APIs sit on top. |

> **Scope.** Protection is a capped contractual default payout locked on chain at origination. This release runs on the **Cardano Preprod testnet**; its assets have no value, and mainnet follows an independent third-party audit.

### Three roles, one transaction

| Role | Supplies | Receives | Risk |
| :--- | :--- | :--- | :--- |
| **Borrower** | ADA collateral `C0` and the upfront premium `Q` | Principal `P0` at once, with **no price-triggered liquidation** during the term | Loses the remaining collateral if unpaid at maturity `T` |
| **Lender** | Fixed-term principal `P0` | `P0 + I0` if repaid, or the collateral **plus the protection reserves** at default | Borrower default, ADA price, contract risk |
| **Protector (1 to 3)** | A bounded reserve `R0[i]` | A fixed premium `Q[i]`, paid at origination | Loses the remaining reserve `R[i]` on default |

<img src="./docs/images/features.png" alt="Lend and protect, Transaction X-Ray, Risk Lab, Security Inspector" width="100%"/>

### Why it matters

DeFi lending on Cardano asks people to trust a pool, an oracle, a batcher or an admin key. CushionLend Shield removes each one, then adds what pooled lending cannot offer: **insurance-like protection that is funded before the loan starts**.

| For | The problem today | What changes with Shield |
| :--- | :--- | :--- |
| **Borrowers** | A price wick triggers liquidation; the collateral is sold at the worst moment | **No mid-term liquidation.** The terms are fixed at origination, and the only deadline is maturity |
| **Lenders** | Bad debt in a pool is shared by everyone; recovery depends on liquidation bots | **Recovery is prefunded and isolated.** At default the collateral and the protectors' reserves go straight to you, on chain, with no auction |
| **Protectors** | No way to underwrite one specific loan and earn for it | **A new yield source.** Pick a loan, lock a bounded reserve and earn a premium paid upfront at origination |
| **DAOs and treasuries** | Idle stablecoins; no fixed-income product with a known worst case | **Fixed-term credit with a known worst case**, and a Treasury Desk with Risk Lab and X-Ray |
| **Everyone who signs** | Wallets show hex and hashes; people sign what they cannot read | **The X-Ray explains the exact bytes in plain words before you sign**, and says "do not sign" when they do not match |

<img src="./docs/images/biz-winners.png" alt="Who wins: borrowers face no liquidation during the term, lenders recover 950 instead of 700, protectors earn a 6% premium upfront, DAOs get a fixed 5% yield" width="100%"/>

**What makes it stand out**

- **Every loan is its own UTxO.** One loan's failure cannot touch another's funds, and loans never queue behind each other.
- **Three parties, one atomic transaction.** Either principal, collateral, every reserve and every premium all move, or nothing does.
- **No oracle anywhere in settlement.** Time is the only trigger, enforced by validity windows checked to the slot.
- **Tested against the real ledger.** Balanced malicious transactions were sent to Preprod, and every one was refused by the validators.
- **It still works if we disappear.** Repay and claim from the command line with only a wallet: no server, database or website needed.

### Use cases

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Segoe UI, sans-serif', 'primaryColor': '#fff5f8', 'primaryBorderColor': '#9e0f2c', 'primaryTextColor': '#2a0710', 'secondaryColor': '#fdf1f4', 'tertiaryColor': '#fbf3f5', 'lineColor': '#9e0f2c', 'edgeLabelBackground': '#ffffff', 'actorBkg': '#fff5f8', 'actorBorder': '#9e0f2c', 'actorTextColor': '#2a0710', 'signalColor': '#5c0a1c', 'signalTextColor': '#2a0710', 'noteBkgColor': '#fdf1f4', 'noteBorderColor': '#d9708d', 'noteTextColor': '#2a0710', 'labelBoxBkgColor': '#fff5f8', 'labelBoxBorderColor': '#9e0f2c', 'activationBkgColor': '#f6d3dd', 'activationBorderColor': '#9e0f2c', 'stateBkg': '#fff5f8', 'stateBorder': '#9e0f2c', 'transitionColor': '#9e0f2c'}}}%%
flowchart LR
    B([Borrower]):::actor
    L([Lender]):::actor
    P([Protector]):::actor
    D([DAO treasury]):::actor
    B --> U1["Borrow stablecoins<br/>without selling ADA"]:::uc
    B --> U2["Repay early or in parts"]:::uc
    B --> U3["Roll the loan over<br/>in one transaction"]:::uc
    L --> U4["Earn fixed interest<br/>with a funded cushion"]:::uc
    L --> U5["Sell the position<br/>before maturity"]:::uc
    L --> U6["Claim collateral and<br/>reserves at default"]:::uc
    P --> U7["Underwrite one loan<br/>for a premium"]:::uc
    P --> U8["Sell the protection<br/>position"]:::uc
    D --> U9["Deploy idle stablecoins<br/>into fixed-term credit"]:::uc
    D --> U10["Model shocks in the<br/>Risk Lab first"]:::uc
    classDef actor fill:#9e0f2c,stroke:#9e0f2c,color:#ffffff
    classDef uc fill:#fff5f8,stroke:#9e0f2c,color:#2a0710
```

| Scenario | How it plays out |
| :--- | :--- |
| **Liquidity without selling** | An ADA holder needs 1,000 stablecoins for three months but expects ADA to rise. They lock 10,000 ADA, pay a 15 premium, and keep their upside. A price wick during the term changes nothing. |
| **Cautious stablecoin yield** | A treasury lends 1,000 at 5% for the term. Two protectors put 250 behind the loan, so even if ADA falls to USD 0.07 and the borrower defaults, the treasury recovers 950 of the 1,050 it is owed instead of 700. |
| **Underwriting as a business** | A protector with a view on default rates prices premiums above their break-even probability (premium divided by reserve), spreads reserves over many short loans, and sells positions when they want out. |
| **Rolling credit** | A borrower near maturity refinances into a new offer in one atomic transaction: the old loan is closed and the new one opened, with no gap and no bridge loan. |

---

<a id="how-it-works"></a>
## How it works

### Value flow at origination

A protected loan activates only if principal, collateral, every reserve and every premium settle in the **same transaction**. If any party is missing, nothing moves.

<img src="./docs/images/diagram-value-flow.png" alt="Value flow of an origination: lender, borrower and two protectors into one atomic transaction and out to the borrower, protectors and the agreement vault" width="100%"/>

### Agreement lifecycle

Each state lives in one authenticated UTxO, so no loan can touch another's funds. The time rules are strict: repayment and refinance must end **before** maturity `T`; a default claim must start **at or after** `T`.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Segoe UI, sans-serif', 'primaryColor': '#fff5f8', 'primaryBorderColor': '#9e0f2c', 'primaryTextColor': '#2a0710', 'secondaryColor': '#fdf1f4', 'tertiaryColor': '#fbf3f5', 'lineColor': '#9e0f2c', 'edgeLabelBackground': '#ffffff', 'actorBkg': '#fff5f8', 'actorBorder': '#9e0f2c', 'actorTextColor': '#2a0710', 'signalColor': '#5c0a1c', 'signalTextColor': '#2a0710', 'noteBkgColor': '#fdf1f4', 'noteBorderColor': '#d9708d', 'noteTextColor': '#2a0710', 'labelBoxBkgColor': '#fff5f8', 'labelBoxBorderColor': '#9e0f2c', 'activationBkgColor': '#f6d3dd', 'activationBorderColor': '#9e0f2c', 'stateBkg': '#fff5f8', 'stateBorder': '#9e0f2c', 'transitionColor': '#9e0f2c'}}}%%
stateDiagram-v2
    direction LR
    [*] --> Offered: lender posts offer
    Offered --> Offered: protectors commit reserves
    Offered --> Cancelled: owner cancels
    Offered --> Active: borrower accepts (atomic)
    Active --> Active: partial repayment (D' = D - x)
    Active --> Active: position sale (three-party consent)
    Active --> Refinanced: atomic refinance (before T)
    Refinanced --> Active
    Active --> Repaid: full repayment (before T)
    Active --> Claimed: lender claim (at or after T)
    Repaid --> [*]
    Claimed --> [*]
    Cancelled --> [*]
```

### A borrower's journey

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Segoe UI, sans-serif', 'primaryColor': '#fff5f8', 'primaryBorderColor': '#9e0f2c', 'primaryTextColor': '#2a0710', 'secondaryColor': '#fdf1f4', 'tertiaryColor': '#fbf3f5', 'lineColor': '#9e0f2c', 'edgeLabelBackground': '#ffffff', 'actorBkg': '#fff5f8', 'actorBorder': '#9e0f2c', 'actorTextColor': '#2a0710', 'signalColor': '#5c0a1c', 'signalTextColor': '#2a0710', 'noteBkgColor': '#fdf1f4', 'noteBorderColor': '#d9708d', 'noteTextColor': '#2a0710', 'labelBoxBkgColor': '#fff5f8', 'labelBoxBorderColor': '#9e0f2c', 'activationBkgColor': '#f6d3dd', 'activationBorderColor': '#9e0f2c', 'stateBkg': '#fff5f8', 'stateBorder': '#9e0f2c', 'transitionColor': '#9e0f2c'}}}%%
flowchart TD
    S([Connect a CIP-30 wallet on Preprod]) --> F[Browse lending offers<br/>and their protection]
    F --> R[Model the loan in the Risk Lab:<br/>ADA shocks, break-even default]
    R --> A[Choose an offer and its protectors]
    A --> X{X-Ray: do the exact bytes<br/>match what you asked for?}
    X -- no --> C[Cancel and rebuild.<br/>Nothing was signed]
    C --> A
    X -- yes --> SG[Sign in the wallet]
    SG --> ON[Loan active: principal received,<br/>collateral and reserves locked]
    ON --> Q{Before maturity}
    Q -- pay part --> PR[Partial repayment:<br/>collateral released pro rata]
    PR --> Q
    Q -- roll over --> RF[Atomic refinance into a new offer]
    RF --> ON
    Q -- pay all --> RP([Repaid: collateral returned,<br/>protectors released])
    Q -- no payment by T --> DF([Lender claims collateral<br/>plus reserves at maturity])
    classDef default fill:#fff5f8,stroke:#9e0f2c,color:#2a0710
```

<a id="the-math"></a>
### The math

Every amount is an integer in the asset's base units, and the validators and the app share one implementation of these formulas (`packages/shared/src/math`), checked against the Aiken code by a parity test.

**Debt and origination.** The borrower owes principal plus fixed interest. Each protector $i$ locks a reserve and is paid its premium upfront:

```math
D_0 = P_0 + I_0, \qquad Q = \sum_{i=1}^{k} Q_i, \qquad k \in \{0, 1, 2, 3\}
```

**Partial repayment.** After paying $x$ with $0 < x < D$, collateral and reserves shrink in proportion to the remaining debt. Collateral rounds **up** and reserves round **down**, so no sequence of small payments can extract value:

```math
D' = D - x, \qquad C' = \left\lceil \frac{C_0 \, D'}{D_0} \right\rceil, \qquad R'_i = \left\lfloor \frac{R_{0,i} \, D'}{D_0} \right\rfloor
```

**Recovery at default.** With collateral $C$ (in ADA) worth $p$ per ADA at maturity, the lender's recovery with and without protection is:

```math
\text{Recovery}_{\text{Shield}} = C\,p + \sum_{i=1}^{k} R_i \qquad\text{vs.}\qquad \text{Recovery}_{\text{unprotected}} = C\,p
```

In the worked example $C = 10{,}000$ ADA, $p = 0.07$ and $\sum R_i = 250$: the lender recovers $950$ of $D_0 = 1{,}050$ instead of $700$, so the reserves cover $250 / 350 \approx 71\%$ of the shortfall.

**Protector break-even.** A protector who earns $Q_i$ and risks $R_i$ against a default probability $\pi$ has expected profit $Q_i - \pi R_i$, so the premium is fair when:

```math
\pi^{*} = \frac{Q_i}{R_i} \qquad\text{(Protector A: } 9 / 150 = 6\%\text{, Protector B: } 6 / 100 = 6\%\text{)}
```

**Learned anomaly score.** The isolation forest scores a transaction $x$ by its mean path length $E[h(x)]$ over 100 trees, normalised by the average path length $c(n)$ of a random tree on $n = 256$ samples ($H$ is the harmonic number). Scores near 1 are unusual:

```math
s(x, n) = 2^{-\frac{E[h(x)]}{c(n)}}, \qquad c(n) = 2\,H(n-1) - \frac{2(n-1)}{n}, \qquad H(m) \approx \ln m + 0.5772
```

**Docs retrieval (BM25).** A passage $d$ is ranked for a question $q$ with $k_1 = 1.2$ and $b = 0.75$, where $|d|$ is the passage length and $\overline{|d|}$ the average:

```math
\text{score}(d, q) = \sum_{t \in q} \ln\!\left(1 + \frac{N - n_t + 0.5}{n_t + 0.5}\right) \cdot \frac{f_{t,d}\,(k_1 + 1)}{f_{t,d} + k_1\left(1 - b + b\,\frac{|d|}{\overline{|d|}}\right)}
```

### Core on-chain guarantees

- **Atomic multi-party activation.** `P0`, `C0`, `R0[1..3]` and `Q[1..3]` settle together; a loan with zero protectors is also supported.
- **Anti-rounding partial repayment.** For a payment `x` with `0 < x < D`, the remaining state is recomputed from the original terms: `D' = D - x`, `C' = ceil(C0 * D' / D0)`, `R'[i] = floor(R0[i] * D' / D0)`. Rounding cannot be extracted, and `C' > 0` and `sum(R') <= D'` always hold.
- **Composable by design.** No global transaction-shape assertions (no fixed input or output counts, no exact signatory lists). Owners are authorized through the `contracts-library` `is_authorized` predicate, so an actor can be a key, a multisig, a DAO or a smart wallet.
- **Independent exit.** Active agreements stay repayable and claimable through the documented CLI and a wallet, even if the server, the database and the website are gone ([direct exit](docs/operations/direct-exit.md)).

### Worked example

Debt `D0 = 1,050` (principal 1,000 plus 50 interest) against **10,000 ADA**. Two protectors lock **150 + 100 = 250** for premiums of **9 + 6 = 15** (1.5% of principal).

<img src="./docs/images/chart-recovery.png" alt="Lender recovery versus ADA price, with and without protection reserves" width="100%"/>

<img src="./docs/images/money-flow.png" alt="Sankey diagram of the money in a protected loan from origination to a default claim" width="100%"/>

<img src="./docs/images/pie-recovery.png" alt="Composition of the lender's recovery at default: collateral and the two protectors' reserves" width="100%"/>

- **Repaid before `T`:** the lender gets 1,050, the borrower takes back 10,000 ADA, and the protectors take back 250 and keep their 15.
- **Default at `T`:** the lender claims **10,000 ADA + 250** on chain. At USD 0.07 per ADA that is **USD 950** instead of USD 700, so **71% of the shortfall is covered**. Above about USD 0.105 the collateral alone exceeds the debt; this trade-off and strategic default are modeled in the **Risk Lab**.

<details>
<summary><strong>How CushionLend Shield compares</strong></summary>

| Capability | Liqwid | FluidTokens | Lenfi | Yamfore | **CushionLend Shield** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Isolated per-loan eUTxO (no pooled bad debt) | No (pooled) | Partial | V1 P2P, V2 pools | Yes | **Yes** |
| No price oracle in core settlement | No | Partial | No | Yes | **Yes** |
| No off-chain batchers or liquidation bots | No | No | No | Yes | **Yes** |
| Fixed-term deterministic maturity | No | Yes | Yes | No (open-ended) | **Yes** |
| Prefunded per-loan third-party protection | No | No | No | No | **Yes (1 to 3 providers)** |
| Partial repay, atomic refinance and position market | Partial | Refinance | Debt NFTs | No | **Yes, unified** |
| Built on `cardano-init` and `contracts-library` | No | No | No | No | **Yes** |

</details>

---

<a id="product-tour"></a>
## Product tour

The screens below use the browser suite's recorded test data, so the figures are illustrative. The same pages run against Preprod when the API points at it.

<table>
<tr><td width="50%" valign="top"><img src="./docs/images/screens/home.png" alt="Dashboard"/><br/><b>Dashboard</b><br/><sub>Portfolio value, lending, borrowing, protection and earnings at a glance.</sub></td><td width="50%" valign="top"><img src="./docs/images/screens/market.png" alt="Marketplace"/><br/><b>Marketplace</b><br/><sub>Open lending offers with their protection, term, rate and collateral.</sub></td></tr>
<tr><td width="50%" valign="top"><img src="./docs/images/screens/borrow.png" alt="Borrow"/><br/><b>Borrow</b><br/><sub>Pick an offer and its protectors; the exact terms are shown before you sign.</sub></td><td width="50%" valign="top"><img src="./docs/images/screens/lend.png" alt="Lend"/><br/><b>Lend</b><br/><sub>Post an offer, then watch it fill and mature.</sub></td></tr>
<tr><td width="50%" valign="top"><img src="./docs/images/screens/xray.png" alt="Transaction X-Ray"/><br/><b>Transaction X-Ray</b><br/><sub>Decodes the exact bytes you are about to sign, with a rule-based Risk Score.</sub></td><td width="50%" valign="top"><img src="./docs/images/screens/xray-checks.png" alt="X-Ray checks"/><br/><b>X-Ray checks</b><br/><sub>Transaction details, rule-based anomaly signals and the learned anomaly check, side by side.</sub></td></tr>
<tr><td width="50%" valign="top"><img src="./docs/images/screens/risk-lab.png" alt="Risk Lab"/><br/><b>Risk Lab</b><br/><sub>Stress your positions against ADA price shocks and default rates.</sub></td><td width="50%" valign="top"><img src="./docs/images/screens/security.png" alt="Security Inspector"/><br/><b>Security Inspector</b><br/><sub>All 50 threat checks with the layers that prove each one.</sub></td></tr>
<tr><td width="50%" valign="top"><img src="./docs/images/screens/assistant.png" alt="Shield Assistant"/><br/><b>Shield Assistant</b><br/><sub>Plain-language questions become filters over live data; you sign every transaction.</sub></td><td width="50%" valign="top"><img src="./docs/images/screens/credit.png" alt="Credit Passport"/><br/><b>Credit Passport</b><br/><sub>An on-chain repayment record per key, in plain words.</sub></td></tr>
<tr><td width="50%" valign="top"><img src="./docs/images/screens/portfolio.png" alt="Portfolio"/><br/><b>Portfolio</b><br/><sub>Every position you hold, as lender, borrower or protector.</sub></td><td width="50%" valign="top"><img src="./docs/images/screens/explorer.png" alt="3D Explorer"/><br/><b>3D Explorer</b><br/><sub>Your positions by role as an interactive 3D scene.</sub></td></tr>
<tr><td width="50%" valign="top"><img src="./docs/images/screens/contracts.png" alt="Smart Contracts"/><br/><b>Smart Contracts</b><br/><sub>Every deployed Preprod script with its type, verification status and version.</sub></td><td width="50%" valign="top"><img src="./docs/images/screens/visualizer.png" alt="Loan visualizer"/><br/><b>Loan visualizer</b><br/><sub>One agreement in 3D: every party, asset and flow from verified chain state.</sub></td></tr>
</table>

<p align="center"><img src="./docs/images/screens/mobile-home.png" alt="Dashboard on a phone" width="30%"/>&nbsp;&nbsp;<img src="./docs/images/screens/mobile-borrow.png" alt="Borrowing on a phone" width="30%"/><br/><sub>Installable PWA: the same app on a phone.</sub></p>

---

<a id="features"></a>
## Features

On top of the core protocol, the app has **45 features** for borrowers, lenders and protectors, and its interface comes in **20 languages**. [FEATURES.md](./FEATURES.md) explains each one: what it is, how it works, why it matters and where to try it. Every feature has unit tests and desktop and mobile browser tests, works on Preprod with test assets, and none of them changes the on-chain validators.

<img src="./docs/images/chart-features.png" alt="The 45 features by area" width="100%"/>

The images below are from the demo account (made-up data on Preprod; open the app with `?demo=1` and press **Tour**).

<table>
<tr><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/share-passport.png" alt="Shareable credit passport"/></a><br/><b>Shareable credit passport</b><br/><sub>A repayment record as an image card, a link, a QR code and an embeddable badge.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/rate-curve.png" alt="Rate curve"/></a><br/><b>Rate curve</b><br/><sub>Every open offer by term and price, with the best rate per term range.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/protection-basket.png" alt="Protection basket"/></a><br/><b>Protection basket</b><br/><sub>Spread a reserve across several loans in one plan.</sub></td></tr>
<tr><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/explain-loan.png" alt="Explain my loan"/></a><br/><b>Explain my loan</b><br/><sub>The agreement in plain words: what is owed, by when, and the options.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/repayment-plan.png" alt="Repayment planner"/></a><br/><b>Repayment planner</b><br/><sub>Plan partial repayments up to maturity, with exact totals.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/timeline.png" alt="Agreement timeline"/></a><br/><b>Agreement timeline</b><br/><sub>Every step of a loan from the chain, with a printable receipt.</sub></td></tr>
<tr><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/request-board.png" alt="Loan request board"/></a><br/><b>Loan request board</b><br/><sub>Borrowers post signed requests; lenders answer with a private offer.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/offer-ladder.png" alt="Offer ladder"/></a><br/><b>Offer ladder</b><br/><sub>Split capital into offers of different terms in one plan.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/exposure.png" alt="Protector exposure"/></a><br/><b>Protector exposure</b><br/><sub>What a protector could lose, by borrower and by maturity.</sub></td></tr>
<tr><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/monthly-flows.png" alt="Income by month"/></a><br/><b>Income by month</b><br/><sub>Interest, premiums and principal flows month by month.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/treasury-desk.png" alt="Treasury Desk report"/></a><br/><b>Treasury Desk report</b><br/><sub>A printable report with a stress test, and CSV for accounting.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/reserves.png" alt="Proof of reserves"/></a><br/><b>Proof of reserves</b><br/><sub>Every output the scripts hold, public and read from the chain.</sub></td></tr>
<tr><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/leaderboard.png" alt="Public leaderboard"/></a><br/><b>Public leaderboard</b><br/><sub>Opt-in, wallet-signed rankings of borrowers and protectors.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/command-palette.png" alt="Command palette"/></a><br/><b>Command palette</b><br/><sub>Ctrl+K to jump to any screen, agreement or action.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/demo-tour.png" alt="Guided demo tour"/></a><br/><b>Guided demo tour</b><br/><sub>Two minutes through the product on a made-up account.</sub></td></tr>
<tr><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/business-simulator.png" alt="Revenue simulator"/></a><br/><b>Revenue simulator</b><br/><sub>The fee model at any volume, stream by stream.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/status.png" alt="Service status"/></a><br/><b>Service status</b><br/><sub>API, chain index, network and scripts, checked live.</sub></td><td width="33%" valign="top"><a href="./FEATURES.md"><img src="./docs/images/features/tx-checker.png" alt="Transaction checker"/></a><br/><b>Transaction checker</b><br/><sub>Paste any transaction and see whether it is a valid protocol step.</sub></td></tr>
</table>

<p align="center"><b><a href="./FEATURES.md">All 45 features, explained →</a></b></p>

<a id="languages"></a>
### Languages

<table>
<tr><td width="50%" valign="top"><img src="./docs/images/pie-languages.png" alt="The app in 20 languages"/></td><td width="50%" valign="top"><img src="./docs/images/features/languages.png" alt="The portfolio in Arabic, right to left"/><br/><sub>The portfolio in Arabic. The layout mirrors right to left, and amounts, tickers and addresses keep their exact form.</sub></td></tr>
</table>

Pick a language in the header. English and 19 curated translations ship with the app (Arabic, Chinese, French, German, Hebrew, Hindi, Indonesian, Italian, Japanese, Korean, Persian, Portuguese, Russian, Spanish, Swahili, Thai, Turkish, Urdu and Vietnamese). For any other language, the browser's built-in translator translates the interface on the device, and the app labels it machine-translated. The choice is kept between visits.

---

<a id="ai-layer"></a>
## AI layer

A local model (Ollama on loopback, pinned by digest) helps people **read** what the protocol does. It never decides, signs, gives advice or produces a number. Every figure comes from code, every answer passes the same guards, and a labelled rule-based answer is always there when the model is off, slow or wrong.

| Feature | Where | What the model does | What code guarantees |
| :--- | :--- | :--- | :--- |
| **Plain summary before signing** | Transaction review | Optionally rewords a summary the app wrote from the exact unsigned body | The summary's facts are computed from the decoded body; if they do not match the transaction, the app says not to sign |
| **Plain-language queries** | Shield Assistant | Turns "which of my loans mature this week?" into a filter | Subjects, fields and values come from a fixed list; every number is one you typed; the browser runs the filter on the app's read API |
| **Answers from the docs** | Shield Assistant | Answers from the best-ranked documentation passages | Each answer links the sections it came from, on the Docs page |
| **Credit-history summary** | Credit passport | Rewords a summary of an address's record | Counts and amounts are computed; invented numbers are rejected |
| **Pricing hints** | Lend and protect | None: pure analytics | Quartiles of recent premiums and interest rates from the index |
| **Learned anomaly score** | Transaction X-Ray page | None: an isolation forest trained on indexed transactions | A score and the features behind it, shown beside the rule-based Risk Score, which stays the primary explanation |

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Segoe UI, sans-serif', 'primaryColor': '#fff5f8', 'primaryBorderColor': '#9e0f2c', 'primaryTextColor': '#2a0710', 'secondaryColor': '#fdf1f4', 'tertiaryColor': '#fbf3f5', 'lineColor': '#9e0f2c', 'edgeLabelBackground': '#ffffff', 'actorBkg': '#fff5f8', 'actorBorder': '#9e0f2c', 'actorTextColor': '#2a0710', 'signalColor': '#5c0a1c', 'signalTextColor': '#2a0710', 'noteBkgColor': '#fdf1f4', 'noteBorderColor': '#d9708d', 'noteTextColor': '#2a0710', 'labelBoxBkgColor': '#fff5f8', 'labelBoxBorderColor': '#9e0f2c', 'activationBkgColor': '#f6d3dd', 'activationBorderColor': '#9e0f2c', 'stateBkg': '#fff5f8', 'stateBorder': '#9e0f2c', 'transitionColor': '#9e0f2c'}}}%%
flowchart LR
    U([User question or<br/>unsigned transaction]) --> C["Code computes the facts<br/>(decoder, index, math)"]
    C --> R{"Refuse first:<br/>secrets, advice, actions,<br/>prompt injection"}
    R -- refused --> F
    R -- allowed --> M["Local model<br/>(loopback, pinned digest)"]
    M --> G{"Guards: every number<br/>matches a fact; no links,<br/>addresses or advice"}
    G -- passes --> A(["Model wording,<br/>labelled"])
    G -- "fails, slow or off" --> F(["Rule-based answer,<br/>labelled, with the reason"])
    classDef default fill:#fff5f8,stroke:#9e0f2c,color:#2a0710
```

### The AI agent: Shield Assistant

The Shield Assistant lives on every screen as a small draggable companion. You talk to it in plain words, and it does more than answer: it **acts inside the app**, as a list of tasks you can watch, with every step and its status shown in order. What it can never do is touch your funds.

<img src="./docs/images/diagram-agent.png" alt="How the Shield Assistant turns a request into checked actions: read actions run at once, change actions wait for your Allow, and only your wallet signs" width="100%"/>

**How a request becomes an action.** The local model proposes actions from a closed list of 13. The server then checks each one: the type and target must be on the list, a colour or search text must appear in your words, and every number must be one you typed. Fixed patterns read the same words, and where they disagree with the model (the ranking rule, a filter, a money move) the words win. The browser checks the action again before it runs it. If the model is off, slow or wrong, the same patterns answer on their own, labelled as rules.

| Action | You might say | What happens | Waits for your Allow |
| :--- | :--- | :--- | :---: |
| `navigate` | "open the Risk Lab" | Opens that screen | No |
| `search` | "find transaction 3fa5..." | Searches the explorer for exactly what you wrote | No |
| `rank` | "cheapest offers for 500 tUSDM" | Sorts the live offers by one stated rule with exact integer maths | No |
| `query` | "my loans that mature this week" | A filter the browser runs on the read API (see *Plain-language queries*) | No |
| `show` | "how is my portfolio?" | Cards for the protocol, markets, portfolio, loans, profile or suggestions, filled by the browser | No |
| `check` | "is the chain in sync?" | Runs the live status and chain checks | No |
| `theme`, `intensity` | "make it blue", "softer colours" | Recolours the whole app (30 named colours or any hex you write) | Yes |
| `motion`, `splash` | "turn off animations" | Reduces motion or hides the start-up animation | Yes |
| `wallet` | "connect my wallet" | Opens the CIP-30 wallet prompt | Yes |
| `draft-offer` | "lend 1,000 for 50 interest over 30 days against 10,000 ADA" | Opens Lend filled in, built for review; a build that differs from what you asked cannot be approved | Yes |
| `repay` | "repay my loan", "claim my default" | Opens the full, partial or claim flow for review | Yes |

**Ranking rules.** "Best" always means a stated rule, never an opinion: cheapest (lowest interest per tUSDM), highest return, most protection allowed, shortest or longest term, largest or smallest principal, and newest. Ratios are compared as exact cross-products of integers, so ties and order are reproducible.

**Suggestions without opinions.** Asked "what should I do?", the assistant shows suggestions computed in the browser from fixed rules on your own data and the live market:

| When | Suggestion |
| :--- | :--- |
| A loan you borrowed is due within 3 days | Repay before maturity to keep your collateral and your record |
| A loan you borrowed is past maturity | Warns that the lender can now claim the collateral |
| A loan you lent is past maturity and unpaid | Claim its collateral and reserves |
| You hold tUSDM outside any agreement | See open offers that accept protection, or post your own offer |
| Your record shows a default | Each loan repaid on time adds a positive entry beside it |

**What keeps it safe**

- **No keys, no signing, no submitting.** Transactions go through the same reviewed screens as a manual action: build, Transaction X-Ray, then your wallet's own prompt.
- **Your wallet's data never reaches the model.** Cards about your positions are filled in by the browser after the model has answered.
- **Refused before the model is asked:** requests for seed phrases or keys, financial advice, and instructions hidden in pasted text.
- **Every change waits for you.** Theme, wallet, offers and repayments show an Allow button; lookups, rankings and screens run at once.
- **Tested end to end.** Nine browser journeys cover labelled answers, fallback and refusal, recolouring, ranking, a drafted offer whose changed build cannot be approved, filters over the real rows, and answers from the docs with their sources.

### The models

Five models sit behind these features. Only the first is a neural network; the others are small, deterministic and fully explainable, so their output can always be traced back to data.

| # | Model | Kind | Used by | Trained on | Runs |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Qwen3 8B** (Q4_K_M, or any Ollama model you pin) | Decoder-only transformer, 8.2B parameters | Summaries, docs answers, query fallback | Pretrained; not fine-tuned on user data | Locally through Ollama, loopback only |
| 2 | **Isolation forest** | Unsupervised tree ensemble, 100 trees | Learned anomaly check | Up to 5,000 indexed protocol transactions | On the server, retrained every 10 minutes |
| 3 | **BM25 retrieval** | Probabilistic ranking | Answers from the docs | The project's 26 published documents | In memory on the server |
| 4 | **Query grammar** | Rules first, model as fallback | Plain-language queries | Fixed subjects, fields and units | On the server, filter runs in the browser |
| 5 | **Quartile pricing and Risk Lab curves** | Exact statistics and closed-form economics | Pricing hints, Risk Lab | Indexed offers; the protocol's own formulas | Shared package, exact to 50 digits |

<img src="./docs/images/model-llm.png" alt="Architecture of the Qwen3 8B language model: tokenizer, embedding, 36 transformer layers of grouped-query attention and gated feed-forward networks" width="100%"/>

<img src="./docs/images/model-forest.png" alt="The isolation forest: 16 features, 100 trees, the anomaly score formula and what the X-Ray shows" width="100%"/>

**Model 3: answers from the docs.** The question is ranked against every passage of the published documentation; the model only rewords the best passages, and the answer links the sections it used.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Segoe UI, sans-serif', 'primaryColor': '#fff5f8', 'primaryBorderColor': '#9e0f2c', 'primaryTextColor': '#2a0710', 'secondaryColor': '#fdf1f4', 'tertiaryColor': '#fbf3f5', 'lineColor': '#9e0f2c', 'edgeLabelBackground': '#ffffff', 'actorBkg': '#fff5f8', 'actorBorder': '#9e0f2c', 'actorTextColor': '#2a0710', 'signalColor': '#5c0a1c', 'signalTextColor': '#2a0710', 'noteBkgColor': '#fdf1f4', 'noteBorderColor': '#d9708d', 'noteTextColor': '#2a0710', 'labelBoxBkgColor': '#fff5f8', 'labelBoxBorderColor': '#9e0f2c', 'activationBkgColor': '#f6d3dd', 'activationBorderColor': '#9e0f2c', 'stateBkg': '#fff5f8', 'stateBorder': '#9e0f2c', 'transitionColor': '#9e0f2c'}}}%%
flowchart LR
    Q([Question]) --> T["Tokenize,<br/>drop stop words"]
    D[("26 documents")] --> S["Split at headings<br/>into sections"] --> P["Passages of<br/>about 140 words"]
    T --> BM{"BM25 score<br/>k1 = 1.2, b = 0.75<br/>headings weigh 3x"}
    P --> BM
    BM -- "best sections<br/>(score of 3 or more)" --> M["Model rewords<br/>(guards apply)"]
    M --> A(["Answer + links to<br/>the cited sections"])
    classDef default fill:#fff5f8,stroke:#9e0f2c,color:#2a0710
```

**Model 4: plain-language queries.** A grammar reads the question first; the model is asked only if the grammar cannot. Either way the result must pass the same schema before the browser runs it.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Segoe UI, sans-serif', 'primaryColor': '#fff5f8', 'primaryBorderColor': '#9e0f2c', 'primaryTextColor': '#2a0710', 'secondaryColor': '#fdf1f4', 'tertiaryColor': '#fbf3f5', 'lineColor': '#9e0f2c', 'edgeLabelBackground': '#ffffff', 'actorBkg': '#fff5f8', 'actorBorder': '#9e0f2c', 'actorTextColor': '#2a0710', 'signalColor': '#5c0a1c', 'signalTextColor': '#2a0710', 'noteBkgColor': '#fdf1f4', 'noteBorderColor': '#d9708d', 'noteTextColor': '#2a0710', 'labelBoxBkgColor': '#fff5f8', 'labelBoxBorderColor': '#9e0f2c', 'activationBkgColor': '#f6d3dd', 'activationBorderColor': '#9e0f2c', 'stateBkg': '#fff5f8', 'stateBorder': '#9e0f2c', 'transitionColor': '#9e0f2c'}}}%%
flowchart LR
    Q(["which of my loans<br/>mature this week?"]) --> G{"Grammar:<br/>subject, comparison,<br/>number, unit"}
    G -- parsed --> V
    G -- "not parsed" --> M["Model proposes<br/>a filter (JSON)"] --> V
    V{"Schema check:<br/>known subject and fields,<br/>every number typed by you"}
    V -- valid --> F(["Filter: my-loans,<br/>maturityDays = 7"])
    V -- invalid --> R(["No filter is applied"])
    F --> B["The browser runs it on<br/>the live read API"]
    classDef default fill:#fff5f8,stroke:#9e0f2c,color:#2a0710
```

**Model 5: pricing and the Risk Lab.** No learning and no guessing: quartiles of the premiums and interest rates actually offered (shown only when there are enough offers), and the protocol's own economics evaluated over ADA prices and default probabilities.

### Tested against the real model

The stand-in suites check every guard without a model. `tests/ai/run-real.ps1` then runs the same features against the real local model, at temperature 0 with a fixed seed, five runs each:

| Feature | Model answered | Fell back to rules | Mean time | Why it fell back |
| :--- | :---: | :---: | :---: | :--- |
| Loan summary in plain words | 5 / 5 | 0 | 1.5 s | |
| Answers from the docs | 5 / 5 | 0 | 2.5 s | |
| Credit record summary | 5 / 5 | 0 | 2.1 s | |
| Plain-language queries | 5 / 5 | 0 | 3.2 s | |

**20 of 20 answered by the model.** Queries used to answer 3 of 5: for "open offers for 30 days or less" the model also copied 30 into the loan-maturity field, which open offers do not have, and the check threw the whole answer away. That field is now dropped the same way unused value fields already were. Every field that remains is still checked against the question, and the filter read from your own words still wins.

Every model answer carried the model's label and digest, passed the response schema, and contained no number the facts did not support, no link and no advice. On a smaller 4B model the number check caught a real invention: a total of "7,500" that appeared nowhere in the facts. It was refused and the rule-based text was shown instead.

---

<a id="architecture"></a>
## Architecture

The components meet only through two seams: the **CIP-57 blueprint** (`blueprint/plutus.json`, the on-chain to off-chain contract) and the **`.env` file** (connection settings). No component imports another's source ([AGENTS.md](AGENTS.md)).

<img src="./docs/images/diagram-architecture.png" alt="Architecture: on-chain validators publish the blueprint; client, server and off-chain read it and the .env seam" width="100%"/>

### API surface

The API serves reads from its own index and builds unsigned transactions; it never holds a key. The full specification is [docs/api/openapi.json](docs/api/openapi.json).

| Area | Operations | Examples |
| :--- | :---: | :--- |
| Chain reads | 10 | `GET /network`, `/offers`, `/loans/{id}`, `/wallet/{address}/positions`, `/tx/{hash}` |
| Transaction builders | 11 | `POST /build/offer`, `/build/accept`, `/build/partial`, `/build/refinance`, `/build/assign`, `/build/claim`, `/evaluate` |
| Analytics and credit | 5 | `GET /analytics`, `/analytics/pricing`, `/analytics/anomaly/{hash}`, `/credit/{address}`, `/explorer/tx/{hash}` |
| Position market | 5 | `GET /listings`, `POST /listings`, `DELETE /listings/{id}`, `POST /listing-challenges` |
| Simulation | 2 | `POST /simulate`, `/simulate/lab` |
| Local AI | 5 | `GET /assistant/status`, `POST /assistant/ask`, `/assistant/describe`, `/assistant/explain` |
| Live updates and spec | 3 | `GET /events` (server-sent events), `/events/since`, `/openapi.json` |

### Technology

| Layer | Technology | Why |
| :--- | :--- | :--- |
| Validators | Aiken 1.1.24, Plutus V3, `contracts-library` | Small, auditable scripts with pluggable credential checks |
| Interface | CIP-57 blueprint + Shield ABI | One source of script bytes and parameter shapes for every component |
| Transactions | MeshJS, TypeScript | Builders shared by the API and the standalone CLI |
| Chain access | cardano-node 11, Ogmios v7, Koios | Local relay or a public provider, selected by `.env` |
| Index | Express, MongoDB replica set | Rollback-safe indexer with server-sent events |
| App | React, Vite, installable PWA | CIP-30 wallets, offline shell, no keys in the browser |
| Shared math | Exact integer economics | The same functions in the app, the API and the parity test |
| Local AI | Ollama, pinned model digest | Loopback only, deterministic decoding, output guards |
| Tests | Aiken, Vitest, node:test, Playwright, Yaci DevKit | From validator units to real-ledger lifecycles |

### Signing flow

The server builds **unsigned** bodies. The browser decodes the exact bytes, explains them and reconciles them with what you asked for. Only then does your wallet sign and submit.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Segoe UI, sans-serif', 'primaryColor': '#fff5f8', 'primaryBorderColor': '#9e0f2c', 'primaryTextColor': '#2a0710', 'secondaryColor': '#fdf1f4', 'tertiaryColor': '#fbf3f5', 'lineColor': '#9e0f2c', 'edgeLabelBackground': '#ffffff', 'actorBkg': '#fff5f8', 'actorBorder': '#9e0f2c', 'actorTextColor': '#2a0710', 'signalColor': '#5c0a1c', 'signalTextColor': '#2a0710', 'noteBkgColor': '#fdf1f4', 'noteBorderColor': '#d9708d', 'noteTextColor': '#2a0710', 'labelBoxBkgColor': '#fff5f8', 'labelBoxBorderColor': '#9e0f2c', 'activationBkgColor': '#f6d3dd', 'activationBorderColor': '#9e0f2c', 'stateBkg': '#fff5f8', 'stateBorder': '#9e0f2c', 'transitionColor': '#9e0f2c'}}}%%
sequenceDiagram
    autonumber
    actor U as You
    participant App as Web app
    participant API as Shield API
    participant X as X-Ray (in browser)
    participant W as CIP-30 wallet
    participant N as Cardano Preprod
    participant I as Indexer
    U->>App: Lend, protect, borrow, repay...
    App->>API: build request (wallet UTxOs, terms)
    API->>API: evaluate scripts, balance, set validity
    API-->>App: unsigned CBOR + body hash
    App->>X: decode the exact bytes
    X-->>U: inputs, outputs, mints, fee, window, plain summary
    U->>W: approve
    W->>N: sign and submit
    N-->>I: block with the transaction
    I-->>App: server-sent event: confirmed, positions updated
```

### Repository structure

```text
cushionlend-shield/
├── on-chain/            Aiken validators and libraries (offer, protection and agreement vaults,
│                        LoanAuth, origination, partial, default, refinance, assignment, CIP-113 lane)
├── blueprint/           CIP-57 blueprint and Shield ABI: the only on-chain to off-chain contract
├── off-chain/           MeshJS builders, provider adapters, transaction kernel, independent CLI
├── packages/shared/     Exact economics, ABI codec, X-Ray decoder, plain summaries, anomaly model
├── server/              Express API (39 endpoints), MongoDB indexer, AI services, analytics
├── client/              React and Vite PWA: markets, borrowing, positions, explorer, Risk Lab,
│                        3D protocol view, Security Inspector, Shield Assistant
├── devnet/              Yaci DevKit: an isolated real ledger for lifecycle tests
├── deployments/         Verified Preprod manifest and lifecycle record
├── tests/               API, indexer, AI, analytics, risk, performance and browser suites
├── scripts/             Deployment, verification, Preprod harnesses, report and art generators
├── spec/                Protocol, product, economics, threat model, decisions, release gate
└── docs/                Architecture, API reference, operations, limitations, provenance, research
```

<img src="./docs/images/chart-codebase.png" alt="Lines of source per part of the codebase" width="100%"/>

---

<a id="network-topology"></a>
## Network topology

### Preprod deployment

The app reads the chain through its own index, and the wallet submits directly to the network. Provider tokens stay on the server; the browser gets only the network name and a same-origin API path. Operators can run a self-hosted relay instead of a public provider.

<img src="./docs/images/diagram-network.png" alt="Network topology of a Preprod deployment: browser and wallet, Shield host with API, indexer, MongoDB and Ollama, and the gateway, Ogmios and cardano-node relay" width="100%"/>

### Local devnet for tests

The real ledger tests run against Yaci DevKit, a throwaway single-node chain. Its `dev` target writes the endpoints into `.env`, and every other component picks them up from there.

<img src="./docs/images/diagram-devnet.png" alt="Local devnet: Yaci DevKit node, Ogmios and Yaci Store, the .env seam and the ledger lifecycle tests" width="100%"/>

---

### Transaction catalog

Every action below is a confirmed Preprod transaction of the programmable (CIP-113) lane. Budgets are the share of the per-transaction script limits; the link opens the transaction on a public explorer.

| Action | Signs | Script memory | CPU steps | On Preprod |
| :--- | :--- | ---: | ---: | :--- |
| Originate with three protectors | Borrower | 42.8% | 33.5% | [`8667fc94…`](https://preprod.cardanoscan.io/transaction/8667fc941375252c1c25069a98f11c2d00c71bcdaa72d14e7aeca2264d713b41) |
| Atomic refinance | Borrower | 32.1% | 24.0% | [`e5b33806…`](https://preprod.cardanoscan.io/transaction/e5b33806008584947910cf5231844c8fad5fdda24987e66d5d20a6588c8cef0c) |
| Originate with one protector | Borrower | 26.2% | 20.4% | [`7dee12e6…`](https://preprod.cardanoscan.io/transaction/7dee12e6ceb8aa84d01d9a91bfdf7f5da277c911061e11ebc975622dd44aaf42) |
| Partial repayment, protected | Borrower | 23.3% | 17.7% | [`35e907ed…`](https://preprod.cardanoscan.io/transaction/35e907edcd1f812d48fd73e2c3edd87d4a1d402fa9d63e723f0528196bc9ed36) |
| Originate without protection | Borrower | 15.6% | 12.5% | [`889ddabb…`](https://preprod.cardanoscan.io/transaction/889ddabbe5f0b7f683361329d303596fa525c04e25582213a57475ff6e572a63) |
| Full repayment, protected | Borrower | 19.5% | 13.6% | [`83d9746d…`](https://preprod.cardanoscan.io/transaction/83d9746d21656fa9d3c90835fde71e6007d976b946cd45c4f14d961ac1ab25db) |
| Sell a protector position | Seller, buyer, borrower | 15.9% | 12.3% | [`c9d4f979…`](https://preprod.cardanoscan.io/transaction/c9d4f979a1721c58add00228597030711f7e2ca045457e7a600fca960a144dd7) |
| Sell a lender position | Seller, buyer, borrower | 15.7% | 12.2% | [`4a935972…`](https://preprod.cardanoscan.io/transaction/4a9359729f65742457021b69fcc7497bfe210f368fd7bfea9b7741d163aeee7f) |
| Partial repayment | Borrower | 14.0% | 10.6% | [`6cc878bc…`](https://preprod.cardanoscan.io/transaction/6cc878bcfce74a2b93b93cb8d31c5cd0e02c829a3af05d3c853c17cac85c4e96) |
| Full repayment (standalone CLI) | Borrower | 15.5% | 10.8% | [`fb6b66cb…`](https://preprod.cardanoscan.io/transaction/fb6b66cbdc1645c572bf67635a2b81705befcd85afe91dfec0747a13da107646) |
| Default claim, protected (standalone CLI) | Lender | 12.0% | 8.3% | [`34e7d646…`](https://preprod.cardanoscan.io/transaction/34e7d64627fd58da857f81c8f228f53672a0dbceb81f56e90e73970f05cc3f07) |
| Default claim | Lender | 11.0% | 7.6% | [`5571f985…`](https://preprod.cardanoscan.io/transaction/5571f985b425b4dadc1f8e386f12fc47284ce9ac7600b3a0a0531e22f2539dbf) |
| Cancel an offer | Lender | 6.2% | 4.5% | [`e41b0f0f…`](https://preprod.cardanoscan.io/transaction/e41b0f0f61e931a98b228ff0bee1bdb750fb614f3935e7c042c1f6f97dacb1de) |


---

<a id="security"></a>
## Security

Every validator transition maps to the [Cardano Developer Portal vulnerability reference](https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/) and the public GitHoney and Asteria Aiken audit benchmarks. The threat model has 50 checks (T01 to T50). The security report is **machine-made** from test runs and real Preprod transactions, and the release gate fails if it no longer matches the contract code and the deployment.

<img src="./docs/images/chart-security.png" alt="T01 to T50 threat checks by verification layer" width="100%"/>

**Attacks on the real ledger.** For each attack the app builds the honest transaction, then one item in the body is changed (an address, an amount, a datum, a mint, a validity bound, a signer) so that the transaction stays balanced and correctly signed. Only the validator can stop it. Each attack must fail script evaluation with the validator named, fail submission in phase 2, and leave its target output untouched. The honest version is then confirmed as the control.

| Run | Attacks | What it covers |
| :--- | :---: | :--- |
| Core suite | 19 | Principal, premiums, collateral and payouts redirected or sent to the fee; debt, maturity and version edits; a wrong stake key |
| Extended suite | 25 | Counterfeit and duplicate LoanAuth mints, refinance, position sales, protector reserves, input accounting and the maturity boundary |
| Settlement suite | 3 | A claim before maturity, a repayment after maturity, and a claim funded and signed by the borrower |

<img src="./docs/images/pie-attacks.png" alt="Attacks on the real ledger by targeted action" width="100%"/>

<img src="./docs/images/pie-depth.png" alt="Threat checks by number of verification layers" width="100%"/>

<img src="./docs/images/chart-budgets.png" alt="Execution budget per Preprod action as a share of the per-transaction limit" width="100%"/>

<details>
<summary><strong>Vulnerability classes and mitigations</strong></summary>

| Vulnerability class | Reference | Mitigation |
| :--- | :--- | :--- |
| Double satisfaction | `double-satisfaction`, GH-001 | A unique `LoanAuth` token per agreement and exactly tagged settlement outputs `(deployment, entity, stateVersion, action, role, ordinal)` |
| Missing UTxO authentication | `missing-utxo-authentication` | State UTxOs without their authentic `LoanAuth` are rejected; no datum can pick its own authenticating policy |
| Time handling | `time-handling` | Bounded validity windows; repayment and refinance strictly before `T`, default claims at or after `T` |
| Token and asset spoofing | `other-token-name`, GH-002, AST-002 | Policy-level mint and burn inspection (exactly +1 or -1) and exact `(policy_id, asset_name)` checks |
| Resource exhaustion | `unbounded-value`, `unbounded-datum`, `utxo-contention` | No global singleton UTxO, flat bounded datums, at most 3 protectors, min-ADA deposits tracked apart from collateral |
| Admin lock-in | GH-101 | No runtime dependency on mutable admin or settings UTxOs; an independent CLI exit |
| Signing integrity | CIP-30, CIP-8 | The Transaction X-Ray decodes the final unsigned CBOR and reconciles inputs, outputs, mints, fees and validity before signing |

</details>

Full policy: [SECURITY.md](SECURITY.md). Threat model: [spec/THREAT_MODEL.md](spec/THREAT_MODEL.md). The `review-contract` skill of Cardano Dev Skills was also run over the validators ([review](docs/security/cardano-dev-skills-review.md)). In the app, the Security Inspector shows the full report with each check's layer and the Preprod attack runs.

---

## Live on Preprod

Both asset lanes ran their full lifecycle on the public testnet: offers, protection, origination with zero to three protectors, partial and full repayment, refinance, position sales and default claims. Each transaction is recorded with its block, signers, size and execution budget in [deployments/preprod.lifecycle.json](deployments/preprod.lifecycle.json), and `node scripts/check-preprod-lifecycle.mjs` re-checks them against the chain.

<img src="./docs/images/pie-activity.png" alt="Confirmed Preprod lifecycle transactions by action" width="100%"/>

---

<a id="testing"></a>
## Testing

<img src="./docs/images/chart-tests.png" alt="Automated tests and real transactions by layer" width="100%"/>

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Segoe UI, sans-serif', 'primaryColor': '#fff5f8', 'primaryBorderColor': '#9e0f2c', 'primaryTextColor': '#2a0710', 'secondaryColor': '#fdf1f4', 'tertiaryColor': '#fbf3f5', 'lineColor': '#9e0f2c', 'edgeLabelBackground': '#ffffff', 'actorBkg': '#fff5f8', 'actorBorder': '#9e0f2c', 'actorTextColor': '#2a0710', 'signalColor': '#5c0a1c', 'signalTextColor': '#2a0710', 'noteBkgColor': '#fdf1f4', 'noteBorderColor': '#d9708d', 'noteTextColor': '#2a0710', 'labelBoxBkgColor': '#fff5f8', 'labelBoxBorderColor': '#9e0f2c', 'activationBkgColor': '#f6d3dd', 'activationBorderColor': '#9e0f2c', 'stateBkg': '#fff5f8', 'stateBorder': '#9e0f2c', 'transitionColor': '#9e0f2c'}}}%%
flowchart BT
    A["Aiken validator tests<br/>full script contexts, property tests"]:::l1 --> B["Exact math, ABI and byte-level codec parity"]:::l2
    B --> C["Real Yaci ledger lifecycles<br/>every transaction type, on every CI run"]:::l3
    C --> D["API, indexer, AI and analytics suites"]:::l2
    D --> E["Browser journeys and a five-browser accessibility sweep"]:::l3
    E --> F["Preprod: real wallet, lifecycle and balanced malicious transactions"]:::l1
    classDef l1 fill:#9e0f2c,stroke:#9e0f2c,color:#ffffff
    classDef l2 fill:#fff5f8,stroke:#9e0f2c,color:#2a0710
    classDef l3 fill:#fdf1f4,stroke:#d9708d,color:#5c0a1c
```

[CI](.github/workflows/ci.yml) runs two profiles on every push: **ledger** (Aiken, contract checks, every unit and API suite, the indexer with MongoDB, and every real Yaci lifecycle) and **browser** (the app suites, contract checks and the Preprod deployment check). The real-wallet, Preprod-attack and walkthrough runs need the operator's test wallets and relay; their results feed the security report.

The browser layer has **255 tests in 13 suites**, across desktop and phone viewports, with axe accessibility checks (WCAG 2.1 A and AA). CI runs 12 of the suites on every push; the dashboard suite (164 tests, covering most of the 45 features) runs with `just test-ui dashboard`. The unit layer adds **357 client** and **195 server and API** tests (`node:test`).

---

<a id="business-model"></a>
## Business model

> **The pitch in one line.** Cardano has USD 54M of stablecoins with nowhere safe to earn, and lending is already its highest-earning DeFi category. CushionLend Shield is credit built so that a cautious lender can finally say yes.

<img src="./docs/images/biz-market.png" alt="Bar chart: USD 54.35M of stablecoins on Cardano against USD 37.86M of total DeFi TVL" width="100%"/>

### Credit is where the fees are

<img src="./docs/images/biz-fees.png" alt="Bar chart: daily fees per USD 1M of TVL, Liqwid 4,113, Indigo 3,451, Minswap 1,199, FluidTokens 405" width="100%"/>

| Signal | Number | What it means for Shield |
| :--- | :---: | :--- |
| Stablecoins on Cardano | **USD 54.35M** | The capital is already on chain; it needs a product, not a bridge |
| Stablecoins vs. all DeFi TVL | **+43.5%** | More money sits idle than is deployed in every protocol combined |
| Liqwid daily fees | **USD 20,276** | Lending out-earns the largest DEX (USD 11,765) on half the TVL |
| App fees vs. L1 fees, 24 h | **USD 30,520 vs. 2,165** | Cardano applications capture 14x more fees than the chain itself |
| Pooled TVL drop in 30 days | **up to 48%** | Pools lose depositors when ADA moves; isolated loans do not share that risk |

### The problem with pools, and why Shield fixes it

<img src="./docs/images/biz-drawdown.png" alt="Bar chart: 30-day TVL change of Cardano protocols, from -25% to -48%" width="100%"/>

| | Pooled lending | Plain peer-to-peer | **CushionLend Shield** |
| :--- | :--- | :--- | :--- |
| **Bad debt** | Shared by every depositor | Carried by the lender alone | **Cushioned by reserves funded before the loan starts** |
| **Mid-term liquidation** | Yes, triggered by an oracle price | Usually, by external bots | **None: maturity is the only deadline** |
| **Oracle in settlement** | Yes | Often | **None** |
| **Lender recovery at default** | Liquidation auction, 5% to 10% lost to bots | The collateral only | **Collateral plus up to three protectors' reserves** |
| **Throughput** | One shared pool UTxO, batchers and queues | One UTxO per loan | **One UTxO per loan, no batcher** |
| **Fee events per loan** | Interest spread | One, at origination | **Four: origination, matching, refinance, position sale** |
| **Exit if the team disappears** | Depends on the front end | Depends | **Repay and claim from the CLI with only a wallet** |

### How Shield makes money

<img src="./docs/images/biz-streams.png" alt="Four revenue streams: protocol fee, Treasury Desk, Protection API and secondary routing, with their pricing" width="100%"/>

> The core V1 contracts stay **permissionless, fee-free and token-free**, and the CLI exits never depend on paid infrastructure. Revenue comes from opt-in V2 fees and from services that institutions pay for.

| Revenue stream | Customer | Mechanism | Price |
| :--- | :--- | :--- | :---: |
| **V2 snapshotted protocol fee** | Lenders and borrowers (opt-in V2) | Fixed in each loan's datum at origination, so no admin can change it later | **15–30 bps** + 15–25 bps on matched reserves |
| **Treasury Desk (SaaS and SDK)** | DAOs, stablecoin issuers, market makers | White-label Risk Lab, X-Ray and fixed-term credit routing | **USD 1,500–5,000** a month |
| **Protection telemetry and matching API** | Institutional underwriters | Order-book telemetry, break-even pricing feeds and matching | **USD 299–1,500** a month |
| **Secondary and refinance routing** | Traders and active borrowers | Position sales and one-transaction rollovers | **5–15 bps** per route |

<img src="./docs/images/biz-revenue.png" alt="Range chart: illustrative annual revenue of USD 75K to 95K, 280K to 380K and 800K to 1.2M for the three scenarios" width="100%"/>

| Scenario | Share of idle stablecoins | Active credit | Turnover | Annual volume | Estimated annual revenue |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Conservative** | 5% | USD 2.7M | 6x | USD 16.2M | **USD 75K–95K** |
| **Base** | 15% | USD 8.1M | 8x | USD 64.8M | **USD 280K–380K** |
| **Growth** | 30% plus native tokens | USD 18.0M | 10x | USD 180.0M | **USD 800K–1.2M+** |

**Why the margins hold as it grows**

- **No shared state to scale.** Every loan is its own UTxO, so ten times the loans adds no pool contention, batcher or keeper cost.
- **No oracle bills, no liquidation subsidies.** Time is the only trigger, so there is no price feed to pay for and no bot to bribe.
- **No token to defend.** Revenue is real fees on real loans; nothing depends on emissions.

### The growth flywheel

<img src="./docs/images/biz-flywheel.png" alt="Flywheel: protectors lock reserves, lenders get a cushion, idle stablecoins start lending, borrowers get fixed terms, more loans pay more premiums" width="100%"/>

### Why people will love it

| Who | The moment it clicks | Why they come back |
| :--- | :--- | :--- |
| **ADA holder who needs cash** | Borrowing 1,000 tUSDM while ADA dips, and nothing happens to the loan | Every on-time repayment adds to a public credit record that earns better terms |
| **Cautious stablecoin lender** | Seeing in the Risk Lab that a crash still returns most of the debt | Fixed yield, a known worst case, and a position they can sell before maturity |
| **Protector** | A premium paid into their wallet the moment the loan starts | A new kind of yield that they price themselves, loan by loan, with live pricing hints |
| **DAO treasurer** | Reading the exact transaction in plain words before the multisig signs | A credit desk with modelling, verification and audit trails their members can check |
| **First-time DeFi user** | Asking the assistant "what happens if I don't repay?" and getting a straight, sourced answer | An app that refuses to let them sign something it cannot explain |

<img src="./docs/images/biz-journey.png" alt="Customer journey in six steps: discover with demo mode, understand with the assistant and Risk Lab, first loan with the X-Ray, earn by lending or protecting, come back for the credit passport and refinancing, bring others through position sales and shared credit records" width="100%"/>

### How it spreads

Shield grows through what people already do on chain, not through emissions or paid hype.

| Channel | How it brings people in | What is already built |
| :--- | :--- | :--- |
| **Demo first** | Anyone can explore a full account before owning a wallet, then install the app on a phone | Demo mode and the installable PWA |
| **Credit passport** | A borrower's on-chain record is one link away, so good borrowers bring their lenders | Public credit profile per address |
| **Position sales** | Every lender or protector who sells a position brings a new buyer into the app | Dual-signed assignment on Preprod |
| **Protector marketplace** | Underwriters who want yield find loans to price, which brings more lenders | Protection market with pricing hints |
| **Wallet-first trust** | People share the X-Ray because it shows what wallets hide | Transaction X-Ray and the Security Inspector |
| **Builders and DAOs** | Treasuries plug fixed-term credit into their own tools | Open read API, CLI and blueprint today; Treasury Desk SDK planned |
| **Open source** | Auditors and developers can check every claim themselves | Public repository, adversarial test suites and the security report |

### Messaging that lands

| Audience | One line |
| :--- | :--- |
| **Borrowers** | "Keep your ADA. Borrow against it. No liquidation until the day it is due." |
| **Lenders** | "Fixed yield with a cushion that is funded before you lend." |
| **Protectors** | "Underwrite one loan, set your own price, get paid upfront." |
| **DAOs** | "Put idle stablecoins to work with a worst case you can read." |
| **Everyone** | "Credit, with a cushion. And you can read every transaction before you sign it." |

### What we will measure

| Metric | Why it matters |
| :--- | :--- |
| **Protected share of loans** | The core promise: how much lending has a funded cushion behind it |
| **Recovery rate at default** | Collateral plus reserves against the debt, the number lenders care about most |
| **On-time repayment rate** | The health of the borrower base and the value of the credit passport |
| **Repeat borrowers and lenders** | Whether people trust it enough to come back |
| **Protector premium yield** | Whether underwriting pays enough to keep reserves flowing in |
| **Positions resold before maturity** | Depth of the secondary market that makes fixed terms less locked-in |

### Risks, and our answers

| Risk | Our answer |
| :--- | :--- |
| **ADA crashes hard** | Collateral is set at origination, reserves are already locked, and the Risk Lab shows the outcome before anyone commits |
| **Not enough protectors at launch** | Loans with no protector work from day one; protection adds to a loan, it is never required |
| **A contract bug** | 50 threat checks, attacks refused by the real ledger, and an independent audit before any mainnet funds |
| **The team or website goes away** | Repay and claim from the CLI with only a wallet: no server, database or website needed |
| **Regulated assets** | CIP-113 programmable-asset lanes are built and tested on Preprod for compliant credit |

### Go to market

| Phase | Who we win | What unlocks it |
| :--- | :--- | :--- |
| **1. Testnet proof and audit** | Developers, auditors and early testers | The Preprod MVP, published adversarial tests on the real ledger, then an independent eUTxO audit before mainnet |
| **2. DAO and stablecoin desks** | Cardano DAOs and USDCx, USDM and USDA treasuries | Fixed-term, oracle-free yield through the Treasury Desk; loans with no protector work from day one |
| **3. Secondary markets and CIP-113** | Fixed-income traders and institutional credit | Tradable lender and protector positions, and compliant programmable-asset lanes for real-world credit |

The full model and every source: [BUSINESS_MODEL.md](BUSINESS_MODEL.md) and [the evidence behind it](BUSINESS_MODEL_EVIDENCE.md).

---

## Roadmap

| Phase | Scope | Status |
| :--- | :--- | :--- |
| 0. Research and specification | Market data, competitor audit, the 28-feature master specification and economic invariants | Done |
| 1. On-chain and security | `cardano-init` scaffold, `contracts-library` integration, Aiken V3 validators, property and adversarial tests | Done |
| 2. Off-chain and Preprod | MeshJS builders, Yaci lifecycles, the Preprod deployment and its verified manifest | Done |
| 3. App, AI layer and release | The PWA, Risk Lab, X-Ray, Security Inspector, the local AI layer and the clean-checkout release gate | Done |
| 4. Live walkthrough and review | End-to-end Preprod demonstration and architecture review | Planned |
| 5. Mainnet readiness | Independent audit, then the [mainnet checklist](docs/research/MAINNET_READINESS.md) | Next |

---

<a id="team"></a>
## Team SOLUS

| Member | Focus |
| :--- | :--- |
| **Adnan Al-Hmoud** | Protocol architecture, security engineering and threat modeling |
| **Izzeldeen Shalash** | Smart contracts, off-chain and full-stack engineering |
| **Sameer Abo Hommos** | Protocol engineering, research and full-stack development |

---

<a id="developer-guide"></a>
## Developer guide

CushionLend Shield is a fixed-term lending protocol on Cardano **Preprod**. A lender posts an offer, up to three protectors lock reserves against default, and the borrower accepts with ADA collateral in one atomic transaction. The agreement supports full and partial repayment, a lender claim at maturity, atomic refinancing and the sale of lender and protector positions. Every exit works from a wallet and the off-chain CLI alone, without this project's server or database.

It is a **testnet build**. Its assets have no value, and nothing here is an audit, a formal proof or a financial product. [MCP.md](MCP.md) is the specification, refined by [spec/DECISIONS.md](spec/DECISIONS.md).

To host it publicly for free, see [deploy/oracle](deploy/oracle/README.md). It covers one Oracle Cloud Always Free server with HTTPS on a free DuckDNS name; the AI model is reached from your own PC through a restricted SSH tunnel.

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

The protocol in MCP.md is complete: features F01 to F28, invariants I01 to I18 and threat checks T01 to T50 are implemented and tested, and the release is verified on a clean checkout.

| Area | Features | Verified by |
| --- | --- | --- |
| Lending core: offers, protection, protected and unprotected origination, full repayment, default claim | F02 to F07 | Aiken suite, real Yaci lifecycles, UI journeys on Preprod |
| Extensions: up to three protectors, partial repayment, refinance, position sales | F08 to F11 | The same three layers, plus three-party consent on Preprod |
| Programmable (CIP-113) asset lane | F13 | Yaci and Preprod, 30 confirmed transactions on that lane |
| App: wallet, dashboards, explorer, credit passport, analytics, Risk Lab, X-Ray, 3D view, notifications, PWA | F01, F12, F14 to F17, F19, F20, F22, F23, F25 | Browser suites, the live Preprod index, a five-browser accessibility sweep |
| Security Inspector and docs | F18, F24 | T01 to T50 report; Preprod runs of balanced malicious transactions, every one rejected in phase 2 |
| Local AI Risk Assistant | F21 | Real local inference (pinned model, loopback only) |
| Tooling, independent exit, live demo | F26 to F28 | Clean-checkout release gate, CLI exit with the API and database stopped, the end-to-end walkthrough on Preprod |

Read the [limitations](docs/limitations/README.md) before relying on any of it.

<a id="preprod-deployment"></a>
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

<a id="setup"></a>
### Setup

Requirements: Node.js 22.23.5 and npm (from [package.json](package.json)), and Aiken 1.1.24 and just 1.59.0 ([toolchain.json](toolchain.json)). The real ledger tests need Yaci DevKit on Linux; on Windows, use WSL (see [environment](docs/operations/environment.md)). The index needs MongoDB as a single-node replica set on loopback. On Windows, `just` runs its recipes with `sh`, so Git for Windows' `usr\bin` (which provides `sh.exe`) must be on `PATH`; Git Bash has it already. Docker is not used.

```sh
just doctor            # pinned tool versions; reports which settings are set, never values
just setup             # frozen install of the npm workspace lockfile
cp .env.example .env   # then edit; see the configuration guide
just check-env         # validate the configuration as the server does
just build             # Aiken blueprint, off-chain package, shared, server and client
just frontend          # API on PORT and the client on http://127.0.0.1:5173
```

The [configuration guide](docs/operations/configuration.md) documents every variable. Provider tokens stay on the server; the client bundle gets only the network name and the same-origin API path.

### Commands

| Command | What runs |
| --- | --- |
| `just lint` | Aiken format check, Biome, strict TypeScript in every workspace |
| `just test` | Aiken tests, contract checks, math parity, every unit and API suite, the indexer suite (with `REQUIRE_MONGODB=1`) and every real Yaci lifecycle (Linux) |
| `just test-math`, `just test-abi`, `just test-codec` | Economics vectors, ABI encodings, exact transaction bytes |
| `just test-ledger <suite>` | One Yaci lifecycle: `offers protection origination protected repay default multiparty partial refinance assignment cip113` |
| `just test-api`, `just test-indexer` | API schemas, limits, proofs and failures; indexer rollback, duplicates, crash recovery and rebuild |
| `just test-ui <suite>` | A browser suite: `market borrow repay refinance positions explorer risk visualizer ai pwa security shell dashboard quality` |
| `just test-wallet` | X-Ray decoding tests, then the real CIP-30 wallet suite (needs a funded Preprod test wallet) |
| `just test-ai` | Assistant boundary tests, then real local inference (needs Ollama with the pinned model) |
| `just test-adversarial` | The Preprod ledger attack run (operator host, test wallets) |
| `just verify-deployment deployments/preprod.json` | The manifest against the configured Preprod provider |
| `just evidence <log> <commit>` | The T01 to T50 security report and Inspector manifest from a regression log |
| `just test-release [ledger\|browser]` | The release gate in a fresh checkout ([spec/RELEASE.md](spec/RELEASE.md)) |

Test fixtures and how to regenerate them are in [fixtures.md](docs/operations/fixtures.md). The README charts are drawn from the repository's own records by `node scripts/readme-art.mjs`.

### Demo

The app is live at [cushionlend.pages.dev](https://cushionlend.pages.dev). For a two-minute tour with no wallet, open [cushionlend.pages.dev/?demo=1](https://cushionlend.pages.dev/?demo=1). The live demo's server runs on the team's PC ([how it is hosted](deploy/cloudflare/README.md)); if it is offline, the site still loads and says so.

To run the product yourself against Preprod, configure `.env` as above (public Koios works without an index) and run `just frontend`. Then connect a CIP-30 wallet set to Preprod (Eternl was verified). Create a lending offer, add protection, accept it as the borrower and repay; each step shows its Transaction X-Ray before signing and links its confirmed Preprod transaction afterwards.

### Documentation

| Path | Contents |
| :--- | :--- |
| [MCP.md](MCP.md) | The master specification: economics, the 28-feature register, invariants, threat checks |
| [spec/](spec/) | Protocol, product, economics and threat model; decisions; release gate; library integration |
| [docs/architecture](docs/architecture/README.md) | Components, data flow, the transaction kernel |
| [docs/api](docs/api/README.md) | The API reference and the generated [OpenAPI document](docs/api/openapi.json) |
| [docs/operations](docs/operations/README.md) | Configuration, environment, Preprod relay, indexer, direct exit, quality |
| [docs/limitations](docs/limitations/README.md) | What this build does not do |
| [docs/research](docs/research/EXECUTIVE_SUMMARY.md) | Market context, competitors, ecosystem map, threat research, mainnet readiness, sources |
| [BUSINESS_MODEL.md](BUSINESS_MODEL.md) | Business model, unit economics and go-to-market |
| [SECURITY.md](SECURITY.md) | Supported networks, mitigations and disclosure |

### Limitations

The main ones are listed here; the [limitations page](docs/limitations/README.md) has the rest.

- Preprod only, one native principal asset per deployment, and at most three protectors.
- No price oracle or liquidation: recovery at default depends on collateral value.
- Lace's connector did not load in testing; Eternl was verified. Phones are read-only.
- Notifications arrive while the app is open; there is no push delivery.

---

<div align="center">

Generated with [cardano-init](https://github.com/input-output-hk/cardano-init) (Aiken, MeshJS, Yaci DevKit); the original scaffold commit is preserved in history.<br/>
Licensed under [Apache 2.0](LICENSE).

</div>
