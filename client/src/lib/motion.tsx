import {
  AnimatePresence,
  MotionConfig,
  motion,
  type Transition,
} from "motion/react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";
import { useLocation, useNavigationType } from "react-router";

/**
 * The app's one motion language. Every timing, ease and reveal the app uses
 * comes from here (and, for CSS, from the matching custom properties in
 * styles/motion.css): content eases out on one curve that settles without
 * overshoot, frequent interactions answer within a quarter second, and
 * reveals take a little over half a second.
 */
export const EASE_OUT = [0.25, 1, 0.5, 1] as const;
/** Seconds. Keep in step with --motion-* in styles/motion.css. */
export const DURATION = {
  /** A press, a hover. */
  press: 0.12,
  /** A pop-up or menu leaving, a tab's content swapping. */
  quick: 0.2,
  /** A panel opening, a row expanding, a menu arriving. */
  panel: 0.25,
  /** Content revealing: a screen, a section, a card. */
  reveal: 0.6,
} as const;
/** Seconds between the items of a short group (cards, a hero's lines). */
export const STAGGER = 0.08;
/** How much of an element shows before it reveals (IntersectionObserver). */
export const REVEAL_AMOUNT = 0.2;

/** Entrance patterns: hidden and shown states for motion components. */
export const REVEALS = {
  /** Section headings, cards, content. */
  up: { hidden: { opacity: 0, y: 28 }, shown: { opacity: 1, y: 0 } },
  /** Things entering from above (menus under a header). */
  down: { hidden: { opacity: 0, y: -14 }, shown: { opacity: 1, y: 0 } },
  /** Split layouts, directional moves. Use sparingly. */
  left: { hidden: { opacity: 0, x: -24 }, shown: { opacity: 1, x: 0 } },
  right: { hidden: { opacity: 0, x: 24 }, shown: { opacity: 1, x: 0 } },
  /** Illustrations, previews, small overlays. */
  scale: {
    hidden: { opacity: 0, scale: 0.95 },
    shown: { opacity: 1, scale: 1 },
  },
  /** Appears without travelling. */
  fade: { hidden: { opacity: 0 }, shown: { opacity: 1 } },
} as const;

/**
 * Props that reveal an element as it scrolls into view (useReveals), step
 * by step in a sequence: step n starts n staggers after the first. A
 * hero reads in order: headline, supporting copy, actions, then the art.
 */
export function reveal(kind: keyof typeof REVEALS = "up", step = 0) {
  return {
    "data-reveal": kind,
    style: { "--reveal-delay": `${step * STAGGER}s` } as CSSProperties,
  };
}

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
      transition={{ duration: DURATION.panel, ease: EASE_OUT }}
    >
      {children}
    </MotionConfig>
  );
}

/**
 * Opens and closes a panel (an explanation, a row's details, a menu's
 * list): its height follows the content and it fades as it moves. Closed,
 * nothing is rendered, so focus and the reading order skip it. Instant under
 * reduced motion.
 */
