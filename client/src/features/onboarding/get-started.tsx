import {
  ArrowUpRight,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { Term } from "../../components/term";
import { cn } from "../../lib/cn";
import { Collapse } from "../../lib/motion";
import { enterDemo, isDemo } from "../demo/demo-mode";
import { useLoanPositions } from "../loans/model";
import { NATIVE_LANE } from "../market/model";
import { useWallet } from "../wallet/wallet-context";
import { openWalletPanel } from "../wallet/wallet-panel";
import {
  type ChecklistPrefs,
  checklistSteps,
  checklistVisible,
  DEMO_SEEN_KEY,
  parsePrefs,
  prefsKey,
  progress,
  type StepId,
  serializePrefs,
} from "./checklist";
import { principalBalance } from "./onboarding";

/** Faucets named in spec/COMPATIBILITY.md ("Asset and faucet"). */
const ADA_FAUCET = "https://docs.cardano.org/cardano-testnets/tools/faucet/";
const TUSDM_FAUCET = "https://tusdm.moneta.global/";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Without storage the choice lasts for this view only.
  }
}

const action =
  "inline-flex items-center gap-[5px] rounded-[9px] bg-[color:var(--tc-f9dfe7)] px-[10px] py-[3px] text-[13px] font-semibold text-[color:var(--tc-a3112e)] transition hover:bg-[color:var(--tc-a3112e)] hover:text-white";

