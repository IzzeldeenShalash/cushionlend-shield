use aiken/collection/list
use aiken/interval
use cardano/address.{from_script}
use cardano/assets
use cardano/transaction.{Input, Mint, Output, Spend, Transaction, placeholder}
use shield/accounting.{native_value}
use shield/agreement_auth.{linked_origination, originate}
use shield/test_fixtures.{
  config, inline_output, key, loan, loan_output, owner, policy, ref, terms,
  wallet_output,
}
use shield/transitions.{valid_agreement}
use shield/types.{
  Accept, AcceptTag, Agreement, AgreementDatum, AuthRedeemer, CancelLender,
  LenderOfferDeposit, LendingOffer, OfferDatum, Originate, OutputFunding,
  Principal, SettlementTag, SpendRedeemer, agreement_id, protocol_version,
}

fn fixture(
  offer: OfferDatum,
) -> (AuthRedeemer, SpendRedeemer, Transaction, AgreementDatum) {
  let origin = ref(10, 0)
  let state = loan(offer.principal, offer.interest, offer.collateral_ada, [])
  let id = state.id
  let auth = AuthRedeemer {
    actions: [Originate { offer_ref: origin, protection_refs: [] }],
  }
  let tag = SettlementTag {
    protocol_version,
    action: AcceptTag,
    entity_id: id,
    state_version: 0,
    role: Principal,
    ordinal: 0,
  }
  let top_up = 2_000_000
  let spend = SpendRedeemer {
    action: Accept,
    funding: [OutputFunding { tag, lovelace: top_up }],
  }
  let principal = inline_output(
    state.borrower.payout_address,
    native_value(offer.principal_asset, offer.principal, top_up),
    tag,
  )
  let lender_refund = inline_output(
    offer.lender.payout_address,
    assets.from_lovelace(offer.deposit_lovelace),
    SettlementTag { ..tag, role: LenderOfferDeposit },
  )
  let input = inline_output(
    from_script(policy),
    native_value(offer.principal_asset, offer.principal, offer.deposit_lovelace),
    LendingOffer(offer),
  )
  let mint_data: Data = auth
  let spend_data: Data = spend
  let tx = Transaction {
    ..placeholder,
    inputs: [Input { output_reference: origin, output: input }],
    outputs: [loan_output(state), principal, lender_refund, wallet_output()],
    mint: assets.from_asset(policy, id, 1),
    validity_range: interval.between(100_000, 100_999),
    extra_signatories: [state.borrower.payment_key_hash, key(17)],
    redeemers: [Pair(Mint(policy), mint_data), Pair(Spend(origin), spend_data)],
  }
  (auth, spend, tx, state)
}

test genuine_origin_has_exact_state_and_independent_linked_spend() {
  let (auth, _, tx, loan) = fixture(terms())
  originate(config(), auth, policy, tx) && linked_origination(
    tx,
    policy,
    loan.origin_offer_ref,
  )
}

test t01_t02_fake_datum_and_wrong_policy_token_have_no_authority() {
  let (auth, _, tx, state) = fixture(terms())
  expect [genuine, ..others] = tx.outputs
  let coin_only = assets.from_lovelace(assets.lovelace_of(genuine.value))
  let fake = Output { ..genuine, value: coin_only }
  let wrong = Output {
    ..genuine,
    value: assets.add(coin_only, key(19), state.id, 1),
  }
  and {
    !valid_agreement(fake, policy, config(), state),
    !valid_agreement(wrong, policy, config(), state),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, outputs: [fake, ..others] },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, outputs: [wrong, ..others] },
    ),
    !linked_origination(
      Transaction { ..tx, mint: assets.from_asset(key(19), state.id, 1) },
      policy,
      state.origin_offer_ref,
    ),
  }
}

