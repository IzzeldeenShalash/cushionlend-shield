use aiken/builtin.{serialise_data, un_constr_data, un_i_data}
use aiken/crypto.{ScriptHash, blake2b_256}
use cardano/transaction.{InlineDatum, Output, OutputReference}
use shield/accounting.{at_vault, exact_offer_value, valid_reference}
use shield/amounts.{bounded, max_lovelace, max_native, total_debt}
use shield/authorization.{valid_owner}
use shield/time.{max_time}
use shield/types.{DeploymentConfig, Owner, offer_terms_domain, protocol_version}

pub type LenderTerms {
  lender: Owner,
  hash: ByteArray,
  principal: Int,
  interest: Int,
  collateral_ada: Int,
  duration_ms: Int,
  expiry_ms: Int,
  min_protection: Int,
  max_protection: Int,
  max_premium: Int,
  allowed_borrower: Data,
  deposit_lovelace: Int,
}

pub type FundedProtection {
  protector: Owner,
  reserve: Int,
  premium: Int,
  expiry_ms: Int,
  deposit_lovelace: Int,
}

type OfferPreimage {
  OfferPreimage(ByteArray, Int, Data)
}

fn terms_fields(
  output: Output,
  policy: ScriptHash,
  role: Int,
) -> Option<(Data, List<Data>)> {
  when output.datum is {
    InlineDatum(raw) ->
      when un_constr_data(raw) is {
        Pair(index, [datum]) ->
          if index == role && at_vault(output, policy, raw) {
            when un_constr_data(datum) is {
              Pair(0, fields) -> Some((datum, fields))
              _ -> None
            }
          } else {
            None
          }
        _ -> None
      }
    _ -> None
  }
}

pub fn funded_lender(
  output: Output,
  policy: ScriptHash,
  config: DeploymentConfig,
) -> Option<LenderTerms> {
  when terms_fields(output, policy, 0) is {
    Some((
      datum,
      [
        version, seed, owner, asset, principal, interest, collateral, duration,
        expiry, min_protection, max_protection, max_premium, borrower, deposit,
        lane,
      ],
    )) -> {
      let actual = un_i_data(principal)
      let rate = un_i_data(interest)
      let pledged = un_i_data(collateral)
      let deadline = un_i_data(expiry)
      let minimum = un_i_data(min_protection)
      let maximum = un_i_data(max_protection)
      let premium = un_i_data(max_premium)
      let refund = un_i_data(deposit)
      let expected_version: Data = protocol_version
      let expected_asset: Data = config.principal_asset
      let expected_lane: Data = config.asset_lane
      expect lender: Owner = owner
      expect seed_ref: Option<OutputReference> = seed
      when total_debt(actual, rate) is {
        Some(debt) ->
          if version == expected_version && asset == expected_asset && lane == expected_lane && valid_owner(
            lender,
          ) && bounded(pledged, 1, max_lovelace) && deadline <= max_time && bounded(
            minimum,
            0,
            maximum,
          ) && bounded(maximum, 0, debt) && bounded(premium, 0, max_native) && when
            seed_ref
          is {
            None -> True
            Some(ref) -> valid_reference(ref)
          } && exact_offer_value(
            output.value,
            config.principal_asset,
            actual,
            refund,
          ) {
            Some(
              LenderTerms {
                lender,
                hash: blake2b_256(
                  serialise_data(
                    OfferPreimage(offer_terms_domain, protocol_version, datum),
                  ),
                ),
                principal: actual,
                interest: rate,
                collateral_ada: pledged,
                duration_ms: un_i_data(duration),
                expiry_ms: deadline,
                min_protection: minimum,
                max_protection: maximum,
                max_premium: premium,
                allowed_borrower: borrower,
                deposit_lovelace: refund,
              },
            )
          } else {
            None
          }
        None -> None
      }
    }
    _ -> None
  }
}

pub fn funded_protection(
  output: Output,
  policy: ScriptHash,
  config: DeploymentConfig,
  lender_ref: OutputReference,
  hash: ByteArray,
) -> Option<FundedProtection> {
  when terms_fields(output, policy, 1) is {
    Some((
      _,
      [
        version, reference, commitment, owner, asset, reserve, premium, expiry,
        deposit, lane,
      ],
    )) -> {
      let expected_version: Data = protocol_version
      let expected_ref: Data = lender_ref
      let expected_hash: Data = hash
      let expected_asset: Data = config.principal_asset
      let expected_lane: Data = config.asset_lane
      expect protector: Owner = owner
      let locked = un_i_data(reserve)
      let cost = un_i_data(premium)
      let deadline = un_i_data(expiry)
      let refund = un_i_data(deposit)
      if version == expected_version && reference == expected_ref && commitment == expected_hash && asset == expected_asset && lane == expected_lane && valid_owner(
        protector,
      ) && bounded(deadline, 1, max_time) && bounded(cost, 0, max_native) && exact_offer_value(
        output.value,
        config.principal_asset,
        locked,
        refund,
      ) {
        Some(
          FundedProtection {
            protector,
            reserve: locked,
            premium: cost,
            expiry_ms: deadline,
            deposit_lovelace: refund,
          },
        )
      } else {
        None
      }
    }
    _ -> None
  }
}
