use aiken/collection/list
use aiken/interval
use cardano/address.{from_script, with_delegation_key}
use cardano/assets
use cardano/transaction.{Input, Mint, Output, Spend, Transaction, placeholder}
use shield/accounting.{native_value}
use shield/agreement_auth.{linked_origination, originate}
use shield/test_fixtures.{
  config, inline_output, key, loan, loan_output, owner, policy, protection, ref,
  terms, wallet_output,
}
use shield/types.{
  Accept, AcceptTag, AgreementDatum, AuthRedeemer, FundAgreement,
  LenderOfferDeposit, LendingOffer, OfferDatum, Originate, OutputFunding,
  Premium, Principal, ProtectionDatum, ProtectionOffer, ProtectorOfferDeposit,
  ProtectorShare, SettlementTag, SpendRedeemer, agreement_id, protocol_version,
  terms_hash,
}

fn protected_offer() -> OfferDatum {
  OfferDatum { ..terms(), min_protection: 100_000_000 }
}

fn fixture_commitment() -> ProtectionDatum {
  ProtectionDatum {
    ..protection(3),
    terms_hash: terms_hash(protected_offer()),
    expiry_ms: 550_000,
  }
}

fn commitment_output(item: ProtectionDatum) -> Output {
  inline_output(
    from_script(policy),
    native_value(item.principal_asset, item.reserve, item.deposit_lovelace),
    ProtectionOffer(item),
  )
}

fn fixture(item: ProtectionDatum) -> (AuthRedeemer, Transaction) {
  let offer = protected_offer()
  let offer_ref = item.lender_offer_ref
  let commitment_ref = ref(13, 0)
  let state = AgreementDatum {
    ..loan(
      offer.principal,
      offer.interest,
      offer.collateral_ada,
      [item.reserve],
    ),
    terms_hash: terms_hash(offer),
    protectors: [
      ProtectorShare {
        owner: item.protector,
        original_reserve: item.reserve,
        remaining_reserve: item.reserve,
        premium_paid: item.premium,
      },
    ],
  }
  let auth = AuthRedeemer {
    actions: [Originate { offer_ref, protection_refs: [commitment_ref] }],
  }
  let tag = SettlementTag {
    protocol_version,
    action: AcceptTag,
    entity_id: state.id,
    state_version: 0,
    role: Principal,
    ordinal: 0,
  }
  let premium_tag = SettlementTag { ..tag, role: Premium }
  let protect_refund_tag = SettlementTag { ..tag, role: ProtectorOfferDeposit }
  let top_up = 2_000_000
  let payouts = [
    inline_output(
      state.borrower.payout_address,
      native_value(offer.principal_asset, offer.principal, top_up),
      tag,
    ),
    inline_output(
      offer.lender.payout_address,
      assets.from_lovelace(offer.deposit_lovelace),
      SettlementTag { ..tag, role: LenderOfferDeposit },
    ),
    inline_output(
      item.protector.payout_address,
      assets.from_lovelace(item.deposit_lovelace),
      protect_refund_tag,
    ),
  ]
  let (outputs, funding) = if item.premium == 0 {
    (payouts, [OutputFunding { tag, lovelace: top_up }])
  } else {
    (
      [
        inline_output(
          item.protector.payout_address,
          native_value(item.principal_asset, item.premium, top_up),
          premium_tag,
        ),
        ..payouts
      ],
      [
        OutputFunding { tag, lovelace: top_up },
        OutputFunding { tag: premium_tag, lovelace: top_up },
      ],
    )
  }
  let lender_output = inline_output(
    from_script(policy),
    native_value(offer.principal_asset, offer.principal, offer.deposit_lovelace),
    LendingOffer(offer),
  )
  let mint: Data = auth
  let lender: Data = SpendRedeemer { action: Accept, funding }
  let protect: Data = SpendRedeemer {
    action: FundAgreement { lender_offer_ref: offer_ref },
    funding: [],
  }
  (
    auth,
    Transaction {
      ..placeholder,
      inputs: [
        Input { output_reference: offer_ref, output: lender_output },
        Input {
          output_reference: commitment_ref,
          output: commitment_output(item),
        },
      ],
      outputs: [loan_output(state), ..outputs],
      mint: assets.from_asset(policy, state.id, 1),
      validity_range: interval.between(100_000, 100_999),
      extra_signatories: [state.borrower.payment_key_hash],
      redeemers: [
        Pair(Mint(policy), mint),
        Pair(Spend(offer_ref), lender),
        Pair(Spend(commitment_ref), protect),
      ],
    },
  )
}

test protected_group_links_both_spends_and_requires_only_borrower_signature() {
  let (auth, tx) = fixture(fixture_commitment())
  let (zero_auth, zero_tx) = fixture(
    ProtectionDatum { ..fixture_commitment(), premium: 0 },
  )
  and {
    originate(config(), auth, policy, tx),
    originate(config(), zero_auth, policy, zero_tx),
    linked_origination(tx, policy, ref(10, 0)),
    !originate(
      config(),
      AuthRedeemer {
        actions: [
          Originate { offer_ref: ref(10, 0), protection_refs: [ref(13, 1)] },
        ],
      },
      policy,
      tx,
    ),
    !linked_origination(tx, policy, ref(10, 1)),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, extra_signatories: [key(1), key(3)] },
    ),
  }
}

