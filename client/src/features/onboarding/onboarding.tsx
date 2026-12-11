import { CircleCheck, CircleDashed } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "../../components/ui/primitives";
import { NATIVE_LANE } from "../market/model";
import { useWallet } from "../wallet/wallet-context";

type Step = { id: string; done: boolean; title: string; help: ReactNode };

/** Holdings of the lane's principal asset in the wallet, in base units. */
export function principalBalance(
  utxos: { output: { assets: { unit: string; quantity: string }[] } }[],
): bigint {
  let total = 0n;
  for (const u of utxos)
    for (const a of u.output.assets)
      if (a.unit === NATIVE_LANE.principalUnit) total += BigInt(a.quantity);
  return total;
}

/**
 * Guided first steps for the marketplaces. Every check reads the connected
 * wallet and the ledger; nothing is assumed complete.
 */
export function Onboarding({
  need = "lend",
}: {
  need?: "lend" | "protect" | "borrow";
}) {
  const { state } = useWallet();
  const connected = state.status === "connected";
  const ready = connected && state.readiness.state === "ready";
  const snapshot = connected ? state.snapshot : null;
  const all: Step[] = [
    {
      id: "wallet",
      done: connected,
      title: "Connect a CIP-30 wallet",
      help: "Use a browser wallet such as Eternl set to Preprod, then choose Connect wallet at the top right.",
    },
    {
      id: "network",
      done: ready,
      title: "Confirm the wallet is on Preprod",
      help:
        connected && state.readiness.state === "wrong-network"
          ? "The wallet reads another network. Switch it to Preprod; spending stays off until then."
          : "The app proves the network by finding your wallet's own outputs on Preprod.",
    },
    {
      id: "ada",
      done: Boolean(snapshot && snapshot.lovelace >= 10_000_000n),
      title: "Hold at least 10 test ADA",
      help: "Test ADA pays fees and the ADA locked with each offer. Request it from the Cardano testnet faucet for Preprod.",
    },
    {
      id: "principal",
      done: Boolean(snapshot && principalBalance(snapshot.utxos) > 0n),
      title:
        need === "lend"
          ? "Hold tUSDM to lend"
          : "Hold tUSDM to commit as reserve",
      help: `Offers and reserves lock ${NATIVE_LANE.ticker}, the test stablecoin this deployment accepts.`,
    },
    {
      id: "collateral",
      done: Boolean(snapshot && snapshot.collateral.length > 0),
      title: "Set wallet collateral",
      help: "Cancelling runs the validator, which needs a small ADA collateral output. Most wallets set it in their settings (5 ADA).",
    },
  ];
  // A borrower receives the principal, so holding tUSDM is not a prerequisite.
  const steps =
    need === "borrow" ? all.filter((s) => s.id !== "principal") : all;
  const remaining = steps.filter((s) => !s.done).length;
  if (remaining === 0) return null;
  return (
    <Card aria-labelledby="onboarding-title" data-testid="onboarding">
      <h2 id="onboarding-title" className="text-lg font-semibold">
        Get ready to {need} · {steps.length - remaining} of {steps.length} done
      </h2>
      <ol className="mt-3 space-y-3">
        {steps.map((s) => (
          <li
            key={s.id}
            className="flex gap-3"
            data-step={s.id}
            data-done={s.done}
          >
            {s.done ? (
              <CircleCheck
                aria-hidden
                className="mt-0.5 size-5 shrink-0 text-success"
              />
            ) : (
              <CircleDashed
                aria-hidden
                className="mt-0.5 size-5 shrink-0 text-ink-muted"
              />
            )}
            <div>
              <p className="font-medium">
                {s.title}
                <span className="sr-only">
                  {s.done ? " (done)" : " (to do)"}
                </span>
              </p>
              <p className="text-sm text-ink-muted">{s.help}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
