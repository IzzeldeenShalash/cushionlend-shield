use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address.{
  Address, Inline, Script, VerificationKey, from_script, from_verification_key,
}
use cardano/assets
use cardano/transaction.{
  Input, Mint, Output, OutputReference, Spend, Transaction,
}
use shield/amounts.{bounded_list, unique}
use shield/types.{DeploymentConfig, SpendRedeemer}

pub type VaultActions =
  Pairs<OutputReference, SpendRedeemer>

pub type Custody {
  base: ScriptHash,
  global: ScriptHash,
  transfer: ScriptHash,
  module: ScriptHash,
}

pub fn vault_address(policy: ScriptHash, custody: Custody) -> Address {
  Address {
    payment_credential: Script(custody.base),
    stake_credential: Some(Inline(Script(policy))),
  }
}

pub fn logical_transaction(
  tx: Transaction,
  config: DeploymentConfig,
  policy: ScriptHash,
  custody: Custody,
  actions: VaultActions,
) -> Option<Transaction> {
  let real_vault = vault_address(policy, custody)
  let logical_vault = from_script(policy)
  let asset = config.principal_asset
  let authorized = list.filter(
    tx.inputs,
    fn(item) { item.output.address == real_vault },
  )
  let refs = list.map(actions, fn(entry) { entry.1st })
  if !list.is_empty(authorized) && bounded_list(refs, 5) && unique(refs) && list.length(
    authorized,
  ) == list.length(refs) && list.all(
    authorized,
    fn(item) { list.has(refs, item.output_reference) },
  ) && list.all(
    tx.outputs,
    fn(out) {
      let auth = !dict.is_empty(assets.tokens(out.value, policy))
      let principal = assets.quantity_of(
        out.value,
        asset.policy_id,
        asset.asset_name,
      )
      ( !auth || out.address == real_vault ) && (
        principal == 0 || out.address.payment_credential == Script(custody.base)
      )
    },
  ) {
    let inputs = list.map(
      tx.inputs,
      fn(item) {
        if item.output.address == real_vault {
          Input {
            ..item,
            output: Output { ..item.output, address: logical_vault },
          }
        } else {
          item
        }
      },
    )
    let outputs = list.map(
      tx.outputs,
      fn(out) {
        if out.address == real_vault {
          Output { ..out, address: logical_vault }
        } else if out.address.payment_credential == Script(custody.base) {
          when out.address.stake_credential is {
            Some(Inline(VerificationKey(key))) ->
              Output { ..out, address: from_verification_key(key) }
            _ -> out
          }
        } else {
          out
        }
      },
    )
    let spend = list.map(
      actions,
      fn(entry) {
        let data: Data = entry.2nd
        Pair(Spend(entry.1st), data)
      },
    )
    let mint = list.filter(
      tx.redeemers,
      fn(entry) {
        when entry.1st is {
          Mint(_) -> True
          _ -> False
        }
      },
    )
    Some(
      Transaction { ..tx, inputs, outputs, redeemers: list.concat(spend, mint) },
    )
  } else {
    None
  }
}