test t03_whole_mint_map_and_action_set_are_exact() {
  let (auth, _, tx, state) = fixture(terms())
  expect [action] = auth.actions
  and {
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, mint: assets.from_asset(policy, state.id, 2) },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction {
        ..tx,
        mint: assets.add(tx.mint, policy, agreement_id(ref(40, 0)), 1),
      },
    ),
    !originate(config(), AuthRedeemer { actions: [action,
          action] }, policy, tx),
    !originate(
      config(),
      AuthRedeemer {
        actions: [
          Originate {
            offer_ref: state.origin_offer_ref,
            protection_refs: [ref(31, 0)],
          },
        ],
      },
      policy,
      tx,
    ),
  }
}

test t04_mint_requires_consumed_real_offer_and_reciprocal_spend() {
  let (auth, spend, tx, state) = fixture(terms())
  expect [input] = tx.inputs
  let cancelled: Data = SpendRedeemer { ..spend, action: CancelLender }
  and {
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, inputs: [], reference_inputs: [input] },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, inputs: [Input { ..input, output: wallet_output() }] },
    ),
    !originate(config(), auth, policy, Transaction { ..tx, redeemers: [] }),
    !originate(
      config(),
      auth,
      policy,
      Transaction {
        ..tx,
        redeemers: [Pair(Spend(state.origin_offer_ref), cancelled)],
      },
    ),
    !linked_origination(
      Transaction { ..tx, redeemers: [] },
      policy,
      state.origin_offer_ref,
    ),
    !linked_origination(tx, policy, ref(10, 1)),
  }
}

test t05_t06_token_destination_and_initial_state_are_unique() {
  let (auth, _, tx, state) = fixture(terms())
  expect [genuine, ..others] = tx.outputs
  let misplaced = Output { ..genuine, address: owner(9).payout_address }
  let wrong_version = inline_output(
    genuine.address,
    genuine.value,
    Agreement(AgreementDatum { ..state, state_version: 1 }),
  )
  let short_collateral = Output {
    ..genuine,
    value: assets.merge(genuine.value, assets.from_lovelace(-1)),
  }
  and {
    !originate(config(), auth, policy, Transaction { ..tx, outputs: others }),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, outputs: [genuine, genuine, ..others] },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, outputs: [misplaced, ..others] },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, outputs: [wrong_version, ..others] },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, outputs: [short_collateral, ..others] },
    ),
  }
}

test t07_t08_exact_principal_asset_amount_and_payee_and_lender_refund() {
  let offer = terms()
  let (auth, _, tx, _) = fixture(offer)
  expect [state, principal, refund, ..rest] = tx.outputs
  let coin = assets.lovelace_of(principal.value)
  let asset = offer.principal_asset
  let wrong_recipient = Output { ..principal, address: owner(3).payout_address }
  let short_value = Output {
    ..principal,
    value: native_value(asset, offer.principal - 1, coin),
  }
  let wrong_policy = Output {
    ..principal,
    value: assets.add(
      assets.from_lovelace(coin),
      key(31),
      asset.asset_name,
      offer.principal,
    ),
  }
  let wrong_name = Output {
    ..principal,
    value: assets.add(
      assets.from_lovelace(coin),
      asset.policy_id,
      #"01",
      offer.principal,
    ),
  }
  list.all(
    [wrong_recipient, short_value, wrong_policy, wrong_name],
    fn(changed) {
      !originate(
        config(),
        auth,
        policy,
        Transaction { ..tx, outputs: [state, changed, refund, ..rest] },
      )
    },
  ) && !originate(
    config(),
    auth,
    policy,
    Transaction { ..tx, outputs: [state, principal, ..rest] },
  )
}

test borrower_signature_required_and_expiry_and_protection_restrictions_hold() {
  let (auth, _, tx, _) = fixture(terms())
  let (_, _, requires_protection, _) = fixture(
    OfferDatum { ..terms(), min_protection: 1 },
  )
  and {
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, extra_signatories: [key(17)] },
    ),
    !originate(
      config(),
      auth,
      policy,
      Transaction { ..tx, validity_range: interval.between(600_000, 600_999) },
    ),
    !originate(config(), auth, policy, requires_protection),
  }
}
