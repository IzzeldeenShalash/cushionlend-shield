use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/assets
use cardano/transaction.{Output, Transaction}
use shield/accounting.{at_vault_inline, continued_datum, native_value}
use shield/amounts.{max_lovelace}
use shield/output_tags.{Obligation, PayoutScope, exact_operation_payouts}
use shield/repayment.{authentic_state, continuing_output}
use shield/transitions.{assignment_changes}
use shield/types.{
  AgreementDatum, AssignLenderTag, AssignProtectorTag, Assignment, OutputFunding,
  Purchase, SettlementTag, protocol_version,
}

pub fn assign(
  policy: ScriptHash,
  input: Output,
  state: AgreementDatum,
  tx: Transaction,
  funding: List<OutputFunding>,
  slot: Option<Int>,
  request: Assignment,
) -> Bool {
  authentic_state(input, state, policy) && assign_authenticated(
    policy,
    input,
    state,
    tx,
    funding,
    slot,
    request,
  )
}

pub fn assign_authenticated(
  policy: ScriptHash,
  input: Output,
  state: AgreementDatum,
  tx: Transaction,
  funding: List<OutputFunding>,
  slot: Option<Int>,
  request: Assignment,
) -> Bool {
  let coin = assets.lovelace_of(input.value)
  list.has(tx.extra_signatories, request.buyer.payment_key_hash) && when
    (
      assignment_changes(state, slot, request, max_lovelace - coin),
      continuing_output(policy, state, tx),
    )
  is {
    (Some((seller, lender, protectors, deposits)), Some(successor)) -> {
      let version: Data = state.state_version + 1
      let l: Data = lender
      let p: Data = protectors
      let d: Data = deposits
      let continuation = continued_datum(
        state,
        [Pair(2, version), Pair(11, l), Pair(13, p), Pair(14, d)],
      )
      let (action, ordinal) = when slot is {
        None -> (AssignLenderTag, 0)
        Some(index) -> (AssignProtectorTag, index)
      }
      list.has(tx.extra_signatories, seller.payment_key_hash) && at_vault_inline(
        successor,
        policy,
        continuation,
      ) && successor.value == assets.add(
        input.value,
        assets.ada_policy_id,
        assets.ada_asset_name,
        request.added_deposit,
      ) && exact_operation_payouts(
        tx.outputs,
        PayoutScope { action, entity_id: state.id },
        [
          Obligation {
            tag: SettlementTag {
              protocol_version,
              action,
              entity_id: state.id,
              state_version: state.state_version,
              role: Purchase,
              ordinal,
            },
            address: seller.payout_address,
            economic_value: native_value(
              state.principal_asset,
              request.purchase,
              0,
            ),
          },
        ],
        funding,
      )
    }
    _ -> False
  }
}
