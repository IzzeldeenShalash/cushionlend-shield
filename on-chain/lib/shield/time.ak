use aiken/interval.{Finite, Interval, IntervalBound}
use shield/amounts.{bounded, max_protectors}
use shield/types.{Devnet, NetworkProfile, Preprod}

pub const max_time = 253_402_300_799_999

pub const max_width = 120_000

pub const max_duration = 31_536_000_000

pub type ValidityWindow {
  lo: Int,
  hi: Int,
}

pub type LoanPeriod {
  started_at: Int,
  maturity: Int,
}

pub fn normalize(range: Interval) -> Option<ValidityWindow> {
  when range is {
    Interval {
      lower_bound: IntervalBound {
        bound_type: Finite(lower),
        is_inclusive: lower_closed,
      },
      upper_bound: IntervalBound {
        bound_type: Finite(upper),
        is_inclusive: upper_closed,
      },
    } -> {
      let lo = if lower_closed {
        lower
      } else {
        lower + 1
      }
      let hi = if upper_closed {
        upper + 1
      } else {
        upper
      }
      if bounded(lo, 0, max_time) && bounded(hi, lo + 1, max_time) && hi - lo <= max_width {
        Some(ValidityWindow { lo, hi })
      } else {
        None
      }
    }
    _ -> None
  }
}

pub fn before(range: Interval, deadline: Int) -> Bool {
  when normalize(range) is {
    Some(window) -> bounded(deadline, 1, max_time) && window.hi <= deadline
    None -> False
  }
}

pub fn at_or_after(range: Interval, deadline: Int) -> Bool {
  when normalize(range) is {
    Some(window) -> bounded(deadline, 1, max_time) && window.lo >= deadline
    None -> False
  }
}

pub fn valid_duration(profile: NetworkProfile, duration: Int) -> Bool {
  let minimum = when profile is {
    Devnet -> 5_000
    Preprod -> 300_000
  }
  bounded(duration, minimum, max_duration)
}

pub fn accepted_window(
  range: Interval,
  profile: NetworkProfile,
  duration: Int,
  lender_expiry: Int,
  protection_expiries: List<Int>,
) -> Option<LoanPeriod> {
  when normalize(range) is {
    Some(window) ->
      if protection_expiries_valid(
        protection_expiries,
        window.hi,
        max_protectors,
      ) {
        period_from_window(window, profile, duration, lender_expiry)
      } else {
        None
      }
    None -> None
  }
}

pub fn accepted_period(
  range: Interval,
  profile: NetworkProfile,
  duration: Int,
  expiry: Int,
) -> Option<LoanPeriod> {
  when normalize(range) is {
    Some(window) -> period_from_window(window, profile, duration, expiry)
    None -> None
  }
}

fn period_from_window(
  window: ValidityWindow,
  profile: NetworkProfile,
  duration: Int,
  expiry: Int,
) -> Option<LoanPeriod> {
  let maturity = window.lo + duration
  if valid_duration(profile, duration) && window.hi <= maturity && maturity <= max_time && bounded(
    expiry,
    window.hi,
    max_time,
  ) {
    Some(LoanPeriod { started_at: window.lo, maturity })
  } else {
    None
  }
}

fn protection_expiries_valid(
  expiries: List<Int>,
  hi: Int,
  remaining: Int,
) -> Bool {
  when expiries is {
    [] -> True
    [expiry, ..tail] ->
      remaining > 0 && bounded(expiry, hi, max_time) && protection_expiries_valid(
        tail,
        hi,
        remaining - 1,
      )
  }
}
