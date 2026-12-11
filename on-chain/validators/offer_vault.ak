use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval
use cardano/address.{Script, from_script, with_delegation_key}
use cardano/assets
use cardano/transaction.{
  Input, Output, OutputReference, Transaction, placeholder,
}
use shield/accounting.{native_value}
use shield/agreement_auth.{
  close, close_pair, linked_origination, originate, refinance_authenticated,
}
use shield/assignment.{assign_authenticated}
use shield/protection_vault.{cancel_offer}
use shield/repayment.{
  authentic_state, settle_authenticated, settle_authenticated_partial,
}
use shield/test_fixtures.{
  config, inline_output, key, policy, ref, terms, wallet_output,
}
use shield/types.{
  Accept, Agreement, AssignLender, AssignProtector, AuthRedeemer, CancelLender,
  CancelLenderTag, CancelProtection, CancelProtectionTag, Cancellation, Close,
  Default, DeploymentConfig, FundAgreement, LendingOffer, OfferDatum,
  OutputFunding, Partial, ProtectionOffer, Refinance, RefinanceAccept, Repay,
  SettlementTag, SpendRedeemer, VaultDatum, agreement_id, protocol_version,
}

// The enterprise credential is the deployed Shield script identity. Each
// cancellation owns a unique scope derived from the actual spent output.
validator shield(config: DeploymentConfig) {
  spend(
    datum: Option<VaultDatum>,
    redeemer: SpendRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(offer) = datum
    expect Some(input) = list.find(
      tx.inputs,
      fn(input) { input.output_reference == own_ref },
    )
    expect Script(policy) = input.output.address.payment_credential
    config.principal_asset.policy_id != policy && input.output.address.stake_credential == None && when
      offer
    is {
      Agreement(state) ->
        authentic_state(input.output, state, policy) && when
          redeemer.action
        is {
          Refinance { new_offer_ref } ->
            refinance_authenticated(
              config,
              policy,
              tx,
              own_ref,
              new_offer_ref,
              state,
            )
          AssignLender { assignment } ->
            assign_authenticated(
              policy,
              input.output,
              state,
              tx,
              redeemer.funding,
              None,
              assignment,
            )
          AssignProtector { index, assignment } ->
            assign_authenticated(
              policy,
              input.output,
              state,
              tx,
              redeemer.funding,
              Some(index),
              assignment,
            )
          Partial { payment } ->
            settle_authenticated_partial(
              policy,
              input.output,
              state,
              tx,
              redeemer.funding,
              payment,
            )
          Repay | Default ->
            settle_authenticated(
              policy,
              state,
              tx,
              redeemer.funding,
              redeemer.action == Default,
            )
          _ -> False
        }
      LendingOffer(lender) ->
        when redeemer.action is {
          Accept | RefinanceAccept { .. } ->
            linked_origination(tx, policy, own_ref)
          CancelLender ->
            cancel_offer(
              tx,
              own_ref,
              input.output.value,
              lender.lender,
              lender.version,
              CancelLenderTag,
              redeemer.funding,
            )
          _ -> False
        }
      ProtectionOffer(protection) ->
        when redeemer.action is {
          FundAgreement { lender_offer_ref } ->
            // The mint admits only the exact listed funded commitment.
            redeemer.funding == [] && protection.lender_offer_ref == lender_offer_ref && linked_origination(
              tx,
              policy,
              lender_offer_ref,
            )
          CancelProtection ->
            cancel_offer(
              tx,
              own_ref,
              input.output.value,
              protection.protector,
              protection.version,
              CancelProtectionTag,
              redeemer.funding,
            )
          _ -> False
        }
    }
  }

  mint(redeemer: AuthRedeemer, policy: ScriptHash, tx: Transaction) {
    when redeemer.actions is {
      [Close { loan_ref }] -> close(policy, tx, loan_ref)
      [Close { loan_ref: first }, Close { loan_ref: second }] ->
        close_pair(policy, tx, first, second)
      _ -> originate(config, redeemer, policy, tx)
    }
  }

  else(_) {
    fail
  }
}

