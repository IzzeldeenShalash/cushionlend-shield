import { FlaskConical, LogOut } from "lucide-react";
import { useEffect, useRef } from "react";
import { useWallet } from "../wallet/wallet-context";
import { DEMO_WALLET, exitDemo } from "./demo-mode";

/** In demo mode the demo account connects by itself, once per visit. */
export function DemoAutoConnect() {
  const { state, wallets, connect } = useWallet();
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || state.status !== "disconnected") return;
    if (!wallets.some((w) => w.key === DEMO_WALLET)) return;
    tried.current = true;
    void connect(DEMO_WALLET);
  }, [state.status, wallets, connect]);
  return null;
}

/** Shown on every screen while demo mode is on. */
export function DemoBanner() {
  return (
    <div
      role="note"
      aria-label="Demo mode"
      data-testid="demo-banner"
      className="demo-banner fixed bottom-[14px] left-1/2 z-50 flex -translate-x-1/2 items-center gap-[10px] rounded-full border border-[color:var(--tc-e36a86)] bg-white/90 py-[6px] pr-[6px] pl-[14px] text-[13.5px] font-semibold text-[color:var(--tc-2a0d14)] shadow-[var(--shadow-lift)] backdrop-blur"
    >
      <FlaskConical
        aria-hidden
        className="size-[17px] text-[color:var(--tc-c4142f)]"
      />
      <span>
        Demo data<span className="max-sm:hidden"> · made up, read-only</span>
      </span>
      <button
        type="button"
        onClick={exitDemo}
        className="dash-accent inline-flex h-[30px] items-center gap-[6px] rounded-full px-[12px] text-[13px] font-semibold"
      >
        <LogOut aria-hidden className="size-[14px]" />
        Exit demo
      </button>
    </div>
  );
}
