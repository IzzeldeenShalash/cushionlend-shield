use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/primitive/bytearray
use cardano/address.{from_script}
use cardano/assets
use cardano/transaction.{InlineDatum, Output, OutputReference}
use shield/accounting.{
  at_vault_inline, deposit_total, exact_agreement_value, exact_offer_value,
  valid_asset, valid_reference,
}
use shield/amounts.{
  bounded, bounded_list, collateral_at, max_deposits, max_lovelace, max_native,
  max_protectors, max_uint64, protection_totals, reserve_at, total_debt,
}
use shield/authorization.{distinct_owners, valid_owner}
use shield/time.{max_time, valid_duration}
use shield/types.{
  Agreement, AgreementDatum, Assignment, CancelLender, CancelProtection,
  DeploymentConfig, DepositRefund, LendingOffer, OfferDatum, Owner,
  ProtectionDatum, ProtectionOffer, ProtectorShare, SpendAction, VaultDatum,
  agreement_id, protocol_version, terms_hash,
}

/// Recover the owner from the actual v1 offer even if its economic value is malformed.
pub fn cancellable_offer_owner(
  output: Output,
  policy: ScriptHash,
  action: SpendAction,
) -> Option<Owner> {
  if bytearray.length(policy) == 28 && output.address == from_script(policy) {
    when output.datum is {
      InlineDatum(raw) ->
        if raw is VaultDatum {
          when (raw, action) is {
            (LendingOffer(offer), CancelLender) ->
              recognized_owner(offer.version, offer.lender)
            (ProtectionOffer(offer), CancelProtection) ->
              recognized_owner(offer.version, offer.protector)
            _ -> None
          }
        } else {
          None
        }
      _ -> None
    }
  } else {
    None
  }
}

fn recognized_owner(version: Int, owner: Owner) -> Option<Owner> {
  if version == protocol_version && valid_owner(owner) {
    Some(owner)
  } else {
    None
  }
}

pub fn valid_lender_offer(
  output: Output,
  policy: ScriptHash,
  config: DeploymentConfig,
  offer: OfferDatum,
) -> Bool {
  at_vault_inline(output, policy, LendingOffer(offer)) && valid_duration(
    config.network_profile,
    offer.duration_ms,
  ) && bounded(offer.expiry_ms, 1, max_time) && when offer.allowed_borrower is {
    Some(key) ->
      bytearray.length(key) == 28 && key != offer.lender.payment_key_hash
    None -> True
  } && valid_lender_terms(output, policy, config, offer)
}

/// The caller proves the exact typed inline output and duration in the group.
pub fn valid_lender_terms(
  output: Output,
  policy: ScriptHash,
  config: DeploymentConfig,
  offer: OfferDatum,
) -> Bool {
  when total_debt(offer.principal, offer.interest) is {
    Some(debt) -> and {
        offer.version == protocol_version,
        offer.asset_lane == config.asset_lane,
        offer.principal_asset == config.principal_asset,
        offer.principal_asset.policy_id != policy,
        valid_owner(offer.lender),
        bounded(offer.collateral_ada, 1, max_lovelace),
        bounded(offer.min_protection, 0, offer.max_protection),
        bounded(offer.max_protection, 0, debt),
        bounded(offer.max_premium, 0, max_native),
        when offer.seed_ref is {
          None -> True
          Some(ref) -> valid_reference(ref)
        },
        exact_offer_value(
          output.value,
          offer.principal_asset,
          offer.principal,
          offer.deposit_lovelace,
        ),
      }
    None -> False
  }
}

pub fn valid_protection_offer(
  output: Output,
  policy: ScriptHash,
  config: DeploymentConfig,
  protection: ProtectionDatum,
) -> Bool {
  at_vault_inline(output, policy, ProtectionOffer(protection)) && valid_reference(
    protection.lender_offer_ref,
  ) && bytearray.length(protection.terms_hash) == 32 && valid_protection_terms(
    output,
    policy,
    config,
    protection,
  )
}

/// The caller proves the exact typed inline output via the funded offer reader.
pub fn valid_protection_terms(
  output: Output,
  policy: ScriptHash,
  config: DeploymentConfig,
  protection: ProtectionDatum,
) -> Bool {
  and {
    protection.version == protocol_version,
    protection.asset_lane == config.asset_lane,
    protection.principal_asset == config.principal_asset,
    protection.principal_asset.policy_id != policy,
    valid_owner(protection.protector),
    bounded(protection.expiry_ms, 1, max_time),
    bounded(protection.premium, 0, max_native),
    exact_offer_value(
      output.value,
      protection.principal_asset,
      protection.reserve,
      protection.deposit_lovelace,
    ),
  }
}

/// Verify commitments after each consumed output is admitted separately.
pub fn protection_matches_terms(
  offer_ref: OutputReference,
  offer: OfferDatum,
  item: ProtectionDatum,
) -> Bool {
  item.lender_offer_ref == offer_ref && item.terms_hash == terms_hash(offer) && item.principal_asset == offer.principal_asset && item.asset_lane == offer.asset_lane && item.protector.payment_key_hash != offer.lender.payment_key_hash && when
    offer.allowed_borrower
  is {
    None -> True
    Some(key) -> item.protector.payment_key_hash != key
  } && bounded(item.reserve, 1, offer.max_protection) && bounded(
    item.premium,
    0,
    offer.max_premium,
  )
}

