use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/primitive/bytearray
use cardano/address.{VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use shield/accounting.{at_vault_inline, auth_outputs, native_value}
use shield/active_offers.{FundedProtection, LenderTerms}
use shield/amounts.{bounded, max_lovelace}
use shield/authorization.{owner_signed}
use shield/output_tags.{
  Obligation, PayoutScope, deposit_obligations, exact_group_payouts_data,
  repayment_obligations,
}
use shield/time.{LoanPeriod, accepted_period}
use shield/types.{
  AcceptTag, ActionTag, Agreement, AgreementDatum, DeploymentConfig,
  DepositRefund, LenderOfferDeposit, Owner, Premium, Principal,
  ProtectorOfferDeposit, ProtectorShare, RefinanceTag, Repayment, SettlementTag,
  agreement_id, protocol_version,
}

pub fn initial_agreement(
  policy: ScriptHash,
  config: DeploymentConfig,
  tx: Transaction,
  offer_ref: OutputReference,
  offer: LenderTerms,
  members: List<FundedProtection>,
  funding: Data,
  old: Option<AgreementDatum>,
) -> Bool {
  let (action, debt, close_by) = when old is {
    Some(state) -> (RefinanceTag, state.remaining_debt, state.maturity_ms)
    None -> (AcceptTag, 0, offer.expiry_ms)
  }
  let expiry = list.foldl(
    members,
    if offer.expiry_ms < close_by {
      offer.expiry_ms
    } else {
      close_by
    },
    fn(item, deadline) {
      if item.expiry_ms < deadline {
        item.expiry_ms
      } else {
        deadline
      }
    },
  )
  let period = accepted_period(
    tx.validity_range,
    config.network_profile,
    offer.duration_ms,
    expiry,
  )
  let id = agreement_id(offer_ref)
  let tag = principal_tag(action, id)
  let payment_tag: Data = tag
  let recipient = when old is {
    Some(prior) -> Some(prior.borrower)
    None ->
      when
        list.find(tx.outputs, fn(out) { out.datum == InlineDatum(payment_tag) })
      is {
        Some(payment) ->
          when payment.address.payment_credential is {
            VerificationKey(key) ->
              Some(
                Owner { payment_key_hash: key, payout_address: payment.address },
              )
            _ -> None
          }
        None -> None
      }
  }
  when (period, auth_outputs(tx.outputs, policy), recipient) is {
    (Some(window), [output], Some(borrower)) -> {
      let lineage = when old is {
        Some(prior) -> Some(prior.id)
        None -> None
      }
      offer.principal >= debt && owner_signed(borrower, tx.extra_signatories) && valid_initial_state(
        policy,
        config,
        window,
        offer_ref,
        offer,
        members,
        output,
        id,
        borrower,
        lineage,
      ) && {
        let payouts = initial_payouts(
          config,
          tag,
          borrower,
          offer,
          members,
          offer.principal - debt,
        )
        let scope = PayoutScope { action, entity_id: id }
        when old is {
          None ->
            exact_group_payouts_data(tx.outputs, [scope], payouts, funding)
          Some(prior) -> {
            let old_tag = SettlementTag {
              ..tag,
              entity_id: prior.id,
              state_version: prior.state_version,
              role: Repayment,
            }
            let released = prior.remaining_collateral_ada - offer.collateral_ada
            let old_payouts = repayment_obligations(
              prior,
              old_tag,
              debt,
              released,
              prior.protectors,
              deposit_obligations(prior, old_tag),
            )
            exact_group_payouts_data(
              tx.outputs,
              [scope, PayoutScope { action, entity_id: prior.id }],
              list.concat(payouts, old_payouts),
              funding,
            )
          }
        }
      }
    }
    _ -> False
  }
}

fn valid_initial_state(
  policy: ScriptHash,
  config: DeploymentConfig,
  period: LoanPeriod,
  offer_ref: OutputReference,
  offer: LenderTerms,
  members: List<FundedProtection>,
  output: Output,
  id: ByteArray,
  borrower: Owner,
  lineage: Option<ByteArray>,
) -> Bool {
  let deposit = assets.lovelace_of(output.value) - offer.collateral_ada
  let no_restriction: Data = None
  let allowed_key: Data = Some(borrower.payment_key_hash)
  let allowed = offer.allowed_borrower == no_restriction || offer.allowed_borrower == allowed_key
  let (reserve, premium) = list.foldl(
    members,
    (0, 0),
    fn(item, totals) { (totals.1st + item.reserve, totals.2nd + item.premium) },
  )
  let protectors = list.map(
    members,
    fn(item) {
      ProtectorShare {
        owner: item.protector,
        original_reserve: item.reserve,
        remaining_reserve: item.reserve,
        premium_paid: item.premium,
      }
    },
  )
  let expected = AgreementDatum {
    version: protocol_version,
    id,
    state_version: 0,
    origin_offer_ref: offer_ref,
    terms_hash: offer.hash,
    principal_asset: config.principal_asset,
    original_principal: offer.principal,
    original_interest: offer.interest,
    remaining_debt: offer.principal + offer.interest,
    original_collateral_ada: offer.collateral_ada,
    remaining_collateral_ada: offer.collateral_ada,
    lender: offer.lender,
    borrower,
    protectors,
    deposits: [DepositRefund { owner: borrower, lovelace: deposit, ordinal: 0 }],
    started_at_ms: period.started_at,
    maturity_ms: period.maturity,
    refinance_from: lineage,
    asset_lane: config.asset_lane,
  }
  and {
    allowed,
    borrower.payment_key_hash != offer.lender.payment_key_hash,
    canonical_members(
      members,
      offer.lender.payment_key_hash,
      borrower.payment_key_hash,
      "",
    ),
    bounded(reserve, offer.min_protection, offer.max_protection),
    premium <= offer.max_premium,
    bounded(deposit, 1, max_lovelace - offer.collateral_ada),
    at_vault_inline(output, policy, Agreement(expected)),
    output.value == assets.add(
      native_value(
        config.principal_asset,
        reserve,
        offer.collateral_ada + deposit,
      ),
      policy,
      id,
      1,
    ),
  }
}

fn canonical_members(
  items: List<FundedProtection>,
  lender: ByteArray,
  borrower: ByteArray,
  previous: ByteArray,
) -> Bool {
  when items is {
    [] -> True
    [item, ..rest] -> {
      let key = item.protector.payment_key_hash
      key != lender && key != borrower && bytearray.compare(previous, key) == Less && canonical_members(
        rest,
        lender,
        borrower,
        key,
      )
    }
  }
}

fn initial_payouts(
  config: DeploymentConfig,
  tag: SettlementTag,
  borrower: Owner,
  offer: LenderTerms,
  members: List<FundedProtection>,
  draw: Int,
) -> List<Obligation> {
  let refund = Obligation {
    tag: SettlementTag { ..tag, role: LenderOfferDeposit },
    address: offer.lender.payout_address,
    economic_value: assets.from_lovelace(offer.deposit_lovelace),
  }
  let protection_payouts = list.indexed_foldr(
    members,
    [],
    fn(index, item, rest) {
      let outputs = [
        Obligation {
          tag: SettlementTag {
            ..tag,
            role: ProtectorOfferDeposit,
            ordinal: index,
          },
          address: item.protector.payout_address,
          economic_value: assets.from_lovelace(item.deposit_lovelace),
        },
        ..rest
      ]
      if item.premium == 0 {
        outputs
      } else {
        [
          Obligation {
            tag: SettlementTag { ..tag, role: Premium, ordinal: index },
            address: item.protector.payout_address,
            economic_value: native_value(
              config.principal_asset,
              item.premium,
              0,
            ),
          },
          ..outputs
        ]
      }
    },
  )
  if draw > 0 {
    [
      Obligation {
        tag,
        address: borrower.payout_address,
        economic_value: native_value(config.principal_asset, draw, 0),
      },
      refund,
      ..protection_payouts
    ]
  } else {
    [refund, ..protection_payouts]
  }
}

fn principal_tag(action: ActionTag, id: ByteArray) -> SettlementTag {
  SettlementTag {
    protocol_version,
    action,
    entity_id: id,
    state_version: 0,
    role: Principal,
    ordinal: 0,
  }
}