function External({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={action}>
      {children}
      <ArrowUpRight aria-hidden="true" strokeWidth={2.2} className="size-4" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * "Get started": the first steps for a new user, on the dashboard. Each
 * step ticks itself from the connected wallet and the chain index; the
 * demo step from this browser having opened demo mode. Collapse and dismiss
 * are kept per wallet in local storage. Hidden once complete or dismissed,
 * in demo mode, and for a wallet that already holds an agreement.
 */
export function GetStarted() {
  const { state, wallets } = useWallet();
  const connected = state.status === "connected";
  const address = connected ? state.snapshot.changeAddress : null;
  const positions = useLoanPositions(address);
  const demo = isDemo();
  const key = prefsKey(address);
  const [prefs, setPrefs] = useState<ChecklistPrefs>(() =>
    parsePrefs(read(key)),
  );
  const [demoSeen, setDemoSeen] = useState(() => read(DEMO_SEEN_KEY) === "1");
  const listId = useId();

  // Each wallet has its own choices.
  useEffect(() => setPrefs(parsePrefs(read(key))), [key]);
  // Opening demo mode counts as exploring it.
  useEffect(() => {
    if (!demo) return;
    write(DEMO_SEEN_KEY, "1");
    setDemoSeen(true);
  }, [demo]);

  const p = positions.data;
  const agreements = p
    ? p.borrowing.length + p.lending.length + p.protecting.length
    : null;
  const steps = checklistSteps({
    walletFound: wallets.length > 0,
    connected,
    network: connected ? state.readiness.state : null,
    lovelace: connected ? state.snapshot.lovelace : null,
    principal: connected ? principalBalance(state.snapshot.utxos) : null,
    demoSeen,
    agreements,
    openOffers: p ? p.openOffers.length + p.openProtection.length : null,
  });
  const visible = checklistVisible({
    steps,
    prefs,
    demo,
    loading: connected && positions.isPending,
    agreements,
  });
  if (!visible) return null;

  const save = (next: ChecklistPrefs) => {
    setPrefs(next);
    write(key, serializePrefs(next));
  };
  const { done, total } = progress(steps);
  const wrongNetwork = connected && state.readiness.state === "wrong-network";

  const content: Record<
    StepId,
    { title: ReactNode; help: ReactNode; act?: ReactNode }
  > = {
    wallet: {
      title: (
        <>
          Install a CIP-30 wallet set to Preprod
          <Term id="preprod" />
        </>
      ),
      help: wrongNetwork
        ? "Your wallet reads another network. Switch it to Preprod in its settings."
        : "A browser wallet such as Lace or Eternl, switched to the Preprod test network.",
      act: (
        <button type="button" onClick={openWalletPanel} className={action}>
          Wallet help
        </button>
      ),
    },
    ada: {
      title: "Get test ADA",
      help: "Test ADA pays network fees and the collateral of a loan. This ticks once the wallet holds at least 10 test ADA.",
      act: <External href={ADA_FAUCET}>Cardano testnet faucet</External>,
    },
    tusdm: {
      title: `Get test ${NATIVE_LANE.ticker}`,
      help: "The test stablecoin that lenders lend and protectors commit as reserves.",
      act: <External href={TUSDM_FAUCET}>{NATIVE_LANE.ticker} faucet</External>,
    },
    connect: {
      title: "Connect your wallet",
      help: "The app reads your wallet's outputs to prove it is on Preprod; nothing is signed.",
      act: connected ? undefined : (
        <button type="button" onClick={openWalletPanel} className={action}>
          Connect your wallet
        </button>
      ),
    },
    demo: {
      title: "Explore the demo",
      help: "A read-only showcase account with made-up history. Nothing is signed.",
      act: (
        <button
          type="button"
          onClick={() => enterDemo("/app")}
          className={action}
        >
          Open the demo
        </button>
      ),
    },
    first: {
      title: "Make a first loan or offer",
      help: "Borrow against ADA, post a lending offer or commit a reserve as a protector.",
      act: (
        <span className="flex flex-wrap gap-[6px]">
          <Link to="/app/market" className={action}>
            Browse offers
          </Link>
          <Link to="/app/market/new" className={action}>
            Create an offer
          </Link>
        </span>
      ),
    },
  };

  return (
    <section
      aria-labelledby="get-started-title"
      data-testid="get-started"
      className="dash-glass relative mt-[16px] min-w-0 rounded-[18px] px-[20px] pt-[12px] pb-[14px]"
    >
      <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[6px]">
        <h2
          id="get-started-title"
          className="text-[18px] leading-[26px] font-semibold text-[color:var(--tc-2a0d14)]"
        >
          Get started
        </h2>
        <span
          className="figures text-[14px] font-medium text-[color:var(--tc-3a2a31)]"
          data-testid="get-started-progress"
        >
          {done} of {total} done
        </span>
        <span
          aria-hidden="true"
          className="h-[6px] min-w-[80px] flex-1 overflow-hidden rounded-full bg-[color:var(--tc-f0e2e8)]"
        >
          <span
            className="block h-full rounded-full bg-[color:var(--tc-b3123a)] transition-[width]"
            style={{ width: `${(done / total) * 100}%` }}
          />
        </span>
        <span className="ml-auto flex items-center gap-[4px]">
          <button
            type="button"
            aria-expanded={!prefs.collapsed}
            aria-controls={listId}
            onClick={() => save({ ...prefs, collapsed: !prefs.collapsed })}
            className="inline-flex items-center gap-[4px] rounded-[9px] px-[8px] py-[3px] text-[13px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70"
          >
            {prefs.collapsed ? "Show steps" : "Hide steps"}
            <ChevronDown
              aria-hidden="true"
              strokeWidth={2.2}
              className={cn(
                "size-4 transition-transform",
                !prefs.collapsed && "rotate-180",
              )}
            />
          </button>
          <button
            type="button"
            aria-label="Dismiss the getting started steps"
            onClick={() => {
              save({ ...prefs, dismissed: true });
              // The button goes with the card: keep focus in the content.
              document.getElementById("main")?.focus({ preventScroll: true });
            }}
            className="grid size-[30px] place-items-center rounded-full text-[color:var(--tc-3a2a31)] hover:bg-white/70"
          >
            <X aria-hidden="true" strokeWidth={2.2} className="size-[18px]" />
          </button>
        </span>
      </div>
      <div id={listId}>
        <Collapse open={!prefs.collapsed}>
          <ol className="grid gap-[8px] pt-[10px] md:grid-cols-2 2xl:grid-cols-3">
            {steps.map((s) => {
              const c = content[s.id];
              return (
                <li
                  key={s.id}
                  data-step={s.id}
                  data-done={s.done}
                  className="dash-tile flex gap-[10px] rounded-[12px] px-[12px] py-[10px]"
                >
                  {s.done ? (
                    <CircleCheck
                      aria-hidden="true"
                      strokeWidth={2}
                      className="mt-[2px] size-[20px] shrink-0 text-[#1b6e31]"
                    />
                  ) : (
                    <CircleDashed
                      aria-hidden="true"
                      strokeWidth={2}
                      className="mt-[2px] size-[20px] shrink-0 text-[color:var(--tc-b3123a)]"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {c.title}
                      <span className="sr-only">
                        {s.done ? " (done)" : " (to do)"}
                      </span>
                    </p>
                    <p className="mt-[2px] text-[13px] leading-[18px] text-[color:var(--tc-3a2a31)]">
                      {c.help}
                    </p>
                    {c.act && !s.done ? (
                      <div className="mt-[6px]">{c.act}</div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </Collapse>
      </div>
    </section>
  );
}
