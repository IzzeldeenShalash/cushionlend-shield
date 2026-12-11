use aiken/builtin.{un_constr_data, un_list_data}
use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use aiken/primitive/bytearray
use cardano/address.{from_script}
use cardano/assets
use cardano/transaction.{Mint, Output, OutputReference, Spend, Transaction}
use shield/accounting.{vault_count}
use shield/active_offers.{FundedProtection, funded_lender, funded_protection}
use shield/agreement_vault.{initial_agreement}
use shield/amounts.{bounded_list, max_protectors, unique}
use shield/repayment.{authentic_state}
use shield/types.{
  Accept, AgreementDatum, AuthRedeemer, Default, DeploymentConfig, FundAgreement,
  Native, Originate, Refinance, RefinanceAccept, RefinanceAuth, Repay,
  SpendAction, SpendRedeemer, agreement_id,
}

fn terminal_name(
  policy: ScriptHash,
  tx: Transaction,
  loan_ref: OutputReference,
) -> Option<ByteArray> {
  when
    (
      list.find(tx.inputs, fn(input) { input.output_reference == loan_ref }),
      pairs.get_first(tx.redeemers, Spend(loan_ref)),
    )
  is {
    (Some(input), Some(raw)) -> {
      let repay_action: Data = Repay
      let default_action: Data = Default
      when
        (
          un_constr_data(raw),
          dict.to_pairs(assets.tokens(input.output.value, policy)),
        )
      is {
        (Pair(0, [action, _]), [Pair(name, 1)]) ->
          if ( action == repay_action || action == default_action ) && input.output.address == from_script(
            policy,
          ) {
            Some(name)
          } else {
            None
          }
        _ -> None
      }
    }
    _ -> None
  }
}

pub fn close(
  policy: ScriptHash,
  tx: Transaction,
  loan_ref: OutputReference,
) -> Bool {
  when terminal_name(policy, tx, loan_ref) is {
    Some(name) ->
      vault_count(tx, policy) == 1 && dict.to_pairs(
        assets.tokens(tx.mint, policy),
      ) == [Pair(name, -1)]
    None -> False
  }
}

pub fn close_pair(
  policy: ScriptHash,
  tx: Transaction,
  first: OutputReference,
  second: OutputReference,
) -> Bool {
  let ordered = when
    bytearray.compare(first.transaction_id, second.transaction_id)
  is {
    Less -> True
    Equal -> first.output_index < second.output_index
    Greater -> False
  }
  ordered && vault_count(tx, policy) == 2 && when
    (terminal_name(policy, tx, first), terminal_name(policy, tx, second))
  is {
    (Some(a), Some(b)) -> exact_pair(tx, policy, a, b, -1)
    _ -> False
  }
}

fn exact_pair(
  tx: Transaction,
  policy: ScriptHash,
  retired: ByteArray,
  other: ByteArray,
  quantity: Int,
) -> Bool {
  when dict.to_pairs(assets.tokens(tx.mint, policy)) is {
    [_, _] ->
      retired != other && assets.quantity_of(tx.mint, policy, retired) == -1 && assets.quantity_of(
        tx.mint,
        policy,
        other,
      ) == quantity
    _ -> False
  }
}

pub fn linked_origination(
  tx: Transaction,
  policy: ScriptHash,
  lender_ref: OutputReference,
) -> Bool {
  assets.quantity_of(tx.mint, policy, agreement_id(lender_ref)) == 1 && pairs.has_key(
    tx.redeemers,
    Mint(policy),
  )
}

pub fn originate(
  config: DeploymentConfig,
  redeemer: AuthRedeemer,
  policy: ScriptHash,
  tx: Transaction,
) -> Bool {
  config.asset_lane == Native && originate_configured(
    config,
    redeemer,
    policy,
    tx,
  )
}

pub fn originate_configured(
  config: DeploymentConfig,
  redeemer: AuthRedeemer,
  policy: ScriptHash,
  tx: Transaction,
) -> Bool {
  when redeemer.actions is {
    [Originate { offer_ref, protection_refs }] -> {
      let raw_refs: Data = protection_refs
      dict.to_pairs(assets.tokens(tx.mint, policy)) == [
        Pair(agreement_id(offer_ref), 1),
      ] && group_inputs(tx, policy, [offer_ref], protection_refs) && validate_offer(
        config,
        policy,
        tx,
        offer_ref,
        raw_refs,
        Accept,
        None,
      )
    }
    [RefinanceAuth { old_loan_ref, new_offer_ref, protection_refs }] ->
      group_inputs(tx, policy, [old_loan_ref, new_offer_ref], protection_refs) && authorize_refinance(
        policy,
        tx,
        old_loan_ref,
        new_offer_ref,
      )
    _ -> False
  }
}

