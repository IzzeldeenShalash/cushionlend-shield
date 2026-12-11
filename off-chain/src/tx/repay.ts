import {
  type AbiRoot,
  encodeAbi,
  intervalEligible,
  PROTOCOL_VERSION,
  parseQuantity,
} from "@cushionlend/shared";
import type { TxRef } from "../provider/index.js";
import { referenceKey, requireLiveOutput } from "../query/index.js";
import { AgreementVault } from "./accept.js";
import type { LedgerReader, ProtectedSpend, Units } from "./index.js";
import {
  type OfferWalletPlan,
  ownerFromAddress,
  payoutAddress,
  refData,
} from "./offers.js";
import { fundPayouts, type TaggedPayout, taggedPayout } from "./payouts.js";

export type FullRepayment = {
  readonly agreement: TxRef;
  readonly expectedId: string;
  readonly maxPayoutTopUp: bigint;
};

export type TerminalRequest = FullRepayment & {
  readonly action: "Repay" | "Default";
};

export class RepaymentVault extends AgreementVault {
  buildRepay(
    provider: LedgerReader,
    requestedWallet: OfferWalletPlan,
    requested: FullRepayment,
  ) {
    return this.buildTerminal("Repay", provider, requestedWallet, requested);
  }

  protected async buildTerminal(
    action: "Repay" | "Default",
    provider: LedgerReader,
    requestedWallet: OfferWalletPlan,
    requested: FullRepayment,
  ) {
    const { transaction, operations } = await this.#buildTerminalSet(
      provider,
      requestedWallet,
      [{ ...requested, action }],
    );
    const operation = operations[0];
    if (!operation) throw new Error("Missing terminal operation.");
    return { transaction, ...operation };
  }

  buildBatch(
    provider: LedgerReader,
    wallet: OfferWalletPlan,
    requests: readonly TerminalRequest[],
  ) {
    if (requests.length !== 2)
      throw new RangeError(
        "A terminal batch requires exactly two independent agreements.",
      );
    return this.#buildTerminalSet(provider, wallet, requests);
  }

  async #buildTerminalSet(
    provider: LedgerReader,
    requestedWallet: OfferWalletPlan,
    requests: readonly TerminalRequest[],
  ) {
    const wallet = structuredClone(requestedWallet);
    const sorted = [...structuredClone(requests)].sort(
      ({ agreement: a }, { agreement: b }) =>
        a.txHash === b.txHash
          ? a.outputIndex - b.outputIndex
          : a.txHash < b.txHash
            ? -1
            : 1,
    );
    if (
      new Set(sorted.map(({ agreement }) => referenceKey(agreement))).size !==
        sorted.length ||
      new Set(sorted.map(({ expectedId }) => expectedId)).size !== sorted.length
    )
      throw new TypeError("Terminal agreements must be distinct.");
    const window = this.window(await this.ledgerTip(provider), wallet.validity);
    const source = this.scriptSource();
    const planned = await Promise.all(
      sorted.map((request) =>
        this.#planTerminal(
          provider,
          wallet,
          request,
          window,
          source,
          sorted.length === 1,
        ),
      ),
    );
    const topUps = planned.flatMap((operation) => operation.topUps);
    const transaction = await this.transact(
      {
        ...wallet,
        chain: this.chainIdentity,
        lockedInputs: planned.map(({ spend }) => spend),
        referenceInputs: [],
        outputs: planned.flatMap((operation) => operation.outputs),
        mint: planned.map(({ authUnit }) => ({
          unit: authUnit,
          quantity: -1n,
        })),
        mintPolicies: [
          {
            policy: this.scriptHash,
            witness: {
              source,
              redeemer: encodeAbi("mint", {
                kind: "AuthRedeemer",
                actions: sorted.map(({ agreement }) => ({
                  kind: "Close" as const,
                  loan_ref: refData(agreement),
                })),
              }),
            },
          },
        ],
        requiredSigners: [...new Set(planned.map(({ signer }) => signer))],
      },
      provider,
    );
    if (
      topUps.some(
        (amount, index) => transaction.outputFunding[index] !== amount,
      )
    )
      throw new Error("Live settlement funding changed before evaluation.");
    return {
      transaction,
      operations: planned.map(({ loan, authUnit, agreement, action }) => ({
        loan,
        authUnit,
        agreement,
        action,
      })),
    };
  }

  async #planTerminal(
    provider: LedgerReader,
    wallet: OfferWalletPlan,
    { agreement, action, expectedId, maxPayoutTopUp }: TerminalRequest,
    window: { lo: bigint; hi: bigint },
    source: ProtectedSpend["witness"]["source"],
    requireWalletSigner: boolean,
  ) {
    const claim = action === "Default";
    const { output } = await requireLiveOutput(provider, agreement);
    const candidate = this.inspect(output);
    if (
      candidate.status !== "candidate" ||
      candidate.datum.kind !== "Agreement" ||
      !output.plutusData
    )
      throw new TypeError(
        "Settlement requires an authenticated live agreement.",
      );
    const loan = candidate.datum.value;
    if (loan.id !== expectedId)
      throw new Error(
        "The requested agreement ID does not match the live loan.",
      );
    const signer = claim ? loan.lender : loan.borrower;
    if (
      requireWalletSigner &&
      ownerFromAddress(wallet.changeAddress).payment_key_hash !==
        signer.payment_key_hash
    )
      throw new TypeError(
        claim
          ? "Default claim requires the lender key."
          : "Repayment requires the borrower key.",
      );
    if (
      !intervalEligible(
        window,
        loan.maturity_ms,
        claim ? "at-or-after" : "before",
      )
    )
      throw new RangeError(
        claim
          ? "The default interval must start at or after maturity."
          : "The repayment interval must end by maturity.",
      );
    if (maxPayoutTopUp < 0n)
      throw new RangeError("Invalid payout funding limit.");

    const { policy_id, asset_name } = loan.principal_asset;
    const debtUnit = policy_id + asset_name;
    const payouts: TaggedPayout[] = [];
    const addPayout = (
      role: AbiRoot<"tag">["role"],
      owner: typeof loan.borrower,
      value: Units,
      ordinal = 0n,
    ) => {
      const tag: AbiRoot<"tag"> = {
        kind: "SettlementTag",
        protocol_version: PROTOCOL_VERSION,
        action: { kind: claim ? "DefaultTag" : "RepayTag" },
        entity_id: loan.id,
        state_version: loan.state_version,
        role,
        ordinal,
      };
      payouts.push(
        taggedPayout(
          tag,
          this.payout(payoutAddress(owner), value),
          value,
          maxPayoutTopUp,
        ),
      );
    };
    if (claim) {
      const reserve = loan.protectors.reduce(
        (sum, share) => sum + share.remaining_reserve,
        0n,
      );
      addPayout({ kind: "DefaultProceeds" }, loan.lender, [
        { unit: "lovelace", quantity: loan.remaining_collateral_ada },
        ...(reserve > 0n ? [{ unit: debtUnit, quantity: reserve }] : []),
      ]);
    } else {
      addPayout({ kind: "Repayment" }, loan.lender, [
        { unit: debtUnit, quantity: loan.remaining_debt },
      ]);
      addPayout({ kind: "Collateral" }, loan.borrower, [
        { unit: "lovelace", quantity: loan.remaining_collateral_ada },
      ]);
      loan.protectors.forEach(({ owner, remaining_reserve }, index) => {
        if (remaining_reserve > 0n)
          addPayout(
            { kind: "Reserve" },
            owner,
            [{ unit: debtUnit, quantity: remaining_reserve }],
            BigInt(index),
          );
      });
    }
    for (const refund of loan.deposits)
      addPayout(
        { kind: "StateDeposit" },
        refund.owner,
        [{ unit: "lovelace", quantity: refund.lovelace }],
        refund.ordinal,
      );

    const { funding, outputs, topUps } = fundPayouts(
      payouts,
      await provider.getProtocolParameters(),
      maxPayoutTopUp,
    );
    const spend: ProtectedSpend = {
      ref: agreement,
      address: this.address,
      value: output.amount.map(({ unit, quantity }) => ({
        unit,
        quantity: parseQuantity(quantity),
      })),
      datum: { kind: "inline", cbor: output.plutusData },
      witness: {
        source,
        redeemer: encodeAbi("spend", {
          kind: "SpendRedeemer",
          action: { kind: action },
          funding,
        }),
      },
    };
    return {
      spend,
      topUps,
      loan,
      agreement,
      action,
      authUnit: this.scriptHash + loan.id,
      signer: signer.payment_key_hash,
      outputs,
    };
  }
}
