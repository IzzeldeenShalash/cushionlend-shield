import Lenis from "lenis";
import { MotionConfig, type Transition } from "motion/react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useSyncExternalStore,
} from "react";

/**
 * The app's one motion language: eases that settle without overshoot, and
 * springs damped so they never bounce. Everything that moves uses these.
 */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
/** A critically damped spring: quick, and it never passes its target. */
export const SPRING: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 40,
  mass: 1,
};
/** A softer spring for things that glide across a list (selection pills). */
export const GLIDE: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 34,
  mass: 0.9,
};

const QUERY = "(prefers-reduced-motion: reduce)";

/** Reduced motion, as the user set it in Settings or else in the system. */
export function prefersReducedMotion(): boolean {
  if (typeof document === "undefined") return true;
  const pref = document.documentElement.dataset.motion;
  if (pref === "reduce") return true;
  if (pref === "allow") return false;
  return window.matchMedia?.(QUERY).matches ?? false;
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia?.(QUERY);
  media?.addEventListener("change", onChange);
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-motion"],
  });
  return () => {
    media?.removeEventListener("change", onChange);
    observer.disconnect();
  };
}

/** Follows the reduced-motion choice live (Settings or the system). */
export function useReducedMotionPref(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => true);
}

/** Puts every motion component under the user's reduced-motion choice. */
export function AppMotion({ children }: { children: ReactNode }) {
  const reduce = useReducedMotionPref();
  return (
    <MotionConfig
      reducedMotion={reduce ? "always" : "never"}
      transition={{ duration: 0.32, ease: EASE_OUT }}
    >
      {children}
    </MotionConfig>
  );
}

/**
 * Smooth, eased wheel scrolling for a scroll area (Lenis). Touch keeps the
 * device's own scrolling, nested scrollers and open pop-ups scroll natively,
 * and nothing is smoothed under reduced motion.
 */
export function useSmoothScroll(ref: RefObject<HTMLElement | null>) {
  const reduce = useReducedMotionPref();
  useEffect(() => {
    const wrapper = ref.current;
    if (!wrapper || reduce) return;
    const lenis = new Lenis({
      wrapper,
      content: wrapper,
      autoRaf: true,
      lerp: 0.11,
      allowNestedScroll: true,
      // The page can grow after it opens (data, lazy screens): measure live.
      naiveDimensions: true,
      stopInertiaOnNavigate: true,
      prevent: (node) =>
        node.closest(
          '[role="dialog"], [role="listbox"], [data-radix-popper-content-wrapper]',
        ) !== null,
    });
    const top = () => lenis.scrollTo(0, { immediate: true, force: true });
    window.addEventListener("shield:scroll-top", top);
    return () => {
      window.removeEventListener("shield:scroll-top", top);
      lenis.destroy();
    };
  }, [ref, reduce]);
}

/** Moves a scroll area to its top at once, smooth scrolling or not. */
export function scrollAreaToTop(el: HTMLElement | null | undefined) {
  window.dispatchEvent(new Event("shield:scroll-top"));
  el?.scrollTo(0, 0);
}
