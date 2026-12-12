import { Palette, RotateCcw } from "lucide-react";
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useTransform,
} from "motion/react";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { GlassPanel, PanelHead } from "../../components/screen";
import { cn } from "../../lib/cn";
import { SPRING } from "../../lib/motion";
import {
  accentHex,
  applyTheme,
  BASE,
  DEFAULT_THEME,
  loadTheme,
  PRESETS,
  sameTheme,
  saveTheme,
  type Theme,
  themeFromHex,
} from "../../lib/theme";

const SIZE = 216;
const RING = 26;
const R = SIZE / 2 - RING / 2;
const norm = (h: number) => ((h % 360) + 360) % 360;
/** Hue stops of the wheel, every 15 degrees, at the accent's lightness. */
const WHEEL = `conic-gradient(${Array.from({ length: 25 }, (_, i) => {
  const h = i * 15;
  return `oklch(0.62 0.17 ${h}) ${h}deg`;
}).join(", ")})`;

function presetName(t: Theme) {
  return PRESETS.find((p) => sameTheme(p.theme, t))?.name ?? null;
}

/** The way round from one hue to another that is shorter. */
const shortest = (from: number, to: number) => {
  const d = norm(to - from);
  return from + (d > 180 ? d - 360 : d);
};

/** How often the whole site recolours while the knob is dragged. */
/**
 * How long the knob rests before the whole site takes its colour. Every
 * recolour restyles and repaints the entire page, so while the knob moves
 * only the knob and the centre swatch follow it, every frame.
 */
const RECOLOUR_MS = 140;

/**
 * A hue wheel: drag the knob, click the ring, or use the arrow keys. The
 * knob and the centre swatch follow the pointer every frame from motion
 * values (no re-render). The whole site, which is costly to recolour,
 * follows whenever the knob rests a moment and exactly on release, when the
 * choice is kept.
 */
function Wheel({
  theme,
  onChange,
}: {
  theme: Theme;
  onChange: (t: Theme) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const timer = useRef(0);
  // The knob's turn, unwrapped so it always takes the short way round.
  const turn = useMotionValue(theme.hue);
  // The centre swatch and the knob take the hue under the knob, live.
  const tone = useRef(theme.intensity);
  tone.current = theme.intensity;
  const swatch = useMotionValue(accentHex(theme));
  useMotionValueEvent(turn, "change", (t) =>
    swatch.set(accentHex({ hue: norm(t), intensity: tone.current })),
  );
  useEffect(() => {
    swatch.set(
      accentHex({ hue: norm(turn.get()), intensity: theme.intensity }),
    );
  }, [theme.intensity, swatch, turn]);
  const hex = useTransform(swatch, (c) => c.toUpperCase());
  const [label, setLabel] = useState(theme.hue);
  // Follow outside changes (presets, the picker, the assistant) by gliding.
  useEffect(() => {
    if (dragging.current !== null) return;
    setLabel(theme.hue);
    const run = animate(turn, shortest(turn.get(), theme.hue), SPRING);
    return () => run.stop();
  }, [theme.hue, turn]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const hueAt = (e: PointerEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return theme.hue;
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    return norm((Math.atan2(dx, -dy) * 180) / Math.PI);
  };
  const round = (h: number) => Math.round(norm(h) * 10) / 10;
  const set = (h: number) => onChange({ ...theme, hue: round(h) });
  /** Recolours the site now, or soon if it was recoloured a moment ago. */
  const recolour = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      if (dragging.current !== null)
        applyTheme({ ...theme, hue: round(dragging.current) });
    }, RECOLOUR_MS);
  };
  const move = (h: number, glide: boolean) => {
    dragging.current = h;
    const to = shortest(turn.get(), h);
    if (glide) animate(turn, to, SPRING);
    else turn.set(to);
    recolour();
  };
  const finish = () => {
    const h = dragging.current;
    if (h === null) return;
    dragging.current = null;
    window.clearTimeout(timer.current);
    timer.current = 0;
    setLabel(round(h));
    set(h);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 30 : 5;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? theme.hue + step
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? theme.hue - step
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? 359
              : null;
    if (next === null) return;
    e.preventDefault();
    set(next);
  };
  const shown = { ...theme, hue: round(label) };
  const name = presetName(shown);
  return (
    <div
      ref={ref}
      className="relative shrink-0 touch-none select-none"
      style={{ width: SIZE, height: SIZE }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(hueAt(e), true);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          move(hueAt(e), false);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 rounded-full shadow-[0_8px_24px_rgb(0_0_0/0.12)]"
        style={{
          background: WHEEL,
          mask: `radial-gradient(circle, transparent ${SIZE / 2 - RING - 1}px, #000 ${SIZE / 2 - RING}px)`,
        }}
      />
      <div className="dash-glass absolute inset-[34px] flex flex-col items-center justify-center rounded-full text-center">
        <motion.span
          aria-hidden="true"
          className="relative z-[2] size-[46px] rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.4),0_6px_16px_rgb(0_0_0/0.18)]"
          style={{ backgroundColor: swatch }}
        />
        <span className="relative z-[2] mt-[8px] text-[15px] font-bold text-[color:var(--tc-2a0d14)]">
          {name ?? "Custom"}
        </span>
        <motion.span className="figures relative z-[2] text-[12.5px] text-[color:var(--tc-5a464e)]">
          {hex}
        </motion.span>
      </div>
      {/* The knob rides a turning arm: one rotation, drawn by the GPU. */}
      <motion.div
        className="pointer-events-none absolute inset-0 will-change-transform"
        style={{ rotate: turn }}
      >
        <motion.div
          role="slider"
          tabIndex={0}
          aria-label="Theme hue"
          aria-valuemin={0}
          aria-valuemax={359}
          aria-valuenow={Math.round(label)}
          aria-valuetext={`${Math.round(label)} degrees${name ? `, ${name}` : ""}`}
          data-testid="theme-wheel"
          onKeyDown={onKey}
          whileHover={{ scale: 1.12 }}
          whileTap={{ scale: 1.18 }}
          transition={SPRING}
          className="pointer-events-auto absolute left-1/2 size-[30px] cursor-grab rounded-full border-[4px] border-white shadow-[0_2px_10px_rgb(0_0_0/0.35)] outline-offset-4 active:cursor-grabbing"
          style={{
            top: SIZE / 2 - R,
            x: "-50%",
            y: "-50%",
            backgroundColor: swatch,
          }}
        />
      </motion.div>
    </div>
  );
}

