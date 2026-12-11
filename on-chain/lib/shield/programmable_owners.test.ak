//// Regression tests for review H-1 (docs/security/cardano-dev-skills-review.md):
//// on the programmable lane every vault state must name enterprise payout
//// addresses, so no lender, protector or depositor can become unpayable.

use aiken/collection/list
use cardano/address.{Address, Inline, VerificationKey, from_script}
use cardano/assets
use cardano/transaction.{NoDatum, Output, Transaction, placeholder}
use shield/programmable_owners.{payable_owner, vault_outputs_payable}
use shield/test_fixtures.{
  deposit, inline_output, key, loan, owner, policy, protection, terms,
}
use shield/types.{
  Agreement, AgreementDatum, DepositRefund, LendingOffer, OfferDatum, Owner,
  ProtectionDatum, ProtectionOffer, ProtectorShare,
}

fn staked(byte: Int) -> Owner {
  Owner {
    payment_key_hash: key(byte),
    payout_address: Address {
      payment_credential: VerificationKey(key(byte)),
      stake_credential: Some(Inline(VerificationKey(key(9)))),
    },
  }
}

fn creating(datum: Data) -> Transaction {
  Transaction {
    ..placeholder,
    outputs: [
      inline_output(from_script(policy), assets.from_lovelace(5_000_000), datum),
    ],
  }
}

fn protected_loan() -> AgreementDatum {
  loan(1_000_000_000, 50_000_000, 10_000_000_000, [300_000_000])
}

test payable_owners_are_enterprise_keys_of_their_own_payment_key() {
  and {
    payable_owner(owner(1)),
    !payable_owner(staked(1)),
    !payable_owner(Owner { ..owner(1), payment_key_hash: key(2) }),
  }
}

test enterprise_states_are_accepted() {
  and {
    vault_outputs_payable(creating(Agreement(protected_loan())), policy),
    vault_outputs_payable(creating(LendingOffer(terms())), policy),
    vault_outputs_payable(creating(ProtectionOffer(protection(3))), policy),
  }
}

test h1_agreement_with_staked_lender_is_refused() {
  !vault_outputs_payable(
    creating(
      Agreement(AgreementDatum { ..protected_loan(), lender: staked(1) }),
    ),
    policy,
  )
}

test h1_agreement_with_staked_borrower_is_refused() {
  !vault_outputs_payable(
    creating(
      Agreement(AgreementDatum { ..protected_loan(), borrower: staked(2) }),
    ),
    policy,
  )
}

test h1_agreement_with_staked_protector_is_refused() {
  let state = protected_loan()
  let protectors = list.map(
    state.protectors,
    fn(p: ProtectorShare) { ProtectorShare { ..p, owner: staked(3) } },
  )
  !vault_outputs_payable(
    creating(Agreement(AgreementDatum { ..state, protectors })),
    policy,
  )
}

test h1_agreement_with_staked_depositor_is_refused() {
  let refund = deposit(2, 2_400_000, 0)
  !vault_outputs_payable(
    creating(
      Agreement(
        AgreementDatum {
          ..protected_loan(),
          deposits: [DepositRefund { ..refund, owner: staked(2) }],
        },
      ),
    ),
    policy,
  )
}

test h1_staked_offer_and_commitment_are_refused() {
  and {
    !vault_outputs_payable(
      creating(LendingOffer(OfferDatum { ..terms(), lender: staked(1) })),
      policy,
    ),
    !vault_outputs_payable(
      creating(
        ProtectionOffer(
          ProtectionDatum { ..protection(3), protector: staked(3) },
        ),
      ),
      policy,
    ),
  }
}

test non_vault_outputs_are_not_constrained() {
  vault_outputs_payable(
    Transaction {
      ..placeholder,
      outputs: [
        Output {
          address: staked(4).payout_address,
          value: assets.from_lovelace(2_000_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    },
    policy,
  )
}