fn group_inputs(
  tx: Transaction,
  policy: ScriptHash,
  base: List<OutputReference>,
  refs: List<OutputReference>,
) -> Bool {
  bounded_list(refs, max_protectors) && unique(list.concat(base, refs)) && vault_count(
    tx,
    policy,
  ) == list.length(base) + list.length(refs)
}

fn authorize_refinance(
  policy: ScriptHash,
  tx: Transaction,
  old: OutputReference,
  fresh: OutputReference,
) -> Bool {
  let action: Data = SpendRedeemer {
    action: Refinance { new_offer_ref: fresh },
    funding: [],
  }
  when list.find(tx.inputs, fn(item) { item.output_reference == old }) is {
    Some(input) ->
      input.output.address == from_script(policy) && pairs.get_first(
        tx.redeemers,
        Spend(old),
      ) == Some(action) && when
        dict.to_pairs(assets.tokens(input.output.value, policy))
      is {
        [Pair(name, 1)] -> exact_pair(tx, policy, name, agreement_id(fresh), 1)
        _ -> False
      }
    None -> False
  }
}

/// Mint binds this exact spend to the exclusive old/new authentication pair.
pub fn refinance_spend(
  config: DeploymentConfig,
  policy: ScriptHash,
  tx: Transaction,
  input: Output,
  old: OutputReference,
  fresh: OutputReference,
  prior: AgreementDatum,
) -> Bool {
  authentic_state(input, prior, policy) && authorize_refinance(
    policy,
    tx,
    old,
    fresh,
  ) && refinance_authenticated(config, policy, tx, old, fresh, prior)
}

pub fn refinance_authenticated(
  config: DeploymentConfig,
  policy: ScriptHash,
  tx: Transaction,
  old: OutputReference,
  fresh: OutputReference,
  prior: AgreementDatum,
) -> Bool {
  when pairs.get_first(tx.redeemers, Mint(policy)) is {
    Some(raw) -> {
      expect Pair(0, [actions]) = un_constr_data(raw)
      expect [refinance] = un_list_data(actions)
      expect Pair(2, [old_ref, new_ref, members]) = un_constr_data(refinance)
      let expected_old: Data = old
      let expected_new: Data = fresh
      // A live LoanAuth from this deployment commits the input asset, lane
      // and ABI version. The successor is independently bound to the config.
      old_ref == expected_old && new_ref == expected_new && validate_offer(
        config,
        policy,
        tx,
        fresh,
        members,
        RefinanceAccept { old_loan_ref: old },
        Some(prior),
      )
    }
    None -> False
  }
}

fn validate_offer(
  config: DeploymentConfig,
  policy: ScriptHash,
  tx: Transaction,
  offer_ref: OutputReference,
  refs: Data,
  expected_action: SpendAction,
  old: Option<AgreementDatum>,
) -> Bool {
  when
    (
      list.find(tx.inputs, fn(input) { input.output_reference == offer_ref }),
      pairs.get_first(tx.redeemers, Spend(offer_ref)),
    )
  is {
    (Some(input), Some(raw_spend)) ->
      when un_constr_data(raw_spend) is {
        Pair(0, [action, funding]) -> {
          let accept: Data = expected_action
          when funded_lender(input.output, policy, config) is {
            Some(offer) ->
              action == accept && when
                read_members(
                  config,
                  policy,
                  tx,
                  offer_ref,
                  offer.hash,
                  un_list_data(refs),
                )
              is {
                Some(members) ->
                  initial_agreement(
                    policy,
                    config,
                    tx,
                    offer_ref,
                    offer,
                    members,
                    funding,
                    old,
                  )
                None -> False
              }
            _ -> False
          }
        }
        _ -> False
      }
    _ -> False
  }
}

fn read_members(
  config: DeploymentConfig,
  policy: ScriptHash,
  tx: Transaction,
  offer_ref: OutputReference,
  hash: ByteArray,
  refs: List<Data>,
) -> Option<List<FundedProtection>> {
  when refs is {
    [] -> Some([])
    [ref, ..rest] -> {
      let expected: Data = SpendRedeemer {
        action: FundAgreement { lender_offer_ref: offer_ref },
        funding: [],
      }
      when
        list.find(
          tx.inputs,
          fn(input) {
            let candidate: Data = input.output_reference
            candidate == ref
          },
        )
      is {
        Some(input) ->
          if pairs.get_first(tx.redeemers, Spend(input.output_reference)) == Some(
            expected,
          ) {
            when
              funded_protection(input.output, policy, config, offer_ref, hash)
            is {
              Some(item) ->
                when
                  read_members(config, policy, tx, offer_ref, hash, rest)
                is {
                  Some(items) -> Some([item, ..items])
                  None -> None
                }
              None -> None
            }
          } else {
            None
          }
        None -> None
      }
    }
  }
}
