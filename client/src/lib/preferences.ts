/**
 * Local preferences (MCP §8.1): only preferences and explicit reminders are
 * stored, never keys, seeds, provider tokens, CBOR or transaction payloads.
 */
export type MotionPref = "system" | "reduce" | "allow";

import { applyTheme, DEFAULT_THEME, THEME_KEY } from "./theme";

export const MOTION_KEY = "shield.pref.motion";
/** "off" when the user turned the start-up splash off. */
export const SPLASH_KEY = "shield.pref.splash";
/** Every key this app may write to localStorage. */
export const LOCAL_KEYS = [
  MOTION_KEY,
  THEME_KEY,
  SPLASH_KEY,
  "shield.pref.reminders",
  "shield.assistant.useModel",
  "shield.activity.state.v1",
  "shield.activity.watch.v1",
] as const;

export function loadMotion(): MotionPref {
  try {
    const v = window.localStorage.getItem(MOTION_KEY);
    return v === "reduce" || v === "allow" ? v : "system";
  } catch {
    return "system";
  }
}

/** Applies the motion preference to the document (CSS reads data-motion). */
export function applyMotion(pref: MotionPref = loadMotion()) {
  if (typeof document === "undefined") return;
  if (pref === "system") delete document.documentElement.dataset.motion;
  else document.documentElement.dataset.motion = pref;
}

export function saveMotion(pref: MotionPref) {
  try {
    if (pref === "system") window.localStorage.removeItem(MOTION_KEY);
    else window.localStorage.setItem(MOTION_KEY, pref);
  } catch {
    // Preferences are optional.
  }
  applyMotion(pref);
  window.dispatchEvent(new Event("shield-motion"));
}

/** Reduced motion: the user's choice here, else the system setting. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  const pref = loadMotion();
  if (pref !== "system") return pref === "reduce";
  return (
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
  );
}

/** Removes every key this app stores; nothing else is touched. */
export function clearLocalData() {
  try {
    for (const k of Object.keys(window.localStorage))
      if (k.startsWith("shield.")) window.localStorage.removeItem(k);
  } catch {
    // Nothing stored.
  }
  applyMotion("system");
  applyTheme(DEFAULT_THEME);
}

export function splashEnabled(): boolean {
  try {
    return window.localStorage.getItem(SPLASH_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveSplash(on: boolean) {
  try {
    if (on) window.localStorage.removeItem(SPLASH_KEY);
    else window.localStorage.setItem(SPLASH_KEY, "off");
  } catch {
    // Preferences are optional.
  }
}

/* Install prompt (Chromium's beforeinstallprompt), captured at startup. */
type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();

export function captureInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    for (const l of listeners) l();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    for (const l of listeners) l();
  });
}
export const installAvailable = () => deferred !== null;
export const onInstallChange = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export async function promptInstall() {
  if (!deferred) return "unavailable" as const;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  for (const l of listeners) l();
  return outcome;
}
export const runningInstalled = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches ?? false);