test t09_rejects_unfunded_incompatible_or_expired_commitments() {
  let item = fixture_commitment()
  let (auth, tx) = fixture(item)
  expect [lender, provider] = tx.inputs
  let short = Output {
    ..provider.output,
    value: native_value(
      item.principal_asset,
      item.reserve - 1,
      item.deposit_lovelace,
    ),
  }
  let wrong_hash = commitment_output(
    ProtectionDatum { ..item, terms_hash: agreement_id(ref(2, 0)) },
  )
  let wrong_ref = commitment_output(
    ProtectionDatum { ..item, lender_offer_ref: ref(10, 1) },
  )
  let too_small = commitment_output(
    ProtectionDatum { ..item, reserve: protected_offer().min_protection - 1 },
  )
  let expired = commitment_output(
    ProtectionDatum { ..item, expiry_ms: 100_500 },
  )
  list.all(
    [short, wrong_hash, wrong_ref, too_small, expired],
    fn(output) {
      !originate(
        config(),
        auth,
        policy,
        Transaction { ..tx, inputs: [lender, Input { ..provider, output }] },
      )
    },
  )
}

test t10_distinct_roles_distinct_refs_and_three_provider_cap() {
  let item = fixture_commitment()
  let (lender_auth, lender_tx) = fixture(
    ProtectionDatum { ..item, protector: owner(1) },
  )
  let (borrower_auth, borrower_tx) = fixture(
    ProtectionDatum { ..item, protector: owner(2) },
  )
  let (_, tx) = fixture(item)
  let too_many = AuthRedeemer {
    actions: [
      Originate {
        offer_ref: ref(10, 0),
        protection_refs: [ref(13, 0), ref(13, 1), ref(13, 2), ref(13, 3)],
      },
    ],
  }
  let repeated = AuthRedeemer {
    actions: [
      Originate {
        offer_ref: ref(10, 0),
        protection_refs: [ref(13, 0), ref(13, 0)],
      },
    ],
  }
  !originate(config(), lender_auth, policy, lender_tx) && !originate(
    config(),
    borrower_auth,
    policy,
    borrower_tx,
  ) && !originate(config(), too_many, policy, tx) && !originate(
    config(),
    repeated,
    policy,
    tx,
  )
}

test t11_t12_protector_premium_and_refund_have_exact_unique_tags() {
  let item = fixture_commitment()
  let (auth, tx) = fixture(item)
  expect [state,
        premium, principal, lender_refund, provider_refund] = tx.outputs
  let wrong_payee = Output {
    ..premium,
    address: with_delegation_key(premium.address, key(11)),
  }
  let short_premium = Output {
    ..premium,
    value: assets.add(
      premium.value,
      item.principal_asset.policy_id,
      item.principal_asset.asset_name,
      -1,
    ),
  }
  let short_refund = Output {
    ..provider_refund,
    value: assets.merge(provider_refund.value, assets.from_lovelace(-1)),
  }
  and {
    !originate(
      config(),
      auth,
      policy,
      Transaction {
        ..tx,
        outputs: [state, wrong_payee, principal, lender_refund, provider_refund],
      },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction {
        ..tx,
        outputs: [
          state, short_premium, principal, lender_refund, provider_refund,
        ],
      },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction {
        ..tx,
        outputs: [state, premium, principal, lender_refund, short_refund],
      },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction {
        ..tx,
        outputs: [
          state, premium, premium, principal, lender_refund, provider_refund,
        ],
      },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction {
        ..tx,
        outputs: [state, principal, lender_refund, provider_refund],
      },
    ),
  }
}

test t13_t14_unrelated_inputs_signers_and_tags_compose_but_unassigned_vault_inputs_fail() {
  let item = fixture_commitment()
  let (auth, tx) = fixture(item)
  let unrelated = Input {
    output_reference: ref(45, 2),
    output: wallet_output(),
  }
  let unrelated_output = inline_output(
    owner(5).payout_address,
    wallet_output().value,
    SettlementTag {
      protocol_version,
      action: AcceptTag,
      entity_id: agreement_id(ref(45, 2)),
      state_version: 0,
      role: Principal,
      ordinal: 0,
    },
  )
  let extra_vault = Input { ..unrelated, output: commitment_output(item) }
  originate(
    config(),
    auth,
    policy,
    Transaction {
      ..tx,
      inputs: [unrelated, ..tx.inputs],
      outputs: [unrelated_output, ..tx.outputs],
      extra_signatories: [key(9), ..tx.extra_signatories],
    },
  ) && !originate(
    config(),
    auth,
    policy,
    Transaction { ..tx, inputs: [extra_vault, ..tx.inputs] },
  )
}

test t20_locked_reserve_and_collateral_cannot_be_reduced() {
  let item = fixture_commitment()
  let (auth, tx) = fixture(item)
  expect [initial, ..rest] = tx.outputs
  let less_reserve = Output {
    ..initial,
    value: assets.add(
      initial.value,
      item.principal_asset.policy_id,
      item.principal_asset.asset_name,
      -1,
    ),
  }
  let less_collateral = Output {
    ..initial,
    value: assets.merge(initial.value, assets.from_lovelace(-1)),
  }
  !originate(
    config(),
    auth,
    policy,
    Transaction { ..tx, outputs: [less_reserve, ..rest] },
  ) && !originate(
    config(),
    auth,
    policy,
    Transaction { ..tx, outputs: [less_collateral, ..rest] },
  )
}
