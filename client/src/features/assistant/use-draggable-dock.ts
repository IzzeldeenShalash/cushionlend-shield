import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

/** Where the assistant button sits: a side and a distance from the bottom. */
export type DockSpot = { side: "left" | "right"; bottom: number };

const KEY = "shield.assistant.spot";
const SIZE = 64;
const EDGE = 18;
/** Movement before a press counts as a drag rather than a click. */
const SLOP = 6;
const HINT_KEY = "shield.assistant.hinted";

const fallback: DockSpot = { side: "right", bottom: 16 };

function clampBottom(bottom: number) {
  const max = Math.max(16, window.innerHeight - SIZE - 16);
  return Math.min(max, Math.max(16, Math.round(bottom)));
}

function readSpot(): DockSpot {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    const s = raw as Partial<DockSpot> | null;
    if (
      s &&
      (s.side === "left" || s.side === "right") &&
      typeof s.bottom === "number" &&
      Number.isFinite(s.bottom)
    )
      return { side: s.side, bottom: clampBottom(s.bottom) };
  } catch {
    // A missing or unreadable spot falls back to the corner.
  }
  return fallback;
}

/**
 * The assistant button can be picked up and dropped anywhere: it follows the
 * pointer while held, then springs to the nearer side edge at the height it
 * was dropped, and remembers the spot. A press without movement is a click.
 * Shift and the arrow keys move it from the keyboard.
 */
export function useDraggableDock() {
  const [spot, setSpot] = useState<DockSpot>(() =>
    typeof window === "undefined" ? fallback : readSpot(),
  );
  // While dragging: the button's top-left corner in viewport pixels.
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [landed, setLanded] = useState(0);
  const [hint, setHint] = useState(false);
  const press = useRef<{
    id: number;
    startX: number;
    startY: number;
    offX: number;
    offY: number;
    moved: boolean;
  } | null>(null);
  const swallowClick = useRef(false);

  const save = useCallback((next: DockSpot) => {
    setSpot(next);
    setLanded((n) => n + 1);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private browsing: the spot lasts for this visit only.
    }
  }, []);

  // Keep the button on screen when the window changes size.
  useEffect(() => {
    const fit = () =>
      setSpot((s) => ({ side: s.side, bottom: clampBottom(s.bottom) }));
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  // Tell visitors once per visit that the cloud can move. Session storage:
  // nothing is kept on the device until the user moves it themselves.
  useEffect(() => {
    try {
      if (sessionStorage.getItem(HINT_KEY)) return;
      sessionStorage.setItem(HINT_KEY, "1");
    } catch {
      return;
    }
    const show = setTimeout(() => setHint(true), 1800);
    const hide = setTimeout(() => setHint(false), 7000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, []);

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    // A new press starts fresh: a drag's release may not have clicked.
    swallowClick.current = false;
    const r = e.currentTarget.getBoundingClientRect();
    press.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offX: e.clientX - r.left,
      offY: e.clientY - r.top,
      moved: false,
    };
    // Hold the pointer from the press, so a fast flick is not lost.
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be held.
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (
      !p.moved &&
      Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < SLOP
    )
      return;
    if (!p.moved) {
      p.moved = true;
      setHint(false);
    }
    const x = Math.min(
      window.innerWidth - SIZE - 4,
      Math.max(4, e.clientX - p.offX),
    );
    const y = Math.min(
      window.innerHeight - SIZE - 4,
      Math.max(4, e.clientY - p.offY),
    );
    setDrag({ x, y });
  };

  const end = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || !p.moved) return;
    swallowClick.current = true;
    const x = e.clientX - p.offX + SIZE / 2;
    const y = e.clientY - p.offY;
    setDrag(null);
    save({
      side: x < window.innerWidth / 2 ? "left" : "right",
      bottom: clampBottom(window.innerHeight - y - SIZE),
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!e.shiftKey) return;
    const step = 40;
    if (e.key === "ArrowLeft") save({ ...spot, side: "left" });
    else if (e.key === "ArrowRight") save({ ...spot, side: "right" });
    else if (e.key === "ArrowUp")
      save({ ...spot, bottom: clampBottom(spot.bottom + step) });
    else if (e.key === "ArrowDown")
      save({ ...spot, bottom: clampBottom(spot.bottom - step) });
    else return;
    e.preventDefault();
  };

  /** True once after a drag, so the release does not also toggle the panel. */
  const consumeDrag = () => {
    if (!swallowClick.current) return false;
    swallowClick.current = false;
    return true;
  };

  const style = drag
    ? { left: drag.x, top: drag.y, right: "auto", bottom: "auto" }
    : spot.side === "left"
      ? { left: EDGE, bottom: spot.bottom, right: "auto", top: "auto" }
      : { right: EDGE, bottom: spot.bottom, left: "auto", top: "auto" };

  return {
    spot,
    dragging: drag !== null,
    landed,
    hint,
    style,
    consumeDrag,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      onKeyDown,
    },
  };
}
