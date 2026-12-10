# Mainnet Readiness Assessment & Practical Launch Checklist

**Research Date:** December 6, 2026  

> **Honesty Statement:** A protocol that compiles in Aiken and passes local Yaci devnet or Preview testnet tests is **NOT** mainnet-ready. No protocol built during a 78-hour hackathon should be represented as audited or safe for real user funds.

---

## 1. Four-Tier Mainnet Readiness Checklist

### Tier 1: Required Before Any Mainnet Deployment (Hard Blockers)
- [ ] **Frozen Formal Specification:** Complete, unambiguous state-transition spec, invariants, and threat model in `spec/`.
- [ ] **100% Adversarial & Property Test Coverage:** All Cardano Developer Portal vulnerability classes tested with negative/exploit assertions and Aiken property fuzzers.
- [ ] **Independent Third-Party Security Audit:** Full line-by-line validator and off-chain audit by a reputable eUTxO security firm (e.g., Always True, Anastasia Labs, Vacuumlabs, TxPipe security partners) with all Critical/Major findings remediated and re-verified.
- [ ] **Immutable Reference Script Deployment Verification:** Publish CIP-33 reference scripts on Mainnet and verify exact script hashes against reproducible builds (`aiken.toml` compiler pinned).
- [ ] **Zero-Admin-Lock-In Verification:** Confirm mathematically and via test that deleting or ignoring any off-chain/admin infrastructure cannot freeze active user loans.
- [ ] **Clear Risk Disclosures:** Prominent UI disclosures stating fixed-term default mechanics (lender bears tail collateral risk if collateral drops below principal; borrower forfeits collateral permanently if repayment misses `maturity_slot`).

### Tier 2: Required Before Accepting Meaningful User Funds (TVL > $50K)
- [ ] **Machine-Checked Formal Proofs (Lean 4):** Discharge core soundness and value-conservation theorems in `formal/` following `ContractsLibrary`'s Lean-Blaster / Z3 pipeline.
- [ ] **Public Incentivized Bug Bounty:** Active Immunefi / Hats / Cardano DevX-style bug bounty program covering on-chain validators and off-chain tx builders.
- [ ] **Real-Time On-Chain Monitoring & Alerting:** Oura / Scrolls / Dolos indexer streaming all `loan_vault` and `loan_mint` transactions with automated PagerDuty/Discord alerts for anomalous mints, failed tx spikes, or unexpected script address activity.
- [ ] **Canary / Soft-Launch Exposure Caps:** UI-level max loan size caps during initial 30-day mainnet soak period (while keeping on-chain contracts permissionless and non-custodial).
- [ ] **Multi-Sig Treasury Key Management:** Hardware-wallet M-of-N multisig (e.g., 3-of-5) for any optional protocol fee recipient address.

### Tier 3: Required for Long-Term Mainnet Operation
- [ ] **Incident Response & Communication Playbook:** Pre-drafted runbooks for UI takedown (if frontend compromised), wallet compatibility breakages, and Cardano hard-fork transitions (e.g., Dijkstra era / Ouroboros Leios).
- [ ] **Non-Breaking Upgrade Policy:** Because eUTxO validators are immutable by hash, new versions deploy to *new* script addresses (`V2`) while `V1` remains 100% operational until all existing fixed-term loans naturally mature—zero forced migrations.
- [ ] **Redundant Infrastructure:** Multi-provider off-chain failover (Blockfrost + Koios + self-hosted Dolos/Ogmios) so users can always construct repayment transactions even if one API provider goes down before `maturity_slot`.
- [ ] **Open-Source CLI Escape Hatch:** Standalone open-source CLI tool allowing any borrower or lender to repay/claim directly against a local node or Koios if the main web UI goes offline.

### Tier 4: Optional Post-Launch Enhancements
- [ ] **Secondary Market for Receipt NFTs:** Allow lenders to sell `LenderReceipt` NFTs (tradable fixed-income positions) via ClearPool OTC intents.
- [ ] **Loan Refinancing / Rollover:** Single-transaction atomic refinance from an expiring loan into a new lender offer.
- [ ] **CIP-113 Programmable Token Collateral Support:** Support compliant RWA/stablecoin collateral standards once finalized.

---

## 2. What Can vs. Cannot Be Achieved in the 78-Hour Hackathon

| Achievable in 78 Hours (Dec 10–13) | NOT Achievable in 78 Hours (Must Be Honest With Judges) |
| :--- | :--- |
| Full `cardano-init` + `ContractsLibrary` monorepo (`just test` green) | Independent third-party security audit |
| Working Aiken V3 validators + CIP-57 blueprint + MeshJS builders | Complete Lean 4 machine-checked proofs for all new validators |
| Comprehensive unit, property, and adversarial exploit test suite | Multi-month economic stress-test & live mainnet TVL soak |
| Live Yaci Devnet + Preview Testnet deployment + CIP-30 UI | Production 24/7 redundant indexing & incident response ops |
| Complete Threat Model, Spec, and Mainnet Readiness Roadmap | Live Mainnet deployment with real user funds |
