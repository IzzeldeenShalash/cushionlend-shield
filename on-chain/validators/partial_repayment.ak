use aiken/collection/list
use aiken/interval
use cardano/assets
use cardano/transaction.{Input, Output, Transaction, placeholder}
use shield/accounting.{native_value}
use shield/amounts.{max_uint64}
use shield/repayment.{settle_partial}
use shield/test_fixtures.{
  inline_output, loan, loan_output, policy, ref, wallet_output,
}
use shield/transitions.{partial_from_authenticated}
use shield/types.{
  AgreementDatum, Collateral, OutputFunding, PartialTag, Repayment, Reserve,
  SettlementTag, protocol_version,
}

fn fixture(
  state: AgreementDatum,
  payment: Int,
) -> (Output, Transaction, List<OutputFunding>) {
  let input = loan_output(state)
  expect Some(next) = partial_from_authenticated(state, payment)
  let tag = SettlementTag {
    protocol_version,
    action: PartialTag,
    entity_id: state.id,
    state_version: state.state_version,
    role: Repayment,
    ordinal: 0,
  }
  let debt = inline_output(
    state.lender.payout_address,
    native_value(state.principal_asset, payment, 2_000_000),
    tag,
  )
  let released = state.remaining_collateral_ada - next.remaining_collateral_ada
  let col = if released == 0 {
    []
  } else {
    [
      inline_output(
        state.borrower.payout_address,
        assets.from_lovelace(released),
        SettlementTag { ..tag, role: Collateral },
      ),
    ]
  }
  let (reserves, funding) = list.indexed_foldr(
    list.map2(
      state.protectors,
      next.protectors,
      fn(before, after) {
        (before.owner, before.remaining_reserve - after.remaining_reserve)
      },
    ),
    ([], []),
    fn(index, delta, acc) {
      if delta.2nd == 0 {
        acc
      } else {
        let tag = SettlementTag { ..tag, role: Reserve, ordinal: index }
        (
          [
            inline_output(
              delta.1st.payout_address,
              native_value(state.principal_asset, delta.2nd, 2_000_000),
              tag,
            ),
            ..acc.1st
          ],
          [OutputFunding { tag, lovelace: 2_000_000 }, ..acc.2nd],
        )
      }
    },
  )
  (
    input,
    Transaction {
      ..placeholder,
      inputs: [
        Input { output_reference: ref(42, 0), output: input },
        Input { output_reference: ref(43, 0), output: wallet_output() },
      ],
      outputs: [loan_output(next), debt, ..list.concat(col, reserves)],
      validity_range: interval.between(
        state.maturity_ms - 50,
        state.maturity_ms - 1,
      ),
      extra_signatories: [state.borrower.payment_key_hash],
    },
    [OutputFunding { tag, lovelace: 2_000_000 }, ..funding],
  )
}

test t26_partial_is_strictly_positive_and_below_remaining_debt() {
  let state = loan(1_000_000, 50_000, 7_500_000, [150_000, 100_000, 80_000])
  let (input, tx, funding) = fixture(state, 350_000)
  settle_partial(policy, input, state, tx, funding, 350_000) && list.all(
    [0, -1, state.remaining_debt, state.remaining_debt + 1],
    fn(payment) { !settle_partial(policy, input, state, tx, funding, payment) },
  ) && partial_from_authenticated(
    AgreementDatum { ..state, state_version: max_uint64 },
    1,
  ) == None
}

test t27_t43_cumulative_release_uses_exact_original_terms_and_omits_zero_deltas() {
  let state = loan(
    1_000_000_000,
    50_000_000,
    10_000_000_000,
    [150_000_000, 100_000_000],
  )
  expect Some(one) = partial_from_authenticated(state, 1)
  expect Some(two) = partial_from_authenticated(one, 166_666_665)
  expect Some(split) = partial_from_authenticated(two, 183_333_334)
  expect Some(single) = partial_from_authenticated(state, 350_000_000)
  let small = loan(9_000_000, 1_000_000, 5_000_000, [])
  let (input, tx, funding) = fixture(small, 1)
  and {
    split == AgreementDatum { ..single, state_version: 3 },
    single.remaining_debt == 700_000_000,
    single.remaining_collateral_ada == 6_666_666_667,
    list.map(single.protectors, fn(share) { share.remaining_reserve }) == [
      100_000_000, 66_666_666,
    ],
    list.length(tx.outputs) == 2,
    settle_partial(policy, input, small, tx, funding, 1),
  }
}

test t28_t29_partial_rejects_changed_terms_extra_release_or_loss_of_deposit() {
  let state = loan(1_000_000, 50_000, 7_500_000, [150_000, 100_000, 80_000])
  let payment = 350_000
  let (input, tx, funding) = fixture(state, payment)
  expect [successor, debt, collateral, reserve, ..rest] = tx.outputs
  expect Some(next) = partial_from_authenticated(state, payment)
  let early = loan_output(
    AgreementDatum { ..next, maturity_ms: next.maturity_ms - 1 },
  )
  let wrong_version = loan_output(
    AgreementDatum { ..next, state_version: next.state_version + 1 },
  )
  let small_deposit = Output {
    ..successor,
    value: assets.merge(successor.value, assets.from_lovelace(-1)),
  }
  let protected_value = assets.add(
    reserve.value,
    state.principal_asset.policy_id,
    state.principal_asset.asset_name,
    1,
  )
  let overrelease = Output { ..reserve, value: protected_value }
  let too_much_ada = Output {
    ..collateral,
    value: assets.merge(collateral.value, assets.from_lovelace(1)),
  }
  let wrong_debt = Output {
    ..debt,
    value: assets.add(
      debt.value,
      state.principal_asset.policy_id,
      state.principal_asset.asset_name,
      -1,
    ),
  }
  list.all(
    [
      Transaction { ..tx, outputs: [early, debt, collateral, reserve, ..rest] },
      Transaction {
        ..tx,
        outputs: [wrong_version, debt, collateral, reserve, ..rest],
      },
      Transaction {
        ..tx,
        outputs: [small_deposit, debt, collateral, reserve, ..rest],
      },
      Transaction {
        ..tx,
        outputs: [successor, debt, collateral, overrelease, ..rest],
      },
      Transaction {
        ..tx,
        outputs: [successor, debt, too_much_ada, reserve, ..rest],
      },
      Transaction {
        ..tx,
        outputs: [successor, wrong_debt, collateral, reserve, ..rest],
      },
      Transaction { ..tx, outputs: [reserve, ..tx.outputs] },
      Transaction { ..tx, outputs: [successor, ..tx.outputs] },
      Transaction { ..tx, mint: assets.from_asset(policy, state.id, -1) },
      Transaction {
        ..tx,
        inputs: [
          Input { output_reference: ref(44, 0), output: input },
          ..tx.inputs
        ],
      },
      Transaction { ..tx, extra_signatories: [state.lender.payment_key_hash] },
      Transaction {
        ..tx,
        validity_range: interval.between(
          state.maturity_ms - 1,
          state.maturity_ms,
        ),
      },
    ],
    fn(invalid) {
      !settle_partial(policy, input, state, invalid, funding, payment)
    },
  ) && !settle_partial(policy, input, state, tx, [], payment)
}
