use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use cardano/address.{
  Address, Credential, Inline, Script, VerificationKey, from_script,
}
use cardano/assets as review_assets
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{
  DatumHash, InlineDatum, Input, NoDatum, Output, Transaction, Withdraw,
  placeholder,
}
use shield/accounting.{native_value}
use shield/agreement_auth.{refinance_authenticated}
use shield/programmable_adapter.{
  Custody, VaultActions, logical_transaction, vault_address,
}
use shield/programmable_owners.{vault_outputs_payable}
use shield/repayment.{authentic_state}
use shield/test_fixtures.{
  config as base_config, inline_output, key, owner, policy, ref, terms,
}
use shield/types.{
  Agreement, AuthRedeemer, CancelLender, CancelLenderTag, Cancellation,
  DeploymentConfig, LendingOffer, OfferDatum, Programmable, Refinance,
  SettlementTag, SpendRedeemer, VaultDatum, agreement_id, protocol_version,
}
use shield/vault_dispatch.{validate_regular_spend, validate_vault_mint}

fn register(certificate: Certificate) -> Bool {
  when certificate is {
    RegisterCredential { .. } -> True
    _ -> False
  }
}

validator programmable_vault(
  config: DeploymentConfig,
  custody: Custody,
  economics: ScriptHash,
  refinance: ScriptHash,
) {
  mint(redeemer: AuthRedeemer, policy: ScriptHash, tx: Transaction) {
    expect Some(raw) = pairs.get_first(tx.redeemers, Withdraw(Script(policy)))
    expect actions: VaultActions = raw
    when logical_transaction(tx, config, policy, custody, actions) is {
      Some(logical) ->
        config.asset_lane == Programmable && config.principal_asset.policy_id != policy && validate_vault_mint(
          config,
          redeemer,
          policy,
          logical,
        )
      None -> False
    }
  }

  withdraw(actions: VaultActions, credential: Credential, tx: Transaction) {
    let delegate = if list.any(
      actions,
      fn(entry) {
        when entry.2nd.action is {
          Refinance { .. } -> True
          _ -> False
        }
      },
    ) {
      refinance
    } else {
      economics
    }
    // The delegate validates the vault its own redeemer names, so that
    // redeemer must be this vault's hash (review C-1): otherwise a decoy vault
    // could be validated while this vault's inputs go unchecked.
    expect Script(own) = credential
    let own_hash: Data = own
    config.asset_lane == Programmable && pairs.get_first(
      tx.withdrawals,
      credential,
    ) == Some(0) && pairs.get_first(tx.redeemers, Withdraw(Script(delegate))) == Some(
      own_hash,
    ) && list.all(
      [custody.global, custody.transfer, custody.module, delegate],
      fn(hash) { pairs.get_first(tx.withdrawals, Script(hash)) == Some(0) },
    )
  }

  publish(_r: Data, certificate: Certificate, _tx: Transaction) {
    register(certificate)
  }

  else(_) {
    fail
  }
}

validator programmable_economics(config: DeploymentConfig, custody: Custody) {
  withdraw(policy: ScriptHash, _credential: Credential, tx: Transaction) {
    expect Some(raw) = pairs.get_first(tx.redeemers, Withdraw(Script(policy)))
    expect actions: VaultActions = raw
    when logical_transaction(tx, config, policy, custody, actions) is {
      Some(logical) ->
        vault_outputs_payable(logical, policy) && list.all(
          actions,
          fn(entry) {
            let ref = entry.1st
            expect Some(input) = list.find(
              logical.inputs,
              fn(item) { item.output_reference == ref },
            )
            let raw = when input.output.datum is {
              InlineDatum(data) -> data
              DatumHash(hash) -> {
                expect Some(data) = dict.get(tx.datums, hash)
                data
              }
              NoDatum -> fail
            }
            expect datum: VaultDatum = raw
            config.asset_lane == Programmable && input.output.address == from_script(
              policy,
            ) && validate_regular_spend(
              policy,
              input.output,
              ref,
              datum,
              entry.2nd,
              logical,
            )
          },
        )
      None -> False
    }
  }

  publish(_r: Data, certificate: Certificate, _tx: Transaction) {
    register(certificate)
  }

  else(_) {
    fail
  }
}

validator programmable_refinance(config: DeploymentConfig, custody: Custody) {
  withdraw(policy: ScriptHash, _credential: Credential, tx: Transaction) {
    expect Some(raw) = pairs.get_first(tx.redeemers, Withdraw(Script(policy)))
    expect actions: VaultActions = raw
    expect [coordinator] = list.filter(
      actions,
      fn(entry) {
        when entry.2nd.action is {
          Refinance { .. } -> True
          _ -> False
        }
      },
    )
    let ref = coordinator.1st
    when logical_transaction(tx, config, policy, custody, actions) is {
      Some(logical) -> {
        expect Some(input) = list.find(
          logical.inputs,
          fn(item) { item.output_reference == ref },
        )
        expect InlineDatum(raw) = input.output.datum
        expect Agreement(state): VaultDatum = raw
        expect Refinance { new_offer_ref } = coordinator.2nd.action
        config.asset_lane == Programmable && vault_outputs_payable(
          logical,
          policy,
        ) && input.output.address == from_script(policy) && authentic_state(
          input.output,
          state,
          policy,
        ) && refinance_authenticated(
          config,
          policy,
          logical,
          ref,
          new_offer_ref,
          state,
        )
      }
      None -> False
    }
  }

  publish(_r: Data, certificate: Certificate, _tx: Transaction) {
    register(certificate)
  }

  else(_) {
    fail
  }
}

// ---------------------------------------------------------------------------
// Regression tests for review C-1 (docs/security/cardano-dev-skills-review.md):
// the vault pins its delegate's redeemer to its own hash, so a delegate told to
// validate a decoy vault can no longer authorize this vault's inputs.

