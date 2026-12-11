use aiken/collection/list
use aiken/interval
use cardano/address.{with_delegation_key}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Mint, Output, Spend, Transaction, placeholder,
}
use shield/accounting.{native_value}
use shield/agreement_auth.{close, close_pair}
use shield/repayment.{settle}
use shield/test_fixtures.{
  inline_output, key, loan, loan_output, policy, principal, ref, wallet_output,
}
use shield/types.{
  AgreementDatum, AuthRedeemer, CancelLender, Close, Collateral, OutputFunding,
  Repay, RepayTag, Repayment, Reserve, SettlementTag, SpendRedeemer,
  StateDeposit, agreement_id, protocol_version,
}

fn fixture(
  reserves: List<Int>,
) -> (AgreementDatum, Transaction, List<OutputFunding>) {
  let state = loan(500, 50, 5_000_000, reserves)
  let reference = ref(42, 0)
  let tag = SettlementTag {
    protocol_version,
    action: RepayTag,
    entity_id: state.id,
    state_version: state.state_version,
    role: Repayment,
    ordinal: 0,
  }
  let funding = [
    OutputFunding { tag, lovelace: 2_000_000 },
    ..list.indexed_map(
      state.protectors,
      fn(index, _) {
        OutputFunding {
          tag: SettlementTag { ..tag, role: Reserve, ordinal: index },
          lovelace: 2_000_000,
        }
      },
    )
  ]
  let debt = inline_output(
    state.lender.payout_address,
    native_value(principal(), state.remaining_debt, 2_000_000),
    tag,
  )
  let collateral = inline_output(
    state.borrower.payout_address,
    assets.from_lovelace(state.remaining_collateral_ada),
    SettlementTag { ..tag, role: Collateral },
  )
  let provider_refunds = list.indexed_map(
    state.protectors,
    fn(index, share) {
      inline_output(
        share.owner.payout_address,
        native_value(principal(), share.remaining_reserve, 2_000_000),
        SettlementTag { ..tag, role: Reserve, ordinal: index },
      )
    },
  )
  let deposits = list.map(
    state.deposits,
    fn(right) {
      inline_output(
        right.owner.payout_address,
        assets.from_lovelace(right.lovelace),
        SettlementTag { ..tag, role: StateDeposit, ordinal: right.ordinal },
      )
    },
  )
  let mint: Data = AuthRedeemer { actions: [Close { loan_ref: reference }] }
  let spend: Data = SpendRedeemer { action: Repay, funding }
  (
    state,
    Transaction {
      ..placeholder,
      inputs: [
        Input { output_reference: reference, output: loan_output(state) },
      ],
      outputs: [debt, collateral, ..list.concat(provider_refunds, deposits)],
      validity_range: interval.between(
        state.maturity_ms - 50,
        state.maturity_ms - 1,
      ),
      extra_signatories: [state.borrower.payment_key_hash],
      mint: assets.from_asset(policy, state.id, -1),
      redeemers: [Pair(Spend(reference), spend), Pair(Mint(policy), mint)],
    },
    funding,
  )
}

fn valid(
  state: AgreementDatum,
  tx: Transaction,
  funding: List<OutputFunding>,
) -> Bool {
  when
    list.find(tx.inputs, fn(input) { input.output_reference == ref(42, 0) })
  is {
    Some(input) ->
      close(policy, tx, input.output_reference) && settle(
        policy,
        input.output,
        state,
        tx,
        funding,
        False,
      )
    None -> False
  }
}

test repay_protected_and_unprotected_before_maturity_with_independent_signer() {
  let (shielded, shielded_tx, shielded_funding) = fixture([99])
  let (plain, plain_tx, plain_funding) = fixture([])
  valid(shielded, shielded_tx, shielded_funding) && valid(
    plain,
    plain_tx,
    plain_funding,
  )
}

test t15_t16_t17_repayment_range_includes_last_tick_before_maturity_only() {
  let (state, tx, funding) = fixture([99])
  let maturity = state.maturity_ms
  let cases = [
    interval.between(maturity - 1, maturity),
    interval.between(maturity, maturity + 1),
    interval.between(maturity - 120_001, maturity - 1),
    interval.after(maturity - 1),
    interval.between(maturity - 1, maturity - 2),
  ]
  valid(
    state,
    Transaction {
      ..tx,
      validity_range: interval.between(maturity - 1, maturity - 1),
    },
    funding,
  ) && list.all(
    cases,
    fn(range) {
      !valid(state, Transaction { ..tx, validity_range: range }, funding)
    },
  )
}

test t18_t19_signer_membership_allows_unrelated_wallet_inputs() {
  let (state, tx, funding) = fixture([])
  let extra = Input { output_reference: ref(6, 0), output: wallet_output() }
  valid(
    state,
    Transaction {
      ..tx,
      inputs: [extra, ..tx.inputs],
      extra_signatories: [key(8), ..tx.extra_signatories],
    },
    funding,
  ) && !valid(
    state,
    Transaction { ..tx, extra_signatories: [state.lender.payment_key_hash] },
    funding,
  )
}

