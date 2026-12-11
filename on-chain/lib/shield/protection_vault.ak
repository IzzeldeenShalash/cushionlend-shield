use aiken/crypto.{ScriptHash}
use aiken/interval.{Interval}
use cardano/assets.{Assets}
use cardano/transaction.{Output, OutputReference, Transaction}
use shield/authorization.{owner_signed}
use shield/output_tags.{Obligation, PayoutScope, exact_operation_payouts}
use shield/time.{before}
use shield/transitions.{
  protection_matches_terms, valid_lender_offer, valid_protection_offer,
}
use shield/types.{
  ActionTag, Cancellation, DeploymentConfig, OfferDatum, OutputFunding, Owner,
  ProtectionDatum, SettlementTag, agreement_id, protocol_version,
}

pub fn member_matches(
  policy: ScriptHash,
  config: DeploymentConfig,
  offer_ref: OutputReference,
  lender_output: Output,
  offer: OfferDatum,
  protection_output: Output,
  protection: ProtectionDatum,
  range: Interval,
) -> Bool {
  and {
    valid_lender_offer(lender_output, policy, config, offer),
    valid_protection_offer(protection_output, policy, config, protection),
    protection_matches_terms(offer_ref, offer, protection),
    before(range, offer.expiry_ms),
    before(range, protection.expiry_ms),
  }
}

pub fn cancel_offer(
  tx: Transaction,
  own_ref: OutputReference,
  value: Assets,
  owner: Owner,
  version: Int,
  action: ActionTag,
  funding: List<OutputFunding>,
) -> Bool {
  let id = agreement_id(own_ref)
  let tag = SettlementTag {
    protocol_version,
    action,
    entity_id: id,
    state_version: 0,
    role: Cancellation,
    ordinal: 0,
  }
  version == protocol_version && owner_signed(owner, tx.extra_signatories) && exact_operation_payouts(
    tx.outputs,
    PayoutScope { action, entity_id: id },
    [Obligation { tag, address: owner.payout_address, economic_value: value }],
    funding,
  )
}
