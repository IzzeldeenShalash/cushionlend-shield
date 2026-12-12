/**
 * The guided demo tour: a small card that walks through the demo account's
 * story, screen by screen, with the element it talks about highlighted.
 * It only navigates and points; it never builds, signs or submits. The
 * steps and the rules that move between them are in ./tour-steps.
 */
import { ArrowLeft, ArrowRight, Check, FlaskConical, X } from "lucide-react";
import {
  Component,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/preferences";
import { demoTourRefs } from "./tour-refs";
import {
  endTour,
  readTourStep,
  saveTourStep,
  TOUR_EVENT,
} from "./tour-session";
import {
  announcement,
  type Box,
  DOCK_BELOW,
  nextStep,
  parseStep,
  placeCard,
  prevStep,
  resolveRoute,
  routeMatches,
  type Size,
  spotlight,
  stepCounter,
  TOUR_STEPS,
} from "./tour-steps";

type Where = { pathname: string; search: string };

/** The parts of the app's data router the tour uses. */
export type TourRouter = {
  state: { location: Where };
  navigate(to: string): unknown;
  subscribe(listener: (state: { location: Where }) => void): () => void;
};

const TOTAL = TOUR_STEPS.length;

/** How long a step looks for its element before showing the card alone. */
const SEARCH_MS = 6000;

function useLocation(router: TourRouter): Where {
  const [where, setWhere] = useState<Where>(() => router.state.location);
  useEffect(
    () =>
      router.subscribe((state) =>
        setWhere((was) =>
          was.pathname === state.location.pathname &&
          was.search === state.location.search
            ? was
            : state.location,
        ),
      ),
    [router],
  );
  return where;
}

const readViewport = (): Size => ({
  width: window.innerWidth,
  height: window.innerHeight,
});

function useViewport(): Size {
  const [view, setView] = useState<Size>(readViewport);
  useEffect(() => {
    const on = () => setView(readViewport());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return view;
}

/** The first visible element a selector list matches, outside the tour. */
function findTarget(selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    let found: NodeListOf<HTMLElement>;
    try {
      found = document.querySelectorAll<HTMLElement>(selector);
    } catch {
      continue;
    }
    for (const el of found) {
      if (el.closest("[data-tour-root]")) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

const sameBox = (a: Box | null, b: Box | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height);

type Search = "searching" | "found" | "missing";

/** The top edge of the area an element scrolls in (below a fixed header). */
function scrollTop(el: HTMLElement): number {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const overflow = getComputedStyle(p).overflowY;
    if (
      (overflow === "auto" || overflow === "scroll") &&
      p.scrollHeight > p.clientHeight
    )
      return Math.max(0, p.getBoundingClientRect().top);
  }
  return 0;
}

/**
 * Whether the element sits where the viewer can see it: whole, or for a
 * tall one its top in the upper part of the screen. A docked card covers
 * the lower half, so there only the upper half counts.
 */
function wellPlaced(el: HTMLElement, r: DOMRect, docked: boolean): boolean {
  const top = scrollTop(el);
  const bottom = docked ? window.innerHeight * 0.52 : window.innerHeight;
  if (r.top < top - 2) return false;
  if (r.height <= bottom - top) return r.bottom <= bottom + 2;
  return r.top <= top + (bottom - top) * 0.35;
}

/** How long to let a scroll finish before checking it again. */
const SETTLE_MS = 700;

type Tracked = { key: string; box: Box | null; search: Search };

/**
 * Follow a step's element: wait for it to render, scroll it into view (again
 * if the page shifted under the scroll as it loaded), and report where it is
 * on every frame.
 */
function useTarget(
  selectors: readonly string[],
  restartKey: string,
  docked: boolean,
): { box: Box | null; search: Search } {
  const [tracked, setTracked] = useState<Tracked>({
    key: restartKey,
    box: null,
    search: "searching",
  });
  useEffect(() => {
    let frame = 0;
    let scrolls = 0;
    let scrolledAt = Number.NEGATIVE_INFINITY;
    const started = performance.now();
    const set = (box: Box | null, search: Search) =>
      setTracked((was) =>
        was.key === restartKey && was.search === search && sameBox(was.box, box)
          ? was
          : { key: restartKey, box, search },
      );
    const tick = () => {
      const now = performance.now();
      const el = findTarget(selectors);
      if (el) {
        const r = el.getBoundingClientRect();
        if (
          scrolls < 4 &&
          now - scrolledAt > SETTLE_MS &&
          !wellPlaced(el, r, docked)
        ) {
          scrolls += 1;
          scrolledAt = now;
          const tall = r.height > window.innerHeight * 0.55;
          el.scrollIntoView({
            block: docked || tall ? "start" : "center",
            behavior: prefersReducedMotion() ? "auto" : "smooth",
          });
        }
        set(
          {
            top: Math.round(r.top),
            left: Math.round(r.left),
            width: Math.round(r.width),
            height: Math.round(r.height),
          },
          "found",
        );
      } else if (now - started > SEARCH_MS) set(null, "missing");
      else set(null, "searching");
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [selectors, restartKey, docked]);
  return tracked.key === restartKey
    ? { box: tracked.box, search: tracked.search }
    : { box: null, search: "searching" };
}

/** True while a modal dialog other than the tour is open. */
function otherModalOpen(): boolean {
  try {
    return Boolean(
      document.querySelector(
        '[aria-modal="true"]:not([data-tour-root] *), dialog:modal',
      ),
    );
  } catch {
    return Boolean(document.querySelector('[aria-modal="true"]'));
  }
}

/** A failing tour must never take the app down with it: it just goes away. */
class TourBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    endTour();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function DemoTour({ router }: { router: TourRouter }) {
  return (
    <TourBoundary>
      <Tour router={router} />
    </TourBoundary>
  );
}

function Tour({ router }: { router: TourRouter }) {
  const [index, setIndex] = useState<number | null>(() =>
    parseStep(readTourStep(), TOTAL),
  );
  useEffect(() => {
    const on = () => setIndex(parseStep(readTourStep(), TOTAL));
    window.addEventListener(TOUR_EVENT, on);
    return () => window.removeEventListener(TOUR_EVENT, on);
  }, []);
  if (index === null) return null;
  return (
    <TourCard
      router={router}
      index={index}
      onGo={(i) => {
        saveTourStep(i);
        setIndex(i);
      }}
      onExit={() => {
        endTour();
        setIndex(null);
        document.getElementById("main")?.focus({ preventScroll: true });
      }}
    />
  );
}

function TourCard({
  router,
  index,
  onGo,
  onExit,
}: {
  router: TourRouter;
  index: number;
  onGo: (index: number) => void;
  onExit: () => void;
}) {
  const step = TOUR_STEPS[index] ?? TOUR_STEPS[0];
  const refs = useMemo(() => demoTourRefs(), []);
  const where = useLocation(router);
  const view = useViewport();
  const docked = view.width < DOCK_BELOW;
  const route = step ? resolveRoute(step, refs) : "/app";
  const card = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 380, height: 260 });

  // Go to the step's screen when the step changes (not when the viewer
  // wanders off: Next or Back brings them back).
  const went = useRef<string | null>(null);
  useEffect(() => {
    const key = `${index}:${route}`;
    if (went.current === key) return;
    went.current = key;
    if (!routeMatches(route, router.state.location))
      void router.navigate(route);
  }, [index, route, router]);

  // A docked card covers the lower half of a phone screen: room below the
  // content lets the last elements of a page scroll up above it.
  useEffect(() => {
    void where.pathname;
    const main = document.getElementById("main");
    if (!docked || !main) return;
    const was = main.style.paddingBottom;
    main.style.paddingBottom = "55vh";
    return () => {
      main.style.paddingBottom = was;
    };
  }, [docked, where.pathname]);

  const { box, search } = useTarget(
    step?.targets ?? [],
    `${index}|${where.pathname}${where.search}`,
    docked,
  );

  // The card takes focus on every step, so keyboard and screen reader
  // users land on what changed.
  useEffect(() => {
    void index;
    card.current?.focus({ preventScroll: true });
  }, [index]);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const measure = () =>
      setSize((was) =>
        was.width === el.offsetWidth && was.height === el.offsetHeight
          ? was
          : { width: el.offsetWidth, height: el.offsetHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const next = nextStep(index, TOTAL);
  const goNext = useCallback(
    () => (next === null ? onExit() : onGo(next)),
    [next, onExit, onGo],
  );
  const goBack = useCallback(() => onGo(prevStep(index, TOTAL)), [index, onGo]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || otherModalOpen()) return;
      onExit();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onExit]);

  const onCardKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goNext();
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      goBack();
    }
  };

  if (!step) return null;
  const light = box ? spotlight(box, view) : null;
  const place = placeCard(search === "missing" ? null : light, view, size);
  const first = index === 0;
  const last = next === null;
  const titleId = "demo-tour-title";
  const bodyId = "demo-tour-body";

  return (
    <div data-tour-root="" data-testid="demo-tour">
      {light ? (
        <div
          aria-hidden="true"
          data-testid="tour-spotlight"
          className="pointer-events-none fixed z-[60] rounded-[18px]"
          style={{
            top: light.top,
            left: light.left,
            width: light.width,
            height: light.height,
            boxShadow:
              "0 0 0 3px var(--tc-c4142f), 0 0 0 7px rgb(255 255 255 / 0.55), 0 0 0 200vmax rgb(42 13 20 / 0.42)",
          }}
        />
      ) : null}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement(index)}
      </p>
      <div
        ref={card}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        onKeyDown={onCardKey}
        data-testid="tour-card"
        data-step={step.id}
        data-target={search}
        className={cn(
          "fixed z-[61] flex flex-col rounded-[22px] border border-[color:var(--tc-efb2c2)] bg-white px-[20px] pt-[16px] pb-[16px] text-[color:var(--tc-2a0d14)] shadow-[0_18px_48px_rgb(42_13_20/0.28)] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tc-c4142f)]",
          place.mode === "docked"
            ? "inset-x-[10px] bottom-[10px] max-h-[48vh] overflow-y-auto"
            : "w-[380px]",
        )}
        style={
          place.mode === "docked"
            ? undefined
            : { top: place.top, left: place.left }
        }
      >
        <div className="flex items-center gap-[10px]">
          <span className="inline-flex items-center gap-[6px] rounded-full bg-[color:var(--tc-fde6ec)] px-[10px] py-[3px] text-[12.5px] font-semibold text-[color:var(--tc-a3112e)]">
            <FlaskConical aria-hidden="true" className="size-[14px]" />
            Guided tour
          </span>
          <span
            className="figures text-[13px] font-semibold text-[color:var(--tc-5a464e)]"
            data-testid="tour-counter"
          >
            Step {stepCounter(index, TOTAL)}
          </span>
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit tour"
            className="ml-auto grid size-[34px] place-items-center rounded-full text-[color:var(--tc-5a464e)] hover:bg-[color:var(--tc-fde6ec)] hover:text-[color:var(--tc-a3112e)]"
          >
            <X aria-hidden="true" className="size-[18px]" />
          </button>
        </div>
        <h2
          id={titleId}
          className="mt-[8px] text-[19px] leading-[25px] font-bold tracking-[-0.01em]"
        >
          {step.title}
        </h2>
        <p id={bodyId} className="mt-[6px] text-[15px] leading-[21px]">
          {step.body}
        </p>
        <ol aria-hidden="true" className="mt-[12px] flex gap-[5px]">
          {TOUR_STEPS.map((s, i) => (
            <li
              key={s.id}
              className={cn(
                "h-[5px] flex-1 rounded-full",
                i <= index
                  ? "bg-[color:var(--tc-c4142f)]"
                  : "bg-[color:var(--tc-f9dfe7)]",
              )}
            />
          ))}
        </ol>
        <p className="mt-[10px] text-[12.5px] leading-[17px] text-[color:var(--tc-5a464e)]">
          Made-up demo data on the Preprod testnet. Nothing is signed or sent.
        </p>
        <div className="mt-[12px] flex items-center gap-[10px]">
          <button
            type="button"
            onClick={onExit}
            data-testid="tour-exit"
            className="h-[40px] rounded-full px-[12px] text-[14.5px] font-semibold text-[color:var(--tc-5a464e)] hover:bg-[color:var(--tc-fde6ec)] hover:text-[color:var(--tc-a3112e)]"
          >
            Exit
          </button>
          <button
            type="button"
            onClick={goBack}
            disabled={first}
            data-testid="tour-back"
            className="ml-auto inline-flex h-[40px] items-center gap-[6px] rounded-full border border-[color:var(--tc-efb2c2)] px-[14px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-[color:var(--tc-fde6ec)] disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"
          >
            <ArrowLeft aria-hidden="true" className="size-[16px]" />
            Back
          </button>
          <button
            type="button"
            onClick={goNext}
            data-testid="tour-next"
            className="dash-accent relative inline-flex h-[40px] items-center gap-[6px] rounded-full px-[18px] text-[14.5px] font-semibold"
          >
            {last ? "Finish" : "Next"}
            {last ? (
              <Check aria-hidden="true" className="size-[16px]" />
            ) : (
              <ArrowRight aria-hidden="true" className="size-[16px]" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
