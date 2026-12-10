# Organizations Intelligence Report

**Research Date:** December 6, 2026  

---

## 1. Decision-Making & Governance Structure of the Hackathon

| Organization | Verified Role | Actual Decision-Making Power | Primary Source |
| :--- | :--- | :--- | :--- |
| **IOG Singapore Pte. Ltd. (Input Output Global)** | Financial Sponsor & Judge Selector | **Primary Decision-Maker** — funds the $20K hackathon + $50K DevX bounty pool, selects the 1–3 judge panel, approves payouts, owns `cardano-init` & `contracts-library` GitHub repos. | [alwaystrue.io/hackathon](https://alwaystrue.io/hackathon), [Cardano Forum #158608](https://forum.cardano.org/t/cardano-weekly-opportunities-participation-8-november-30-2026/158608) |
| **Always True (`alwaystrue.io`)** | Hackathon Operator, Lead Tooling Author, Interviewer | **Operational & Technical Gatekeeper** — screens the 50 participant slots, conducts recorded team interviews, owns `ContractsLibrary` delivery for IOG, runs post-hackathon production support. | [alwaystrue.io](https://alwaystrue.io/), [alwaystrue.io/case-studies/contracts-library](https://alwaystrue.io/case-studies/contracts-library) |
| **Delta Lab** | Co-operator of the companion Cardano DevX Bounty Program | **Adjacent DevX Operator** — co-operates the $50K bounty program (Nov 2026–Feb 2027) with Always True; not listed as a direct operator of the hackathon itself. | [Cardano Journal (Dec 2, 2026)](https://cardanojournal.com/article/cardano-opens-50-000-developer-bounty-program-alongside-20-000-hackath) |
| **TxPipe** | Ecosystem Infrastructure Partner / Historical Audit Client | **Indirect Ecosystem Influence** — Always True audited TxPipe's GitHoney and Asteria; TxPipe is an active Cardano ecosystem infrastructure partner. | [alwaystrue.io/case-studies/githoney](https://alwaystrue.io/case-studies/githoney), [index80.com/projects/txpipe](https://index80.com/projects/txpipe/) |

---

## 2. Organizational Profiles

### 2.1 Always True (`alwaystrue.io`)
- **Identity [VERIFIED FACT]:** Cardano smart contract security auditing and product engineering firm ("Security and engineering for the Cardano ecosystem"). Team has been building on Cardano since 2021.
- **Core Practices [VERIFIED FACT]:**
  1. *Security Audits*: Systematic validator review enumerating all execution paths and adversarial transactions; severity-rated findings, reproductions, remediation guidance, before/after execution budget optimization.
  2. *Product Engineering*: Idea-to-mainnet protocol delivery (product definition, protocol design, validators + dApp, unit/integration/property testing, testnet/mainnet deployment).
  3. *Team Augmentation*: Embedded senior eUTxO engineers.
  4. *Open Source*: Upstream contributions and public-good tooling.
- **Verified Track Record [VERIFIED FACT]:**
  - **ContractsLibrary (for Input Output, 2026):** Owns the project for IOG, delivering five standardized, composable Aiken + MeshJS/Tx3 + Lean 4 contracts to a ready-to-audit bar by November 2026 (Apache 2.0).
  - **GitHoney Audit (TxPipe, May 29, 2025):** 21 findings including 3 critical (`GH-001` Multiple bounty satisfaction, `GH-002` Resin instead of honey / dummy token bypass, `GH-003` Fatal exception on initialization) and 1 major (`GH-101` Honey-lock).
  - **Asteria Audit (TxPipe):** 9 findings including 2 critical vulnerabilities allowing prize pool drainage.
- **Engineering Philosophy [VERIFIED FACT]:**
  - *"Validators must compose"*: Never assert global tx shape (total inputs/outputs, exact signatories, total value moved).
  - *"Developer experience over cost, security over everything."*
  - *"Specification is the source of truth"*: Code is correct only insofar as it satisfies the decoupled spec and invariants.
  - *"Malicious-operator-safe exit"*: Explicitly commended GitHoney because even if the operator deletes global Settings, honest users can still recover locked funds.

### 2.2 Input Output Global (IOG / IOG Singapore Pte. Ltd.)
- **Identity [VERIFIED FACT]:** Founding engineering organization behind Cardano. Sponsor of both the Cardano DevX Hackathon ($20K) and Cardano DevX Bounty Program ($50K) through IOG Singapore Pte. Ltd.
- **GitHub Repositories Owned for This Event [VERIFIED FACT]:**
  - `github.com/input-output-hk/cardano-init` (Rust CLI scaffolding complete Cardano protocol monorepos with CIP-57 blueprints, `just` workflows, and `AGENTS.md` for coding agents).
  - `github.com/input-output-hk/contracts-library` (Cardano's OpenZeppelin equivalent: Aiken + MeshJS/Tx3 + Lean 4 proofs).
- **Strategic Objective [HIGH-CONFIDENCE INFERENCE]:** Prove that developers *without* years of Plutus/Haskell experience can go from zero to a secure, composable DeFi protocol in days using the new 2026 Cardano DevX stack (`Developer Portal` -> `cardano-init` -> `ContractsLibrary`).

---
