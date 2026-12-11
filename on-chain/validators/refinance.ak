use aiken/interval
use cardano/address.{from_script}
use cardano/assets
use cardano/transaction.{
  Input, Mint, OutputReference, Spend, Transaction, placeholder,
}
use shield/accounting.{native_value}
use shield/agreement_auth.{originate, refinance_spend}
use shield/test_fixtures.{
  config, inline_output, key, loan, loan_output, owner, policy, ref, terms,
}
use shield/types.{
  AgreementDatum, AuthRedeemer, Close, Collateral, DeploymentConfig, Devnet,
  LenderOfferDeposit, LendingOffer, OfferDatum, Principal, Refinance,
  RefinanceAccept, RefinanceAuth, RefinanceTag, Repayment, Reserve,
  SettlementTag, SpendRedeemer, StateDeposit, agreement_id, protocol_version,
  terms_hash,
}

fn setup() -> (
  DeploymentConfig,
  AgreementDatum,
  OutputReference,
  OutputReference,
  Transaction,
) {
  let old = loan(500, 50, 8_000_000, [100])
  let old_ref = ref(31, 0)
  let fresh = ref(32, 0)
  let offer = OfferDatum {
    ..terms(),
    lender: owner(7),
    principal: 700,
    interest: 50,
    collateral_ada: 6_000_000,
    duration_ms: 100_000,
    max_protection: 750,
  }
  let config = DeploymentConfig { ..config(), network_profile: Devnet }
  let id = agreement_id(fresh)
  let base = loan(offer.principal, offer.interest, offer.collateral_ada, [])
  let next = AgreementDatum {
    ..base,
    id,
    origin_offer_ref: fresh,
    terms_hash: terms_hash(offer),
    lender: offer.lender,
    deposits: old.deposits,
    started_at_ms: 110_000,
    maturity_ms: 210_000,
    refinance_from: Some(old.id),
  }
  let fresh_tag = SettlementTag {
    protocol_version,
    action: RefinanceTag,
    entity_id: id,
    state_version: 0,
    role: Principal,
    ordinal: 0,
  }
  let old_tag = SettlementTag {
    ..fresh_tag,
    entity_id: old.id,
    state_version: old.state_version,
    role: Repayment,
  }
  let principal = offer.principal_asset
  let auth: Data = AuthRedeemer {
    actions: [
      RefinanceAuth {
        old_loan_ref: old_ref,
        new_offer_ref: fresh,
        protection_refs: [],
      },
    ],
  }
  let old_action: Data = SpendRedeemer {
    action: Refinance { new_offer_ref: fresh },
    funding: [],
  }
  let new_action: Data = SpendRedeemer {
    action: RefinanceAccept { old_loan_ref: old_ref },
    funding: [],
  }
  expect [reserve] = old.protectors
  expect [deposit] = old.deposits
  (
    config,
    old,
    old_ref,
    fresh,
    Transaction {
      ..placeholder,
      inputs: [
        Input { output_reference: old_ref, output: loan_output(old) },
        Input {
          output_reference: fresh,
          output: inline_output(
            from_script(policy),
            native_value(principal, offer.principal, offer.deposit_lovelace),
            LendingOffer(offer),
          ),
        },
      ],
      outputs: [
        loan_output(next),
        inline_output(
          old.borrower.payout_address,
          native_value(principal, 150, 0),
          fresh_tag,
        ),
        inline_output(
          offer.lender.payout_address,
          assets.from_lovelace(offer.deposit_lovelace),
          SettlementTag { ..fresh_tag, role: LenderOfferDeposit },
        ),
        inline_output(
          old.lender.payout_address,
          native_value(principal, old.remaining_debt, 0),
          old_tag,
        ),
        inline_output(
          old.borrower.payout_address,
          assets.from_lovelace(2_000_000),
          SettlementTag { ..old_tag, role: Collateral },
        ),
        inline_output(
          reserve.owner.payout_address,
          native_value(principal, reserve.remaining_reserve, 0),
          SettlementTag { ..old_tag, role: Reserve },
        ),
        inline_output(
          deposit.owner.payout_address,
          assets.from_lovelace(deposit.lovelace),
          SettlementTag { ..old_tag, role: StateDeposit },
        ),
      ],
      redeemers: [
        Pair(Spend(old_ref), old_action),
        Pair(Spend(fresh), new_action),
        Pair(Mint(policy), auth),
      ],
      mint: assets.add(assets.from_asset(policy, id, 1), policy, old.id, -1),
      extra_signatories: [old.borrower.payment_key_hash],
      validity_range: interval.between(110_000, 110_050),
    },
  )
}

test t30_t31_t32_refinance_binds_two_spends_and_exact_output_accounting() {
  let (config, old, old_ref, fresh, tx) = setup()
  let mint = AuthRedeemer {
    actions: [
      RefinanceAuth {
        old_loan_ref: old_ref,
        new_offer_ref: fresh,
        protection_refs: [],
      },
    ],
  }
  expect [successor,
        surplus, deposit, debt, collateral, reserve, refund] = tx.outputs
  let input = loan_output(old)
  let validate = fn(transaction) {
    refinance_spend(config, policy, transaction, input, old_ref, fresh, old)
  }
  let fake = AuthRedeemer {
    actions: [
      RefinanceAuth {
        old_loan_ref: ref(37, 0),
        new_offer_ref: fresh,
        protection_refs: [],
      },
    ],
  }
  let other: Data = fake
  expect [old_action, new_action, _] = tx.redeemers
  and {
    originate(config, mint, policy, tx),
    validate(tx),
    !originate(
      config,
      mint,
      policy,
      Transaction {
        ..tx,
        mint: assets.from_asset(policy, agreement_id(fresh), 1),
      },
    ),
    !originate(
      config,
      mint,
      policy,
      Transaction { ..tx, mint: assets.from_asset(policy, old.id, -1) },
    ),
    !originate(config, fake, policy, tx),
    !originate(
      config,
      AuthRedeemer { actions: [Close { loan_ref: old_ref }, ..mint.actions] },
      policy,
      tx,
    ),
    !validate(
      Transaction {
        ..tx,
        redeemers: [old_action, new_action, Pair(Mint(policy), other)],
      },
    ),
    !validate(Transaction { ..tx, outputs: [successor, ..tx.outputs] }),
    !validate(
      Transaction {
        ..tx,
        outputs: [successor, surplus, deposit, collateral, reserve, refund],
      },
    ),
    !validate(
      Transaction {
        ..tx,
        outputs: [
          successor, surplus, deposit, debt, collateral, collateral, reserve,
          refund,
        ],
      },
    ),
    !validate(Transaction { ..tx, extra_signatories: [key(7)] }),
  }
}
