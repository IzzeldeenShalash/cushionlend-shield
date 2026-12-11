use cardano/address.{
  Address, Inline, Pointer, Script, VerificationKey, from_verification_key,
}
use shield/authorization.{
  assignment_signed, distinct_owners, owner_signed, role_authorized, valid_owner,
}
use shield/test_fixtures.{key}
use shield/types.{Owner}

const owner = #"11111111111111111111111111111111111111111111111111111111"

const other = #"22222222222222222222222222222222222222222222222222222222"

// These test Shield's own role rules around ContractsLibrary's
// `is_authorized` (key-only roles, bound payout addresses, distinct parties).
// The library's own logic is not re-tested (spec/LIBRARY_INTEGRATION.md); the
// first two cases only prove the wrapper reaches it.
test accepts_owner_among_the_required_signers() {
  role_authorized(VerificationKey(owner), [other, owner])
}

test rejects_missing_or_wrong_owner() {
  and {
    !role_authorized(VerificationKey(owner), []),
    !role_authorized(VerificationKey(owner), [other]),
  }
}

test rejects_script_credentials_in_key_only_role() {
  !role_authorized(Script(owner), [owner])
}

test owner_address_and_stake_are_bound() {
  let address = from_verification_key(owner)
  let enterprise = Owner { payment_key_hash: owner, payout_address: address }
  let delegate = Address {
    ..address,
    stake_credential: Some(Inline(VerificationKey(other))),
  }
  let script_stake = Address {
    ..address,
    stake_credential: Some(Inline(Script(other))),
  }
  let pointer = Address {
    ..address,
    stake_credential: Some(
      Pointer { slot_number: 1, transaction_index: 0, certificate_index: 0 },
    ),
  }
  and {
    valid_owner(enterprise),
    valid_owner(Owner { ..enterprise, payout_address: delegate }),
    !valid_owner(Owner { ..enterprise, payout_address: script_stake }),
    !valid_owner(Owner { ..enterprise, payout_address: pointer }),
    !valid_owner(Owner { ..enterprise, payment_key_hash: other }),
    !valid_owner(
      Owner {
        payment_key_hash: #"01",
        payout_address: from_verification_key(#"01"),
      },
    ),
    owner_signed(enterprise, [other, owner]),
    !owner_signed(enterprise, [other]),
  }
}

fn role(byte: Int) -> Owner {
  Owner {
    payment_key_hash: key(byte),
    payout_address: from_verification_key(key(byte)),
  }
}

test distinct_roles_and_all_assignment_consents() {
  let borrower = role(1)
  let lender = role(2)
  let buyer = role(3)
  and {
    distinct_owners(lender, borrower, [role(3), role(4), role(5)]),
    !distinct_owners(lender, borrower, [role(3), role(4), role(5), role(6)]),
    !distinct_owners(lender, borrower, [borrower]),
    !distinct_owners(lender, borrower, [buyer, buyer]),
    assignment_signed(borrower, lender, buyer, [key(7), key(3), key(1), key(2)]),
    !assignment_signed(borrower, lender, buyer, [key(2), key(3)]),
    !assignment_signed(borrower, lender, buyer, [key(1), key(3)]),
    !assignment_signed(borrower, lender, buyer, [key(1), key(2)]),
  }
}
