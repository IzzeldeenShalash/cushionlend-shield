use aiken/builtin.{choose_data, un_constr_data, un_i_data, un_list_data}
use aiken/collection/list
use aiken/primitive/bytearray
use cardano/address.{Address}
use cardano/assets.{Assets}
use cardano/transaction.{InlineDatum, Output}
use shield/accounting.{native_value}
use shield/amounts.{
  bounded, bounded_list, max_funding, max_lovelace, max_uint64, unique,
}
use shield/types.{
  ActionTag, AgreementDatum, Collateral, OutputFunding, ProtectorShare, Reserve,
  SettlementTag, StateDeposit, protocol_version,
}

pub type PayoutScope {
  action: ActionTag,
  entity_id: ByteArray,
}

pub type Obligation {
  tag: SettlementTag,
  address: Address,
  economic_value: Assets,
}

fn scope_of(tag: SettlementTag) -> PayoutScope {
  PayoutScope { action: tag.action, entity_id: tag.entity_id }
}

fn valid_tag(tag: SettlementTag) -> Bool {
  tag.protocol_version == protocol_version && bytearray.length(tag.entity_id) == 32 && bounded(
    tag.state_version,
    0,
    max_uint64,
  ) && bounded(tag.ordinal, 0, 3)
}

fn economic_value_valid(value: Assets) -> Bool {
  !assets.is_zero(value) && bounded(assets.lovelace_of(value), 0, max_lovelace) && list.all(
    assets.flatten(value),
    fn(entry) { entry.3rd > 0 },
  )
}

/// Consume an obligation once per matching inline tag while scanning outputs.
/// Scopes are explicit so that a group with no payouts still rejects extra tags.
pub fn exact_payouts(
  outputs: List<Output>,
  scopes: List<PayoutScope>,
  obligations: List<Obligation>,
  funding: List<OutputFunding>,
) -> Bool {
  and {
    !list.is_empty(scopes),
    bounded_list(scopes, 2),
    unique(scopes),
    list.all(scopes, fn(scope) { bytearray.length(scope.entity_id) == 32 }),
    bounded_list(obligations, max_funding),
    bounded_list(funding, max_funding),
    list.all(
      obligations,
      fn(obligation) {
        valid_tag(obligation.tag) && list.has(scopes, scope_of(obligation.tag)) && economic_value_valid(
          obligation.economic_value,
        )
      },
    ),
    unique(list.map(obligations, fn(obligation) { obligation.tag })),
    unique(list.map(funding, fn(entry) { entry.tag })),
    list.all(
      funding,
      fn(entry) {
        bounded(entry.lovelace, 1, max_lovelace) && list.any(
          obligations,
          fn(obligation) { obligation.tag == entry.tag },
        )
      },
    ),
    exact_group_payouts(outputs, scopes, obligations, funding),
  }
}

/// Obligations for one operation are derived from authenticated inputs.
pub fn exact_operation_payouts(
  outputs: List<Output>,
  scope: PayoutScope,
  obligations: List<Obligation>,
  funding: List<OutputFunding>,
) -> Bool {
  exact_group_payouts(outputs, [scope], obligations, funding)
}

/// For one bounded group with scopes and obligations derived by the validator.
pub fn exact_group_payouts(
  outputs: List<Output>,
  scopes: List<PayoutScope>,
  obligations: List<Obligation>,
  funding: List<OutputFunding>,
) -> Bool {
  let raw: Data = funding
  exact_group_payouts_data(outputs, scopes, obligations, raw)
}

pub fn exact_group_payouts_data(
  outputs: List<Output>,
  scopes: List<PayoutScope>,
  obligations: List<Obligation>,
  raw_funding: Data,
) -> Bool {
  let funding = un_list_data(raw_funding)
  bounded_list(funding, max_funding) && consume_payouts(
    outputs,
    scopes,
    obligations,
    funding,
  )
}

