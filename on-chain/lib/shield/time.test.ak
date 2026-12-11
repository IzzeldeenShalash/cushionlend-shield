use aiken/fuzz
use aiken/interval
use shield/time.{
  LoanPeriod, ValidityWindow, accepted_window, at_or_after, before, max_time,
  max_width, normalize, valid_duration,
}
use shield/types.{Devnet, Preprod}

test finite_time_boundary_normalization() {
  and {
    normalize(interval.between(10, 12)) == Some(
      ValidityWindow { lo: 10, hi: 13 },
    ),
    normalize(interval.entirely_between(9, 13)) == Some(
      ValidityWindow { lo: 10, hi: 13 },
    ),
    normalize(interval.entirely_between(10, 11)) == None,
    normalize(interval.between(12, 10)) == None,
    normalize(interval.after(10)) == None,
    normalize(interval.before(10)) == None,
    normalize(interval.everything) == None,
    normalize(interval.between(-1, 10)) == None,
    normalize(interval.between(max_time - 1, max_time)) == None,
    normalize(interval.between(0, max_width)) == None,
    !before(interval.between(999, 1000), 1000),
    !at_or_after(interval.between(999, 1000), 1000),
  }
}

test expiry_and_duration_profiles() {
  let range = interval.between(1000, 1999)
  and {
    valid_duration(Devnet, 5000),
    !valid_duration(Preprod, 5000),
    valid_duration(Preprod, 300_000),
    accepted_window(range, Devnet, 5000, 2000, [2000, 2001, 2002]) == Some(
      LoanPeriod { started_at: 1000, maturity: 6000 },
    ),
    accepted_window(range, Devnet, 5000, 1999, []) == None,
    accepted_window(range, Devnet, 5000, 2000, [1999]) == None,
    accepted_window(range, Devnet, 5000, 2000, [2000, 2000, 2000, 2000]) == None,
    accepted_window(range, Devnet, 4999, 2000, []) == None,
    accepted_window(interval.between(1000, 6000), Devnet, 5000, 7000, []) == None,
  }
}

fn deadlines() -> Fuzzer<Int> {
  fuzz.int_between(1, max_time - 2)
}

test prop_time_boundary_has_no_overlap(deadline via deadlines()) {
  let last_before = interval.between(deadline - 1, deadline - 1)
  let first_after = interval.between(deadline, deadline)
  let crossing = interval.between(deadline - 1, deadline)
  and {
    before(last_before, deadline),
    !at_or_after(last_before, deadline),
    !before(first_after, deadline),
    at_or_after(first_after, deadline),
    !before(crossing, deadline),
    !at_or_after(crossing, deadline),
  }
}
