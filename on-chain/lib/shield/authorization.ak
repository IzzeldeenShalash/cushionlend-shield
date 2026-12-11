//// Shield's key-only role authorization uses the upstream ContractsLibrary
//// predicate. Script-controlled roles are outside this credential profile.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/primitive/bytearray
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use contracts_library/authorization.{is_authorized}
use shield/amounts.{bounded_list, max_protectors, unique}
use shield/types.{Owner}

pub fn role_authorized(
  credential: Credential,
  signatories: List<VerificationKeyHash>,
) -> Bool {
  when credential is {
    VerificationKey(_) -> is_authorized(credential, signatories, [])
    Script(_) -> False
  }
}

pub fn valid_owner(owner: Owner) -> Bool {
  let Address { payment_credential, stake_credential } = owner.payout_address
  and {
    bytearray.length(owner.payment_key_hash) == 28,
    payment_credential == VerificationKey(owner.payment_key_hash),
    when stake_credential is {
      None -> True
      Some(Inline(VerificationKey(key))) -> bytearray.length(key) == 28
      _ -> False
    },
  }
}

pub fn owner_signed(
  owner: Owner,
  signatories: List<VerificationKeyHash>,
) -> Bool {
  valid_owner(owner) && role_authorized(
    owner.payout_address.payment_credential,
    signatories,
  )
}

pub fn distinct_owners(
  lender: Owner,
  borrower: Owner,
  protectors: List<Owner>,
) -> Bool {
  if bounded_list(protectors, max_protectors) {
    let owners = [lender, borrower, ..protectors]
    list.all(owners, valid_owner) && unique(
      list.map(owners, fn(owner) { owner.payment_key_hash }),
    )
  } else {
    False
  }
}

pub fn assignment_signed(
  borrower: Owner,
  seller: Owner,
  buyer: Owner,
  signatories: List<VerificationKeyHash>,
) -> Bool {
  distinct_owners(seller, borrower, [buyer]) && list.all(
    [borrower, seller, buyer],
    fn(owner) { owner_signed(owner, signatories) },
  )
}
