import { useEffect, useState } from "react";
import { prefersReducedMotion, splashEnabled } from "../lib/preferences";
import { BrandMark } from "./brand";

const SHOWN = "shield.splash.shown";
const LENGTH_MS = 1400;

function shouldPlay() {
  if (!splashEnabled() || prefersReducedMotion()) return false;
  try {
    return window.sessionStorage.getItem(SHOWN) !== "1";
  } catch {
    return false;
  }
}

/**
 * The start-up animation: once per browser tab, about 1.4 s, purely
 * decorative. It never takes clicks or focus (the app is usable beneath it)
 * and is skipped with reduced motion or when turned off in Settings.
 */
export function Splash() {
  const [on, setOn] = useState(shouldPlay);
  useEffect(() => {
    if (!on) return;
    try {
      window.sessionStorage.setItem(SHOWN, "1");
    } catch {
      // Shown again next time; harmless.
    }
    const t = window.setTimeout(() => setOn(false), LENGTH_MS);
    return () => window.clearTimeout(t);
  }, [on]);
  if (!on) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="splash"
      className="cl-dash splash pointer-events-none fixed inset-0 z-[200] flex flex-col items-center justify-center"
    >
      <div className="splash-mark relative">
        <div className="splash-glow absolute -inset-[110px] rounded-full" />
        <div className="splash-ring absolute -inset-[26px] rounded-full" />
        <BrandMark className="relative h-[118px] w-[128px] drop-shadow-[0_18px_30px_color-mix(in_oklab,var(--tc-a3112e)_35%,transparent)]" />
      </div>
      <p className="splash-word relative mt-[18px] text-[34px] leading-[40px] font-bold tracking-[-0.02em] text-[color:var(--tc-1e0a10)]">
        CushionLend{" "}
        <span className="text-[color:var(--tc-c4142f)]">Shield</span>
      </p>
      <p className="splash-tag relative mt-[4px] text-[15px] text-[color:var(--tc-5a464e)]">
        Fixed-term credit with funded protection · Cardano Preprod
      </p>
      <div className="relative mt-[22px] h-[4px] w-[180px] overflow-hidden rounded-full bg-[color:var(--tc-f3dbe3)]">
        <div className="splash-bar dash-accent h-full w-full rounded-full" />
      </div>
    </div>
  );
}
