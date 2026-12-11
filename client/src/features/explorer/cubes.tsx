import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "../../lib/cn";

export type Block = {
  id: string;
  label: string;
  /** Share of the view's total, 0–1. */
  share: number;
  value: string;
  color: string;
  /** Collateral behind the block as a share of the view's total, 0–1. */
  collateral: number;
  /** Uncovered on default as a share of the block's value, 0–1. */
  risk: number;
};

export type Layers = {
  positions: boolean;
  collateral: boolean;
  heatmap: boolean;
  liquidity: boolean;
  protocol: boolean;
};

/** Glass tints by rank: light (top of a face) and deep (its foot). */
export const GLASS = [
  {
    light: "var(--tc-ff4f86)",
    deep: "var(--tc-c4103f)",
    text: "var(--tc-e0195a)",
  },
  { light: "#a35bff", deep: "#6a1fd6", text: "#8b3fe8" },
  {
    light: "var(--tc-ff98bb)",
    deep: "var(--tc-e64a7e)",
    text: "var(--tc-f06c97)",
  },
  { light: "#ffbd5c", deep: "#f3891d", text: "#f59a2c" },
  { light: "#8cecec", deep: "#22b4bd", text: "#2bbcc2" },
  { light: "#8f9bff", deep: "#4f46e5", text: "#6366f1" },
  { light: "#86d3ff", deep: "#0ea5e9", text: "#38bdf8" },
  {
    light: "var(--tc-ffc6d6)",
    deep: "var(--tc-e0466b)",
    text: "var(--tc-e9577a)",
  },
] as const;

/** Where each rank stands on the platform (x, z), as in the design. */
const SLOTS: [number, number][] = [
  [10, -60],
  [-252, -24],
  [272, -20],
  [-96, 122],
  [126, 126],
  [-340, 92],
  [350, 96],
  [12, 196],
];

const VIEW = { yaw: -12, pitch: -15 };