fn regression_custody() -> Custody {
  Custody { base: key(50), global: key(51), transfer: key(52), module: key(53) }
}

fn regression_config() -> DeploymentConfig {
  DeploymentConfig { ..base_config(), asset_lane: Programmable }
}

const regression_economics =
  #"3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c"

const regression_refinance =
  #"3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d"

const attacker_policy =
  #"4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d"

/// The review's theft: a genuine offer in the real vault and an attacker's
/// decoy offer in a decoy vault; the victim's principal leaves to the
/// attacker's CIP-113 holder address. `delegate_redeemer` is what the
/// economics delegate is told to validate.
fn theft(delegate_redeemer: Option<Data>) -> Transaction {
  let custody = regression_custody()
  let asset = regression_config().principal_asset
  let victim_offer = OfferDatum { ..terms(), asset_lane: Programmable }
  let victim = Input {
    output_reference: ref(20, 0),
    output: inline_output(
      vault_address(policy, custody),
      native_value(asset, victim_offer.principal, 3_000_000),
      LendingOffer(victim_offer),
    ),
  }
  let decoy_ref = ref(21, 0)
  let decoy_value = review_assets.from_lovelace(2_000_000)
  let decoy = Input {
    output_reference: decoy_ref,
    output: inline_output(
      vault_address(attacker_policy, custody),
      decoy_value,
      LendingOffer(OfferDatum { ..victim_offer, lender: owner(66) }),
    ),
  }
  let decoy_refund = inline_output(
    owner(66).payout_address,
    decoy_value,
    SettlementTag {
      protocol_version,
      action: CancelLenderTag,
      entity_id: agreement_id(decoy_ref),
      state_version: 0,
      role: Cancellation,
      ordinal: 0,
    },
  )
  let stolen = Output {
    address: Address {
      payment_credential: Script(custody.base),
      stake_credential: Some(Inline(VerificationKey(key(66)))),
    },
    value: native_value(asset, victim_offer.principal, 1_500_000),
    datum: NoDatum,
    reference_script: None,
  }
  let attacker_actions: Data = [
    Pair(decoy_ref, SpendRedeemer { action: CancelLender, funding: [] }),
  ]
  let no_actions: VaultActions = []
  let real_actions: Data = no_actions
  let delegate = when delegate_redeemer is {
    Some(data) -> [Pair(Withdraw(Script(regression_economics)), data)]
    None -> []
  }
  Transaction {
    ..placeholder,
    inputs: [victim, decoy],
    outputs: [stolen, decoy_refund],
    extra_signatories: [key(66)],
    withdrawals: [
      Pair(Script(policy), 0),
      Pair(Script(attacker_policy), 0),
      Pair(Script(regression_economics), 0),
      Pair(Script(custody.global), 0),
      Pair(Script(custody.transfer), 0),
      Pair(Script(custody.module), 0),
    ],
    redeemers: [
      Pair(Withdraw(Script(policy)), real_actions),
      Pair(Withdraw(Script(attacker_policy)), attacker_actions),
      ..delegate
    ],
  }
}

fn vault_accepts(actions: VaultActions, tx: Transaction) -> Bool {
  programmable_vault.withdraw(
    regression_config(),
    regression_custody(),
    regression_economics,
    regression_refinance,
    actions,
    Script(policy),
    tx,
  )
}

fn economics_accepts(target: ScriptHash, tx: Transaction) -> Bool {
  programmable_economics.withdraw(
    regression_config(),
    regression_custody(),
    target,
    Script(regression_economics),
    tx,
  )
}

test c1_vault_rejects_a_delegate_pointed_at_a_decoy_vault() {
  let decoy: Data = attacker_policy
  let tx = theft(Some(decoy))
  and {
    // The delegate itself is satisfied by the decoy...
    economics_accepts(attacker_policy, tx),
    // ...but the real vault no longer accepts that delegate run.
    !vault_accepts([], tx),
  }
}

test c1_vault_rejects_a_missing_delegate_redeemer() {
  !vault_accepts([], theft(None))
}

test c1_pinned_delegate_refuses_the_theft() {
  let own: Data = policy
  let tx = theft(Some(own))
  let victim_actions: Data = [
    Pair(ref(20, 0), SpendRedeemer { action: CancelLender, funding: [] }),
  ]
  let cancel = Transaction {
    ..tx,
    redeemers: [
      Pair(Withdraw(Script(policy)), victim_actions),
      Pair(Withdraw(Script(regression_economics)), own),
    ],
  }
  and {
    // With the redeemer pinned, the vault's own check passes...
    vault_accepts([], tx),
    // ...and the delegate, now validating the real vault, rejects the theft.
    !economics_accepts(policy, tx),
    !economics_accepts(policy, cancel),
  }
}

test c1_refinance_delegate_is_pinned_too() {
  let refinance_actions = [
    Pair(
      ref(20, 0),
      SpendRedeemer {
        action: Refinance { new_offer_ref: ref(22, 0) },
        funding: [],
      },
    ),
  ]
  let custody = regression_custody()
  let with_refinance = fn(redeemer: Data) {
    Transaction {
      ..placeholder,
      withdrawals: [
        Pair(Script(policy), 0),
        Pair(Script(regression_refinance), 0),
        Pair(Script(custody.global), 0),
        Pair(Script(custody.transfer), 0),
        Pair(Script(custody.module), 0),
      ],
      redeemers: [Pair(Withdraw(Script(regression_refinance)), redeemer)],
    }
  }
  let own: Data = policy
  let decoy: Data = attacker_policy
  and {
    vault_accepts(refinance_actions, with_refinance(own)),
    !vault_accepts(refinance_actions, with_refinance(decoy)),
  }
}