test t20_t21_t22_t23_repayment_reserve_collateral_and_deposit_cannot_be_diverted() {
  let (state, tx, funding) = fixture([99])
  expect [debt, collateral, reserve, deposit] = tx.outputs
  let short_debt = Output {
    ..debt,
    value: native_value(principal(), state.remaining_debt - 1, 2_000_000),
  }
  let wrong_collateral = Output {
    ..collateral,
    address: with_delegation_key(collateral.address, key(17)),
  }
  let short_deposit = Output {
    ..deposit,
    value: assets.merge(deposit.value, assets.from_lovelace(-1)),
  }
  and {
    !valid(
      state,
      Transaction { ..tx, outputs: [collateral, reserve, deposit] },
      funding,
    ),
    !valid(
      state,
      Transaction { ..tx, outputs: [short_debt, collateral, reserve, deposit] },
      funding,
    ),
    !valid(
      state,
      Transaction { ..tx, outputs: [debt, collateral, deposit] },
      funding,
    ),
    !valid(
      state,
      Transaction { ..tx, outputs: [debt, wrong_collateral, reserve, deposit] },
      funding,
    ),
    !valid(
      state,
      Transaction { ..tx, outputs: [debt, collateral, reserve, short_deposit] },
      funding,
    ),
    !valid(
      AgreementDatum { ..state, remaining_debt: state.remaining_debt - 1 },
      tx,
      funding,
    ),
    !valid(
      AgreementDatum { ..state, maturity_ms: state.maturity_ms + 1 },
      tx,
      funding,
    ),
  }
}

test t24_t25_exact_burn_requires_repayment_and_consumed_authentic_input() {
  let (state, tx, funding) = fixture([99])
  expect [loan_input] = tx.inputs
  let no_token = Input {
    ..loan_input,
    output: Output {
      ..loan_input.output,
      value: assets.from_lovelace(7_400_000),
    },
  }
  let cancel_action: Data = SpendRedeemer { action: CancelLender, funding }
  let fake_burn = assets.from_asset(key(77), state.id, -1)
  and {
    !valid(state, Transaction { ..tx, inputs: [] }, funding),
    !valid(state, Transaction { ..tx, inputs: [no_token] }, funding),
    !valid(state, Transaction { ..tx, mint: fake_burn }, funding),
    !valid(
      state,
      Transaction { ..tx, mint: assets.from_asset(policy, state.id, -2) },
      funding,
    ),
    !valid(
      state,
      Transaction { ..tx, outputs: [loan_input.output, ..tx.outputs] },
      funding,
    ),
    !valid(
      state,
      Transaction { ..tx, redeemers: [Pair(Spend(ref(42, 0)), cancel_action)] },
      funding,
    ),
  }
}

test t12_t13_t14_terminal_groups_require_independent_payouts_and_input_accounting() {
  let (first, one, first_funding) = fixture([99])
  let origin = ref(10, 1)
  let second = AgreementDatum {
    ..first,
    id: agreement_id(origin),
    origin_offer_ref: origin,
  }
  let first_ref = ref(42, 0)
  let second_ref = ref(42, 1)
  let next = Input { output_reference: second_ref, output: loan_output(second) }
  let outside = Input { output_reference: ref(6, 0), output: wallet_output() }
  let second_payouts = list.map(
    one.outputs,
    fn(output) {
      expect InlineDatum(raw) = output.datum
      expect tag: SettlementTag = raw
      Output {
        ..output,
        datum: InlineDatum(SettlementTag { ..tag, entity_id: second.id }),
      }
    },
  )
  let second_funding = list.map(
    first_funding,
    fn(entry) {
      OutputFunding {
        ..entry,
        tag: SettlementTag { ..entry.tag, entity_id: second.id },
      }
    },
  )
  let second_spend: Data = SpendRedeemer {
    action: Repay,
    funding: second_funding,
  }
  let batch = Transaction {
    ..one,
    inputs: [outside, next, ..one.inputs],
    outputs: list.concat(one.outputs, second_payouts),
    mint: assets.add(one.mint, policy, second.id, -1),
    redeemers: [Pair(Spend(second_ref), second_spend), ..one.redeemers],
    extra_signatories: [key(8), ..one.extra_signatories],
  }
  let unassigned = Input { ..next, output_reference: ref(42, 2) }
  expect [first_input] = one.inputs
  and {
    close_pair(policy, batch, first_ref, second_ref),
    settle(policy, first_input.output, first, batch, first_funding, False),
    settle(policy, next.output, second, batch, second_funding, False),
    !settle(
      policy,
      next.output,
      second,
      Transaction { ..batch, outputs: one.outputs },
      second_funding,
      False,
    ),
    !close_pair(policy, batch, first_ref, first_ref),
    !close_pair(policy, batch, second_ref, first_ref),
    !close_pair(policy, batch, first_ref, ref(42, 2)),
    !close_pair(
      policy,
      Transaction { ..batch, inputs: [unassigned, ..batch.inputs] },
      first_ref,
      second_ref,
    ),
    !close_pair(
      policy,
      Transaction { ..batch, mint: one.mint },
      first_ref,
      second_ref,
    ),
  }
}
