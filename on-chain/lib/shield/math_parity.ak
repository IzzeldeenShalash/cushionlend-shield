//// Aiken export entry points for the compiled cross-language test.

use aiken/builtin.{serialise_data}
use aiken/collection/list
use shield/amounts.{
  minimum_ada_top_up, protection_totals, refinance_split, total_debt,
}
use shield/test_fixtures.{loan}
use shield/transitions.{partial_successor}
use shield/types.{AgreementDatum}

pub fn partial_vector(
  principal: Int,
  interest: Int,
  collateral: Int,
  reserves: List<Int>,
  payments: List<Int>,
) -> ByteArray {
  let current = loan(principal, interest, collateral, reserves)
  let numbers = when apply_payments(current, payments) is {
    Some(after) -> {
      let remaining = list.map(
        after.protectors,
        fn(item) { item.remaining_reserve },
      )
      let releases = list.map2(
        current.protectors,
        after.protectors,
        fn(before, next) { before.remaining_reserve - next.remaining_reserve },
      )
      list.concat(
        [
          after.remaining_debt,
          after.remaining_collateral_ada,
          current.remaining_collateral_ada - after.remaining_collateral_ada,
        ],
        list.concat(remaining, releases),
      )
    }
    None -> []
  }
  serialise_data(numbers)
}

fn apply_payments(
  state: AgreementDatum,
  payments: List<Int>,
) -> Option<AgreementDatum> {
  when payments is {
    [] -> Some(state)
    [first, ..rest] ->
      when partial_successor(state, first) is {
        Some(next) -> apply_payments(next, rest)
        None -> None
      }
  }
}

pub fn refinance_vector(
  old_debt: Int,
  new_principal: Int,
  old_collateral: Int,
  new_collateral: Int,
) -> ByteArray {
  let numbers = when
    refinance_split(old_debt, new_principal, old_collateral, new_collateral)
  is {
    Some(split) ->
      [
        split.old_lender_payment,
        split.borrower_surplus,
        split.carried_collateral,
        split.borrower_top_up,
        split.borrower_collateral_refund,
      ]
    None -> []
  }
  serialise_data(numbers)
}

pub fn terms_vector(
  principal: Int,
  interest: Int,
  reserves: List<Int>,
  premiums: List<Int>,
) -> ByteArray {
  let numbers = when
    (
      total_debt(principal, interest),
      protection_totals(list.zip(reserves, premiums)),
    )
  is {
    (Some(debt), Some((reserve, premium))) ->
      if list.length(reserves) == list.length(premiums) && reserve <= debt {
        [debt, reserve, premium]
      } else {
        []
      }
    _ -> []
  }
  serialise_data(numbers)
}

pub fn top_up_vector(economic: Int, minimum: Int) -> ByteArray {
  let numbers = when minimum_ada_top_up(economic, minimum) is {
    Some(amount) -> [amount]
    None -> []
  }
  serialise_data(numbers)
}