fn output_in_scope(raw: Data, scopes: List<PayoutScope>) -> Bool {
  choose_data(
    raw,
    when un_constr_data(raw) is {
      Pair(0, [_, action, entity, _, _, _]) ->
        list.any(
          scopes,
          fn(scope) {
            let tag_action: Data = scope.action
            let tag_entity: Data = scope.entity_id
            action == tag_action && entity == tag_entity
          },
        )
      _ -> False
    },
    False,
    False,
    False,
    False,
  )
}

fn funding_entry(raw: Data) -> (Data, Data) {
  expect Pair(0, [tag, amount]) = un_constr_data(raw)
  (tag, amount)
}

fn consume_payouts(
  outputs: List<Output>,
  scopes: List<PayoutScope>,
  outstanding: List<Obligation>,
  funding: List<Data>,
) -> Bool {
  when outputs is {
    [] -> list.is_empty(outstanding) && list.is_empty(funding)
    [output, ..rest] -> {
      let target = when output.datum is {
        InlineDatum(raw) ->
          if output_in_scope(raw, scopes) {
            Some(raw)
          } else {
            None
          }
        _ -> None
      }
      when target is {
        None -> consume_payouts(rest, scopes, outstanding, funding)
        Some(raw) ->
          when
            list.find(
              outstanding,
              fn(obligation) {
                let expected: Data = obligation.tag
                expected == raw
              },
            )
          is {
            Some(obligation) -> {
              let (additional, remaining_funding) = when
                list.find(
                  funding,
                  fn(entry) { funding_entry(entry).1st == raw },
                )
              is {
                Some(entry) -> {
                  let amount = un_i_data(funding_entry(entry).2nd)
                  (
                    if amount > 0 {
                      amount
                    } else {
                      -1
                    },
                    list.delete(funding, entry),
                  )
                }
                None -> (0, funding)
              }
              let expected = assets.add(
                obligation.economic_value,
                assets.ada_policy_id,
                assets.ada_asset_name,
                additional,
              )
              additional >= 0 && output.address == obligation.address && output.reference_script == None && assets.lovelace_of(
                expected,
              ) <= max_lovelace && output.value == expected && consume_payouts(
                rest,
                scopes,
                list.delete(outstanding, obligation),
                remaining_funding,
              )
            }
            None -> False
          }
      }
    }
  }
}

pub fn deposit_obligations(
  state: AgreementDatum,
  tag: SettlementTag,
) -> List<Obligation> {
  list.map(
    state.deposits,
    fn(right) {
      Obligation {
        tag: SettlementTag { ..tag, role: StateDeposit, ordinal: right.ordinal },
        address: right.owner.payout_address,
        economic_value: assets.from_lovelace(right.lovelace),
      }
    },
  )
}

pub fn repayment_obligations(
  state: AgreementDatum,
  tag: SettlementTag,
  debt: Int,
  collateral: Int,
  shares: List<ProtectorShare>,
  deposits: List<Obligation>,
) -> List<Obligation> {
  let lender = Obligation {
    tag,
    address: state.lender.payout_address,
    economic_value: native_value(state.principal_asset, debt, 0),
  }
  let reserves = list.indexed_foldr(
    shares,
    deposits,
    fn(index, share, rest) {
      if share.remaining_reserve > 0 {
        [
          Obligation {
            tag: SettlementTag { ..tag, role: Reserve, ordinal: index },
            address: share.owner.payout_address,
            economic_value: native_value(
              state.principal_asset,
              share.remaining_reserve,
              0,
            ),
          },
          ..rest
        ]
      } else {
        rest
      }
    },
  )
  if collateral > 0 {
    [
      lender,
      Obligation {
        tag: SettlementTag { ..tag, role: Collateral },
        address: state.borrower.payout_address,
        economic_value: assets.from_lovelace(collateral),
      },
      ..reserves
    ]
  } else {
    [lender, ..reserves]
  }
}
