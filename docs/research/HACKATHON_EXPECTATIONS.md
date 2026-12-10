# Hackathon Expectations, Official Rules & Judging Framework

**Research Date:** December 6, 2026  
**Primary Sources:** [alwaystrue.io/hackathon](https://alwaystrue.io/hackathon), [Cardano Forum Weekly #8 (Nov 30, 2026)](https://forum.cardano.org/t/cardano-weekly-opportunities-participation-8-november-30-2026/158608), [Cardano Journal (Dec 2, 2026)](https://cardanojournal.com/article/cardano-opens-50-000-developer-bounty-program-alongside-20-000-hackath), [github.com/input-output-hk/cardano-init](https://github.com/input-output-hk/cardano-init), [github.com/input-output-hk/contracts-library](https://github.com/input-output-hk/contracts-library)

---

## 1. Official Event Logistics & Rules [VERIFIED FACT]

| Parameter | Official Requirement |
| :--- | :--- |
| **Event Name** | Cardano DevX Hackathon — "Build DeFi on Cardano" |
| **Sponsor / Operator** | Sponsored by **IOG Singapore Pte. Ltd.**; Operated by **Always True** |
| **Format & Capacity** | Fully online; capped at **50 participants** (every application reviewed via Luma: `luma.com/nbz5nwo6`) |
| **Hackathon Period** | **Dec 10, 2026 (12:00 UTC)** to **Dec 14, 2026 (12:00 UTC)** |
| **Submission Deadline** | **Dec 13, 2026 at 18:00 UTC** (78 hours from kickoff). Post-deadline commits are NOT considered. |
| **Submission Deliverable** | Public GitHub repository emailed to `contact@alwaystrue.io`. `README.md` must list all team members and give a project overview. |
| **Mandatory Interviews** | At least one team member completes a **recorded interview with Always True** (Dec 10–13, conversational, not an exam). Shortlisted teams present on a **live video call on Dec 14**. |
| **Kickoff Reveal** | *"The full project brief is revealed at kickoff"* (Dec 10, 12:00 UTC) — teams must stay modular to satisfy any kickoff-specific constraints. |
| **Eligibility** | 18+, solo or team (each team member registers individually). No prior Cardano experience required, but solid web/smart-contract skills expected. **Exclusions:** Previous winners of a Cardano-focused hackathon; residents/citizens of Singapore; sanctioned jurisdictions; employees/families of IOG & Always True. |
| **Prizes & Payout** | **1st: $10,000** (+ production-readiness support), **2nd: $6,000**, **3rd: $4,000**. Paid in ADA or Cardano stablecoin (e.g., USDCx). Winners notified by **Dec 18 (18:00 UTC)**; KYC & tax verification due **Dec 23 (12:00 UTC)**. |
| **IP Ownership** | **Team retains ownership**; grants IOG and Always True a promotional display license. |
| **Existing Code Rule** | Open-source code may be imported, but must be clearly identified: **only new functionality built for the hackathon is judged**. |

---

## 2. Official Judging Criteria [VERIFIED FACT]

Evaluated by a **panel of 1 to 3 judges selected by IOG**:

| # | Official Criterion | Official Description | Estimated Weight [INFERENCE — MEDIUM CONFIDENCE] |
| :--- | :--- | :--- | :--- |
| **01** | **Technical execution** | Architecture, code quality, and engineering | **25%** |
| **02** | **Innovation** | How new the idea is, and how well it applies in the real world | **20%** |
| **03** | **Completion** | Is the project complete? | **20%** |
| **04** | **Security** | Is the protocol secure? | **20%** |
| **05** | **Tools** | Does the protocol use `cardano-init` and `ContractsLibrary` correctly? | **15%** |

*(Note: Official percentage weights are not published on `alwaystrue.io/hackathon`; the above weights are clearly labeled inferences based on the event's DevX mission and Always True's audit-first DNA.)*

---

## 3. Deep Dive: Mandatory Tooling (`cardano-init` & `ContractsLibrary`) [TECHNICAL DOCUMENTATION]

### 3.1 `cardano-init` (`github.com/input-output-hk/cardano-init`)
- **What it is:** Rust-based CLI ("Go from zero to a running Cardano protocol in one command", Apache-2.0) that scaffolds a wired-together monorepo with 21 registered tools across 5 roles: `on-chain`, `off-chain`, `devnet`, `infrastructure`, `formal-methods`.
- **Standard Command:**
  ```bash
  cardano-init --name my-protocol --on-chain aiken --off-chain meshjs --devnet yaci
  ```
- **Generated Monorepo Structure:**
  - `on-chain/` — Validators (Aiken smart contracts)
  - `off-chain/` — Transaction builders (MeshJS / Tx3 / PyCardano)
  - `devnet/` — Local chain for integration testing (Yaci DevKit)
  - `blueprint/` — Shared CIP-57 contract interface (`plutus.json`)
  - `spec/` — Protocol specification
  - `AGENTS.md` — Context file designed specifically for AI coding agents
  - `justfile` — Unified task runner (`just build`, `just test`, `just clean`)
- **Built-in Diagnostics:** `cardano-init doctor` checks toolchains and prints exact install/upgrade commands; `cardano-init table` lists tool IDs; `add`/`remove` swap tools safely under git diff.
- **How NOT to fail with `cardano-init`:** Every generated stack ships a worked **gift-card** example. Leaving gift-card remnants or building a thin wrapper around the gift-card template will immediately score poorly on Innovation and Technical Execution.

### 3.2 `ContractsLibrary` (`github.com/input-output-hk/contracts-library`)
- **What it is:** Cardano's OpenZeppelin equivalent, owned by Always True for IOG (Apache-2.0). Ships complete use-case contracts with:
  1. `onchain/` — Aiken workspace (`lib/<contract>/`, `validators/`)
  2. `offchain/` — MeshJS (`offchain/meshjs/`) and Tx3 (`offchain/tx3/`) builders
  3. `docs/` — PRD, `ARCHITECTURE.md` (composability rules), per-contract spec/design/usage
  4. `formal/` — Machine-checked **Lean 4** proofs (Lean-Blaster / Z3) covering completeness, soundness, robustness
- **Layered Consumption Model (Use / Compose / Fork):**
  - **Use:** Parameterize and deploy a finished contract.
  - **Compose (HIGHEST SIGNAL FOR JUDGES):** Import parameterized on-chain predicates from `onchain/lib/` and off-chain helpers to build a **new higher-order DeFi protocol**.
  - **Fork:** Copy and adapt modules with clear attribution.
- **Mandatory Composability Rules:** Library validators assert **only** properties of their own UTxOs, their authorization, and related UTxOs. They **never** assert total transaction input/output counts, total value moved, or the exact set of signatories.

---

## 4. What Separates a Toy Demo from a "Mainnet-Credible" Protocol [INFERENCE — HIGH CONFIDENCE]

| Dimension | Toy Hackathon Prototype (Loses) | Mainnet-Credible Protocol (Wins) |
| :--- | :--- | :--- |
| **State Model** | Global singleton UTxO with contention & no min-ADA / unbounded datum bounds | Per-position isolated UTxOs, strict value/datum bounds, deterministic fee/min-ADA accounting |
| **Security** | Happy-path tests only; claims "secure" without threat model | Explicit `THREAT_MODEL.md` + adversarial Aiken tests proving exploit attempts fail (mapped to Cardano Portal IDs) |
| **Admin Trust** | Admin key can pause, drain, or brick user withdrawals | Malicious-operator-safe exit: active user funds remain 100% recoverable even if global settings are deleted |
| **Tooling Usage** | Modifies gift-card template slightly; ignores `ContractsLibrary` composability | Clean `cardano-init` monorepo (`just test` passes green) + genuine multi-predicate composition of `ContractsLibrary` |
| **Honesty** | Claims "ready for mainnet today" | Clear separation of hackathon-complete prototype vs. pre-mainnet audit/verification checklist |
