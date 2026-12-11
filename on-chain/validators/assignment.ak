use aiken/interval
use cardano/assets
use cardano/transaction.{Input, Output, Transaction, placeholder}
use shield/accounting.{native_value}
use shield/assignment.{assign}
use shield/test_fixtures.{
  inline_output, key, loan, loan_output, owner, policy, ref,
}
use shield/transitions.{assignment_successor}
use shield/types.{
  AgreementDatum, AssignLenderTag, Assignment, Purchase, SettlementTag,
  protocol_version,
}

test t33_t34_t35_assignment_requires_three_parties_and_preserves_exact_state() {
  let old = loan(500, 50, 6_000_000, [100, 80, 50])
  let old_output = loan_output(old)
  let buyer = owner(17)
  let request = Assignment {
    buyer,
    purchase: 130,
    deposit_ordinals: [],
    added_deposit: 3_000_000,
  }
  expect Some(next) = assignment_successor(old, None, request)
  let tag = SettlementTag {
    protocol_version,
    action: AssignLenderTag,
    entity_id: old.id,
    state_version: old.state_version,
    role: Purchase,
    ordinal: 0,
  }
  let payment = inline_output(
    old.lender.payout_address,
    native_value(old.principal_asset, request.purchase, 0),
    tag,
  )
  let state = loan_output(next)
  let tx = Transaction {
    ..placeholder,
    inputs: [Input { output_reference: ref(37, 0), output: old_output }],
    outputs: [state, payment],
    extra_signatories: [
      old.borrower.payment_key_hash,
      old.lender.payment_key_hash,
      buyer.payment_key_hash,
    ],
    validity_range: interval.between(old.maturity_ms - 15, old.maturity_ms - 1),
  }
  let accepted = fn(transaction) {
    assign(policy, old_output, old, transaction, [], None, request)
  }
  let moved_deadline = loan_output(
    AgreementDatum { ..next, maturity_ms: old.maturity_ms + 1 },
  )
  let stolen_role = loan_output(AgreementDatum { ..next, borrower: owner(34) })
  let short_deposit = Output {
    ..state,
    value: assets.add(state.value, "", "", -1),
  }
  let other_version = loan_output(
    AgreementDatum { ..next, state_version: old.state_version + 2 },
  )
  and {
    accepted(tx),
    !accepted(
      Transaction {
        ..tx,
        extra_signatories: [
          old.borrower.payment_key_hash,
          buyer.payment_key_hash,
        ],
      },
    ),
    !accepted(
      Transaction {
        ..tx,
        extra_signatories: [old.lender.payment_key_hash, buyer.payment_key_hash],
      },
    ),
    !accepted(
      Transaction {
        ..tx,
        extra_signatories: [
          old.borrower.payment_key_hash,
          old.lender.payment_key_hash,
          key(99),
        ],
      },
    ),
    !accepted(Transaction { ..tx, outputs: [moved_deadline, payment] }),
    !accepted(Transaction { ..tx, outputs: [stolen_role, payment] }),
    !accepted(Transaction { ..tx, outputs: [short_deposit, payment] }),
    !accepted(Transaction { ..tx, outputs: [other_version, payment] }),
    !accepted(Transaction { ..tx, outputs: [state, payment, payment] }),
    !accepted(Transaction { ..tx, outputs: [state] }),
    !accepted(Transaction { ..tx, outputs: [state, state, payment] }),
    !accepted(
      Transaction {
        ..tx,
        validity_range: interval.between(old.maturity_ms - 1, old.maturity_ms),
      },
    ),
    !accepted(Transaction { ..tx, mint: assets.from_asset(policy, old.id, 1) }),
  }
}
