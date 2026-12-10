# Deep Dive: Relevant Cardano Protocols, Audits & `ContractsLibrary` Projects

**Research Date:** December 6, 2026  

This document goes beyond TVL numbers to examine the **actual smart-contract architectures, concurrency patterns, and known vulnerabilities** of the protocols most relevant to **CushionLend** and the **Always True / IOG** judges.

---

## 1. Relevant Cardano Lending Protocols (How They Actually Work)

### 1.1 Liqwid Finance (Pooled Money Market — $4.93M TVL, -47.98% 30d)
- **Architecture:** Pooled liquidity markets using **off-chain batchers**, **qTokens** (interest-bearing receipt tokens like `qADA`), **oracles** (Pyth / Orcfax), and **Agora** (DAO governance via `LQ`).
- **How it handles eUTxO concurrency:** Users do not spend the pool UTxO directly; they submit order UTxOs to a queue, and off-chain **batchers** aggregate multiple deposits/borrows/liquidations into a single atomic transaction against the pool validator.
- **Why CushionLend is different:**
  - Liqwid requires **batchers** (centralization/fee/latency layer), **oracles** (price feed risk), and **pooled bad-debt socialization** (lenders absorb losses if liquidations lag during fast ADA drops).
  - CushionLend uses **zero pools, zero batchers, and zero oracles**—each loan is an isolated UTxO with deterministic fixed-term settlement.

### 1.2 FluidTokens (P2P & Static Pools — $1.82M TVL, -25.33% 30d)
- **Architecture:** Supports NFT-backed P2P loans, bridged asset collateral, and **Static Lending Pools** where lenders mint a unique `poolId` + **`PoolManager` token** to fund a pool UTxO that borrowers draw from.
- **Liquidations:** Relies on **decentralized liquidation bots** competing off-chain to execute overdue liquidations or compounding, verified by the validator.
- **Why CushionLend is different:**
  - CushionLend is built natively on **`cardano-init` + `ContractsLibrary`** (Plutus V3 Aiken with `ARCHITECTURE.md` composability rules and `LoanSettlementTag` anti-double-satisfaction datums) rather than bespoke legacy/pool-manager patterns, and requires no external bot infrastructure for core settlement.

### 1.3 Lenfi (V1 P2P -> V2 Isolated Pools — $82.7K TVL, -36.97% 30d)
- **Architecture:**
  - **V1:** Pure P2P—borrower locks collateral in a "Loan Request" UTxO, lender fulfills it into an active "Loan" UTxO; debt positions are represented as **tokenized Debt Bond NFTs** (transferable debt ownership).
  - **V2:** Moved to **isolated pool markets** (each pool has its own script UTxO so a bad-debt event in one pool cannot drain others), using UTxO splitting (fan-out) and batchers for concurrency.
- **What we learn from Lenfi:** Isolated risk containment works on eUTxO, and **tokenized position NFTs** (`LenderReceipt` / `BorrowerReceipt`) are a clean eUTxO primitive for transferable credit positions.

