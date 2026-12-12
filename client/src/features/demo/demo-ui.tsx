import { CirclePlay, FlaskConical, LogOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n/context";
import { useWallet } from "../wallet/wallet-context";
import { DEMO_WALLET, exitDemo } from "./demo-mode";
import { readTourStep, startTour, TOUR_EVENT } from "./tour-session";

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
  const t = useT();
  const [touring, setTouring] = useState(() => readTourStep() !== null);
  useEffect(() => {
    const on = () => setTouring(readTourStep() !== null);
    window.addEventListener(TOUR_EVENT, on);
    return () => window.removeEventListener(TOUR_EVENT, on);
  }, []);
  return (
    <div
      role="note"
      aria-label={t("demo.label")}
      data-testid="demo-banner"
      className="demo-banner fixed bottom-[14px] left-1/2 z-50 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-[10px] whitespace-nowrap rounded-full max-sm:left-[12px] max-sm:translate-x-0 border border-[color:var(--tc-e36a86)] bg-white/90 py-[6px] pr-[6px] pl-[14px] text-[13.5px] font-semibold text-[color:var(--tc-2a0d14)] shadow-[var(--shadow-lift)] backdrop-blur"
    >
      <FlaskConical
        aria-hidden
        className="size-[17px] text-[color:var(--tc-c4142f)]"
      />
      <span>
        {t("demo.data")}
        <span className="max-sm:hidden"> {t("demo.note")}</span>
      </span>
      {touring ? null : (
        <button
          type="button"
          onClick={startTour}
          data-testid="tour-start"
          className="inline-flex h-[30px] items-center gap-[6px] rounded-full border border-[color:var(--tc-e36a86)] bg-white px-[12px] text-[13px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-[color:var(--tc-fde6ec)]"
        >
          <CirclePlay aria-hidden className="size-[14px]" />
          <span className="max-sm:sr-only">{t("demo.tour")}</span>
        </button>
      )}
      <button
        type="button"
        onClick={exitDemo}
        className="dash-accent inline-flex h-[30px] items-center gap-[6px] rounded-full px-[12px] text-[13px] font-semibold"
      >
        <LogOut aria-hidden className="size-[14px]" />
        {t("demo.exit")}
      </button>
    </div>
  );
}
