use aiken/collection/list
use aiken/fuzz
use shield/amounts.{
  RefinanceSplit, bounded_list, collateral_at, max_lovelace, max_native,
  minimum_ada_top_up, partial_debt, refinance_split, reserve_at, total_debt,
}
use shield/test_fixtures.{loan}
use shield/transitions.{partial_successor}

test boundary_amounts_and_refinance() {
  and {
    total_debt(max_native - 1, 1) == Some(max_native),
    total_debt(max_native, 1) == None,
    total_debt(0, 1) == None,
    total_debt(1, -1) == None,
    partial_debt(100, 0) == None,
    partial_debt(100, 100) == None,
    partial_debt(100, 99) == Some(1),
    collateral_at(max_lovelace, max_native, max_native) == Some(max_lovelace),
    collateral_at(1, 1, 7) == Some(1),
    reserve_at(1, 1, 7) == Some(0),
    reserve_at(1, 1, 0) == None,
    refinance_split(700, 699, 6000, 6500) == None,
    refinance_split(700, 900, 6000, 6500) == Some(
      RefinanceSplit {
        old_lender_payment: 700,
        borrower_surplus: 200,
        carried_collateral: 6000,
        borrower_top_up: 500,
        borrower_collateral_refund: 0,
      },
    ),
    refinance_split(700, 900, 6500, 6000) == Some(
      RefinanceSplit {
        old_lender_payment: 700,
        borrower_surplus: 200,
        carried_collateral: 6000,
        borrower_top_up: 0,
        borrower_collateral_refund: 500,
      },
    ),
    minimum_ada_top_up(500, 700) == Some(200),
    minimum_ada_top_up(700, 500) == Some(0),
    minimum_ada_top_up(-1, 1) == None,
    !bounded_list(list.repeat(1, 200), 18),
  }
}

fn repayment_inputs() -> Fuzzer<(Int, Int, Int, Int, Int)> {
  let debt <- fuzz.and_then(fuzz.int_between(4, max_native))
  let collateral <- fuzz.and_then(fuzz.int_between(1, max_lovelace - 2_400_000))
  let reserve <- fuzz.and_then(fuzz.int_between(1, debt / 3))
  let first <- fuzz.and_then(fuzz.int_between(1, debt - 2))
  let second <- fuzz.map(fuzz.int_between(1, debt - first - 1))
  (debt, collateral, reserve, first, second)
}

test prop_cumulative_partial_conserves_rounding(
  (debt, collateral, reserve, first, second) via repayment_inputs(),
) {
  let original = loan(debt, 0, collateral, [reserve, reserve, reserve])
  expect Some(one) = partial_successor(original, first)
  expect Some(split) = partial_successor(one, second)
  expect Some(single) = partial_successor(original, first + second)
  let remaining = debt - first - second
  expect [share, _, _] = split.protectors
  and {
    split.remaining_debt == remaining,
    split.remaining_collateral_ada == single.remaining_collateral_ada,
    split.protectors == single.protectors,
    split.deposits == original.deposits,
    split.state_version == 2,
    one.remaining_collateral_ada >= split.remaining_collateral_ada,
    ( split.remaining_collateral_ada - 1 ) * debt < collateral * remaining,
    collateral * remaining <= split.remaining_collateral_ada * debt,
    share.remaining_reserve * debt <= reserve * remaining,
    reserve * remaining < ( share.remaining_reserve + 1 ) * debt,
    list.foldl(
      split.protectors,
      0,
      fn(item, total) { total + item.remaining_reserve },
    ) <= remaining,
  }
}

test prop_refinance_allocates_old_collateral_once(
  (old, new) via fuzz.both(
    fuzz.int_between(1, max_lovelace),
    fuzz.int_between(1, max_lovelace),
  ),
) {
  expect Some(split) = refinance_split(7, 9, old, new)
  and {
    split.carried_collateral > 0,
    split.carried_collateral + split.borrower_top_up == new,
    split.carried_collateral + split.borrower_collateral_refund == old,
    split.borrower_top_up * split.borrower_collateral_refund == 0,
    split.old_lender_payment + split.borrower_surplus == 9,
  }
}