### 1.4 Yamfore (No-Margin-Call Lending — $32.5K TVL, -38.35% 30d)
- **Architecture:** Built in **Aiken** on Cardano eUTxO with a "borrow-first" model: **no margin calls, no automated liquidations, indefinite loan terms, and no ongoing interest repayments** (with `$CBLP` governance token and Catalyst-funded V1 audit).
- **What we learn from Yamfore:** Confirms strong ecosystem appetite for **liquidation-free, oracle-free lending** on Cardano. CushionLend improves on this by using **fixed-term maturities** (so lenders have a deterministic exit date and don't lock capital indefinitely) and **zero governance/speculative token**.

---

## 2. Always True's Audited Aiken Projects (What the Judges Look For)

Always True audited two flagship **TxPipe** Aiken protocols. Their exact findings show what the judges will test first in our code:

### 2.1 GitHoney (On-Chain GitHub Bounty Escrow — 21 Findings: 3 Critical, 1 Major)
- **`GH-001` (Critical — Multiple Bounty Satisfaction):** `BountyId` token names were not enforced to be unique, letting an attacker merge two bounties with the same name or mint duplicate tokens to drain balances.
  - *CushionLend defense:* `loan_mint` derives `loan_id = blake2b_256(serialise(offer_output_ref))` and asserts the flattened mint list for `own_policy_id` has length `1` with quantity `1` (mint) or `-1` (burn).
- **`GH-002` (Critical — Dummy Token / "Resin Instead of Honey"):** Reward check accepted *any* non-zero value, letting attackers satisfy payouts with worthless custom tokens.
  - *CushionLend defense:* Exact `assets.quantity_of(output.value, asset.policy_id, asset.asset_name) >= required_amount`.
- **`GH-003` (Critical — Fatal Exception on Initialization):** Settings NFT was routed to an always-fails validator, bricking initialization.
- **`GH-101` (Major — Honey-Lock / Admin Lock-In):** Deleting global Settings froze contributor funds. Always True praised TxPipe for fixing this so users can recover funds even if Settings is deleted.
  - *CushionLend defense:* Zero runtime dependency on any global Settings UTxO; fee parameters are snapshotted into `LoanDatum` at origination.

### 2.2 Asteria (eUTxO Bot Challenge — 9 Findings: 2 Critical, 2 Major)
- **`AST-001` (Critical — Leaking Admin Tokens):** Validators checked *at least* 1 admin token instead of *exact* token counts, letting surplus admin tokens leak to a player's wallet and drain the prize pool.
- **`AST-002` (Critical — Pirate Ships):** Validators checked policy ID only, failing to distinguish *ship* tokens from *pilot* tokens.
- **`AST-101` (Major — Unlimited Fuel Minting):** Minting policy checked admin token presence in inputs without bounding minted quantity.

---

## 3. Actual Contracts Shipped in `input-output-hk/contracts-library`

Inspected directly from the cloned `contracts-library` repository (`onchain/validators/` and `docs/`):

### 3.1 Shipped On-Chain Validators (`onchain/validators/`)
1. `dao/` — DAO governance & proposal execution
2. `event_triggered_assets.ak` — Conditional asset release
3. `linear_vesting.ak` — Time-locked linear token vesting
4. `settings/` — Protocol configuration / settings management
5. `smart_wallet/` — Pluggable script-based wallet authorization
6. `upgradeability/` — Controlled contract upgrade patterns

*(Additional exploratory/design docs in `docs/`: `order-book-distributed-swaps`, `prediction-market-conditional-token`, `prediction-market-parimutuel`.)*

### 3.2 Key Architectural Patterns from `docs/PRD.md` & `docs/ARCHITECTURE.md`
- **No Global Tx-Shape Assertions:** Validators must *never* assert total `tx.inputs` count, total `tx.outputs` count, total value moved, or exact `tx.extra_signatories` list equality.
- **Credential-Based Pluggable Authorization (`ARCHITECTURE.md` §3):** Model authorizers as a Cardano `Credential` (either PKH signature *or* script hash invoked in the same tx) so any contract composes cleanly with single keys, multisigs, DAOs, or `smart_wallet/`.
- **Three-Part Decoupling:** Every contract ships `onchain/` (Aiken), `offchain/` (MeshJS + Tx3), and `docs/<contract>/spec.md` (actions, state machine, invariants, threat model).

---

## 4. Code-Level `ContractsLibrary` Integration Guide for CushionLend

Verified directly from `contracts-library/onchain/aiken.toml`, `onchain/validators/*.ak`, and `offchain/meshjs/lib/package.json`:

### 4.1 Exact Pinned Toolchain & Packages
- **Aiken:** `compiler = "v1.1.24"`, `plutus = "v3"`
- **Aiken Dependencies (`aiken.toml`):**
  - `input-output-hk/contracts-library-aiken` (`v0.1.0`) — the reusable Aiken logic package imported by all reference validators
  - `aiken-lang/stdlib` (`v4.0.0`)
  - `aiken-lang/fuzz` (`v3.0.0`) — property-based testing
- **Off-Chain MeshJS:** `@contracts-library/meshjs` (`v0.1.0`), Node `>=22`, `@meshsdk/core ^1.9.1`, `vitest ^5.1.0`

### 4.2 Exact Modules CushionLend Should Compose Directly
1. **`contracts_library/authorization.{is_authorized}`** (used in `smart_wallet.ak`):
   - Call `authorization.is_authorized(cred, self.extra_signatories, self.withdrawals)` instead of checking `list.has(tx.extra_signatories, pkh)`.
   - **Upgrade to CushionLend:** Store `lender_auth: Credential` and `borrower_auth: Credential` in `OfferDatum`/`LoanDatum` so lenders and borrowers can seamlessly be single keys, multisigs, DAOs, or a `ContractsLibrary` `smart_wallet`!
2. **`contracts_library/settings/reference`** (used in `settings.ak`):
   - Delayed two-step governance (`propose_auth`, `apply_auth`, `apply_delay`) for optional protocol fee configuration, read via reference input at `AcceptOffer` and snapshotted into `LoanDatum` so active loans remain 100% repayable/claimable even if settings are deleted.
3. **`contracts_library/withdraw_zero.{accept_registration}`** (used in `event_triggered_assets.ak`):
   - Standard `publish` handler preventing `certificate-deregistration` attacks on any withdraw-zero script.
4. **Live Cross-Contract Composition Demo with `smart_wallet` (`smart_wallet.ak`):**
   - `smart_wallet` ships built-in withdrawal guards (`lovelace_spending_limit`, `spending_window`, `asset_allow_list`, `recipient_datum_check`).
   - **Judge-Winning Demo Idea:** Show a DAO/treasury `smart_wallet` (from `ContractsLibrary`) atomically funding a **CushionLend** `USDCx` loan offer in a single composed transaction—proving real end-to-end composability with Always True's own contracts.

