# Economic calculator

The [master specification](../MCP.md) defines the contract economics in §3 and the Risk Lab in §8.4. The shared package produces exact economic transfer obligations and separate illustrative valuations. A balance contains original terms and remaining debt. Timing, authorization, datum encoding, transaction construction and authentication token changes are handled by the protocol validators and transaction builders ([PROTOCOL_SPEC.md](PROTOCOL_SPEC.md)).

## Units and bounds

Amounts and POSIX millisecond fields use unsigned decimal strings at serialization boundaries. The quantity helpers accept canonical strings containing only ASCII digits, with no leading zero except for zero itself. Settlement uses bigint. Conversion to base units accepts a plain fixed-point string and rejects excess fractional precision. Conversion from base units is exact, including above JavaScript's safe integer range.

The calculator bounds each serialized integer to an unsigned 64-bit input and accepts decimal scales from 0 to 255. These are calculator envelope limits. Deployment limits are measured separately against ledger constraints. A caller supplies the configured positive minimum partial payment, which can be one base unit in a math fixture. The settlement asset is keyed by lowercase policy ID and asset-name hex. Lovelace is tracked separately. Exact addresses and payout tags are transaction-level inputs.

`D0 = P0 + I0` with positive principal, nonnegative fixed interest and positive collateral. For origination, the lender supplies exactly P0. The borrower supplies collateral, state deposit, each premium and external fees. Accept zero to three distinct protectors in lexicographic payment credential order, with a positive reserve and nonnegative premium for each. All payment credentials across roles are distinct. The total reserve fits the lender's minimum and maximum and cannot exceed D0. The premium sum fits the disclosed cap. Optional annualization is a simple 365-day comparison of fixed interest to principal. It excludes premiums and fees and makes no compounding assumption.

## Settlement and funding

| Transition | Economic payments and successor |
| --- | --- |
| Origination | The lender's offer funds principal to the borrower. Each protection offer funds its reserve to the state. The borrower funds premiums to protectors and collateral to the state. The borrower funds a separate state deposit, and consumed offer deposits return to their owners. |
| Partial | Pay x to the lender with the configured minimum ≤ x < D. Set D′ = D − x, C′ = ceil(C0 × D′ ÷ D0) and R′ᵢ = floor(R0ᵢ × D′ ÷ D0). Release C − C′ to the borrower and Rᵢ − R′ᵢ to each current protector. Omit zero payouts and carry recorded state deposits. |
| Full | Pay the lender D from the repayment funder. Return C to the borrower, remaining reserves to their current owners and deposits to recorded owners. Settle the balance without a successor. |
| Default | The lender receives C and the remaining reserves in kind. Return deposits to their recorded owners. Settle the balance without a successor. |
| Refinance | Require the same borrower and exact settlement asset. Pay D from the new lender's offer to the old lender and P_new − D to the borrower. Move min(C, C_new) directly to the successor. The borrower funds the gap or receives the excess. Release old reserves and deposits, and fund new reserve, premium, and deposit obligations from the new terms. |

Collateral and reserve totals telescope over partial payments because each release is the difference between consecutive cumulative balances. Any valid split ending at the same debt produces the same cumulative releases. For D′ > 0, positive C0 yields C′ ≥ 1. Also Σ floor(R0ᵢ × D′ ÷ D0) ≤ D′, because Σ R0ᵢ ≤ D0. The transfer plans track each asset, payer and payee. Offer funds and wallet funds have distinct entries even when the same lender refinances its own position.

Locked lovelace is economic collateral plus recorded state deposits. `minAdaTopUp` computes the wallet contribution for an individual output from its supplied ledger minimum and its committed lovelace. Builders must measure the minimum against the serialized output under current parameters and recheck the final shape. A continuing-state shortfall requires an explicitly approved tracked refund right or rejection. Payout funding, fees, and phase-2 collateral are wallet obligations. They never reduce economic payments or refund rights. Premiums remain with their original recipients after early repayment, default, or refinance.

## Cash flow examples and limits

The [golden vectors](../tests/fixtures/economics/vectors.json) use a six-decimal settlement asset and six-decimal ADA for the following illustrations.

- A borrower receives 1,000 tokens and pays 15 tokens upfront. The lender receives 1,050 tokens on full repayment. The borrower recovers 10,000 ADA and the protectors recover their 150 and 100 tokens of reserve.
- A 350-token partial payment leaves 700 tokens of debt, 6,666,666,667 lovelace and reserves of 100,000,000 and 66,666,666 base units. Splitting the payment into smaller valid payments produces the same result before external fees and output funding.
- For a refinance with 700 tokens outstanding and 6,000 ADA remaining, the new lender supplies 900 tokens. The old lender gets 700 and the borrower gets 200. A successor with 6,500 ADA requires a 500 ADA borrower contribution, separate from new premiums, state deposits and fees.
- At an assumed token price of $1 and ADA price of $0.07, default on the illustrative loan pays 10,000 ADA and 250 tokens in kind. The modeled recovery is $950 and shortfall is $100. At $0.15 per ADA, the same in-kind payout values at $1,750, which is $700 above the illustrated debt. Unprotected recoveries are $700 and $1,500 respectively.

Decimal.js uses 50 significant digits and round-half-even for illustrations. ADA recovery applies the assumed haircut to collateral value, then protected recovery adds reserve value. Coverage is undefined at zero quote-currency debt. Protector payoff subtracts entered costs and, on default, the remaining reserve loss. Expected payoff uses the caller's assumed probability. Break-even is premium divided by remaining reserve, in the same units and before costs. A zero reserve has no defined break-even ratio.

Fixed in-kind payouts expose lenders to shortfalls and possible over-recovery. A borrower may prefer default if giving up collateral costs less than repaying. Protectors bear default losses and may face borrower or protector collusion. Distinct keys alone cannot establish independent parties. Premiums are paid by the borrower. Price, haircut, liquidity, timing and default probability are scenario assumptions. Protection is a funded contractual payout with fixed quantities.