pub fn compatible_protection(
  offer_ref: OutputReference,
  offer: OfferDatum,
  borrower: Owner,
  protection: List<ProtectionDatum>,
) -> Bool {
  if valid_reference(offer_ref) && bounded_list(protection, max_protectors) {
    let protectors = list.map(protection, fn(item) { item.protector })
    and {
      distinct_owners(offer.lender, borrower, protectors),
      when offer.allowed_borrower is {
        None -> True
        Some(key) -> key == borrower.payment_key_hash
      },
      sorted_owner_keys(protectors),
      list.all(
        protection,
        fn(item) { protection_matches_terms(offer_ref, offer, item) },
      ),
      when
        protection_totals(
          list.map(protection, fn(item) { (item.reserve, item.premium) }),
        )
      is {
        Some((reserve, premium)) ->
          bounded(reserve, offer.min_protection, offer.max_protection) && premium <= offer.max_premium
        None -> False
      },
    }
  } else {
    False
  }
}

fn sorted_owner_keys(ordered: List<Owner>) -> Bool {
  when ordered is {
    [first, second, ..rest] ->
      bytearray.compare(first.payment_key_hash, second.payment_key_hash) == Less && sorted_owner_keys(
        [second, ..rest],
      )
    _ -> True
  }
}

pub fn valid_agreement(
  output: Output,
  policy: ScriptHash,
  config: DeploymentConfig,
  state: AgreementDatum,
) -> Bool {
  let datum: Data = Agreement(state)
  and {
    at_vault_inline(output, policy, datum),
    state.asset_lane == config.asset_lane,
    state.principal_asset == config.principal_asset,
    bounded(state.started_at_ms, 0, max_time),
    bounded(state.maturity_ms, 1, max_time),
    valid_duration(
      config.network_profile,
      state.maturity_ms - state.started_at_ms,
    ),
    valid_balance(state),
    exact_agreement_value(
      output.value,
      policy,
      state.id,
      state.principal_asset,
      state.remaining_collateral_ada,
      state.deposits,
      state.protectors,
    ),
  }
}

fn valid_balance(state: AgreementDatum) -> Bool {
  when total_debt(state.original_principal, state.original_interest) is {
    Some(initial) -> and {
        state.version == protocol_version,
        bounded(state.state_version, 0, max_uint64),
        valid_reference(state.origin_offer_ref),
        state.id == agreement_id(state.origin_offer_ref),
        bytearray.length(state.terms_hash) == 32,
        valid_asset(state.principal_asset),
        when state.refinance_from is {
          None -> True
          Some(old) -> bytearray.length(old) == 32 && old != state.id
        },
        bounded(state.remaining_debt, 1, initial),
        collateral_at(
          state.original_collateral_ada,
          state.remaining_debt,
          initial,
        ) == Some(state.remaining_collateral_ada),
        bounded_list(state.protectors, max_protectors),
        distinct_owners(
          state.lender,
          state.borrower,
          list.map(state.protectors, fn(share) { share.owner }),
        ),
        valid_shares(state.protectors, state.remaining_debt, initial),
        when deposit_total(state.deposits) is {
          Some(refunds) ->
            refunds + state.remaining_collateral_ada <= max_lovelace
          None -> False
        },
      }
    None -> False
  }
}

fn valid_shares(shares: List<ProtectorShare>, debt: Int, initial: Int) -> Bool {
  when
    protection_totals(
      list.map(
        shares,
        fn(share) { (share.original_reserve, share.premium_paid) },
      ),
    )
  is {
    Some((reserves, _)) ->
      reserves <= initial && list.all(
        shares,
        fn(share) {
          reserve_at(share.original_reserve, debt, initial) == Some(
            share.remaining_reserve,
          )
        },
      )
    None -> False
  }
}

pub fn partial_successor(
  state: AgreementDatum,
  payment: Int,
) -> Option<AgreementDatum> {
  if valid_balance(state) {
    partial_from_authenticated(state, payment)
  } else {
    None
  }
}

/// The exact LoanAuth state already establishes valid original terms and balances.
pub fn partial_from_authenticated(
  state: AgreementDatum,
  payment: Int,
) -> Option<AgreementDatum> {
  when partial_balances(state, payment) is {
    Some((debt, collateral, protectors)) ->
      Some(
        AgreementDatum {
          ..state,
          state_version: state.state_version + 1,
          remaining_debt: debt,
          remaining_collateral_ada: collateral,
          protectors,
        },
      )
    None -> None
  }
}

