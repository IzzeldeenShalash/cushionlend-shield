use aiken/collection/list
use aiken/interval
use cardano/address.{from_script, with_delegation_key}
use cardano/assets
use cardano/transaction.{Output, Transaction, placeholder}
use shield/accounting.{native_value}
use shield/output_tags.{Obligation, PayoutScope, exact_payouts}
use shield/protection_vault.{cancel_offer, member_matches}
use shield/test_fixtures.{
  bytes, config, inline_output, key, owner, policy, principal, protection, ref,
  terms,
}
use shield/types.{
  AcceptTag, AssetId, CancelProtectionTag, Cancellation, LendingOffer,
  OutputFunding, Premium, ProtectionDatum, ProtectionOffer, SettlementTag,
  agreement_id, protocol_version,
}

fn commitment_output(item: ProtectionDatum) -> Output {
  inline_output(
    from_script(policy),
    native_value(item.principal_asset, item.reserve, item.deposit_lovelace),
    ProtectionOffer(item),
  )
}

test t09_commitment_admission_checks_exact_funding_binding_and_both_expiries() {
  let offer = terms()
  let offer_ref = ref(10, 0)
  let item = ProtectionDatum { ..protection(3), expiry_ms: 590_000 }
  let lender_output = inline_output(
    from_script(policy),
    native_value(offer.principal_asset, offer.principal, offer.deposit_lovelace),
    LendingOffer(offer),
  )
  let funded = commitment_output(item)
  let before = interval.between(589_000, 589_999)
  let expired = interval.between(590_000, 590_000)
  let underfunded = Output {
    ..funded,
    value: native_value(
      item.principal_asset,
      item.reserve - 1,
      item.deposit_lovelace,
    ),
  }
  and {
    member_matches(
      policy,
      config(),
      offer_ref,
      lender_output,
      offer,
      funded,
      item,
      before,
    ),
    !member_matches(
      policy,
      config(),
      offer_ref,
      lender_output,
      offer,
      funded,
      item,
      expired,
    ),
    !member_matches(
      policy,
      config(),
      ref(10, 1),
      lender_output,
      offer,
      funded,
      item,
      before,
    ),
    !member_matches(
      policy,
      config(),
      offer_ref,
      lender_output,
      offer,
      underfunded,
      item,
      before,
    ),
    !member_matches(
      policy,
      config(),
      offer_ref,
      lender_output,
      offer,
      funded,
      item,
      interval.between(588_000, 590_000),
    ),
  }
}

test t09_wrong_terms_hash_asset_or_role_and_excess_are_incompatible() {
  let offer = terms()
  let offer_ref = ref(10, 0)
  let item = protection(3)
  let lender_output = inline_output(
    from_script(policy),
    native_value(offer.principal_asset, offer.principal, offer.deposit_lovelace),
    LendingOffer(offer),
  )
  let asset = item.principal_asset
  let variants = [
    ProtectionDatum { ..item, terms_hash: bytes(2, 32) },
    ProtectionDatum {
      ..item,
      principal_asset: AssetId { ..asset, asset_name: #"fb" },
    },
    ProtectionDatum { ..item, reserve: offer.max_protection + 1 },
    ProtectionDatum { ..item, premium: offer.max_premium + 1 },
    ProtectionDatum { ..item, protector: offer.lender },
    ProtectionDatum { ..item, protector: owner(2) },
  ]
  list.all(
    variants,
    fn(changed) {
      !member_matches(
        policy,
        config(),
        offer_ref,
        lender_output,
        offer,
        commitment_output(changed),
        changed,
        interval.between(500_000, 501_000),
      )
    },
  )
}

test t11_premium_obligation_binds_amount_asset_and_protector_payee() {
  let item = protection(3)
  let id = agreement_id(item.lender_offer_ref)
  let tag = SettlementTag {
    protocol_version,
    action: AcceptTag,
    entity_id: id,
    state_version: 0,
    role: Premium,
    ordinal: 0,
  }
  let address = item.protector.payout_address
  let value = native_value(item.principal_asset, item.premium, 0)
  let obligation = Obligation { tag, address, economic_value: value }
  let funding = [OutputFunding { tag, lovelace: 2_000_000 }]
  let scopes = [PayoutScope { action: AcceptTag, entity_id: id }]
  let payout = inline_output(
    address,
    assets.merge(value, assets.from_lovelace(2_000_000)),
    tag,
  )
  and {
    exact_payouts([payout], scopes, [obligation], funding),
    !exact_payouts(
      [Output { ..payout, address: owner(4).payout_address }],
      scopes,
      [obligation],
      funding,
    ),
    !exact_payouts(
      [
        Output {
          ..payout,
          value: native_value(principal(), item.premium - 1, 2_000_000),
        },
      ],
      scopes,
      [obligation],
      funding,
    ),
    !exact_payouts(
      [
        Output {
          ..payout,
          value: native_value(principal(), item.premium, 1_999_999),
        },
      ],
      scopes,
      [obligation],
      funding,
    ),
  }
}

test t18_t44_orphan_refund_authority_and_exact_own_assets() {
  let item = protection(3)
  let own_ref = ref(12, 1)
  let value = commitment_output(item).value
  let address = item.protector.payout_address
  let tag = SettlementTag {
    protocol_version,
    action: CancelProtectionTag,
    entity_id: agreement_id(own_ref),
    state_version: 0,
    role: Cancellation,
    ordinal: 0,
  }
  let refund = inline_output(address, value, tag)
  let tx = Transaction {
    ..placeholder,
    outputs: [refund],
    extra_signatories: [item.protector.payment_key_hash],
  }
  and {
    cancel_offer(
      tx,
      own_ref,
      value,
      item.protector,
      item.version,
      CancelProtectionTag,
      [],
    ),
    !cancel_offer(
      Transaction { ..tx, extra_signatories: [key(4)] },
      own_ref,
      value,
      item.protector,
      item.version,
      CancelProtectionTag,
      [],
    ),
    !cancel_offer(
      Transaction { ..tx, outputs: [refund, refund] },
      own_ref,
      value,
      item.protector,
      item.version,
      CancelProtectionTag,
      [],
    ),
    !cancel_offer(
      Transaction {
        ..tx,
        outputs: [
          Output { ..refund, address: with_delegation_key(address, key(4)) },
        ],
      },
      own_ref,
      value,
      item.protector,
      item.version,
      CancelProtectionTag,
      [],
    ),
    !cancel_offer(
      Transaction {
        ..tx,
        outputs: [
          Output {
            ..refund,
            value: native_value(
              item.principal_asset,
              item.reserve,
              item.deposit_lovelace - 1,
            ),
          },
        ],
      },
      own_ref,
      value,
      item.protector,
      item.version,
      CancelProtectionTag,
      [],
    ),
  }
}
