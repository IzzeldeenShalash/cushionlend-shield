import { parseQuantity } from "@cushionlend/shared";
import type { UTxO } from "@meshsdk/common";
import type { LocalTransaction, TxRef } from "../provider/index.js";
import { referenceKey } from "../query/index.js";
import type { LedgerReader } from "./index.js";
import { milliseconds, type OfferWalletPlan } from "./offers.js";
import { type FullRepayment, RepaymentVault } from "./repay.js";

export type DefaultRequest = FullRepayment;

interface ClaimObserver extends LedgerReader {
  getTx(hash: string): Promise<LocalTransaction | null>;
  getTransactionOutput(ref: TxRef): Promise<UTxO | null>;
}

export class DefaultVault extends RepaymentVault {
  async readEligibility(
    provider: LedgerReader,
    ref: TxRef,
    expectedId: string,
  ) {
    const observed = await this.read(provider, ref);
    if (observed.status !== "authenticated") return observed;
    if (observed.state.id !== expectedId)
      throw new Error(
        "The requested agreement ID does not match the live loan.",
      );
    const time = milliseconds(await this.ledgerTip(provider));
    return {
      ...observed,
      status:
        time >= observed.state.maturity_ms ? "eligible-unclaimed" : "active",
      observedAtMs: time,
    } as const;
  }

  async buildDefault(
    provider: LedgerReader,
    wallet: OfferWalletPlan,
    request: DefaultRequest,
  ) {
    const settlement = await this.buildTerminal(
      "Default",
      provider,
      wallet,
      request,
    );
    return { ...settlement, action: "Default" as const };
  }

  /** Observe the exact approved transaction. An absent live loan alone is ambiguous. */
  async observeClaim(
    provider: ClaimObserver,
    claim: Awaited<ReturnType<DefaultVault["buildDefault"]>>,
  ) {
    await this.ledgerTip(provider);
    const { transaction, agreement } = claim;
    const hash = transaction.inspection.bodyHash;
    const tx = await provider.getTx(hash);
    if (!tx || tx.hash !== hash) return { status: "unconfirmed" } as const;
    const expected = transaction.inspection.outputs[0];
    const ref = { txHash: hash, outputIndex: 0 };
    const payout = await provider.getTransactionOutput(ref);
    if (
      !payout ||
      referenceKey(payout.input) !== referenceKey(ref) ||
      !expected ||
      expected.datum?.kind !== "inline" ||
      payout.output.address !== expected.address ||
      payout.output.plutusData !== expected.datum.cbor ||
      payout.output.amount.length !== expected.value.length ||
      !expected.value.every(({ unit, quantity }) =>
        payout.output.amount.some(
          (item) =>
            item.unit === unit && parseQuantity(item.quantity) === quantity,
        ),
      ) ||
      (await provider.getUtxoByRef(agreement))
    )
      return { status: "unconfirmed" } as const;
    return { status: "claimed", tx, payout: ref } as const;
  }
}