function rgba(hex: string, a: number): string {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${a})`;
}

/** Faint tile lines inside the glass, three by three. */
const TILES =
  "linear-gradient(90deg, transparent 32.6%, rgb(255 255 255 / 0.16) 33.2%, transparent 33.8%, transparent 65.9%, rgb(255 255 255 / 0.16) 66.5%, transparent 67.1%), linear-gradient(180deg, transparent 32.6%, rgb(255 255 255 / 0.13) 33.2%, transparent 33.8%, transparent 65.9%, rgb(255 255 255 / 0.13) 66.5%, transparent 67.1%)";

function face(
  width: number,
  height: number,
  transform: string,
  extra: CSSProperties,
): CSSProperties {
  return {
    position: "absolute",
    left: 0,
    top: 0,
    width,
    height,
    marginLeft: -width / 2,
    marginTop: -height / 2,
    transform,
    ...extra,
  };
}

/** A block of tinted glass: w wide, h tall, d deep, standing on y = 0. */
function Glass({
  w,
  h,
  d,
  tint,
  glow,
  dashed,
  selected,
  children,
}: {
  w: number;
  h: number;
  d: number;
  tint: { light: string; deep: string };
  glow: number;
  dashed?: boolean;
  selected?: boolean;
  children?: ReactNode;
}) {
  const rim = selected ? 2.4 : 1.6;
  const edges = `inset 0 0 0 ${rim}px rgb(255 255 255 / ${selected ? 0.98 : 0.82}), inset 0 0 22px rgb(255 255 255 / 0.32)`;
  const outer = `0 0 ${16 + 26 * glow}px ${rgba(glow > 0.05 ? "var(--tc-ff1f4f)" : tint.deep, 0.35 + 0.35 * glow)}`;
  const glass = (background: string): CSSProperties =>
    dashed
      ? {
          background: "rgb(255 255 255 / 0.2)",
          border: `1.5px dashed ${rgba(tint.deep, 0.85)}`,
        }
      : { background, boxShadow: edges };
  return (
    <div
      className="absolute top-0 left-0 [transform-style:preserve-3d]"
      style={{ transform: `translate3d(0, ${-h / 2}px, 0)` }}
    >
      {/* Coloured light on the platform under the block. */}
      <div
        style={face(
          w * 1.9,
          d * 1.9,
          `translateY(${h / 2 - 0.5}px) rotateX(90deg)`,
          {
            background: `radial-gradient(closest-side, ${rgba(tint.deep, dashed ? 0.12 : 0.55)}, ${rgba(tint.light, 0.18)} 60%, transparent)`,
          },
        )}
      />
      <div
        style={face(
          w,
          h,
          `rotateY(180deg) translateZ(${d / 2}px)`,
          glass(
            `linear-gradient(${rgba(tint.light, 0.45)}, ${rgba(tint.deep, 0.6)})`,
          ),
        )}
      />
      <div
        style={face(
          d,
          h,
          `rotateY(-90deg) translateZ(${w / 2}px)`,
          glass(
            `linear-gradient(${rgba(tint.light, 0.5)}, ${rgba(tint.deep, 0.7)})`,
          ),
        )}
      />
      <div
        style={face(
          d,
          h,
          `rotateY(90deg) translateZ(${w / 2}px)`,
          glass(
            `${TILES}, linear-gradient(170deg, ${rgba(tint.light, 0.82)}, ${rgba(tint.deep, 0.92)})`,
          ),
        )}
      />
      <div
        style={face(
          w,
          d,
          `rotateX(90deg) translateZ(${h / 2}px)`,
          glass(
            `${TILES}, linear-gradient(160deg, rgb(255 255 255 / 0.55), ${rgba(tint.light, 0.7)} 55%, ${rgba(tint.deep, 0.55)})`,
          ),
        )}
      />
      <div
        className="flex flex-col items-center justify-center text-center text-white"
        style={face(w, h, `translateZ(${d / 2}px)`, {
          ...glass(
            `${TILES}, linear-gradient(180deg, ${rgba(tint.light, 0.88)}, ${rgba(tint.deep, 0.95)})`,
          ),
          ...(dashed ? {} : { boxShadow: `${edges}, ${outer}` }),
        })}
      >
        {children}
      </div>
    </div>
  );
}

export default function Cubes({
  blocks,
  layers,
  selected,
  onSelect,
  zoom,
  onZoom,
  reset,
  turn,
  reducedMotion,
  liquidity,
  protocol,
}: {
  blocks: Block[];
  layers: Layers;
  selected: string | null;
  onSelect: (id: string) => void;
  zoom: number;
  onZoom: (z: number) => void;
  reset: number;
  turn: number;
  reducedMotion: boolean;
  liquidity: { label: string; share: number } | null;
  protocol: { label: string; share: number } | null;
}) {
  const [view, setView] = useState({ ...VIEW, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{
    x: number;
    y: number;
    moved: number;
    pan: boolean;
  } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  // The scene is laid out for the designed 1,046 px stage; narrower ones shrink it.
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const measure = () =>
      setFit(Math.max(0.36, Math.min(1, el.clientWidth / 840)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (reset) setView({ ...VIEW, x: 0, y: 0 });
  }, [reset]);
  useEffect(() => {
    if (turn) setView((v) => ({ ...v, yaw: v.yaw + 90 }));
  }, [turn]);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const z = zoomRef.current * (e.deltaY < 0 ? 1.08 : 1 / 1.08);
      onZoom(Math.min(1.6, Math.max(0.6, z)));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [onZoom]);

  const down = (e: PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, moved: 0, pan: e.shiftKey };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    d.moved += Math.abs(dx) + Math.abs(dy);
    if (d.moved <= 4) return;
    if (!dragging) {
      setDragging(true);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    setView((v) =>
      d.pan
        ? { ...v, x: v.x + dx, y: v.y + dy }
        : {
            ...v,
            yaw: v.yaw + dx * 0.4,
            pitch: Math.min(-4, Math.max(-60, v.pitch - dy * 0.3)),
          },
    );
  };
  const up = () => {
    drag.current = null;
    // The click that ends a drag must not select a block.
    setTimeout(() => setDragging(false), 0);
  };

  const top = blocks[0]?.share ?? 0;
  const ease = reducedMotion || dragging ? "none" : "transform 0.45s ease";
  const ghost = (
    g: { label: string; share: number } | null,
    x: number,
    key: string,
  ) =>
    g ? (
      <div
        key={key}
        data-ghost={key}
        className="absolute top-0 left-0 [transform-style:preserve-3d]"
        style={{ transform: `translate3d(${x}px, 0, -170px)` }}
      >
        <Glass
          w={96}
          d={96}
          h={40 + 170 * Math.min(1, g.share)}
          tint={{ light: "#ffffff", deep: "var(--tc-d6385f)" }}
          glow={0}
          dashed
        >
          <span className="rounded-[6px] bg-white/90 px-[6px] text-[13px] text-[color:var(--tc-2a0d14)]">
            {g.label}
          </span>
        </Glass>
      </div>
    ) : null;

  return (
    <div
      ref={area}
      className={cn(
        "absolute inset-0 touch-none overflow-hidden select-none",
        dragging ? "cursor-grabbing" : "cursor-grab",
      )}
      style={{ perspective: "1900px", perspectiveOrigin: "50% 30%" }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <div
        className="absolute top-[74%] left-1/2 [transform-style:preserve-3d]"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${zoom * 0.76 * fit}) rotateX(${view.pitch}deg) rotateY(${view.yaw}deg)`,
          transition: ease,
        }}
      >
        {/* The glass platform: a thick slab with a glowing rim. */}
        <div
          className="absolute top-0 left-0 [transform-style:preserve-3d]"
          style={{ transform: "translate3d(0, 0, 40px)" }}
        >
          <div
            style={face(900, 400, "translateY(26px) rotateX(90deg)", {
              borderRadius: 70,
              background:
                "color-mix(in oklab,var(--tc-f478a0) 35%,transparent)",
              boxShadow:
                "0 0 60px color-mix(in oklab,var(--tc-f04682) 45%,transparent)",
            })}
          />
          {[6, 12, 18, 24].map((y) => (
            <div
              key={y}
              style={face(900, 400, `translateY(${y}px) rotateX(90deg)`, {
                borderRadius: 70,
                boxShadow: `inset 0 0 0 ${y === 24 ? 3 : 1.5}px rgb(255 140 180 / ${0.55 - y / 80})`,
              })}
            />
          ))}
          <div
            style={face(900, 400, "rotateX(90deg)", {
              borderRadius: 70,
              background:
                "linear-gradient(90deg, transparent 19.6%, rgb(255 255 255 / 0.22) 20%, transparent 20.4%, transparent 39.6%, rgb(255 255 255 / 0.22) 40%, transparent 40.4%, transparent 59.6%, rgb(255 255 255 / 0.22) 60%, transparent 60.4%, transparent 79.6%, rgb(255 255 255 / 0.22) 80%, transparent 80.4%), linear-gradient(180deg, transparent 32.8%, rgb(255 255 255 / 0.22) 33.3%, transparent 33.8%, transparent 65.8%, rgb(255 255 255 / 0.22) 66.3%, transparent 66.8%), radial-gradient(ellipse at 50% 45%, color-mix(in oklab,var(--tc-ffecf3) 92%,transparent), color-mix(in oklab,var(--tc-ffc8dc) 78%,transparent) 62%, color-mix(in oklab,var(--tc-faa0c0) 72%,transparent))",
              boxShadow:
                "inset 0 0 0 2.5px rgb(255 255 255 / 0.95), inset 0 0 0 5px color-mix(in oklab,var(--tc-ff96ba) 60%,transparent), inset 0 0 50px rgb(255 255 255 / 0.55), 0 0 26px color-mix(in oklab,var(--tc-ff6ea0) 60%,transparent)",
            })}
          />
        </div>
        {blocks.slice(0, SLOTS.length).map((b, i) => {
          const rel = top > 0 ? b.share / top : 0;
          const w = Math.max(124, 262 * Math.sqrt(rel));
          const h = w * 0.72;
          const d = w * 0.82;
          const [x, z] = SLOTS[i] ?? [0, 0];
          const tint = GLASS[i % GLASS.length] ?? GLASS[0];
          const glow = layers.heatmap ? Math.min(1, b.risk) : 0;
          const slab = layers.collateral && b.collateral > 0;
          const big = Math.max(17, Math.min(31, w * 0.118));
          return (
            <div
              key={b.id}
              className="absolute top-0 left-0 [transform-style:preserve-3d]"
              style={{ transform: `translate3d(${x}px, 0, ${z}px)` }}
            >
              {slab ? (
                <div
                  className="absolute top-0 left-0 [transform-style:preserve-3d]"
                  data-collateral={b.id}
                >
                  <Glass
                    w={w + 22 + 36 * Math.min(1, b.collateral * 3)}
                    d={d + 22 + 36 * Math.min(1, b.collateral * 3)}
                    h={10}
                    tint={{ light: "#ffffff", deep: "var(--tc-f7a8c2)" }}
                    glow={0}
                  />
                </div>
              ) : null}
              {layers.positions ? (
                <div
                  className="absolute top-0 left-0 [transform-style:preserve-3d]"
                  style={{ transform: `translateY(${slab ? -10 : 0}px)` }}
                >
                  <Glass
                    w={w}
                    d={d}
                    h={h}
                    tint={tint}
                    glow={glow}
                    selected={b.id === selected}
                  >
                    <button
                      type="button"
                      data-cube={b.id}
                      aria-pressed={b.id === selected}
                      onClick={() => {
                        if (!dragging) onSelect(b.id);
                      }}
                      className="flex size-full flex-col items-center justify-center leading-[1.12] [text-shadow:0_1px_3px_color-mix(in_oklab,var(--tc-460014)_35%,transparent)] focus-visible:outline-3 focus-visible:outline-offset-[-4px] focus-visible:outline-white"
                    >
                      <span className="font-bold" style={{ fontSize: big }}>
                        {b.label}
                      </span>
                      <span className="font-bold" style={{ fontSize: big }}>
                        {(b.share * 100).toFixed(1)}%
                      </span>
                      <span
                        className="mt-[2px] font-medium"
                        style={{ fontSize: Math.max(12.5, big * 0.56) }}
                      >
                        {b.value}
                      </span>
                    </button>
                  </Glass>
                </div>
              ) : null}
            </div>
          );
        })}
        {layers.liquidity ? ghost(liquidity, -360, "liquidity") : null}
        {layers.protocol ? ghost(protocol, 370, "protocol") : null}
      </div>
    </div>
  );
}