pub fn partial_balances(
  state: AgreementDatum,
  payment: Int,
) -> Option<(Int, Int, List<ProtectorShare>)> {
  if payment > 0 && payment < state.remaining_debt && state.state_version < max_uint64 {
    let debt = state.remaining_debt - payment
    let initial = state.original_principal + state.original_interest
    Some(
      (
        debt,
        ( state.original_collateral_ada * debt + initial - 1 ) / initial,
        list.map(
          state.protectors,
          fn(share) {
            ProtectorShare {
              ..share,
              remaining_reserve: share.original_reserve * debt / initial,
            }
          },
        ),
      ),
    )
  } else {
    None
  }
}

/// None selects lender. Some(index) selects a fixed protector slot.
pub fn assignment_successor(
  state: AgreementDatum,
  slot: Option<Int>,
  assignment: Assignment,
) -> Option<AgreementDatum> {
  if valid_balance(state) {
    when
      assignment_changes(
        state,
        slot,
        assignment,
        max_lovelace - state.remaining_collateral_ada - list.foldl(
          state.deposits,
          0,
          fn(right, sum) { sum + right.lovelace },
        ),
      )
    is {
      Some((_, lender, protectors, deposits)) ->
        Some(
          AgreementDatum {
            ..state,
            lender,
            protectors,
            deposits,
            state_version: state.state_version + 1,
          },
        )
      None -> None
    }
  } else {
    None
  }
}

/// The authenticated input establishes valid balances and distinct current owners.
pub fn assignment_changes(
  state: AgreementDatum,
  slot: Option<Int>,
  assignment: Assignment,
  available_ada: Int,
) -> Option<(Owner, Owner, List<ProtectorShare>, List<DepositRefund>)> {
  if state.state_version < max_uint64 && bounded(
    assignment.purchase,
    1,
    max_native,
  ) && valid_owner(assignment.buyer) && bounded_list(
    assignment.deposit_ordinals,
    max_deposits,
  ) && bounded(assignment.added_deposit, 0, available_ada) {
    let selector = when slot is {
      None -> Some((state.lender, -1))
      Some(index) ->
        when list.at(state.protectors, index) is {
          Some(share) -> Some((share.owner, index))
          None -> None
        }
    }
    when selector is {
      Some((seller, index)) -> change_owner(state, seller, assignment, index)
      None -> None
    }
  } else {
    None
  }
}

fn change_owner(
  state: AgreementDatum,
  seller: Owner,
  assignment: Assignment,
  index: Int,
) -> Option<(Owner, Owner, List<ProtectorShare>, List<DepositRefund>)> {
  let buyer = assignment.buyer
  let buyer_key = buyer.payment_key_hash
  if buyer_key != state.borrower.payment_key_hash && buyer_key != state.lender.payment_key_hash && !list.any(
    state.protectors,
    fn(share) { share.owner.payment_key_hash == buyer_key },
  ) {
    when
      move_refunds(state.deposits, assignment.deposit_ordinals, seller, buyer)
    is {
      Some(refunds) -> {
        let deposits = if assignment.added_deposit == 0 {
          refunds
        } else {
          list.concat(
            refunds,
            [
              DepositRefund {
                owner: buyer,
                lovelace: assignment.added_deposit,
                ordinal: list.length(refunds),
              },
            ],
          )
        }
        if bounded_list(deposits, max_deposits) {
          let lender = if index < 0 {
            buyer
          } else {
            state.lender
          }
          let protectors = list.indexed_map(
            state.protectors,
            fn(slot, share) {
              if slot == index {
                ProtectorShare { ..share, owner: buyer }
              } else {
                share
              }
            },
          )
          Some((seller, lender, protectors, deposits))
        } else {
          None
        }
      }
      None -> None
    }
  } else {
    None
  }
}

fn move_refunds(
  deposits: List<DepositRefund>,
  selected: List<Int>,
  seller: Owner,
  buyer: Owner,
) -> Option<List<DepositRefund>> {
  when (deposits, selected) is {
    (_, []) -> Some(deposits)
    ([refund, ..rest], [ordinal, ..next]) ->
      if refund.ordinal <= ordinal && (
        refund.ordinal < ordinal || refund.owner.payment_key_hash == seller.payment_key_hash
      ) {
        let (right, remaining) = if refund.ordinal < ordinal {
          (refund, selected)
        } else {
          (DepositRefund { ..refund, owner: buyer }, next)
        }
        when move_refunds(rest, remaining, seller, buyer) is {
          Some(tail) -> Some([right, ..tail])
          None -> None
        }
      } else {
        None
      }
    ([], _) -> None
  }
}

/// Test a computed continuing or origin state against exactly one token-bearing output.
pub fn unique_successor(
  outputs: List<Output>,
  policy: ScriptHash,
  config: DeploymentConfig,
  expected: AgreementDatum,
) -> Bool {
  when
    list.filter(
      outputs,
      fn(output) { assets.quantity_of(output.value, policy, expected.id) != 0 },
    )
  is {
    [output] -> valid_agreement(output, policy, config, expected)
    _ -> False
  }
}

pub fn no_successor(
  outputs: List<Output>,
  policy: ScriptHash,
  id: ByteArray,
) -> Bool {
  list.all(
    outputs,
    fn(output) { assets.quantity_of(output.value, policy, id) == 0 },
  )
}
