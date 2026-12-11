use aiken/collection/list
use aiken/primitive/bytearray
use cardano/address.{Address, from_script, from_verification_key}
use cardano/assets.{Assets}
use cardano/transaction.{InlineDatum, NoDatum, Output, OutputReference}
use shield/accounting.{native_value}
use shield/types.{
  Agreement, AgreementDatum, AssetId, DeploymentConfig, DepositRefund, Native,
  OfferDatum, Owner, Preprod, ProtectionDatum, ProtectorShare, agreement_id,
  protocol_version, terms_hash,
}

pub fn bytes(byte: Int, length: Int) -> ByteArray {
  list.foldl(
    list.repeat(byte, length),
    "",
    fn(value, result) { bytearray.push(result, value) },
  )
}

pub fn key(byte: Int) -> ByteArray {
  bytes(byte, 28)
}

pub fn ref(byte: Int, index: Int) -> OutputReference {
  OutputReference { transaction_id: bytes(byte, 32), output_index: index }
}

pub fn owner(byte: Int) -> Owner {
  Owner {
    payment_key_hash: key(byte),
    payout_address: from_verification_key(key(byte)),
  }
}

pub const policy = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

pub fn principal() -> AssetId {
  AssetId { policy_id: key(33), asset_name: #"0102" }
}

pub fn config() -> DeploymentConfig {
  DeploymentConfig {
    deployment_anchor: ref(99, 0),
    network_profile: Preprod,
    principal_asset: principal(),
    asset_lane: Native,
  }
}

pub fn terms() -> OfferDatum {
  OfferDatum {
    version: protocol_version,
    seed_ref: None,
    lender: owner(1),
    principal_asset: principal(),
    principal: 1_000_000_000,
    interest: 50_000_000,
    collateral_ada: 10_000_000_000,
    duration_ms: 300_000,
    expiry_ms: 600_000,
    min_protection: 0,
    max_protection: 1_050_000_000,
    max_premium: 30_000_000,
    allowed_borrower: Some(key(2)),
    deposit_lovelace: 3_000_000,
    asset_lane: Native,
  }
}

pub fn protection(byte: Int) -> ProtectionDatum {
  let offer = terms()
  ProtectionDatum {
    version: protocol_version,
    lender_offer_ref: ref(10, 0),
    terms_hash: terms_hash(offer),
    protector: owner(byte),
    principal_asset: principal(),
    reserve: 150_000_000,
    premium: 9_000_000,
    expiry_ms: 600_000,
    deposit_lovelace: 2_000_000,
    asset_lane: Native,
  }
}

pub fn share(byte: Int, reserve: Int) -> ProtectorShare {
  ProtectorShare {
    owner: owner(byte),
    original_reserve: reserve,
    remaining_reserve: reserve,
    premium_paid: 0,
  }
}

pub fn deposit(byte: Int, amount: Int, ordinal: Int) -> DepositRefund {
  DepositRefund { owner: owner(byte), lovelace: amount, ordinal }
}

pub fn loan(
  principal_amount: Int,
  interest: Int,
  collateral: Int,
  reserves: List<Int>,
) -> AgreementDatum {
  let origin = ref(10, 0)
  AgreementDatum {
    version: protocol_version,
    id: agreement_id(origin),
    state_version: 0,
    origin_offer_ref: origin,
    terms_hash: terms_hash(terms()),
    principal_asset: principal(),
    original_principal: principal_amount,
    original_interest: interest,
    remaining_debt: principal_amount + interest,
    original_collateral_ada: collateral,
    remaining_collateral_ada: collateral,
    lender: owner(1),
    borrower: owner(2),
    protectors: list.indexed_map(
      reserves,
      fn(index, reserve) { share(index + 3, reserve) },
    ),
    deposits: [deposit(2, 2_400_000, 0)],
    started_at_ms: 100_000,
    maturity_ms: 400_000,
    refinance_from: None,
    asset_lane: Native,
  }
}

pub fn loan_output(state: AgreementDatum) -> Output {
  let ada = list.foldl(
    state.deposits,
    state.remaining_collateral_ada,
    fn(entry, sum) { sum + entry.lovelace },
  )
  let reserves = list.foldl(
    state.protectors,
    0,
    fn(entry, sum) { sum + entry.remaining_reserve },
  )
  let value = assets.add(
    native_value(state.principal_asset, reserves, ada),
    policy,
    state.id,
    1,
  )
  inline_output(from_script(policy), value, Agreement(state))
}

pub fn inline_output(address: Address, value: Assets, datum: Data) -> Output {
  Output { address, value, datum: InlineDatum(datum), reference_script: None }
}

pub fn wallet_output() -> Output {
  Output {
    address: owner(8).payout_address,
    value: assets.from_lovelace(3_000_000),
    datum: NoDatum,
    reference_script: None,
  }
}
