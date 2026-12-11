import { Button } from "../../components/ui/button";
import { NATIVE_LANE, units } from "../market/model";
import type { WalletSnapshot } from "../wallet/proof";
import { useWallet } from "../wallet/wallet-context";
import { useConsolidationFlow } from "./flow";
import { TxPanel } from "./tx-panel";

/** The wallet's own payout outputs that carry a settlement tag datum. */
export function taggedPayouts(snapshot: WalletSnapshot) {
  const collateral = new Set(
    snapshot.collateral.map((u) => `${u.ref.txHash}#${u.ref.outputIndex}`),
  );
  let count = 0;
  let principal = 0n;
  for (const u of snapshot.utxos) {
    if (
      u.output.address !== snapshot.changeAddress ||
      u.output.datum?.kind !== "inline" ||
      u.output.referenceScriptHash ||
      collateral.has(`${u.ref.txHash}#${u.ref.outputIndex}`)
    )
      continue;
    count += 1;
    for (const a of u.output.assets)
      if (a.unit === NATIVE_LANE.principalUnit) principal += BigInt(a.quantity);
  }
  return { count, principal };
}

/**
 * Settlement payouts arrive as tagged outputs that protocol transactions do
 * not spend. This offers a reviewed self-payment that moves them, whole, into
 * one plain output.
 */
export function ConsolidatePayouts() {
  const { state: wallet } = useWallet();
  const flow = useConsolidationFlow();
  if (wallet.status !== "connected") return null;
  const tagged = taggedPayouts(wallet.snapshot);
  if (tagged.count === 0 && flow.state.step === "idle") return null;
  const busy = flow.state.step !== "idle" && flow.state.step !== "failed";
  return (
    <section
      data-testid="consolidate"
      className="rounded-xl border border-border p-4 text-sm"
    >
      {tagged.count > 0 ? (
        <p>
          {tagged.count} payout output{tagged.count === 1 ? "" : "s"} in your
          wallet carry a settlement tag
          {tagged.principal > 0n
            ? ` and hold ${units(tagged.principal.toString())}`
            : ""}
          . Protocol transactions pay only from plain outputs. Move them to one
          plain output first: everything stays in your wallet except the network
          fee.
        </p>
      ) : null}
      <Button
        variant="secondary"
        className="mt-3"
        disabled={
          busy || tagged.count === 0 || wallet.readiness.state !== "ready"
        }
        onClick={() => void flow.build()}
      >
        Move payouts to a plain output
      </Button>
      <TxPanel
        state={flow.state}
        ownAddress={wallet.snapshot.changeAddress}
        onApprove={() => void flow.approveAndSign()}
        onReset={flow.reset}
        confirmedNote="Moved. The payouts are now one plain output in your wallet."
      />
    </section>
  );
}
