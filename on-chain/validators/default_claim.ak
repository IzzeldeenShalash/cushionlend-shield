use aiken/collection/list
use aiken/interval
use cardano/assets
use cardano/transaction.{Input, Output, Spend, Transaction, placeholder}
use shield/accounting.{native_value}
use shield/agreement_auth.{close}
use shield/repayment.{settle}
use shield/test_fixtures.{
  deposit, inline_output, key, loan, loan_output, policy, principal, ref,
}
use shield/types.{
  AgreementDatum, Default, DefaultProceeds, DefaultTag, SettlementTag,
  SpendRedeemer, StateDeposit, protocol_version,
}

fn fixture(reserves: List<Int>) -> (AgreementDatum, Transaction) {
  let original = loan(500, 50, 5_000_000, reserves)
  let state = AgreementDatum {
    ..original,
    deposits: [deposit(2, 2_400_000, 0), deposit(3, 3_000_000, 1)],
  }
  let tag = SettlementTag {
    protocol_version,
    action: DefaultTag,
    entity_id: state.id,
    state_version: state.state_version,
    role: DefaultProceeds,
    ordinal: 0,
  }
  let amount = list.foldl(reserves, 0, fn(item, sum) { item + sum })
  let proceeds = inline_output(
    state.lender.payout_address,
    native_value(principal(), amount, state.remaining_collateral_ada),
    tag,
  )
  let refunds = list.map(
    state.deposits,
    fn(right) {
      inline_output(
        right.owner.payout_address,
        assets.from_lovelace(right.lovelace),
        SettlementTag { ..tag, role: StateDeposit, ordinal: right.ordinal },
      )
    },
  )
  let action: Data = SpendRedeemer { action: Default, funding: [] }
  (
    state,
    Transaction {
      ..placeholder,
      inputs: [
        Input { output_reference: ref(8, 0), output: loan_output(state) },
      ],
      outputs: [proceeds, ..refunds],
      validity_range: interval.between(state.maturity_ms, state.maturity_ms),
      extra_signatories: [state.lender.payment_key_hash],
      redeemers: [Pair(Spend(ref(8, 0)), action)],
      mint: assets.from_asset(policy, state.id, -1),
    },
  )
}

fn valid(state: AgreementDatum, tx: Transaction) -> Bool {
  when tx.inputs is {
    [input] ->
      close(policy, tx, ref(8, 0)) && settle(
        policy,
        input.output,
        state,
        tx,
        [],
        True,
      )
    _ -> False
  }
}

test default_measures_in_kind_proceeds_with_or_without_protection() {
  let (protected, with_reserve) = fixture([98])
  let (unprotected, no_reserve) = fixture([])
  valid(protected, with_reserve) && valid(unprotected, no_reserve)
}

test t15_t16_t17_exact_maturity_is_the_first_admissible_tick() {
  let (state, tx) = fixture([98])
  let t = state.maturity_ms
  valid(state, tx) && valid(
    state,
    Transaction { ..tx, validity_range: interval.between(t + 1, t + 1) },
  ) && list.all(
    [
      interval.between(t - 1, t - 1),
      interval.between(t - 1, t),
      interval.between(t - 2, t + 20),
      interval.between(t, t + 120_000),
      interval.after(t),
    ],
    fn(range) { !valid(state, Transaction { ..tx, validity_range: range }) },
  )
}

test t18_requires_the_lender_key() {
  let (state, tx) = fixture([98])
  valid(
    state,
    Transaction { ..tx, extra_signatories: [key(4), ..tx.extra_signatories] },
  ) && !valid(
    state,
    Transaction {
      ..tx,
      extra_signatories: [state.borrower.payment_key_hash, key(4)],
    },
  )
}

test t24_requires_combined_reserve_and_collateral_and_every_deposit() {
  let (state, tx) = fixture([98])
  expect [proceeds, borrower_refund, another_refund] = tx.outputs
  let short_reserve = Output {
    ..proceeds,
    value: native_value(principal(), 97, state.remaining_collateral_ada),
  }
  let no_reserve = Output {
    ..proceeds,
    value: assets.from_lovelace(state.remaining_collateral_ada),
  }
  let short_collateral = Output {
    ..proceeds,
    value: native_value(principal(), 98, state.remaining_collateral_ada - 1),
  }
  let stolen = Output {
    ..borrower_refund,
    address: state.lender.payout_address,
  }
  list.all(
    [
      [short_reserve, borrower_refund, another_refund],
      [no_reserve, borrower_refund, another_refund],
      [short_collateral, borrower_refund, another_refund],
      [proceeds, stolen, another_refund],
      [proceeds, borrower_refund],
      [proceeds, borrower_refund, borrower_refund, another_refund],
    ],
    fn(outputs) { !valid(state, Transaction { ..tx, outputs }) },
  )
}

test t24_t25_rejects_fake_burn_spent_input_and_successor() {
  let (state, tx) = fixture([98])
  expect [actual] = tx.inputs
  let false_token = assets.from_asset(key(9), state.id, -1)
  and {
    !valid(state, Transaction { ..tx, inputs: [] }),
    !valid(state, Transaction { ..tx, mint: false_token }),
    !valid(state, Transaction { ..tx, mint: assets.zero }),
    !valid(
      state,
      Transaction { ..tx, mint: assets.from_asset(policy, state.id, -2) },
    ),
    !valid(state, Transaction { ..tx, outputs: [actual.output, ..tx.outputs] }),
  }
}
