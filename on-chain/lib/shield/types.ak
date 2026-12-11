use aiken/builtin.{serialise_data}
use aiken/crypto.{blake2b_256}
use cardano/address.{Address}
use cardano/transaction.{OutputReference}

pub const protocol_version = 1

pub const offer_terms_domain = "CushionLendShield/OfferTerms"

pub type AssetId {
  policy_id: ByteArray,
  asset_name: ByteArray,
}

pub type Owner {
  payment_key_hash: ByteArray,
  payout_address: Address,
}

pub type AssetLane {
  Native
  Programmable
}

pub type NetworkProfile {
  Devnet
  Preprod
}

pub type DeploymentConfig {
  deployment_anchor: OutputReference,
  network_profile: NetworkProfile,
  principal_asset: AssetId,
  asset_lane: AssetLane,
}

pub type OfferDatum {
  version: Int,
  seed_ref: Option<OutputReference>,
  lender: Owner,
  principal_asset: AssetId,
  principal: Int,
  interest: Int,
  collateral_ada: Int,
  duration_ms: Int,
  expiry_ms: Int,
  min_protection: Int,
  max_protection: Int,
  max_premium: Int,
  allowed_borrower: Option<ByteArray>,
  deposit_lovelace: Int,
  asset_lane: AssetLane,
}

pub type ProtectionDatum {
  version: Int,
  lender_offer_ref: OutputReference,
  terms_hash: ByteArray,
  protector: Owner,
  principal_asset: AssetId,
  reserve: Int,
  premium: Int,
  expiry_ms: Int,
  deposit_lovelace: Int,
  asset_lane: AssetLane,
}

pub type ProtectorShare {
  owner: Owner,
  original_reserve: Int,
  remaining_reserve: Int,
  premium_paid: Int,
}

pub type DepositRefund {
  owner: Owner,
  lovelace: Int,
  ordinal: Int,
}

pub type AgreementDatum {
  version: Int,
  id: ByteArray,
  state_version: Int,
  origin_offer_ref: OutputReference,
  terms_hash: ByteArray,
  principal_asset: AssetId,
  original_principal: Int,
  original_interest: Int,
  remaining_debt: Int,
  original_collateral_ada: Int,
  remaining_collateral_ada: Int,
  lender: Owner,
  borrower: Owner,
  protectors: List<ProtectorShare>,
  deposits: List<DepositRefund>,
  started_at_ms: Int,
  maturity_ms: Int,
  refinance_from: Option<ByteArray>,
  asset_lane: AssetLane,
}

pub type VaultDatum {
  LendingOffer(OfferDatum)
  ProtectionOffer(ProtectionDatum)
  Agreement(AgreementDatum)
}

pub type ActionTag {
  AcceptTag
  CancelLenderTag
  CancelProtectionTag
  RepayTag
  PartialTag
  DefaultTag
  RefinanceTag
  AssignLenderTag
  AssignProtectorTag
}

pub type PayoutRole {
  Principal
  Repayment
  Collateral
  Reserve
  Premium
  LenderOfferDeposit
  ProtectorOfferDeposit
  StateDeposit
  Cancellation
  Purchase
  DefaultProceeds
}

pub type SettlementTag {
  protocol_version: Int,
  action: ActionTag,
  entity_id: ByteArray,
  state_version: Int,
  role: PayoutRole,
  ordinal: Int,
}

pub type OutputFunding {
  tag: SettlementTag,
  lovelace: Int,
}

pub type Assignment {
  buyer: Owner,
  purchase: Int,
  deposit_ordinals: List<Int>,
  added_deposit: Int,
}

pub type SpendAction {
  Accept
  CancelLender
  RefinanceAccept { old_loan_ref: OutputReference }
  FundAgreement { lender_offer_ref: OutputReference }
  CancelProtection
  Repay
  Partial { payment: Int }
  Default
  Refinance { new_offer_ref: OutputReference }
  AssignLender { assignment: Assignment }
  AssignProtector { index: Int, assignment: Assignment }
}

pub type SpendRedeemer {
  action: SpendAction,
  funding: List<OutputFunding>,
}

pub type AuthAction {
  Originate {
    offer_ref: OutputReference,
    protection_refs: List<OutputReference>,
  }
  Close { loan_ref: OutputReference }
  RefinanceAuth {
    old_loan_ref: OutputReference,
    new_offer_ref: OutputReference,
    protection_refs: List<OutputReference>,
  }
}

pub type AuthRedeemer {
  actions: List<AuthAction>,
}

pub type TermsPreimage {
  domain: ByteArray,
  version: Int,
  offer: OfferDatum,
}

pub fn agreement_id(origin_offer_ref: OutputReference) -> ByteArray {
  blake2b_256(serialise_data(origin_offer_ref))
}

pub fn terms_preimage(offer: OfferDatum) -> TermsPreimage {
  TermsPreimage { domain: offer_terms_domain, version: protocol_version, offer }
}

pub fn terms_hash(offer: OfferDatum) -> ByteArray {
  blake2b_256(serialise_data(terms_preimage(offer)))
}

pub fn abi_hashes(ref: OutputReference, offer: OfferDatum) -> List<ByteArray> {
  [agreement_id(ref), terms_hash(offer)]
}

pub fn abi_tag_hash(tag: SettlementTag) -> List<ByteArray> {
  [blake2b_256(serialise_data(tag))]
}

/// Compile a schema from the ABI types without publishing a validator.
pub fn abi_schema(
  config: DeploymentConfig,
  datum: VaultDatum,
  spend: SpendRedeemer,
  mint: AuthRedeemer,
  tag: SettlementTag,
  terms: TermsPreimage,
) -> List<ByteArray> {
  [
    serialise_data(config),
    serialise_data(datum),
    serialise_data(spend),
    serialise_data(mint),
    serialise_data(tag),
    serialise_data(terms),
  ]
}
