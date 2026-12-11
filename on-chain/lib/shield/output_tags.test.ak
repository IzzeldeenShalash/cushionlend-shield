use aiken/collection/list
use aiken/fuzz
use cardano/address.{with_delegation_key}
use cardano/assets
use cardano/transaction.{NoDatum, Output, Transaction, placeholder}
use shield/accounting.{native_value}
use shield/output_tags.{Obligation, PayoutScope, exact_payouts}
use shield/test_fixtures.{
  bytes, inline_output, key, owner, principal, wallet_output,
}
use shield/types.{OutputFunding, RepayTag, Repayment, SettlementTag}

fn tag(id: Int, version: Int) -> SettlementTag {
  SettlementTag {
    protocol_version: 1,
    action: RepayTag,
    entity_id: bytes(id, 32),
    state_version: version,
    role: Repayment,
    ordinal: 0,
  }
}

fn scope(id: Int) -> PayoutScope {
  PayoutScope { action: RepayTag, entity_id: bytes(id, 32) }
}

fn payout(the_tag: SettlementTag, tokens: Int, additional: Int) -> Output {
  inline_output(
    owner(1).payout_address,
    native_value(principal(), tokens, additional),
    the_tag,
  )
}

fn obligation(the_tag: SettlementTag, tokens: Int) -> Obligation {
  Obligation {
    tag: the_tag,
    address: owner(1).payout_address,
    economic_value: native_value(principal(), tokens, 0),
  }
}

test scoped_tagged_funding_requires_exact_address_and_value() {
  let required = obligation(tag(11, 2), 400)
  let funding = OutputFunding { tag: required.tag, lovelace: 2_000_000 }
  let correct = payout(required.tag, 400, funding.lovelace)
  let other_stake = Output {
    ..correct,
    address: with_delegation_key(correct.address, key(12)),
  }
  let unrelated = inline_output(
    owner(5).payout_address,
    assets.from_lovelace(2_000_000),
    #"0708",
  )
  let ctx = Transaction {
    ..placeholder,
    outputs: [wallet_output(), unrelated, correct],
  }
  let scopes = [scope(11)]
  and {
    exact_payouts(ctx.outputs, scopes, [required], [funding]),
    !exact_payouts([other_stake], scopes, [required], [funding]),
    !exact_payouts(
      [payout(required.tag, 399, funding.lovelace)],
      scopes,
      [required],
      [funding],
    ),
    !exact_payouts(
      [payout(required.tag, 400, funding.lovelace - 1)],
      scopes,
      [required],
      [funding],
    ),
    !exact_payouts([correct], scopes, [required], []),
    !exact_payouts([correct], scopes, [required], [funding, funding]),
    !exact_payouts(
      [correct],
      scopes,
      [required],
      [OutputFunding { ..funding, tag: tag(12, 2) }],
    ),
    !exact_payouts([correct], scopes, [required], list.repeat(funding, 24)),
    !exact_payouts([correct], scopes, list.repeat(required, 24), [funding]),
    !exact_payouts(
      [Output { ..correct, datum: NoDatum }],
      scopes,
      [required],
      [funding],
    ),
    !exact_payouts(
      [
        Output {
          ..correct,
          value: assets.add(correct.value, key(16), #"01", 1),
        },
      ],
      scopes,
      [required],
      [funding],
    ),
    !exact_payouts([correct], scopes, [], []),
    exact_payouts([unrelated], scopes, [], []),
    !exact_payouts(
      [correct],
      scopes,
      [Obligation { ..required, economic_value: assets.zero }],
      [funding],
    ),
  }
}

test tag_namespaces_preserve_cross_group_composition() {
  let first = tag(11, 2)
  let second = tag(12, 2)
  let stale = payout(tag(11, 1), 400, 0)
  let out1 = payout(first, 400, 0)
  let out2 = payout(second, 400, 0)
  let o1 = obligation(first, 400)
  let o2 = obligation(second, 400)
  and {
    exact_payouts([out2, out1], [scope(11)], [o1], []),
    exact_payouts([out2, out1], [scope(12)], [o2], []),
    exact_payouts([out2, out1], [scope(11), scope(12)], [o1, o2], []),
    !exact_payouts([out1], [scope(11), scope(12)], [o1, o2], []),
    !exact_payouts([out1, out1], [scope(11)], [o1], []),
    !exact_payouts([out1, stale], [scope(11)], [o1], []),
    !exact_payouts([out1], [scope(11)], [o1, o1], []),
    !exact_payouts([out1], [scope(11), scope(11)], [o1], []),
  }
}

test prop_positive_expected_quantities_reject_different_payment(
  amount via fuzz.int_between(1, 10000000),
) {
  let valid = tag(11, 2)
  let obligations = [obligation(valid, amount)]
  let scopes = [scope(11)]
  and {
    exact_payouts([payout(valid, amount, 0)], scopes, obligations, []),
    !exact_payouts([payout(valid, amount + 1, 0)], scopes, obligations, []),
    !exact_payouts([payout(valid, amount, 1)], scopes, obligations, []),
  }
}
