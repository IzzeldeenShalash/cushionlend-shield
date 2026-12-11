use aiken/collection/list
use cardano/address.{from_script}
use cardano/assets
use cardano/transaction.{Output}
use shield/accounting.{native_value}
use shield/amounts.{max_lovelace, max_uint64}
use shield/test_fixtures.{
  config, deposit, inline_output, key, loan, loan_output, owner, policy,
  protection, ref, share, terms, wallet_output,
}
use shield/transitions.{
  assignment_successor, cancellable_offer_owner, compatible_protection,
  no_successor, partial_successor, unique_successor, valid_agreement,
  valid_lender_offer, valid_protection_offer,
}
use shield/types.{
  AgreementDatum, Assignment, CancelLender, CancelProtection, LendingOffer,
  OfferDatum, Owner, Programmable, ProtectionDatum, ProtectionOffer,
}

test malformed_offer_cancellation_reads_only_a_bound_owner() {
  let offer = OfferDatum { ..terms(), principal: 0 }
  let recoverable = inline_output(
    from_script(policy),
    assets.from_lovelace(3_000_000),
    LendingOffer(offer),
  )
  let broken_owner = Owner { ..offer.lender, payment_key_hash: key(8) }
  let malformed = inline_output(
    from_script(policy),
    recoverable.value,
    LendingOffer(OfferDatum { ..offer, lender: broken_owner }),
  )
  let protection_offer = protection(3)
  let protection_output = inline_output(
    from_script(policy),
    recoverable.value,
    ProtectionOffer(protection_offer),
  )
  and {
    !valid_lender_offer(recoverable, policy, config(), offer),
    cancellable_offer_owner(recoverable, policy, CancelLender) == Some(
      offer.lender,
    ),
    cancellable_offer_owner(protection_output, policy, CancelProtection) == Some(
      protection_offer.protector,
    ),
    cancellable_offer_owner(recoverable, policy, CancelProtection) == None,
    cancellable_offer_owner(recoverable, key(9), CancelLender) == None,
    cancellable_offer_owner(malformed, policy, CancelLender) == None,
    cancellable_offer_owner(
      inline_output(from_script(policy), recoverable.value, #"00"),
      policy,
      CancelLender,
    ) == None,
  }
}

test lender_offer_term_envelope() {
  let offer = terms()
  let value = native_value(
    offer.principal_asset,
    offer.principal,
    offer.deposit_lovelace,
  )
  list.all(
    [
      OfferDatum { ..offer, principal: 0 },
      OfferDatum { ..offer, interest: -1 },
      OfferDatum { ..offer, collateral_ada: 0 },
      OfferDatum { ..offer, duration_ms: 299_999 },
      OfferDatum { ..offer, expiry_ms: 0 },
      OfferDatum { ..offer, min_protection: -1 },
      OfferDatum {
        ..offer,
        max_protection: offer.principal + offer.interest + 1,
      },
      OfferDatum { ..offer, max_premium: -1 },
      OfferDatum {
        ..offer,
        allowed_borrower: Some(offer.lender.payment_key_hash),
      },
      OfferDatum { ..offer, deposit_lovelace: 0 },
    ],
    fn(malformed) {
      !valid_lender_offer(
        inline_output(from_script(policy), value, LendingOffer(malformed)),
        policy,
        config(),
        malformed,
      )
    },
  )
}

test exact_offer_admission_and_matched_protection() {
  let lender = terms()
  let item = protection(3)
  let matching = inline_output(
    from_script(policy),
    native_value(
      lender.principal_asset,
      lender.principal,
      lender.deposit_lovelace,
    ),
    LendingOffer(lender),
  )
  let reserve_output = inline_output(
    from_script(policy),
    native_value(item.principal_asset, item.reserve, item.deposit_lovelace),
    ProtectionOffer(item),
  )
  and {
    valid_lender_offer(matching, policy, config(), lender),
    valid_protection_offer(reserve_output, policy, config(), item),
    !valid_lender_offer(
      matching,
      policy,
      config(),
      OfferDatum { ..lender, version: 2 },
    ),
    !valid_lender_offer(
      Output { ..matching, reference_script: Some(key(8)) },
      policy,
      config(),
      lender,
    ),
    !valid_lender_offer(
      Output { ..matching, value: assets.add(matching.value, key(9), #"00", 1) },
      policy,
      config(),
      lender,
    ),
    !valid_protection_offer(
      Output { ..reserve_output, value: assets.from_lovelace(2_000_000) },
      policy,
      config(),
      item,
    ),
    !valid_protection_offer(
      reserve_output,
      policy,
      config(),
      ProtectionDatum { ..item, asset_lane: Programmable },
    ),
    compatible_protection(ref(10, 0), lender, owner(2), []),
    compatible_protection(
      ref(10, 0),
      lender,
      owner(2),
      [item, protection(4), protection(5)],
    ),
    !compatible_protection(ref(10, 0), lender, owner(5), []),
    !compatible_protection(ref(9, 0), lender, owner(2), [item]),
    !compatible_protection(
      ref(10, 0),
      lender,
      owner(2),
      [ProtectionDatum { ..item, terms_hash: #"00" }],
    ),
    !compatible_protection(
      ref(10, 0),
      lender,
      owner(2),
      [ProtectionDatum { ..item, premium: lender.max_premium + 1 }],
    ),
    !compatible_protection(ref(10, 0), lender, owner(2), [protection(4), item]),
    !compatible_protection(ref(10, 0), lender, owner(2), [item, item]),
    !compatible_protection(ref(10, 0), lender, owner(2), list.repeat(item, 24)),
  }
}

test verifies_cumulative_successor_and_terminal_absence() {
  let current = loan(
    1_000_000_000,
    50_000_000,
    10_000_000_000,
    [150_000_000, 100_000_000],
  )
  expect Some(next) = partial_successor(current, 350_000_000)
  let snapshot = loan_output(next)
  let wallet = wallet_output()
  and {
    valid_agreement(loan_output(current), policy, config(), current),
    next.remaining_debt == 700_000_000,
    next.remaining_collateral_ada == 6_666_666_667,
    list.map(next.protectors, fn(item) { item.remaining_reserve }) == [
      100_000_000, 66_666_666,
    ],
    unique_successor([wallet, snapshot], policy, config(), next),
    !unique_successor([snapshot, snapshot], policy, config(), next),
    !unique_successor([wallet], policy, config(), next),
    !unique_successor(
      [Output { ..snapshot, address: wallet.address }],
      policy,
      config(),
      next,
    ),
    !unique_successor(
      [loan_output(AgreementDatum { ..next, state_version: 2 })],
      policy,
      config(),
      next,
    ),
    !unique_successor(
      [
        loan_output(
          AgreementDatum {
            ..next,
            remaining_collateral_ada: next.remaining_collateral_ada - 1,
          },
        ),
      ],
      policy,
      config(),
      next,
    ),
    no_successor([wallet], policy, current.id),
    !no_successor([wallet, snapshot], policy, current.id),
    partial_successor(current, current.remaining_debt) == None,
    partial_successor(
      AgreementDatum { ..current, state_version: max_uint64 },
      1,
    ) == None,
    partial_successor(
      AgreementDatum { ..current, protectors: list.repeat(share(3, 1), 32) },
      1,
    ) == None,
  }
}

test assignment_changes_one_role_and_explicit_deposit_rights() {
  let state = loan(1000, 0, 10_000_000, [200, 100])
  let with_protector_refund = AgreementDatum {
    ..state,
    deposits: [deposit(2, 2_400_000, 0), deposit(3, 1_500_000, 1)],
  }
  let sale = Assignment {
    buyer: owner(7),
    purchase: 12,
    deposit_ordinals: [1],
    added_deposit: 2_000_000,
  }
  expect Some(next) = assignment_successor(with_protector_refund, Some(0), sale)
  expect [first, second] = next.protectors
  expect Some(lender_next) = assignment_successor(
    state,
    None,
    Assignment { ..sale, deposit_ordinals: [], added_deposit: 0 },
  )
  and {
    first == share(7, 200),
    second == share(4, 100),
    next.state_version == 1,
    next.maturity_ms == state.maturity_ms,
    next.remaining_debt == state.remaining_debt,
    next.deposits == [
      deposit(2, 2_400_000, 0),
      deposit(7, 1_500_000, 1),
      deposit(7, 2_000_000, 2),
    ],
    valid_agreement(loan_output(next), policy, config(), next),
    lender_next.lender == owner(7),
    lender_next.protectors == state.protectors,
    assignment_successor(state, Some(3), sale) == None,
    assignment_successor(state, Some(-1), sale) == None,
    assignment_successor(
      with_protector_refund,
      Some(0),
      Assignment { ..sale, buyer: owner(4) },
    ) == None,
    assignment_successor(
      with_protector_refund,
      Some(0),
      Assignment { ..sale, deposit_ordinals: [0] },
    ) == None,
    assignment_successor(
      with_protector_refund,
      Some(0),
      Assignment { ..sale, deposit_ordinals: [1, 1] },
    ) == None,
    assignment_successor(
      with_protector_refund,
      Some(0),
      Assignment { ..sale, deposit_ordinals: [1, 0] },
    ) == None,
    assignment_successor(
      with_protector_refund,
      Some(0),
      Assignment { ..sale, added_deposit: max_lovelace },
    ) == None,
    assignment_successor(
      AgreementDatum {
        ..state,
        deposits: [
          deposit(2, 1, 0),
          deposit(3, 1, 1),
          deposit(4, 1, 2),
          deposit(1, 1, 3),
        ],
      },
      Some(0),
      sale,
    ) == None,
  }
}