/** Settings > Theme: the whole site's colours, live. */
export function ThemePanel() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  // Follow changes made elsewhere (the Shield Assistant).
  useEffect(() => {
    const sync = () => setTheme(loadTheme());
    window.addEventListener("shield-theme", sync);
    return () => window.removeEventListener("shield-theme", sync);
  }, []);
  const change = (t: Theme) => {
    setTheme(t);
    saveTheme(t);
  };
  const isDefault = sameTheme(theme, DEFAULT_THEME);
  return (
    <GlassPanel
      aria-labelledby="theme-title"
      className="lg:col-span-2"
      data-testid="theme-panel"
    >
      <PanelHead
        id="theme-title"
        icon={Palette}
        sub="Turn the wheel to recolour the whole site. Text keeps its contrast, and status colours (green for success, amber for warnings) keep their meaning."
        aside={
          <button
            type="button"
            onClick={() => change(DEFAULT_THEME)}
            disabled={isDefault}
            className="inline-flex h-[36px] shrink-0 items-center gap-[7px] rounded-full border border-[color:var(--tc-e36a86)] bg-white/70 px-[14px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white disabled:opacity-50"
          >
            <RotateCcw aria-hidden className="size-[15px]" />
            Reset to Rose
          </button>
        }
      >
        Theme
      </PanelHead>
      <div className="mt-[16px] flex flex-col items-center gap-[28px] md:flex-row md:items-start">
        <Wheel theme={theme} onChange={change} />
        <div className="flex w-full min-w-0 flex-1 flex-col gap-[16px]">
          <fieldset>
            <legend className="text-[14px] font-semibold text-[color:var(--tc-2a0d14)]">
              Presets
            </legend>
            <div className="mt-[8px] flex flex-wrap gap-[8px]">
              {PRESETS.map((p) => {
                const on = sameTheme(p.theme, theme);
                return (
                  <button
                    key={p.name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => change(p.theme)}
                    className={cn(
                      "inline-flex h-[36px] items-center gap-[8px] rounded-full bg-white/65 pr-[13px] pl-[6px] text-[14px] font-medium text-[color:var(--tc-2a0d14)] hover:bg-white",
                      on &&
                        "outline-2 outline-[color:var(--tc-c4142f)] outline-solid",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="size-[24px] rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]"
                      style={{ background: accentHex(p.theme) }}
                    />
                    {p.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label className="flex flex-col gap-[6px] text-[14px] font-semibold text-[color:var(--tc-2a0d14)]">
            <span className="flex justify-between">
              Colour intensity
              <span className="figures font-normal text-[color:var(--tc-5a464e)]">
                {Math.round(theme.intensity * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={15}
              max={140}
              step={5}
              value={Math.round(theme.intensity * 100)}
              onChange={(e) =>
                change({ ...theme, intensity: Number(e.target.value) / 100 })
              }
              data-testid="theme-intensity"
              className="h-[8px] w-full cursor-pointer appearance-none rounded-full"
              style={{
                background: `linear-gradient(90deg, oklch(${BASE.l} 0.02 ${theme.hue}), oklch(${BASE.l} 0.26 ${theme.hue}))`,
                accentColor: accentHex(theme),
              }}
            />
          </label>
          <div className="flex flex-wrap items-center gap-[14px]">
            <label className="inline-flex items-center gap-[10px] text-[14px] font-semibold text-[color:var(--tc-2a0d14)]">
              <input
                type="color"
                value={accentHex(theme)}
                onChange={(e) => change(themeFromHex(e.target.value))}
                data-testid="theme-picker"
                className="h-[38px] w-[54px] cursor-pointer rounded-[10px] border border-white/70 bg-white/70 p-[3px]"
              />
              Pick any colour
            </label>
            <div
              aria-hidden="true"
              className="flex flex-wrap items-center gap-[8px] rounded-[14px] bg-white/45 px-[12px] py-[8px]"
            >
              <span className="dash-accent rounded-full px-[12px] py-[5px] text-[13px] font-semibold text-white">
                Button
              </span>
              <span className="rounded-full bg-[color:var(--tc-fde8ec)] px-[10px] py-[3px] text-[13px] font-semibold text-[color:var(--tc-c4142f)]">
                Pill
              </span>
              <span className="text-[14px] font-bold text-[color:var(--tc-5c0a1c)]">
                Heading
              </span>
              <span className="rounded-full bg-[#d5f2db] px-[10px] py-[3px] text-[13px] font-semibold text-[#17702f]">
                Healthy
              </span>
            </div>
          </div>
        </div>
      </div>
    </GlassPanel>
  );
}
