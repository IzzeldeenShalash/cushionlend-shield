/**
 * Demo mode: a read-only showcase account with a full, made-up history, for
 * presenting the app. It is off unless chosen, lasts for the browser tab,
 * never touches the real server's data and never signs or submits. Every
 * screen says "Demo data" while it is on (spec/DECISIONS.md).
 */
const FLAG = "shield.demo";
/** The demo wallet's CIP-30 key in window.cardano. */
export const DEMO_WALLET = "shielddemo";

export function isDemo(): boolean {
  try {
    return sessionStorage.getItem(FLAG) === "1";
  } catch {
    return false;
  }
}

/** Turn demo mode on and open the app with the demo account. */
export function enterDemo(to = "/app") {
  try {
    sessionStorage.setItem(FLAG, "1");
  } catch {
    // Without session storage there is no demo mode.
    return;
  }
  window.location.assign(to);
}

/** Leave demo mode: back to the real app, nothing of the demo kept. */
export function exitDemo() {
  try {
    sessionStorage.removeItem(FLAG);
    // The guided tour (tour-session.ts) ends with the demo.
    sessionStorage.removeItem("shield.tour");
  } catch {
    // Nothing stored, nothing to clear.
  }
  window.location.assign("/");
}

/** `?demo=1` on any address turns demo mode on (a link for the judges). */
export function demoFromUrl() {
  const url = new URL(window.location.href);
  if (url.searchParams.get("demo") !== "1") return;
  try {
    sessionStorage.setItem(FLAG, "1");
  } catch {
    return;
  }
  url.searchParams.delete("demo");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}
