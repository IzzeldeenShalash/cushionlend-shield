/**
 * The guided tour's place, kept for the browser tab like demo mode itself,
 * so the tour survives the reload that switches demo mode on.
 */
import { enterDemo, isDemo } from "./demo-mode";
import { TOUR_START } from "./tour-steps";

const KEY = "shield.tour";
/** Fired on window whenever the tour starts or ends. */
export const TOUR_EVENT = "shield:tour";

export function readTourStep(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveTourStep(index: number) {
  try {
    sessionStorage.setItem(KEY, String(index));
  } catch {
    // Without session storage the tour still runs; it just forgets on reload.
  }
}

export function endTour() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing stored, nothing to clear.
  }
  window.dispatchEvent(new Event(TOUR_EVENT));
}

/**
 * Start the tour at its first step. Outside demo mode this switches the tab
 * to the demo account first (a reload), and the tour picks up from there.
 */
export function startTour() {
  saveTourStep(0);
  if (isDemo()) window.dispatchEvent(new Event(TOUR_EVENT));
  else enterDemo(TOUR_START);
}
