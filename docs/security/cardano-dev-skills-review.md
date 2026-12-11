# Smart-contract review with the cardano-dev-skills `review-contract` skill

| | |
| --- | --- |
| Skill | `review-contract` from [cardano-dev-skills](https://github.com/cardano-foundation/cardano-dev-skills), pinned commit `93a7eb7d4bac9b14119187605ea42586e6b389c3` (`SKILL.md`, `references/vulnerability-checklist.md` with 33 classes, `references/design-and-operational-risks.md`) |
| Scope | Deployment / readiness framing, so both passes ran and are kept apart: (1) the full 33-class vulnerability checklist, (2) the design and operational pass |
| Reviewed source | `on-chain/validators/offer_vault.ak` (`shield`: spend + mint), `on-chain/validators/programmable_vault.ak` (`programmable_vault`, `programmable_economics`, `programmable_refinance`), `on-chain/validators/programmable_adapter.ak` (`one_shot_authority`, `immutable_transfer`) and every `on-chain/lib/shield/*.ak` module they use. `on-chain/validators/giftcard.ak` is the cardano-init scaffold example: not deployed, reviewed briefly and labelled as such. The other files in `on-chain/validators/` (`agreement_auth.ak`, `agreement_vault.ak`, `assignment.ak`, `default_claim.ak`, `partial_repayment.ak`, `protected_origin.ak`, `protection_vault.ak`, `refinance.ak`) hold tests only and produce no blueprint entry. |
| Deployed identity | At review time `sha256(blueprint/plutus.json)` = `b3ebbcad…0f2f`, the digest of the earlier Preprod deployment. After the C-1 and H-1 fixes the protocol was redeployed fresh on Preprod: `deployments/preprod.json` records blueprint `f0eb4594…af75`, native LoanAuth `6b58647e…`, programmable LoanAuth `5f4ab6e0…`, and `just verify-deployment` passes against the fixed build. |
| Out of scope | Internals of `contracts_library/authorization.is_authorized` (IOG contracts-library v0.1.0; the organizers confirmed it needs no re-testing) and of the pinned CIP-113 core. Only how Shield calls them was reviewed. Off-chain code was read only where an on-chain rule depends on it (checklist #20). |

This is an AI-assisted review that follows the skill's workflow and checklist. It is not an audit. It reads the code against the master specification (`MCP.md`), `spec/PROTOCOL_SPEC.md`, `spec/DECISIONS.md`, `spec/LIBRARY_INTEGRATION.md` and `spec/THREAT_MODEL.md`. The two findings above Info were also reproduced as Aiken unit tests in a scratch copy of `on-chain/` outside the repository (see the appendix). They were not reproduced on a ledger. No project file other than this report was changed.

## Contract summary (skill step 1)

- **`offer_vault.shield`** is a multi-purpose validator with one applied parameter, `DeploymentConfig`. The spend handler holds three datum roles at one enterprise address: `LendingOffer`, `ProtectionOffer` and `Agreement`. The mint handler is the LoanAuth policy (`Originate`, `Close`, `RefinanceAuth`). Agreements are authenticated by a LoanAuth token named `blake2b_256(serialise(consumed offer ref))`. Payouts are matched to unique inline `SettlementTag` datums. Other purposes fail.
- **Programmable lane (CIP-113).** Vault UTxOs sit at the CIP-113 base payment script with stake credential `Script(programmable_vault)`. CIP-113 accepts a script owner when that script's withdrawal is in the transaction (pinned `cip113-programmable-tokens` `programmable_logic/owner.ak`, `authorised_stake_cred`). `programmable_vault.withdraw` is therefore the owner check. It forwards the Shield rules to the pinned `programmable_economics` or `programmable_refinance` withdraw-zero delegate, which rebuilds a "logical" transaction (`lib/shield/programmable_adapter.ak` `logical_transaction`) and runs the native rules on it.
- **`programmable_adapter`**: `one_shot_authority` (withdraw needs a nonce input) and `immutable_transfer` (the transfer module for the principal; no mint, no freeze).

## Findings

| Severity | Count |
| --- | --- |
| Critical | 1 |
| High | 1 |
| Medium | 0 |
| Low | 0 |
| Info | 1 |

### [Critical] C-1: The programmable economics and refinance delegates validate whichever vault their redeemer names

**Status: fixed and redeployed.** The vault now requires the delegate's withdrawal redeemer to name its own script hash (`programmable_vault.ak`); four regression tests reproduce the attack and fail without the pin. The fixed scripts are live in `deployments/preprod.json`.

**Location**: `on-chain/validators/programmable_vault.ak:44-65` (vault `withdraw` checks only that the delegate withdrawal is present), `on-chain/validators/programmable_vault.ak:77-80` and `:125-138` (delegates take `policy: ScriptHash` from their own redeemer and validate `logical_transaction(tx, config, policy, …)`), `on-chain/lib/shield/programmable_adapter.ak:41-50` (only inputs at `vault_address(policy, custody)` are validated)

**Pattern**: #13 Withdrawal Validation Bypass (Withdraw-Zero). The delegate is pinned by hash, but what it validates is not. The same root cause also appears as #7 (a redeemer value is trusted), #25/#29 (the check that should run never covers the real vault inputs) and #20 (only the off-chain builder sets the right value: `off-chain/src/tx/programmable/vault.ts:298-300`, `economics: mesh(scriptHash)`).

**Description**: `programmable_vault` cannot be a parameter of its own delegates, because its hash depends on theirs. So each delegate receives the vault hash as its withdraw redeemer. `programmable_vault.withdraw` runs for every spend of a vault UTxO. It checks that withdrawals from `economics`/`refinance`, `custody.global`, `custody.transfer` and `custody.module` are present, but it never checks the delegate's redeemer. The delegate then validates the inputs at `vault_address(X, custody)` for whatever `X` the transaction builder supplies. If `X` is an attacker's always-true stake script, the real vault inputs are never examined.

Concrete transaction (no victim signature):

1. Register an always-true stake script `X` (refundable deposit). Create one decoy UTxO at the CIP-113 base address with stake `Script(X)` and an inline `LendingOffer` datum naming the attacker as lender.
2. Spend the decoy together with any number of real vault UTxOs: lending offers (principal and deposit), protection offers (reserve) or agreements (collateral ADA, reserve, LoanAuth).
3. Withdrawals: `Script(programmable_vault)` (any `VaultActions`, for example `[]`), `Script(X)` with actions `[(decoy_ref, CancelLender)]`, `Script(economics)` with redeemer `X`, plus the global, transfer and module zero withdrawals that every honest spend also carries.
4. Outputs: the decoy's tagged cancellation refund to the attacker, and the victims' principal to a CIP-113 holder address keyed by the attacker's key. CIP-113 only keeps programmable tokens at the base payment script. ADA and LoanAuth can go anywhere.

`programmable_vault.withdraw` passes. The economics delegate passes because it sees only the decoy. The CIP-113 owner check for the real inputs is satisfied by the presence of the vault withdrawal. Setting `Refinance` in the vault's actions routes the same bypass through `programmable_refinance`.

**Impact**: Anyone can take every UTxO held by the programmable vault: lender principal and deposits, protector reserves, borrower collateral and deposits. They can also move LoanAuth tokens out of the vault. The protocol's exits for the programmable lane stop meaning anything. The native lane (`offer_vault.shield`) is not affected. Reproduced in a scratch Aiken test (appendix, `review_c1_economics_redeemer_not_pinned`). Both handlers accept the theft transaction. A control confirms the same transaction fails when the delegate redeemer is the real vault hash.

**Recommendation**: In `programmable_vault.withdraw`, bind the delegate's scope to the vault itself. Take the vault's own hash from the `credential` argument (`expect Script(own) = credential`) and require `pairs.get_first(tx.redeemers, Withdraw(Script(delegate))) == Some(own as Data)`, for whichever delegate is selected. This is the `validate_withdraw` pattern in the bundled `aiken-design-patterns/lib/aiken-design-patterns/stake-validator.ak`. Add negative Aiken tests for the programmable handlers. At review time no Aiken test called `programmable_vault`, `programmable_economics` or `programmable_refinance`; coverage was the programmable-lane devnet matrix (`tests/e2e/cip113`), which had no wrong-delegate-scope case. The deployed Preprod scripts cannot be patched in place. The fix changes the vault hash and therefore needs a new programmable deployment.

### [High] H-1: On the programmable lane, a payout address with a stake key can never be paid in principal, so a lender can block repayment and claim the collateral

**Status: fixed and redeployed.** Every owner in a programmable vault output datum must be an enterprise key address (`lib/shield/programmable_owners.ak`, checked by the economics and refinance delegates); eight regression tests cover lender, borrower, protector, depositor, offer and commitment states. The fixed scripts are live in `deployments/preprod.json`.

**Location**: `on-chain/lib/shield/authorization.ak:22-33` (`valid_owner` accepts `Some(Inline(VerificationKey(_)))` stake credentials on both lanes), `on-chain/lib/shield/active_offers.ak:89-91` and `:161-163` (offers admitted with only `valid_owner`), `on-chain/lib/shield/transitions.ak:403` (assignment buyer, same check), `on-chain/lib/shield/programmable_adapter.ak:51-63` and `:78-93` (any output carrying principal must use the base payment script, and base outputs map to the enterprise address `from_verification_key(key)` only), `on-chain/lib/shield/output_tags.ak:203-205` (payouts need `output.address == obligation.address`)

**Pattern**: #23 Unpayable Address in Datum, with #20 Off-chain/On-chain Mismatch. The honest builder removes the stake credential from programmable owners (`off-chain/src/tx/offers.ts:237-247`), but the validator does not require it. `spec/PROTOCOL_SPEC.md:46` permits key/key base payout addresses for all owners. `:23` keys programmable holdings by the payment key alone. Together these lines describe an address that cannot be paid, so the specification needs the same correction as the code.

**Description**: In the logical transaction, a principal-carrying output can only appear at an enterprise key address, the logical vault, or an unchanged base address. An owner whose `payout_address` is `Address(VerificationKey(pkh), Some(Inline(VerificationKey(skh))))` can therefore never receive principal. Shield does not check this when offers are created, and acceptance (`funded_lender`, `funded_protection`) does not reject it. The accept builder (`off-chain/src/tx/accept.ts`) and the X-Ray do not warn either.

Attack: a lender posts a programmable offer with a stake key in `lender.payout_address`. Origination succeeds, because the lender is only refunded an ADA deposit there. Afterwards, Repay, Partial and Refinance all need a principal output to the lender and can never validate. Assignment needs the lender's signature. At maturity the lender claims Default. With no protectors, `DefaultProceeds` is ADA only and pays out normally (`repayment.ak:218-235`).

**Impact**: The borrower keeps the principal but loses the collateral. With the over-collateralised terms the product describes (the `MCP.md` §3.2 example uses 10,000 ADA against 1,000 principal), the lender gains about (collateral − debt). The spec's guarantee "Lender cannot unilaterally block repayment" (`MCP.md` §3.2) fails on this lane. If the loan has protectors, `DefaultProceeds` also carries principal. Default then cannot validate either, and collateral, reserves and deposits are locked until the lender co-signs an assignment. A protector with such a payout address blocks Repay and Partial in the same way, leaving the borrower only Default as an exit. A lender's or protector's own offer with such an address can never be cancelled. The native lane is not affected. Reproduced in a scratch Aiken test (appendix, `review_h1_staked_lender_payout_blocks_repay`): repayment passes for an enterprise lender payout and fails for a staked one in each of three output placements.

**Recommendation**: Require `stake_credential == None` for every owner on the programmable lane. That covers lender, protector, assignment buyer and the derived borrower, in `funded_lender`, `funded_protection` and `assignment_changes`, conditioned on `config.asset_lane == Programmable`. Alternatively, make the programmable payout match compare the payment key only. Update `spec/PROTOCOL_SPEC.md` to match. Add negative tests. Until a fixed deployment exists, have the accept and fund builders, and the X-Ray, refuse programmable offers whose owners carry a stake credential.

### [Info] I-1: Scaffold gift card, `redeem` is not bound to a specific UTxO (not deployed)

**Location**: `on-chain/validators/giftcard.ak:59-80`

**Pattern**: #1 Double Satisfaction (template risk only)

**Description**: `redeem.spend` checks only that one `token_name` token of `policy_id` is burned. It ignores its own input, datum and outputs. Every UTxO at that parameterised address is released by the single burn, to whoever builds the transaction. The `gift_card` mint is a correct one-shot policy (`:24-51`, whole-policy single-entry check, consumed `utxo_ref`).

**Impact**: None for CushionLend Shield. The gift card is in the blueprint but has no Preprod deployment. It matters only if the scaffold is copied as a template for real value.

**Recommendation**: Leave it as the devnet baseline, or note in `spec/giftcard.md` that the pattern is unsafe for more than one locked UTxO per parameter set.

## Vulnerability checklist coverage

"Native" means `offer_vault.shield`. "Prog." means the programmable lane. Test names are Aiken tests under `on-chain/` unless they are T-numbers from the MCP.md §12 test catalogue (`spec/threat-matrix.json`).

| # | Class | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Double Satisfaction | Mitigated | Each obligation is a unique inline `SettlementTag` (action, entity id, state version, role, ordinal), and out-of-scope tags fail (`output_tags.ak:120-217`). Cancellations are scoped by `agreement_id(own_ref)` (`protection_vault.ak:44-58`). Repay, Default, Partial and Assignment cap vault inputs (`agreement_auth.ak:63,83`, `repayment.ak:186`). Spend rejects non-enterprise inputs, so the count covers every spendable input (`offer_vault.ak:44`). Tests: `t44_two_inputs_cannot_share_one_refund`, `t12_t13_t14_terminal_groups_require_independent_payouts_and_input_accounting`, `tag_namespaces_preserve_cross_group_composition`; T12, T13 |
| 2 | Datum Hijacking | Mitigated | Continuing and origin outputs must equal `from_script(policy)` with no reference script (`accounting.ak:174-182`). Prog.: LoanAuth outputs only at the real vault (`programmable_adapter.ak:60`). Tests: `t05_t06_token_destination_and_initial_state_are_unique`; T05, T06 |
| 3 | Unbounded Protocol Datum | Mitigated | ≤3 protectors, ≤4 deposits, datum ≤2048 bytes (`amounts.ak:9-17`, `accounting.ak:69-71`). Tests: `bounded_ordered_auth_groups_and_datums`; T36, T50 |
| 4 | Missing Signer Checks | Mitigated (native) / Finding C-1 (prog.) | Borrower: Accept, Refinance (`agreement_vault.ak:84`), Repay and Partial (`repayment.ak:70-86`). Lender: Default. Owner: cancel (`protection_vault.ak:53`). Buyer, seller and borrower: assignment (`assignment.ak:45,64`, `repayment.ak:188`). Every other branch and `else` fail. Keys come from authenticated datums. Tests: `t18_wrong_owner_cannot_cancel`, `t18_requires_the_lender_key`, `t33_t34_t35_assignment_requires_three_parties_and_preserves_exact_state`; T18. Prog.: no signer is needed to drain the vault (C-1) |
| 5 | Missing Staking Checks | Mitigated | Payouts compare the full `Address` (`output_tags.ak:203`). `valid_owner` pins payment and stake (`authorization.ak:22-33`). Tests: `owner_address_and_stake_are_bound`, `t44_full_refund_and_correct_unique_destination_are_required` (`changed_stake`); T37 |
| 6 | Arbitrary Datum Attack | Mitigated | Successor datums are the input datum with only listed fields replaced (`accounting.ak:23-44`, `repayment.ak:156-162`, `assignment.ak:56-59`). Origin datum is fully specified (`agreement_vault.ak:170-190`). Tests: `t28_t29_partial_rejects_changed_terms_extra_release_or_loss_of_deposit`; T21 |
| 7 | Arbitrary Redeemer Attack | Mitigated (native) / Finding C-1 (prog.) | Native: redeemer refs resolved against inputs and their redeemers (`agreement_auth.ak:252-352`), protector index via `list.at` (`transitions.ak:410`), amounts bounded. Prog.: delegate trusts the redeemer-supplied vault hash (C-1) |
| 8 | Insufficient Staking Control | Mitigated | Native vault is an enterprise address (no rewards, by design). Prog.: every `publish` accepts only `RegisterCredential` (`programmable_vault.ak:16-21,67-69`, `programmable_adapter.ak:20-25,42-47`), so the credentials cannot be delegated or deregistered and accrue no rewards |
| 9 | Value Not Preserved | Mitigated | Exact value equality for offers, origin state, successors and every payout (`accounting.ak:82-93,143-172`, `agreement_vault.ak:204-213`, `repayment.ak:124-163`, `assignment.ak:68-72`, `output_tags.ak:205`). Tests: `t20_t21_t22_t23_repayment_reserve_collateral_and_deposit_cannot_be_diverted`, `t20_locked_reserve_and_collateral_cannot_be_reduced`; T20, T22, T23 |
| 10 | Infinite Minting | Mitigated | Whole own-policy mint map is exact on every branch (`agreement_auth.ak:63-65,98-106,143-145`). Names derive from a consumed offer ref. Tests: `t03_whole_mint_map_and_action_set_are_exact`, `t04_mint_requires_consumed_real_offer_and_reciprocal_spend`; T03, T04 |
| 11 | Script-Address UTxO Spam | Mitigated | Offers are unauthenticated by design but fully re-validated when consumed (`active_offers.ak:60-184`). Agreements need LoanAuth. The indexer authenticates by policy and validator (`docs/operations/indexer.md`). Test: `t36_expired_malformed_terms_and_extra_assets_are_refunded`; T36 |
| 12 | Contention and Concurrency | Mitigated | One UTxO per offer or agreement. No global state UTxO. T39 covers competing accepts |
| 13 | Withdrawal Validation Bypass | Finding C-1 (prog.) / Not applicable (native) | Delegate hash pinned, delegate scope not pinned (C-1). Registration, full-balance and certificate caveats are handled (row 8) |
| 14 | Reference Input Confusion | Not applicable | Shield code reads no reference inputs (grep: only a test fixture). CIP-113 registry and params reads are library logic, out of scope |
| 15 | Time Range Manipulation | Mitigated | `normalize` requires both bounds finite, converts inclusivity, caps width at 120 s (`time.ak:21-51`). Tests: `finite_time_boundary_normalization`; T17 |
| 16 | Missing Deadline Validation | Mitigated | Accept and Refinance: `hi ≤` every expiry and old maturity (`time.ak:109-125`, `agreement_vault.ak:33-57`). Repay, Partial, Assign: `hi ≤ maturity`. Default: `lo ≥ maturity` (`repayment.ak:76-85`). Cancel: none, as specified (`MCP.md` §3.4). Tests: `t15_t16_t17_repayment_range_includes_last_tick_before_maturity_only`, `t15_t16_t17_exact_maturity_is_the_first_admissible_tick`, `prop_time_boundary_has_no_overlap`; T15, T16 |
| 17 | Output Ordering Assumptions | Mitigated | Outputs located by tag or LoanAuth predicate with exact cardinality (`agreement_vault.ak:78`, `repayment.ak:189-191`, `transitions.ak:517-525`). No positional output access |
| 18 | Unvalidated Datum Transitions | Mitigated | Per-action field whitelists (Partial: 2, 8, 10, 13; Assign: 2, 11, 13, 14) checked against the CIP-57 field order (`types.ak:81-101`). Buyer distinct, deposit ordinals ordered (`transitions.ak:424-508`). Tests: `t33_t34_t35_…`, `assignment_changes_one_role_and_explicit_deposit_rights`; T21, T34 |
| 19 | Missing UTxO Authentication | Mitigated | `authentic_state` requires the LoanAuth named by the datum id (`repayment.ak:57-68`). The token exists only in validator-built states. Tests: `t01_t02_fake_datum_and_wrong_policy_token_have_no_authority`; T01, T02 |
| 20 | Off-chain/On-chain Mismatch | Finding (C-1, H-1) | Correct delegate redeemer and stake-free programmable owners are enforced only off-chain. Native-lane rules are all on-chain |
| 21 | State Thread Token Mismanagement | Mitigated | LoanAuth in exactly one vault output or burned (`agreement_vault.ak:78`, `repayment.ak:51-52,189`). Burn only on terminal input with Repay or Default (`agreement_auth.ak:21-68`). Tests: `t24_t25_exact_burn_requires_repayment_and_consumed_authentic_input`, `t24_t25_rejects_fake_burn_spent_input_and_successor`; T05, T24, T25, T31 |
| 22 | Unbounded Value (Token Dust) | Mitigated | Exact-value equality everywhere; extra assets make an offer unacceptable but cancellable. Test: `t36_…`; T36 |
| 23 | Unpayable Address in Datum | Mitigated (native) / Finding H-1 (prog.) | `valid_owner` enforces 28-byte key payment and key-or-none stake (`authorization.ak:22-33`). On the programmable lane a key stake credential is unpayable (H-1) |
| 24 | Unsafe Signed Authorization | Not applicable | No signature builtins (grep). All authorization through `extra_signatories` |
| 25 | Isolated State Update | Mitigated (native) / Finding C-1 (prog.) | Native: one script. Origination gated by the mint, which checks the full initial datum. Prog.: the delegate that enforces state rules is not guaranteed to examine the real inputs (C-1) |
| 26 | Unconstrained Signed Quantity | Mitigated | Bounds on every amount (`amounts.ak:19-45`, `transitions.ak:333,399-406`, `output_tags.ak:186-191`). Tests: `t26_partial_is_strictly_positive_and_below_remaining_debt`, `prop_positive_expected_quantities_reject_different_payment`; T26, T43 |
| 27 | Locked Value | Mitigated (native) / Finding H-1 (prog.) | Every protocol state has an authorized exit (cancel, repay, default, refinance). Misdirected UTxOs (non-enterprise, undecodable datum, invalid owner) stay locked; the spec warns of this (`MCP.md` §6.1). Prog.: H-1 can lock protected loans |
| 28 | Manipulable Price Source | Not applicable | No price input. Default is a fixed in-kind payout (`MCP.md` §3.2) |
| 29 | Multipurpose Script Purpose Confusion | Mitigated (native) / Finding C-1 (prog.) | Native spend requires its mint (`agreement_auth.ak:114-117`, `repayment.ak:51`). Mint requires the matching spend redeemers (`agreement_auth.ak:29-41,190-193,264-273`). Prog. mint is self-contained on its own hash, but the withdraw/delegate split is C-1 |
| 30 | Multisig Threshold Bypass | Not applicable | No m-of-n. Assignment needs three named distinct keys (`authorization.ak:45-70`). Test: `distinct_roles_and_all_assignment_consents` |
| 31 | Rounding and Precision Loss | Mitigated | Collateral ceiling, reserve floor, both from original terms, multiply before divide (`amounts.ak:76-98`, `transitions.ak:329-354`). Error does not compound. Tests: `prop_cumulative_partial_conserves_rounding`, `t27_t43_cumulative_release_uses_exact_original_terms_and_omits_zero_deltas`; T27, T43 |
| 32 | Min-ADA Accounting | Mitigated | State floor tracked as `DepositRefund` entries and returned to the funder. Payout top-ups are explicit tagged `OutputFunding` paid by the submitter (`output_tags.ak:178-205`). T29 |
| 33 | Unbounded Inputs | Mitigated | Groups bounded (offer + ≤3 protectors; ≤5 programmable refs; ≤2 terminal) and vault inputs must equal the group (`agreement_auth.ak:166-176`, `programmable_adapter.ak:46-50`). T14, T50 |

**Aiken-specific checks (skill step 4).** `expect` is used fail-closed on ledger-supplied data; a malformed offer datum aborts acceptance instead of being admitted. No `trace` calls, so nothing leaks. Builtins (`un_constr_data`, `un_i_data`, `serialise_data`) operate on ledger context or values already authenticated. The blueprint is generated and its digest pinned in the manifest. Cross-cutting greps found no TODO, FIXME or HACK markers and no hardcoded script hashes in validator code.

## Summary

| ID | Severity | Title | Lane | Class |
| --- | --- | --- | --- | --- |
| C-1 | Critical | Programmable delegates validate whichever vault their redeemer names | Programmable | #13 (also #7, #20, #25, #29) |
| H-1 | High | Stake-key payout on the programmable lane blocks repayment; lender can force default | Programmable | #23 (also #20, #27) |
| I-1 | Info | Scaffold gift-card `redeem` not bound to a UTxO | Scaffold, not deployed | #1 |

**Overall risk assessment.** The native lane (`offer_vault.shield`) checks the classes well. Authentication, whole-policy minting, exact value equality, tagged payouts, bounded data and time windows are each enforced on-chain, and an Aiken test or a T-numbered ledger test covers each one. No exploitable issue was found there. At review time the programmable (CIP-113) lane was not safe as deployed; both findings are now fixed and redeployed. C-1 lets anyone drain the programmable vault on Preprod, and H-1 lets a lender turn an accepted loan into a forced collateral claim. Both come from the adapter layer that maps the native rules onto CIP-113 custody. Both fixes change script hashes and require a new programmable deployment. Until then, treat the programmable lane as unsafe for value and disable it in the client. Neither handler has a direct Aiken test, so the existing tests could not have caught these issues.

## Design and operational observations

These are not vulnerabilities and carry no severity. They follow `references/design-and-operational-risks.md`.

1. **Hardcoded addresses.** None in validator code. Asset identity, network profile, anchor, custody and delegate hashes are applied parameters (`types.ak:30-35`, `programmable_adapter.ak:17-22`). Limits (`max_width` 120 s, minimum durations per profile, protector and deposit caps) are compile-time constants, consistent with the "no mutable settings" design (`spec/PROTOCOL_SPEC.md:19`). The trade-off is that any fix, C-1 and H-1 included, needs a new applied script and a migration path for open positions.
2. **Collateral and failure modes.** Builders evaluate scripts before signing (Ogmios and Mesh evaluators via `LedgerReader extends IEvaluator`, `off-chain/src/tx/plan.ts:31`), and the assembled body sets `totalCollateral` and a collateral return (`off-chain/src/tx/assemble.ts:197-200`). Users who lose a race fail in phase 1 and pay nothing (T39).
3. **Script hash mismatch.** The native lane avoids cycles with a single multi-purpose script. The programmable lane breaks the vault↔delegate cycle by passing the vault hash as the delegate's redeemer. That choice is sound only if the vault pins the redeemer, which it does not (C-1). `just verify-deployment` recomputes all hashes and compares them with the live reference scripts. The blueprint digest in the checkout matches the manifest.
4. **Plutus version.** Plutus V3 via Aiken 1.1.24 (`on-chain/aiken.toml`). Not applicable.
5. **Redeemer size.** Redeemers are enum-style and bounded: ≤4 auth groups, ≤5 programmable actions, ≤18 funding entries. Budget at the largest shapes is measured (T50, the budget records of the devnet ledger lifecycles).
6. **Test placement.** Most Aiken tests call library functions (`settle`, `originate`, `assign`) instead of the deployed `shield` entry point. Only the four tests in `validators/offer_vault.ak` exercise `shield.spend`. The native dispatch is thin, so the gap is small there. On the programmable lane, the missing handler-level tests are why C-1 and H-1 went unnoticed.

## Appendix: reproduction

Both findings were reproduced as Aiken unit tests appended to `validators/programmable_vault.ak` in a scratch copy of `on-chain/`, run with `aiken check -m review_` (Aiken 1.1.24). The repository is unchanged. Fixtures come from `lib/shield/test_fixtures.ak`, with `asset_lane: Programmable` and custody `{base: key(50), global: key(51), transfer: key(52), module: key(53)}`.

- `review_c1_economics_redeemer_not_pinned` (pass). Inputs: a genuine programmable `LendingOffer` at `vault_address(policy, custody)` holding the full principal, plus an attacker decoy `LendingOffer` at `vault_address(key(77), custody)`. Outputs: the principal to the attacker's CIP-113 holder address, and a tagged cancellation refund of the decoy to the attacker. Withdrawals: vault, `key(77)`, economics, global, transfer, module. Asserts `programmable_vault.withdraw(…, [], Script(policy), tx)` and `programmable_economics.withdraw(…, key(77), …, tx)` are both `True`. Asserts that economics with the real `policy` as redeemer is `False`, both with no action and with a `CancelLender` for the victim offer.
- `review_h1_staked_lender_payout_blocks_repay` (pass). A programmable agreement repaid before maturity with a borrower signature, LoanAuth burn, collateral and deposit payouts. With an enterprise lender payout, a lender output at the holder address passes. With a stake-key lender payout, a lender output at the holder address, at the payout address itself, or at the holder address of the stake key all fail.
