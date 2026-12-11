use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/assets
use cardano/transaction.{InlineDatum, Output, Transaction}
use shield/accounting.{
  at_vault_inline, auth_outputs, continued_datum, native_value, vault_count,
}
use shield/output_tags.{
  Obligation, PayoutScope, deposit_obligations, exact_operation_payouts,
  repayment_obligations,
}
use shield/time.{normalize}
use shield/transitions.{partial_balances}
use shield/types.{
  Agreement, AgreementDatum, DefaultProceeds, DefaultTag, OutputFunding,
  PartialTag, ProtectorShare, RepayTag, Repayment, SettlementTag,
  protocol_version,
}

pub fn settle(
  policy: ScriptHash,
  input: Output,
  state: AgreementDatum,
  tx: Transaction,
  funding: List<OutputFunding>,
  claim_default: Bool,
) -> Bool {
  authentic_state(input, state, policy) && settle_authenticated(
    policy,
    state,
    tx,
    funding,
    claim_default,
  )
}

pub fn settle_authenticated(
  policy: ScriptHash,
  state: AgreementDatum,
  tx: Transaction,
  funding: List<OutputFunding>,
  claim_default: Bool,
) -> Bool {
  let id = state.id
  // Only origination issues this token into an exact agreement. The ledger
  // protects the complete inline datum and locked value for the live input.
  and {
    authenticated_authority(state, tx, claim_default),
    // The own-policy burn runs Close and binds the actual terminal input.
    assets.quantity_of(tx.mint, policy, id) == -1,
    list.is_empty(auth_outputs(tx.outputs, policy)),
    exact_terminal_payouts(tx.outputs, state, funding, claim_default),
  }
}

pub fn authentic_state(
  input: Output,
  state: AgreementDatum,
  policy: ScriptHash,
) -> Bool {
  let datum: Data = Agreement(state)
  state.version == protocol_version && input.datum == InlineDatum(datum) && assets.quantity_of(
    input.value,
    policy,
    state.id,
  ) == 1
}

pub fn authenticated_authority(
  state: AgreementDatum,
  tx: Transaction,
  claim_default: Bool,
) -> Bool {
  // The authentication token binds each valid key owner and payout address.
  let (key, eligible) = when normalize(tx.validity_range) is {
    Some(window) ->
      if claim_default {
        (state.lender.payment_key_hash, window.lo >= state.maturity_ms)
      } else {
        (state.borrower.payment_key_hash, window.hi <= state.maturity_ms)
      }
    None -> ("", False)
  }
  eligible && list.has(tx.extra_signatories, key)
}

pub fn settle_partial(
  policy: ScriptHash,
  input: Output,
  state: AgreementDatum,
  tx: Transaction,
  funding: List<OutputFunding>,
  payment: Int,
) -> Bool {
  authentic_state(input, state, policy) && settle_authenticated_partial(
    policy,
    input,
    state,
    tx,
    funding,
    payment,
  )
}

pub fn settle_authenticated_partial(
  policy: ScriptHash,
  input: Output,
  state: AgreementDatum,
  tx: Transaction,
  funding: List<OutputFunding>,
  payment: Int,
) -> Bool {
  when
    (partial_balances(state, payment), continuing_output(policy, state, tx))
  is {
    (Some((debt, collateral, protectors)), Some(successor)) -> {
      let released = state.remaining_collateral_ada - collateral
      let next_reserve = list.foldl(
        protectors,
        0,
        fn(share, total) { total + share.remaining_reserve },
      )
      let value = assets.add(
        native_value(
          state.principal_asset,
          next_reserve,
          assets.lovelace_of(input.value) - released,
        ),
        policy,
        state.id,
        1,
      )
      let tag = SettlementTag {
        protocol_version,
        action: PartialTag,
        entity_id: state.id,
        state_version: state.state_version,
        role: Repayment,
        ordinal: 0,
      }
      let released_shares = list.map2(
        state.protectors,
        protectors,
        fn(before, after) {
          ProtectorShare {
            ..before,
            remaining_reserve: before.remaining_reserve - after.remaining_reserve,
          }
        },
      )
      let v: Data = state.state_version + 1
      let d: Data = debt
      let c: Data = collateral
      let p: Data = protectors
      at_vault_inline(
        successor,
        policy,
        continued_datum(
          state,
          [Pair(2, v), Pair(8, d), Pair(10, c), Pair(13, p)],
        ),
      ) && successor.value == value && exact_operation_payouts(
        tx.outputs,
        PayoutScope { action: PartialTag, entity_id: state.id },
        repayment_obligations(
          state,
          tag,
          payment,
          released,
          released_shares,
          [],
        ),
        funding,
      )
    }
    _ -> False
  }
}

pub fn continuing_output(
  policy: ScriptHash,
  state: AgreementDatum,
  tx: Transaction,
) -> Option<Output> {
  if vault_count(tx, policy) == 1 && dict.is_empty(
    assets.tokens(tx.mint, policy),
  ) && authenticated_authority(state, tx, False) {
    when auth_outputs(tx.outputs, policy) is {
      [successor] -> Some(successor)
      _ -> None
    }
  } else {
    None
  }
}

fn exact_terminal_payouts(
  outputs: List<Output>,
  state: AgreementDatum,
  funding: List<OutputFunding>,
  claim_default: Bool,
) -> Bool {
  let action = if claim_default {
    DefaultTag
  } else {
    RepayTag
  }
  let tag = SettlementTag {
    protocol_version,
    action,
    entity_id: state.id,
    state_version: state.state_version,
    role: Repayment,
    ordinal: 0,
  }
  let deposits = deposit_obligations(state, tag)
  let obligations = if claim_default {
    let reserve = list.foldl(
      state.protectors,
      0,
      fn(share, sum) { share.remaining_reserve + sum },
    )
    [
      Obligation {
        tag: SettlementTag { ..tag, role: DefaultProceeds },
        address: state.lender.payout_address,
        economic_value: native_value(
          state.principal_asset,
          reserve,
          state.remaining_collateral_ada,
        ),
      },
      ..deposits
    ]
  } else {
    repayment_obligations(
      state,
      tag,
      state.remaining_debt,
      state.remaining_collateral_ada,
      state.protectors,
      deposits,
    )
  }
  exact_operation_payouts(
    outputs,
    PayoutScope { action, entity_id: state.id },
    obligations,
    funding,
  )
}