fn cancellation(id: ByteArray) -> SettlementTag {
  SettlementTag {
    protocol_version,
    action: CancelLenderTag,
    entity_id: id,
    state_version: 0,
    role: Cancellation,
    ordinal: 0,
  }
}

fn fixture(
  offer: OfferDatum,
) -> (OutputReference, SpendRedeemer, Transaction, Output) {
  let own_ref = ref(2, 0)
  let value = assets.add(
    native_value(offer.principal_asset, 13, 3_000_000),
    key(8),
    #"f0",
    7,
  )
  let locked = inline_output(from_script(policy), value, LendingOffer(offer))
  let tag = cancellation(agreement_id(own_ref))
  let wallet_funding = 10_000
  let refund = inline_output(
    offer.lender.payout_address,
    assets.merge(value, assets.from_lovelace(wallet_funding)),
    tag,
  )
  let redeemer = SpendRedeemer {
    action: CancelLender,
    funding: [OutputFunding { tag, lovelace: wallet_funding }],
  }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input { output_reference: own_ref, output: locked }],
    outputs: [wallet_output(), refund],
    extra_signatories: [offer.lender.payment_key_hash],
    validity_range: interval.after(terms().expiry_ms + 1),
  }
  (own_ref, redeemer, tx, refund)
}

test t36_expired_malformed_terms_and_extra_assets_are_refunded() {
  let base = terms()
  let offer = OfferDatum { ..base, principal: -1 }
  let (own_ref, redeemer, tx, _) = fixture(offer)
  shield.spend(config(), Some(LendingOffer(offer)), redeemer, own_ref, tx)
}

test t18_wrong_owner_cannot_cancel() {
  let offer = terms()
  let (own_ref, redeemer, tx, _) = fixture(offer)
  !shield.spend(
    config(),
    Some(LendingOffer(offer)),
    redeemer,
    own_ref,
    Transaction { ..tx, extra_signatories: [key(18)] },
  )
}

test t44_full_refund_and_correct_unique_destination_are_required() {
  let offer = terms()
  let (own_ref, redeemer, tx, refund) = fixture(offer)
  let stolen_ada = Output {
    ..refund,
    value: assets.merge(refund.value, assets.from_lovelace(-1)),
  }
  let stolen_token = Output {
    ..refund,
    value: assets.add(refund.value, key(8), #"f0", -1),
  }
  let changed_stake = Output {
    ..refund,
    address: with_delegation_key(refund.address, key(18)),
  }
  let valid = shield.spend(
    config(),
    Some(LendingOffer(offer)),
    redeemer,
    own_ref,
    tx,
  )
  valid && list.all(
    [[stolen_ada], [stolen_token], [changed_stake], [refund, refund], []],
    fn(outputs) {
      !shield.spend(
        config(),
        Some(LendingOffer(offer)),
        redeemer,
        own_ref,
        Transaction { ..tx, outputs },
      )
    },
  )
}

test t44_two_inputs_cannot_share_one_refund() {
  let offer = terms()
  let (own_ref, redeemer, tx, _) = fixture(offer)
  expect [input] = tx.inputs
  let second_ref = ref(2, 1)
  let second = Input { ..input, output_reference: second_ref }
  let both = Transaction { ..tx, inputs: [input, second] }
  let second_redeemer = SpendRedeemer {
    ..redeemer,
    funding: [
      OutputFunding {
        tag: cancellation(agreement_id(second_ref)),
        lovelace: 10_000,
      },
    ],
  }
  shield.spend(config(), Some(LendingOffer(offer)), redeemer, own_ref, both) && !shield.spend(
    config(),
    Some(LendingOffer(offer)),
    second_redeemer,
    second_ref,
    both,
  )
}
