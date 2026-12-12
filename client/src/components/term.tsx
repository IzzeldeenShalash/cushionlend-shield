import { Info } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link } from "react-router";
import {
  docHref,
  type GlossaryId,
  glossaryEntry,
  termInSentence,
} from "../features/glossary/glossary";
import { cn } from "../lib/cn";

const GAP = 6;
const EDGE = 8;

/**
 * "Explain this": a small ⓘ button beside a protocol term that opens a short
 * plain-language definition with a link to the specification section it
 * restates (features/glossary/glossary.ts). A disclosure: the button carries
 * aria-expanded and aria-controls, and the explanation follows it in the
 * reading and Tab order. Enter or Space toggles it, Escape closes it and
 * returns focus to the button, and a tap or click elsewhere closes it. The
 * explanation is shown in the top layer (the Popover API), so no card clips
 * it, and it exists only while open, so it never adds to a page's text.
 */
export function Term({
  id,
  className,
}: {
  id: GlossaryId;
  className?: string;
}) {
  const entry = glossaryEntry(id);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const panelId = useId();

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);

  // Into the top layer, placed under the button (above it when the viewport
  // has no room below), kept inside the viewport's sides.
  const place = useCallback(() => {
    const b = button.current;
    const p = panel.current;
    if (!b || !p) return;
    const r = b.getBoundingClientRect();
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const left = Math.min(
      Math.max(EDGE, r.left + r.width / 2 - w / 2),
      Math.max(EDGE, vw - w - EDGE),
    );
    const below = r.bottom + GAP;
    const top =
      below + h > vh - EDGE && r.top - GAP - h >= EDGE
        ? r.top - GAP - h
        : below;
    p.style.left = `${Math.round(left)}px`;
    p.style.top = `${Math.round(top)}px`;
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const p = panel.current;
    if (p && typeof p.showPopover === "function") {
      try {
        if (!p.matches(":popover-open")) p.showPopover();
      } catch {
        // Already shown, or unsupported: it still renders in place.
      }
    }
    place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) =>
      t instanceof Node &&
      (button.current?.contains(t) || panel.current?.contains(t));
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close(true);
    };
    const onPointer = (e: PointerEvent) => {
      if (!inside(e.target)) close(false);
    };
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof Node && !inside(e.target)) close(false);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("focusin", onFocus, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("focusin", onFocus, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, close, place]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`What is ${termInSentence(entry)}?`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-term={id}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "mx-[2px] inline-flex size-[22px] shrink-0 items-center justify-center rounded-full align-[-5px] text-[color:var(--tc-b3123a)] transition hover:bg-[color:var(--tc-fde6ec)] aria-expanded:bg-[color:var(--tc-fde6ec)]",
          className,
        )}
      >
        <Info aria-hidden="true" strokeWidth={2} className="size-[15px]" />
      </button>
      {open ? (
        <span
          ref={panel}
          id={panelId}
          popover="manual"
          data-term-panel={id}
          className="fixed z-50 m-0 block w-[min(300px,calc(100vw-16px))] rounded-[14px] border border-[color:var(--tc-f0d6de)] bg-white p-[12px] text-left text-[13.5px] leading-[19px] font-normal tracking-normal text-[color:var(--tc-2a0d14)] normal-case shadow-[0_12px_32px_color-mix(in_oklab,var(--tc-6e1432)_22%,transparent)]"
          style={{ inset: "auto" }}
        >
          <span className="block font-semibold text-[color:var(--tc-5c0a1c)]">
            {entry.term}
          </span>
          <span className="mt-[3px] block">{entry.definition}</span>
          <Link
            to={docHref(entry.source)}
            className="mt-[6px] inline-block font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2"
          >
            Read more: {entry.source.title}
          </Link>
        </span>
      ) : null}
    </>
  );
}