export function Collapse({
  open,
  children,
  id,
  className,
  ...rest
}: {
  open: boolean;
  children: ReactNode;
  id?: string;
  className?: string;
} & Record<`data-${string}`, string | undefined>) {
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="open"
          id={id}
          className={className}
          {...rest}
          style={{ overflow: "clip", overflowClipMargin: 8 }}
          initial={{ height: 0, opacity: 0 }}
          animate={{
            height: "auto",
            opacity: 1,
            transition: {
              height: { duration: DURATION.panel, ease: EASE_OUT },
              opacity: {
                duration: DURATION.panel,
                ease: EASE_OUT,
                delay: 0.04,
              },
            },
          }}
          exit={{
            height: 0,
            opacity: 0,
            transition: { duration: DURATION.quick, ease: EASE_OUT },
          }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** "smooth", unless the user asked for less motion. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "auto" : "smooth";
}

/** Brings an element into view: glides there, or jumps under reduced motion. */
export function scrollToElement(
  el: Element | null | undefined,
  block: ScrollLogicalPosition = "start",
) {
  el?.scrollIntoView({ block, behavior: scrollBehavior() });
}

/**
 * Moves a scroll area to its top. Instant by default (a new screen); pass
 * smooth for an explicit "back to top", which still jumps under reduced
 * motion.
 */
export function scrollAreaToTop(
  el: HTMLElement | null | undefined,
  smooth = false,
) {
  el?.scrollTo({ top: 0, behavior: smooth ? scrollBehavior() : "instant" });
}

/** Scroll positions by history entry; frames remount, history does not. */
const savedScroll = new Map<string, number>();
/** The page was opened directly (a link, a reload) and not moved to yet. */
let firstVisit = true;

/**
 * Remembers a scroll area's position per history entry and puts it back on
 * the browser's Back and Forward, the way the window's own scrolling
 * would. New visits start at the top, or at the #anchor they name (smoothly
 * when it is a jump within the page, at once on a direct link). Call
 * restore() once the new screen has rendered.
 */
export function useScrollMemory(ref: RefObject<HTMLElement | null>) {
  const location = useLocation();
  const kind = useNavigationType();
  // Record the position of the entry being shown, as the user scrolls.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const key = location.key;
    const save = () => savedScroll.set(key, el.scrollTop);
    el.addEventListener("scroll", save, { passive: true });
    return () => el.removeEventListener("scroll", save);
  }, [ref, location.key]);
  return useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const direct = firstVisit;
    firstVisit = false;
    const back = kind === "POP" ? savedScroll.get(location.key) : undefined;
    if (back !== undefined) {
      // The screen may still be filling in: try for a few frames.
      let tries = 0;
      const put = () => {
        el.scrollTo({ top: back, behavior: "instant" });
        if (Math.abs(el.scrollTop - back) > 2 && tries++ < 20)
          requestAnimationFrame(put);
      };
      put();
      return;
    }
    const target = location.hash
      ? document.getElementById(decodeURIComponent(location.hash.slice(1)))
      : null;
    if (target)
      target.scrollIntoView({
        block: "start",
        behavior: direct ? "instant" : scrollBehavior(),
      });
    else scrollAreaToTop(el);
  }, [ref, kind, location.key, location.hash]);
}

/**
 * Reveals [data-reveal] elements inside a scroll area as they come into
 * view (once each; scrolling back leaves them shown). The hidden state only
 * applies once this has started (html[data-reveals]), so the content is
 * there if scripting or the observer fails, and under reduced motion
 * everything shows at once.
 */
export function useReveals(
  ref: RefObject<HTMLElement | null>,
  /** Elements to treat as [data-reveal="up"] without marking them. */
  auto?: string,
) {
  const reduce = useReducedMotionPref();
  useLayoutEffect(() => {
    const root = ref.current;
    const html = document.documentElement;
    if (!root || reduce || typeof IntersectionObserver === "undefined") {
      delete html.dataset.reveals;
      return;
    }
    const mark = () => {
      if (!auto) return;
      for (const el of root.querySelectorAll<HTMLElement>(auto))
        if (!el.dataset.reveal && !el.querySelector("[data-reveal]"))
          el.dataset.reveal = "up";
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const view = root.clientHeight;
        for (const e of entries) {
          // Tall elements reveal when they fill a fair part of the view.
          const enough =
            e.intersectionRatio >= REVEAL_AMOUNT ||
            e.intersectionRect.height >= view * REVEAL_AMOUNT;
          if (!e.isIntersecting || !enough) continue;
          const el = e.target as HTMLElement;
          el.dataset.shown = "";
          observer.unobserve(el);
        }
      },
      { root, threshold: [0, 0.1, REVEAL_AMOUNT, 0.3] },
    );
    const watch = () => {
      mark();
      for (const el of root.querySelectorAll<HTMLElement>(
        "[data-reveal]:not([data-shown])",
      ))
        observer.observe(el);
    };
    watch();
    html.dataset.reveals = "";
    // Content that arrives later (data, lazy parts) is watched too, at
    // most once a frame.
    let frame = 0;
    const added = new MutationObserver(() => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          watch();
        });
    });
    added.observe(root, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      added.disconnect();
      observer.disconnect();
      delete html.dataset.reveals;
    };
  }, [ref, reduce, auto]);
}
