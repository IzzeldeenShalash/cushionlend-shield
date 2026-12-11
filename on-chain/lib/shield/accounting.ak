use aiken/builtin.{constr_data, serialise_data, un_constr_data}
use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/primitive/bytearray
use cardano/address.{Address, Script, from_script}
use cardano/assets.{Assets}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use shield/amounts.{
  bounded, bounded_list, max_auth_groups, max_datum_bytes, max_deposits,
  max_lovelace, max_native, max_protectors, unique,
}
use shield/authorization.{valid_owner}
use shield/types.{
  AgreementDatum, AssetId, AuthAction, Close, DepositRefund, OfferDatum,
  Originate, ProtectionDatum, ProtectorShare, RefinanceAuth,
}

/// Indices are the v1 AgreementDatum CIP-57 field order. The unchanged Data
/// fields pass through byte-for-byte into the same Agreement constructor.
pub fn continued_datum(state: AgreementDatum, changes: Pairs<Int, Data>) -> Data {
  let original: Data = state
  let Pair(constructor, fields) = un_constr_data(original)
  constr_data(2, [constr_data(constructor, replace_fields(fields, changes, 0))])
}

fn replace_fields(
  fields: List<Data>,
  changes: Pairs<Int, Data>,
  index: Int,
) -> List<Data> {
  when (fields, changes) is {
    (_, []) -> fields
    ([first, ..rest], [Pair(position, value), ..tail]) ->
      if position == index {
        [value, ..replace_fields(rest, tail, index + 1)]
      } else {
        [first, ..replace_fields(rest, changes, index + 1)]
      }
    ([], _) -> fail
  }
}

pub fn valid_asset(asset: AssetId) -> Bool {
  bytearray.length(asset.policy_id) == 28 && bytearray.length(asset.asset_name) <= 32
}

pub fn vault_count(tx: Transaction, policy: ScriptHash) -> Int {
  list.count(tx.inputs, fn(item) { item.output.address == from_script(policy) })
}

pub fn auth_outputs(outputs: List<Output>, policy: ScriptHash) -> List<Output> {
  list.filter(
    outputs,
    fn(output) { !dict.is_empty(assets.tokens(output.value, policy)) },
  )
}

pub fn valid_reference(ref: OutputReference) -> Bool {
  bytearray.length(ref.transaction_id) == 32 && bounded(
    ref.output_index,
    0,
    65_535,
  )
}

pub fn bounded_datum(datum: Data) -> Bool {
  bytearray.length(serialise_data(datum)) <= max_datum_bytes
}

pub fn native_value(asset: AssetId, quantity: Int, lovelace: Int) -> Assets {
  assets.add(
    assets.from_lovelace(lovelace),
    asset.policy_id,
    asset.asset_name,
    quantity,
  )
}

pub fn exact_offer_value(
  value: Assets,
  asset: AssetId,
  quantity: Int,
  deposit: Int,
) -> Bool {
  valid_asset(asset) && bounded(quantity, 1, max_native) && bounded(
    deposit,
    1,
    max_lovelace,
  ) && value == native_value(asset, quantity, deposit)
}

pub fn deposit_total(deposits: List<DepositRefund>) -> Option<Int> {
  if bounded_list(deposits, max_deposits) && !list.is_empty(deposits) {
    total_deposits(deposits, 0, 0)
  } else {
    None
  }
}

fn total_deposits(
  deposits: List<DepositRefund>,
  ordinal: Int,
  total: Int,
) -> Option<Int> {
  when deposits is {
    [] -> Some(total)
    [deposit, ..tail] ->
      if deposit.ordinal == ordinal && valid_owner(deposit.owner) && bounded(
        deposit.lovelace,
        1,
        max_lovelace - total,
      ) {
        total_deposits(tail, ordinal + 1, total + deposit.lovelace)
      } else {
        None
      }
  }
}

pub fn reserve_total(protectors: List<ProtectorShare>) -> Option<Int> {
  if bounded_list(protectors, max_protectors) && list.all(
    protectors,
    fn(share) { bounded(share.remaining_reserve, 0, max_native) },
  ) {
    let total = list.foldl(
      protectors,
      0,
      fn(share, sum) { sum + share.remaining_reserve },
    )
    if total <= max_native {
      Some(total)
    } else {
      None
    }
  } else {
    None
  }
}

pub fn exact_agreement_value(
  value: Assets,
  policy: ScriptHash,
  id: ByteArray,
  principal: AssetId,
  collateral: Int,
  deposits: List<DepositRefund>,
  protectors: List<ProtectorShare>,
) -> Bool {
  when (deposit_total(deposits), reserve_total(protectors)) is {
    (Some(refunds), Some(reserves)) -> {
      let locked_ada = collateral + refunds
      and {
        bounded(collateral, 1, max_lovelace),
        locked_ada <= max_lovelace,
        valid_asset(principal),
        bytearray.length(policy) == 28,
        principal.policy_id != policy,
        bytearray.length(id) == 32,
        value == assets.add(
          native_value(principal, reserves, locked_ada),
          policy,
          id,
          1,
        ),
      }
    }
    _ -> False
  }
}

pub fn at_vault_inline(output: Output, policy: ScriptHash, datum: Data) -> Bool {
  output.datum == InlineDatum(datum) && at_vault(output, policy, datum)
}

