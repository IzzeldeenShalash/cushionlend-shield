# Security Architecture, eUTxO Engineering & Economic Threat Model

**Research Date:** December 6, 2026  
**Primary Security Reference:** [Cardano Developer Portal — Vulnerability Reference (Updated July 30, 2026)](https://developers.cardano.org/docs/developers/curriculum/smart-contracts/security/vulnerabilities/overview/) & [Always True GitHoney Audit (May 29, 2025)](https://alwaystrue.io/case-studies/githoney)

---

## 1. Cardano Developer Portal Vulnerability Matrix (CushionLend Mitigations)

| Vulnerability Class | Portal Stable ID | Attack Vector Against CushionLend | On-Chain Architectural Mitigation | Adversarial Test Case |
| :--- | :--- | :--- | :--- | :--- |
| **Double Satisfaction** | `double-satisfaction` | Borrower repays two loans to the same lender in 1 transaction using only 1 repayment output. | Every repayment output MUST carry `InlineDatum(LoanSettlementTag(loan_id))` where `loan_id` is unique per loan. Validator asserts existence of an output matching *its own* `loan_id`. | `test_reject_double_satisfaction_two_loans_one_output` |
| **Missing UTxO Authentication** | `missing-utxo-authentication` | Attacker sends a forged `LoanDatum` UTxO to `loan_vault` without minting an authentic `LoanAuth` token to spoof protocol state. | `loan_vault` rejects any UTxO lacking exactly 1 `LoanAuth` token from `loan_mint` whose `asset_name == datum.loan_id`. | `test_reject_unauthenticated_fake_loan_utxo` |
| **Time Handling** | `time-handling` | Attacker submits infinite validity range `[−∞, +∞]` to bypass `maturity_slot` or distort loan duration at origination. | `AcceptOffer` requires finite `upper_bound <= offer_expiry_slot` and bounded range width. `RepayLoan` checks `upper_bound < maturity_slot`. `ClaimDefault` checks `lower_bound > maturity_slot`. | `test_reject_unbounded_validity_interval` & `test_reject_repay_at_exact_maturity` |
| **Token Security** | `other-token-name` | Attacker mints extra tokens under `loan_mint` policy in the same `AcceptOffer` tx to forge future loans (`GH-001` pattern). | `loan_mint` inspects the *entire* flattened mint list for `own_policy_id` and asserts length == 1 with exact `(loan_id, 1)` on mint or `(loan_id, -1)` on burn. | `test_reject_extra_token_name_mint` |
| **Dummy Asset Bypass** | *(GitHoney `GH-002`)* | Attacker pays repayment or locks collateral using a worthless token instead of exact `principal_asset` / `collateral_asset`. | Exact `(policy_id, asset_name)` quantity lookup via `assets.quantity_of(output.value, asset.policy_id, asset.asset_name) >= required_amount`. | `test_reject_worthless_dummy_token_repayment` |
| **Resource Exhaustion** | `unbounded-value`, `unbounded-datum`, `unbounded-inputs`, `utxo-contention` | Attacker stuffs 100 garbage tokens into a `loan_vault` UTxO making it unspendable, or competes on a shared UTxO. | Zero global singleton UTxO (100% isolated loans -> zero `utxo-contention`). Fixed-size flat datums (no lists/maps). `AcceptOffer` caps max distinct asset types on `loan_vault` output (`<= 3`: ADA + collateral + `LoanAuth`). | `test_reject_unbounded_value_token_stuffing` |
| **Unchecked Inputs** | `missed-input` | If withdraw-zero batching is added later, an unvalidated script input slips past the global validator. | Core V1 validates per-UTxO directly without relying on unindexed global redeemers; any future withdraw-zero extension binds exact input indices. | `test_reject_missing_burn_on_repay` |
| **Staking & Certificates** | `insufficient-staking-control`, `certificate-deregistration` | Franken-address redirects borrower's ADA staking rewards while locked in `loan_vault`, or attacker deregisters a staking script. | `loan_vault` explicitly constrains/preserves approved staking credential or uses pure script payment credential; no unguarded staking certificate path. | `test_reject_unauthorized_staking_credential_redirect` |
| **Admin Lock-In** | *(GitHoney `GH-101`)* | Malicious or defunct admin deletes global fee/settings UTxO, permanently freezing active loans. | **Zero runtime dependency on any global Settings UTxO.** `fee_amount_snapshot` and `fee_recipient` are immutably copied into `LoanDatum` at origination. | `test_repay_and_claim_succeed_with_no_admin_utxo` |

---

## 2. Cardano-Specific eUTxO Engineering Considerations

1. **Deterministic Execution Budgets (ExUnits):** Flat datums and local-only `ContractsLibrary` predicates keep CPU/memory budgets well below Cardano's per-tx limits (even when composing 2–3 loans in a single tx).
2. **Min-ADA Accounting:** Every `offer_vault` and `loan_vault` UTxO explicitly tracks min-ADA separately from `principal_amount` / `collateral_amount` so closing a loan returns the exact min-ADA deposit to the party who funded it.
3. **Reference Scripts (CIP-33):** For Preview Testnet and Mainnet, deploy `offer_vault`, `loan_vault`, and `loan_mint` as **reference scripts** so user transactions do not pay script-size inclusion fees on every interaction.
4. **CIP-57 Blueprints:** All datums and redeemers compile cleanly into `blueprint/plutus.json`, ensuring strict type alignment between Aiken validators and MeshJS off-chain builders.

---

## 3. Economic Threat Model & Failure Scenarios

| Economic Risk | Analysis | Protocol Mitigation |
| :--- | :--- | :--- |
| **Collateral Crash Below Principal Value** | If ADA crashes 60% during a 30-day loan, borrower rationally defaults and keeps USDCx. | **Explicitly priced & isolated:** Lender chooses LTV, duration, and fixed interest rate upfront. Loss is strictly contained to that individual lender's UTxO—**never socialized** to other lenders. |
| **Flash-Loan / Oracle Manipulation** | Attacker manipulates DEX spot price to trigger unfair liquidations. | **Structurally impossible:** Core CushionLend uses **zero price oracles** and **zero mid-term liquidations**. |
| **Bank-Run / Liquidity Freeze** | Mass withdrawals drain a shared lending pool. | **Structurally impossible:** There is no shared pool. Unmatched offers can be canceled instantly by lenders; active loans settle deterministically at maturity. |
| **Offer Sniping / Griefing** | Borrower accepts a stale offer after ADA drops 30% because lender forgot to cancel. | Every `OfferDatum` mandates a finite `offer_expiry_slot` (default 24h–72h), automatically expiring stale offers on-chain. |
| **Fee-Extraction / Rounding Drift** | Integer division rounding causes 1-unit shortfall or fee evasion. | `repayment_amount` and `fee_amount_snapshot` are precomputed integers locked into `LoanDatum` at origination; no runtime division inside `loan_vault`. |

---

## 4. Testing & Verification Pyramid

1. **Unit Tests (`aiken check`):** Happy paths + boundary tests for every redeemer (`Fill`, `Cancel`, `Repay`, `ClaimDefault`).
2. **Adversarial Exploit Suite (`aiken check`):** Dedicated failing-transaction tests reproducing every vulnerability in Section 1 above.
3. **Property-Based / Fuzz Tests (Aiken Fuzzers):** Generate randomized valid/invalid amounts, slot ranges, and multi-asset values to assert conservation of value and zero unauthorized collateral release.
4. **Local Devnet Integration Tests (`just test` on Yaci DevKit):** Full multi-wallet transaction lifecycle executed against a real local Cardano ledger.
5. **Pre-Mainnet Formal Verification (Post-Hackathon):** Port `spec/PROTOCOL_SPEC.md` invariants into **Lean 4** (matching `ContractsLibrary`'s `formal/` pipeline) to machine-check soundness, completeness, and robustness.
