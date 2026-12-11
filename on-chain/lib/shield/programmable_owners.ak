//// Programmable-lane owner rule (review H-1, docs/security/cardano-dev-skills-review.md).
////
//// On the CIP-113 lane principal can only be paid to a base-script holder
//// keyed by the owner's payment key, which the adapter maps to the enterprise
//// address of that key. An owner whose payout address carries a stake key can
//// therefore never receive principal, so a lender or protector with such an
//// address could block repayment. Every vault state the programmable
//// delegates accept must name enterprise payout addresses only. This module is
//// used by the programmable delegates alone, so the native lane is unchanged.

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address.{Address, VerificationKey, from_script}
use cardano/transaction.{DatumHash, InlineDatum, NoDatum, Output, Transaction}
use shield/types.{Agreement, LendingOffer, Owner, ProtectionOffer, VaultDatum}

/// An owner the programmable lane can pay: an enterprise key address.
pub fn payable_owner(owner: Owner) -> Bool {
  let Address { payment_credential, stake_credential } = owner.payout_address
  payment_credential == VerificationKey(owner.payment_key_hash) && stake_credential == None
}

fn datum_owners(datum: VaultDatum) -> List<Owner> {
  when datum is {
    LendingOffer(offer) -> [offer.lender]
    ProtectionOffer(protection) -> [protection.protector]
    Agreement(state) ->
      list.concat(
        [
          state.lender,
          state.borrower,
          ..list.map(state.protectors, fn(p) { p.owner })
        ],
        list.map(state.deposits, fn(d) { d.owner }),
      )
  }
}

/// Every vault state this transaction creates names payable owners only.
/// `outputs` are the logical outputs (vault outputs at the policy's script
/// address), as built by `programmable_adapter.logical_transaction`.
pub fn vault_outputs_payable(tx: Transaction, policy: ScriptHash) -> Bool {
  let vault = from_script(policy)
  list.all(
    tx.outputs,
    fn(out: Output) {
      if out.address == vault {
        let raw = when out.datum is {
          InlineDatum(data) -> Some(data)
          DatumHash(hash) -> dict.get(tx.datums, hash)
          NoDatum -> None
        }
        when raw is {
          Some(data) -> {
            expect datum: VaultDatum = data
            list.all(datum_owners(datum), payable_owner)
          }
          None -> False
        }
      } else {
        True
      }
    },
  )
}
