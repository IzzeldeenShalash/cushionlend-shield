use aiken/collection/list

pub const max_native = 9_223_372_036_854_775_807

pub const max_lovelace = 45_000_000_000_000_000

pub const max_uint64 = 18_446_744_073_709_551_615

pub const max_protectors = 3

pub const max_deposits = 4

pub const max_auth_groups = 4

pub const max_funding = 18

pub const max_datum_bytes = 2048

pub fn bounded(amount: Int, minimum: Int, maximum: Int) -> Bool {
  minimum <= amount && amount <= maximum
}

/// Stop at the first entry over the limit without walking a hostile tail.
pub fn bounded_list(items: List<a>, limit: Int) -> Bool {
  when items is {
    [] -> limit >= 0
    [_, ..tail] -> limit > 0 && bounded_list(tail, limit - 1)
  }
}

pub fn unique(items: List<a>) -> Bool {
  when items is {
    [] -> True
    [item, ..tail] -> !list.has(tail, item) && unique(tail)
  }
}

pub fn total_debt(principal: Int, interest: Int) -> Option<Int> {
  let total = principal + interest
  if principal > 0 && interest >= 0 && total <= max_native {
    Some(total)
  } else {
    None
  }
}

pub fn protection_totals(positions: List<(Int, Int)>) -> Option<(Int, Int)> {
  if bounded_list(positions, max_protectors) && list.all(
    positions,
    fn(position) {
      bounded(position.1st, 1, max_native) && bounded(
        position.2nd,
        0,
        max_native,
      )
    },
  ) {
    let (reserve, premium) = list.foldl(
      positions,
      (0, 0),
      fn(position, total) {
        (position.1st + total.1st, position.2nd + total.2nd)
      },
    )
    if reserve <= max_native && premium <= max_native {
      Some((reserve, premium))
    } else {
      None
    }
  } else {
    None
  }
}

/// Settlement uses the original collateral; zero remaining debt gives zero collateral.
pub fn collateral_at(original: Int, remaining: Int, initial: Int) -> Option<Int> {
  if bounded(original, 1, max_lovelace) && bounded(initial, 1, max_native) && bounded(
    remaining,
    0,
    initial,
  ) {
    Some(( original * remaining + initial - 1 ) / initial)
  } else {
    None
  }
}

pub fn reserve_at(original: Int, remaining: Int, initial: Int) -> Option<Int> {
  if bounded(initial, 1, max_native) && bounded(original, 1, initial) && bounded(
    remaining,
    0,
    initial,
  ) {
    Some(original * remaining / initial)
  } else {
    None
  }
}

pub fn partial_debt(debt: Int, payment: Int) -> Option<Int> {
  if bounded(debt, 1, max_native) && bounded(payment, 1, debt - 1) {
    Some(debt - payment)
  } else {
    None
  }
}

/// The caller supplies wallet funding for any measured output minimum shortfall.
pub fn minimum_ada_top_up(
  economic_ada: Int,
  measured_minimum: Int,
) -> Option<Int> {
  if bounded(economic_ada, 0, max_lovelace) && bounded(
    measured_minimum,
    0,
    max_lovelace,
  ) {
    Some(
      if measured_minimum > economic_ada {
        measured_minimum - economic_ada
      } else {
        0
      },
    )
  } else {
    None
  }
}

pub type RefinanceSplit {
  old_lender_payment: Int,
  borrower_surplus: Int,
  carried_collateral: Int,
  borrower_top_up: Int,
  borrower_collateral_refund: Int,
}

pub fn refinance_split(
  old_debt: Int,
  new_principal: Int,
  old_collateral: Int,
  new_collateral: Int,
) -> Option<RefinanceSplit> {
  if bounded(old_debt, 1, max_native) && bounded(
    new_principal,
    old_debt,
    max_native,
  ) && bounded(old_collateral, 1, max_lovelace) && bounded(
    new_collateral,
    1,
    max_lovelace,
  ) {
    let carried = if old_collateral < new_collateral {
      old_collateral
    } else {
      new_collateral
    }
    Some(
      RefinanceSplit {
        old_lender_payment: old_debt,
        borrower_surplus: new_principal - old_debt,
        carried_collateral: carried,
        borrower_top_up: new_collateral - carried,
        borrower_collateral_refund: old_collateral - carried,
      },
    )
  } else {
    None
  }
}
