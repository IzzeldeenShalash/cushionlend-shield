//// Immutable test-lane module for the pinned CIP-113 core.
//// Deployment and issuance use separately consumed genesis inputs.

use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use cardano/address.{Credential}
use cardano/assets.{PolicyId}
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{OutputReference, Transaction}

validator one_shot_authority(nonce: OutputReference) {
  withdraw(_redeemer: Data, credential: Credential, tx: Transaction) {
    pairs.get_first(tx.withdrawals, credential) == Some(0) && list.any(
      tx.inputs,
      fn(input) { input.output_reference == nonce },
    )
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

/// The pinned CIP-113 transfer delegate checks custody, the registry and every
/// holder signature/withdrawal. This module permits ordinary transfers with no
/// co-mint or burn and has no authority, registry mutation or freeze branch.
validator immutable_transfer(principal: PolicyId) {
  withdraw(redeemer: Int, credential: Credential, tx: Transaction) {
    redeemer == 0 && pairs.get_first(tx.withdrawals, credential) == Some(0) && dict.is_empty(
      assets.tokens(tx.mint, principal),
    )
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}
