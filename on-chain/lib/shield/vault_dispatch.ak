use aiken/crypto.{ScriptHash}
use cardano/transaction.{Output, OutputReference, Transaction}
use shield/agreement_auth.{
  close, close_pair, linked_origination, originate_configured,
}
use shield/assignment.{assign_authenticated}
use shield/protection_vault.{cancel_offer}
use shield/repayment.{
  authentic_state, settle_authenticated, settle_authenticated_partial,
}
use shield/types.{
  Accept, Agreement, AssignLender, AssignProtector, AuthRedeemer, CancelLender,
  CancelLenderTag, CancelProtection, CancelProtectionTag, Close, Default,
  DeploymentConfig, FundAgreement, LendingOffer, Partial, ProtectionOffer,
  RefinanceAccept, Repay, SpendRedeemer, VaultDatum,
}

pub fn validate_regular_spend(
  policy: ScriptHash,
  output: Output,
  own_ref: OutputReference,
  offer: VaultDatum,
  redeemer: SpendRedeemer,
  tx: Transaction,
) -> Bool {
  when offer is {
    Agreement(state) ->
      authentic_state(output, state, policy) && when redeemer.action is {
        AssignLender { assignment } ->
          assign_authenticated(
            policy,
            output,
            state,
            tx,
            redeemer.funding,
            None,
            assignment,
          )
        AssignProtector { index, assignment } ->
          assign_authenticated(
            policy,
            output,
            state,
            tx,
            redeemer.funding,
            Some(index),
            assignment,
          )
        Partial { payment } ->
          settle_authenticated_partial(
            policy,
            output,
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
            output.value,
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
            output.value,
            protection.protector,
            protection.version,
            CancelProtectionTag,
            redeemer.funding,
          )
        _ -> False
      }
  }
}

pub fn validate_vault_mint(
  config: DeploymentConfig,
  redeemer: AuthRedeemer,
  policy: ScriptHash,
  tx: Transaction,
) -> Bool {
  when redeemer.actions is {
    [Close { loan_ref }] -> close(policy, tx, loan_ref)
    [Close { loan_ref: first }, Close { loan_ref: second }] ->
      close_pair(policy, tx, first, second)
    _ -> originate_configured(config, redeemer, policy, tx)
  }
}
