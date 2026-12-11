use aiken/collection/list
use cardano/address.{from_script, with_delegation_key}
use cardano/assets
use cardano/transaction.{Input, Output, Transaction, placeholder}
use shield/accounting.{
  at_vault_inline, bounded_datum, deposit_total, exact_agreement_value,
  exact_auth_destinations, exact_offer_value, exact_own_mint,
  groups_cover_inputs, native_value, reserve_total, valid_asset,
  valid_auth_groups, valid_reference, vault_policy,
}
use shield/amounts.{max_lovelace}
use shield/test_fixtures.{
  bytes, deposit, key, loan, loan_output, policy, principal, ref, share,
  wallet_output,
}
use shield/types.{AssetId, Close, Originate, RefinanceAuth}

test exact_assets_and_deposit_rights() {
  let asset = principal()
  let value = native_value(asset, 100, 3_000_000)
  let deposits = [deposit(2, 2_000_000, 0), deposit(3, 4_000_000, 1)]
  let state = loan(1000, 100, 10_000_000, [400])
  let locked = loan_output(state).value
  and {
    valid_asset(AssetId { ..asset, asset_name: "" }),
    !valid_asset(AssetId { ..asset, asset_name: bytes(1, 33) }),
    !valid_asset(AssetId { ..asset, policy_id: #"01" }),
    exact_offer_value(value, asset, 100, 3_000_000),
    !exact_offer_value(
      value,
      AssetId { ..asset, policy_id: key(12) },
      100,
      3_000_000,
    ),
    !exact_offer_value(
      assets.add(value, key(6), #"aa", 1),
      asset,
      100,
      3_000_000,
    ),
    !exact_offer_value(value, asset, 99, 3_000_000),
    !exact_offer_value(value, asset, 100, 2_999_999),
    deposit_total(deposits) == Some(6_000_000),
    deposit_total([]) == None,
    deposit_total([deposit(2, 1, 1)]) == None,
    deposit_total([deposit(2, 1, 0), deposit(2, 1, 0)]) == None,
    deposit_total([deposit(2, max_lovelace, 0), deposit(2, 1, 1)]) == None,
    deposit_total(list.repeat(deposit(2, 1, 0), 30)) == None,
    reserve_total([share(3, 400), share(4, 600)]) == Some(1000),
    reserve_total(list.repeat(share(3, 400), 30)) == None,
    exact_agreement_value(
      locked,
      policy,
      state.id,
      asset,
      state.remaining_collateral_ada,
      state.deposits,
      state.protectors,
    ),
    !exact_agreement_value(
      locked,
      key(12),
      state.id,
      asset,
      state.remaining_collateral_ada,
      state.deposits,
      state.protectors,
    ),
    !exact_agreement_value(
      assets.add(locked, policy, state.id, 1),
      policy,
      state.id,
      asset,
      state.remaining_collateral_ada,
      state.deposits,
      state.protectors,
    ),
    !valid_reference(ref(1, 65_536)),
    valid_reference(ref(1, 65_535)),
  }
}

test required_input_groups_and_authentication_identity() {
  let base = loan_output(loan(1000, 100, 10_000_000, []))
  let first = Input { output_reference: ref(1, 0), output: base }
  let second = Input { output_reference: ref(2, 0), output: base }
  let unrelated = Input { output_reference: ref(3, 0), output: wallet_output() }
  let ctx = Transaction { ..placeholder, inputs: [first, unrelated, second] }
  let scoped = [[first.output_reference, second.output_reference]]
  and {
    vault_policy(ctx.inputs, first.output_reference) == Some(policy),
    vault_policy(ctx.inputs, unrelated.output_reference) == None,
    vault_policy(ctx.inputs, ref(5, 0)) == None,
    vault_policy(
      [
        Input {
          ..first,
          output: Output {
            ..base,
            address: with_delegation_key(from_script(policy), key(5)),
          },
        },
      ],
      first.output_reference,
    ) == None,
    groups_cover_inputs(ctx.inputs, policy, scoped),
    groups_cover_inputs(
      ctx.inputs,
      policy,
      [[first.output_reference], [second.output_reference]],
    ),
    !groups_cover_inputs(ctx.inputs, policy, [[first.output_reference]]),
    !groups_cover_inputs(
      ctx.inputs,
      policy,
      [[first.output_reference, first.output_reference]],
    ),
    !groups_cover_inputs(
      ctx.inputs,
      policy,
      [[first.output_reference, unrelated.output_reference]],
    ),
    !groups_cover_inputs(
      ctx.inputs,
      policy,
      [list.repeat(first.output_reference, 32)],
    ),
  }
}

test whole_policy_mint_and_destination_checks() {
  let state = loan(1000, 100, 10_000_000, [])
  let output = loan_output(state)
  let old_id = bytes(31, 32)
  let mint = assets.add(
    assets.from_asset(policy, state.id, 1),
    policy,
    old_id,
    -1,
  )
  let plan = [(old_id, -1), (state.id, 1)]
  and {
    exact_own_mint(assets.add(mint, key(17), #"0102", 5), policy, plan),
    !exact_own_mint(assets.add(mint, policy, bytes(19, 32), 1), policy, plan),
    !exact_own_mint(mint, policy, [(state.id, 1)]),
    !exact_own_mint(mint, policy, [(state.id, 1), (state.id, -1)]),
    !exact_own_mint(mint, policy, [(state.id, 2)]),
    exact_auth_destinations([wallet_output(), output], policy, [state.id]),
    !exact_auth_destinations([output, output], policy, [state.id]),
    !exact_auth_destinations(
      [Output { ..output, address: wallet_output().address }],
      policy,
      [state.id],
    ),
    !exact_auth_destinations(
      [Output { ..output, value: assets.add(output.value, policy, old_id, 1) }],
      policy,
      [state.id],
    ),
    !exact_auth_destinations([output], policy, []),
  }
}

test bounded_ordered_auth_groups_and_datums() {
  let group = Originate { offer_ref: ref(10, 0), protection_refs: [ref(8, 0)] }
  let other = RefinanceAuth {
    old_loan_ref: ref(10, 1),
    new_offer_ref: ref(14, 0),
    protection_refs: [ref(7, 0)],
  }
  let closing = Close { loan_ref: ref(11, 0) }
  let data: Data = bytes(1, 2080)
  let output = loan_output(loan(1000, 100, 10_000_000, []))
  and {
    valid_auth_groups([group, other, closing]),
    !valid_auth_groups([other, group, closing]),
    !valid_auth_groups([group, Close { loan_ref: ref(8, 0) }]),
    !valid_auth_groups(
      [
        Originate {
          offer_ref: ref(10, 0),
          protection_refs: list.repeat(ref(11, 0), 34),
        },
      ],
    ),
    !valid_auth_groups(list.repeat(group, 32)),
    !valid_auth_groups([]),
    !bounded_datum(data),
    !at_vault_inline(output, policy, data),
  }
}
