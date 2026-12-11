import {
  agreementId,
  MAX_DEPOSITS,
  MAX_DURATION_MS,
  MAX_NATIVE_AMOUNT,
  MAX_TIME_MS,
  PROTOCOL_VERSION,
  termsHash,
} from "../../../packages/shared/dist/index.js";

export const bytes = (byte, length = 28) =>
  byte.toString(16).padStart(2, "0").repeat(length);
const some = (value) => ({ kind: "Some", value });
const none = { kind: "None" };
const native = { kind: "Native" };
const programmable = { kind: "Programmable" };
const key = (value) => ({ kind: "VerificationKey", value });
const ref = (seed) => ({
  kind: "OutputReference",
  transaction_id: bytes(seed, 32),
  output_index: 65535n,
});
export const offerRef = ref(17);
const oldRef = ref(18);
const protectionRefs = [ref(19), ref(20), ref(21)];
const owner = (byte, delegated = true) => ({
  kind: "Owner",
  payment_key_hash: bytes(byte),
  payout_address: {
    kind: "Address",
    payment_credential: key(bytes(byte)),
    stake_credential: delegated
      ? some({ kind: "Inline", value: key(bytes(byte + 50)) })
      : none,
  },
});
const asset = {
  kind: "AssetId",
  policy_id: bytes(48),
  asset_name: bytes(49, 32),
};
const lender = owner(1);
const borrower = owner(2);
const config = {
  kind: "DeploymentConfig",
  deployment_anchor: ref(16),
  network_profile: { kind: "Preprod" },
  principal_asset: asset,
  asset_lane: native,
};
const expiry = MAX_TIME_MS;
const deposit = 8_000_000n;
const reserves = 1_500_000_000_000_000n;
export const offer = {
  kind: "OfferDatum",
  version: PROTOCOL_VERSION,
  seed_ref: some(ref(22)),
  lender,
  principal_asset: asset,
  principal: MAX_NATIVE_AMOUNT - 1_000_000_000n,
  interest: 1_000_000_000n,
  collateral_ada: 11_000_000_000_000_000n,
  duration_ms: MAX_DURATION_MS,
  expiry_ms: expiry,
  min_protection: reserves,
  max_protection: MAX_NATIVE_AMOUNT,
  max_premium: 100_000_000_000n,
  allowed_borrower: some(borrower.payment_key_hash),
  deposit_lovelace: deposit,
  asset_lane: native,
};
const protection = {
  kind: "ProtectionDatum",
  version: PROTOCOL_VERSION,
  lender_offer_ref: offerRef,
  terms_hash: termsHash(offer),
  protector: owner(3),
  principal_asset: asset,
  reserve: reserves,
  premium: 9_000_000_000n,
  expiry_ms: expiry,
  deposit_lovelace: deposit,
  asset_lane: native,
};
const agreement = {
  kind: "AgreementDatum",
  version: PROTOCOL_VERSION,
  id: agreementId(offerRef),
  state_version: 1n << 63n,
  origin_offer_ref: offerRef,
  terms_hash: termsHash(offer),
  principal_asset: asset,
  original_principal: offer.principal,
  original_interest: offer.interest,
  remaining_debt: MAX_NATIVE_AMOUNT,
  original_collateral_ada: offer.collateral_ada,
  remaining_collateral_ada: offer.collateral_ada,
  lender,
  borrower,
  protectors: [3, 4, 5].map((byte) => ({
    kind: "ProtectorShare",
    owner: owner(byte),
    original_reserve: reserves,
    remaining_reserve: reserves,
    premium_paid: protection.premium,
  })),
  deposits: Array.from({ length: MAX_DEPOSITS }, (_, ordinal) => ({
    kind: "DepositRefund",
    owner: owner(ordinal + 2),
    lovelace: 10_000_000_000_000n,
    ordinal: BigInt(ordinal),
  })),
  started_at_ms: expiry - MAX_DURATION_MS,
  maturity_ms: expiry,
  refinance_from: some(agreementId(oldRef)),
  asset_lane: native,
};
const assignment = {
  kind: "Assignment",
  buyer: owner(6),
  purchase: 23n,
  deposit_ordinals: [1n],
  added_deposit: 2_000_000n,
};
const tag = (action, role, ordinal = 0n) => ({
  kind: "SettlementTag",
  protocol_version: PROTOCOL_VERSION,
  action: { kind: action },
  entity_id: agreement.id,
  state_version: agreement.state_version,
  role: { kind: role },
  ordinal,
});
const cases = {
  config: [
    ["preprod", config],
    [
      "devnetProgrammable",
      {
        ...config,
        network_profile: { kind: "Devnet" },
        asset_lane: programmable,
      },
    ],
  ],
  datum: [
    ["lending", { kind: "LendingOffer", value: offer }],
    [
      "unrestricted",
      {
        kind: "LendingOffer",
        value: {
          ...offer,
          seed_ref: none,
          lender: owner(1, false),
          allowed_borrower: none,
          principal_asset: { ...asset, asset_name: "" },
        },
      },
    ],
    ["protection", { kind: "ProtectionOffer", value: protection }],
    ["agreementMaximum", { kind: "Agreement", value: agreement }],
    [
      "agreementUnprotected",
      {
        kind: "Agreement",
        value: {
          ...agreement,
          protectors: [],
          refinance_from: none,
          state_version: 0n,
          deposits: agreement.deposits.slice(0, 1),
        },
      },
    ],
  ],
  spend: [
    { kind: "Accept" },
    { kind: "CancelLender" },
    { kind: "RefinanceAccept", old_loan_ref: oldRef },
    { kind: "FundAgreement", lender_offer_ref: offerRef },
    { kind: "CancelProtection" },
    { kind: "Repay" },
    { kind: "Partial", payment: 350_000_000n },
    { kind: "Default" },
    { kind: "Refinance", new_offer_ref: offerRef },
    { kind: "AssignLender", assignment },
    { kind: "AssignProtector", index: 2n, assignment },
  ].map((action) => [
    action.kind,
    {
      kind: "SpendRedeemer",
      action,
      funding:
        action.kind === "Repay"
          ? [
              {
                kind: "OutputFunding",
                tag: tag("RepayTag", "Repayment"),
                lovelace: 2_000_000n,
              },
            ]
          : [],
    },
  ]),
  mint: [
    [
      "batchedActions",
      {
        kind: "AuthRedeemer",
        actions: [
          { kind: "Originate", offer_ref: ref(23), protection_refs: [] },
          { kind: "Close", loan_ref: ref(24) },
          {
            kind: "RefinanceAuth",
            old_loan_ref: oldRef,
            new_offer_ref: offerRef,
            protection_refs: protectionRefs,
          },
        ],
      },
    ],
  ],
  tag: [
    ["AcceptTag", "Principal"],
    ["CancelLenderTag", "Cancellation"],
    ["CancelProtectionTag", "Cancellation"],
    ["RepayTag", "Repayment"],
    ["RepayTag", "Reserve", 2n],
    ["RepayTag", "StateDeposit", 3n],
    ["PartialTag", "Collateral"],
    ["DefaultTag", "DefaultProceeds"],
    ["RefinanceTag", "Premium", 2n],
    ["RefinanceTag", "LenderOfferDeposit"],
    ["RefinanceTag", "ProtectorOfferDeposit", 2n],
    ["AssignLenderTag", "Purchase"],
    ["AssignProtectorTag", "Purchase", 2n],
  ].map(([action, role, ordinal]) => [
    `${action}.${role}`,
    tag(action, role, ordinal),
  ]),
  terms: [
    [
      "v1",
      {
        kind: "TermsPreimage",
        domain: Buffer.from("CushionLendShield/OfferTerms").toString("hex"),
        version: PROTOCOL_VERSION,
        offer,
      },
    ],
  ],
};

export { agreement, asset, cases, config, protection };