pub fn at_vault(output: Output, policy: ScriptHash, datum: Data) -> Bool {
  bytearray.length(policy) == 28 && output.address == from_script(policy) && output.reference_script == None && bounded_datum(
    datum,
  )
}

/// The first two VaultDatum constructors have these exact encodings.
pub type FundedOffer {
  LenderInput(OfferDatum)
  ProtectionInput(ProtectionDatum)
}

pub fn inline_funded_offer(
  output: Output,
  policy: ScriptHash,
) -> Option<FundedOffer> {
  when output.datum is {
    InlineDatum(raw) ->
      if at_vault(output, policy, raw) {
        if raw is FundedOffer {
          Some(raw)
        } else {
          None
        }
      } else {
        None
      }
    _ -> None
  }
}

/// Restrict all own-policy output tokens to the accounted live state names.
pub fn exact_auth_destinations(
  outputs: List<Output>,
  policy: ScriptHash,
  live_ids: List<ByteArray>,
) -> Bool {
  let vault = from_script(policy)
  let entries = list.flat_map(
    outputs,
    fn(output) {
      list.map(
        dict.to_pairs(assets.tokens(output.value, policy)),
        fn(entry) { (output.address, entry.1st, entry.2nd) },
      )
    },
  )
  let names = list.map(entries, fn(entry) { entry.2nd })
  bytearray.length(policy) == 28 && unique(live_ids) && unique(names) && list.length(
    names,
  ) == list.length(live_ids) && list.all(
    entries,
    fn(entry) {
      entry.1st == vault && entry.3rd == 1 && bytearray.length(entry.2nd) == 32 && list.has(
        live_ids,
        entry.2nd,
      )
    },
  )
}

/// Read the script credential of a ledger-selected enterprise input.
pub fn vault_policy(
  inputs: List<Input>,
  own_ref: OutputReference,
) -> Option<ScriptHash> {
  when list.find(inputs, fn(input) { input.output_reference == own_ref }) is {
    Some(input) ->
      when input.output.address is {
        Address { payment_credential: Script(hash), stake_credential: None } ->
          if bytearray.length(hash) == 28 {
            Some(hash)
          } else {
            None
          }
        _ -> None
      }
    None -> None
  }
}

/// Partition this vault's consumed inputs; unrelated wallet/script inputs are ignored.
pub fn groups_cover_inputs(
  inputs: List<Input>,
  policy: ScriptHash,
  groups: List<List<OutputReference>>,
) -> Bool {
  let vault = from_script(policy)
  let own_inputs = list.filter_map(
    inputs,
    fn(input) {
      if input.output.address == vault {
        Some(input.output_reference)
      } else {
        None
      }
    },
  )
  if list.all(
    groups,
    fn(group) {
      !list.is_empty(group) && bounded_list(group, max_protectors + 2) && list.all(
        group,
        valid_reference,
      )
    },
  ) {
    let assigned = list.flat_map(groups, fn(group) { group })
    list.length(own_inputs) == list.length(assigned) && unique(assigned) && list.all(
      assigned,
      fn(ref) { list.has(own_inputs, ref) },
    )
  } else {
    False
  }
}

pub fn exact_own_mint(
  mint: Assets,
  policy: ScriptHash,
  expected: List<(ByteArray, Int)>,
) -> Bool {
  if bytearray.length(policy) == 28 && bounded_list(
    expected,
    2 * max_auth_groups,
  ) && list.all(
    expected,
    fn(entry) {
      let (name, delta) = entry
      bytearray.length(name) == 32 && ( delta == 1 || delta == -1 )
    },
  ) && unique(list.map(expected, fn(entry) { entry.1st })) {
    let expected_value = list.foldl(
      expected,
      assets.zero,
      fn(entry, value) { assets.add(value, policy, entry.1st, entry.2nd) },
    )
    assets.tokens(mint, policy) == assets.tokens(expected_value, policy)
  } else {
    False
  }
}

/// Validate the bounded mint-group descriptors before resolving consumed inputs.
pub fn valid_auth_groups(actions: List<AuthAction>) -> Bool {
  !list.is_empty(actions) && bounded_list(actions, max_auth_groups) && auth_groups(
    actions,
    None,
    [],
  )
}

fn auth_groups(
  actions: List<AuthAction>,
  previous: Option<OutputReference>,
  seen: List<OutputReference>,
) -> Bool {
  when actions is {
    [] -> True
    [action, ..rest] -> {
      let (coordinator, mandatory, protection) = when action is {
        Originate { offer_ref, protection_refs } ->
          (offer_ref, [offer_ref], protection_refs)
        Close { loan_ref } -> (loan_ref, [loan_ref], [])
        RefinanceAuth { old_loan_ref, new_offer_ref, protection_refs } ->
          (old_loan_ref, [old_loan_ref, new_offer_ref], protection_refs)
      }
      if bounded_list(protection, max_protectors) {
        let refs = list.concat(mandatory, protection)
        let ordered = when previous is {
          None -> True
          Some(ref) ->
            when
              bytearray.compare(ref.transaction_id, coordinator.transaction_id)
            is {
              Less -> True
              Equal -> ref.output_index < coordinator.output_index
              Greater -> False
            }
        }
        ordered && unique(refs) && list.all(
          refs,
          fn(ref) { valid_reference(ref) && !list.has(seen, ref) },
        ) && auth_groups(rest, Some(coordinator), list.concat(refs, seen))
      } else {
        False
      }
    }
  }
}
