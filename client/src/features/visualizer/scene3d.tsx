import {
  AdaptiveDpr,
  Environment,
  Html,
  Lightformer,
  Line,
  OrbitControls,
} from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { memo, useEffect, useMemo, useRef } from "react";
import {
  ExtrudeGeometry,
  type Group,
  type Object3D,
  QuadraticBezierCurve3,
  Quaternion,
  Shape,
  Vector3,
} from "three";
import { holdRestfulMotion } from "../../lib/rest-motion";
import {
  amountText,
  endpoint,
  type Flow,
  type SceneModel,
  STATE_COLOR,
  STATE_LABEL,
} from "./model";

const FLOW_COLOR: Record<Flow["kind"], string> = {
  locked: "#d0143c",
  owed: "#4f46e5",
  settled: "#1f9d45",
  scenario: "#d97706",
};
/** Protection reserves flow in green, as the protectors are drawn. */
const flowColor = (flow: Flow) =>
  flow.id.startsWith("reserve-") && flow.kind !== "scenario"
    ? "#7aa63a"
    : FLOW_COLOR[flow.kind];
const ROLE_COLOR = {
  borrower: "#e3203f",
  lender: "#1f5fe0",
  protector: "#3c9a2e",
} as const;
/** Seconds a flow highlight animates after a change (not with reduced motion). */
const PULSE_SECONDS = 1.2;

export type SceneStats = {
  frames: number;
  firstFrameMs: number | null;
};

const short = (hex: string) => `${hex.slice(0, 4)}…${hex.slice(-6)}`;

/** A text tag in the scene (decorative: the panel beside it lists the same). */
function Tag({
  title,
  sub,
  tone = "#2a0d14",
  pill = false,
  subTone = "#5a464e",
  dot,
}: {
  dot?: string;
  title: string;
  sub?: string;
  tone?: string;
  pill?: boolean;
  subTone?: string;
}) {
  return (
    <Html center distanceFactor={10.5} zIndexRange={[10, 0]}>
      <span
        aria-hidden="true"
        style={{
          display: "block",
          pointerEvents: "none",
          whiteSpace: "nowrap",
          textAlign: "center",
          color: tone,
          font: "700 14px/1.25 Inter, system-ui, sans-serif",
          ...(pill
            ? {
                background: "rgba(255,255,255,0.9)",
                borderRadius: 999,
                padding: "3px 10px",
                boxShadow: "0 3px 10px rgba(90,20,40,0.12)",
              }
            : { textShadow: "0 1px 2px rgba(255,255,255,0.9)" }),
        }}
      >
        {dot ? (
          <span
            style={{
              display: "inline-block",
              width: 8,
              height: 8,
              borderRadius: 99,
              background: dot,
              marginRight: 7,
              verticalAlign: 1,
            }}
          />
        ) : null}
        {title}
        {sub ? (
          <span
            style={{
              display: "block",
              fontWeight: 500,
              fontSize: 12,
              color: subTone,
            }}
          >
            {sub}
          </span>
        ) : null}
      </span>
    </Html>
  );
}

/** A white role glyph drawn on a sphere. */
function Glyph({
  kind,
  size = 30,
}: {
  kind: "borrower" | "lender" | "protector" | "core";
  size?: number;
}) {
  return (
    <Html center distanceFactor={10.5} zIndexRange={[10, 0]}>
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ pointerEvents: "none", display: "block" }}
      >
        {kind === "core" ? (
          <>
            <path d="M12 3l9 4.5-9 4.5-9-4.5z" fill="rgba(255,255,255,0.35)" />
            <path d="M3 12l9 4.5 9-4.5" />
            <path d="M3 16.5L12 21l9-4.5" />
          </>
        ) : kind === "protector" ? (
          <>
            <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
            <path d="M9 12l2 2 4-4" />
          </>
        ) : (
          <>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
          </>
        )}
      </svg>
    </Html>
  );
}

/** A hexagonal block, bevelled, standing with a corner to the front. */
function hexBlock(): ExtrudeGeometry {
  const shape = new Shape();
  for (let i = 0; i < 6; i += 1) {
    const a = Math.PI / 2 + (Math.PI / 3) * i;
    const x = Math.cos(a) * 1.2;
    const y = Math.sin(a) * 1.2;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const g = new ExtrudeGeometry(shape, {
    depth: 0.62,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 4,
  });
  g.translate(0, 0, -0.31);
  // Stand it up: the extrusion becomes its height.
  g.rotateX(-Math.PI / 2);
  return g;
}

function StateNode({ model }: { model: SceneModel }) {
  const closed = model.status === "closed";
  const geometry = useMemo(hexBlock, []);
  return (
    <group
      name={`state:${model.loanId}`}
      userData={{
        kind: "state",
        id: "agreement",
        state: model.state,
        version: model.version,
        lastTx: model.lastTx,
        status: model.status,
      }}
    >
      <group rotation={[0.52, 0, 0]}>
        {/* A lighter top face, as light catches it. */}
        <mesh position={[0, 0.455, 0]}>
          <cylinderGeometry args={[1.16, 1.16, 0.02, 6]} />
          <meshStandardMaterial
            color="#e4476d"
            roughness={0.14}
            envMapIntensity={1.2}
            transparent={closed}
            opacity={closed ? 0.55 : 1}
          />
        </mesh>
        <mesh geometry={geometry}>
          <meshStandardMaterial
            color="#c3123b"
            roughness={0.16}
            metalness={0.05}
            envMapIntensity={1.15}
            transparent={closed}
            opacity={closed ? 0.55 : 1}
          />
        </mesh>
      </group>
      <group position={[0, 0.5, 0.25]}>
        <Glyph kind="core" size={36} />
      </group>
      <group position={[0, -0.32, 1.2]}>
        <Tag title="Agreement" sub="(Core)" tone="#ffffff" subTone="#ffe4ec" />
      </group>
      <group position={[0, -1.32, 1.1]}>
        <Tag
          title={STATE_LABEL[model.state]}
          dot={STATE_COLOR[model.state]}
          tone="#1f3a2a"
          pill
        />
      </group>
    </group>
  );
}

/** A glossy glass sphere with its soft halo. */
function Ball({ color, radius = 0.62 }: { color: string; radius?: number }) {
  return (
    <>
      <mesh>
        <sphereGeometry args={[radius, 40, 28]} />
        <meshStandardMaterial
          color={color}
          roughness={0.12}
          metalness={0.05}
          envMapIntensity={1.3}
        />
      </mesh>
      <mesh scale={1.1}>
        <sphereGeometry args={[radius, 32, 20]} />
        <meshStandardMaterial
          color="#ffffff"
          transparent
          opacity={0.16}
          roughness={0.1}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}

function ActorNode({
  actor,
  caption,
}: {
  actor: SceneModel["actors"][number];
  caption: string | undefined;
}) {
  const above = actor.role === "protector";
  return (
    <group
      position={actor.position}
      name={`actor:${actor.id}`}
      userData={{ kind: "actor", id: actor.id, key: actor.key }}
    >
      <Ball color={ROLE_COLOR[actor.role]} />
      <Glyph kind={actor.role} size={32} />
      <group position={[0, above ? 1.08 : -1.12, 0]}>
        <Tag
          title={actor.label}
          sub={above ? caption : `(${short(actor.key)})`}
        />
      </group>
    </group>
  );
}

/** The ADA collateral on its pink glass pedestal under the agreement. */
function Platform({ model }: { model: SceneModel }) {
  const locked = model.status === "active";
  return (
    <group position={[0, -3.35, 0]}>
      <group rotation={[0.22, 0, 0]}>
        <mesh position={[0, -0.18, 0]}>
          <cylinderGeometry args={[2.6, 2.75, 0.36, 64]} />
          <meshStandardMaterial
            color="#f1aac2"
            roughness={0.18}
            transparent
            opacity={0.62}
            envMapIntensity={1.2}
          />
        </mesh>
        <mesh position={[0, 0.08, 0]}>
          <cylinderGeometry args={[2.05, 2.2, 0.18, 64]} />
          <meshStandardMaterial
            color="#f9d3e1"
            roughness={0.12}
            transparent
            opacity={0.8}
            envMapIntensity={1.2}
          />
        </mesh>
        {[2.6, 2.15, 1.4].map((r) => (
          <mesh
            key={r}
            position={[0, r > 2.5 ? 0 : 0.18, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <torusGeometry args={[r, 0.022, 8, 96]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.85} />
          </mesh>
        ))}
        <mesh position={[0, 0.19, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[1.4, 64]} />
          <meshBasicMaterial color="#ffd9e6" transparent opacity={0.7} />
        </mesh>
      </group>
      {locked ? (
        <>
          <group position={[0, 0.85, 0.25]}>
            <mesh>
              <sphereGeometry args={[0.46, 40, 28]} />
              <meshStandardMaterial
                color="#8b5cf6"
                roughness={0.15}
                emissive="#7c3aed"
                emissiveIntensity={0.45}
                envMapIntensity={1.2}
              />
            </mesh>
            <mesh scale={1.45}>
              <sphereGeometry args={[0.46, 32, 20]} />
              <meshBasicMaterial
                color="#c4b5fd"
                transparent
                opacity={0.22}
                depthWrite={false}
              />
            </mesh>
            <AdaMark />
          </group>
          <group position={[0, -0.05, 1.3]}>
            <Tag
              title="ADA Collateral"
              sub={`${amountText({ asset: "ADA", amount: model.collateralLovelace })} (locked)`}
            />
          </group>
        </>
      ) : null}
    </group>
  );
}

/** A white dotted starburst on the collateral orb. */
function AdaMark() {
  const dots: { x: number; y: number; r: number }[] = [];
  for (const [ring, count, r] of [
    [3.2, 6, 1.5],
    [6.2, 12, 1.25],
    [9, 12, 0.95],
  ] as const)
    for (let i = 0; i < count; i += 1) {
      const a = (Math.PI * 2 * i) / count + (ring > 6 ? Math.PI / count : 0);
      dots.push({ x: 12 + Math.cos(a) * ring, y: 12 + Math.sin(a) * ring, r });
    }
  return (
    <Html center distanceFactor={10.5} zIndexRange={[10, 0]}>
      <svg
        aria-hidden="true"
        width="34"
        height="34"
        viewBox="0 0 24 24"
        style={{ pointerEvents: "none", display: "block" }}
      >
        {dots.map((d) => (
          <circle
            key={`${d.x.toFixed(2)}-${d.y.toFixed(2)}`}
            cx={d.x}
            cy={d.y}
            r={d.r}
            fill="#fff"
          />
        ))}
      </svg>
    </Html>
  );
}

const CAPTION = (flow: Flow): string =>
  flow.kind === "scenario"
    ? "if defaulted"
    : flow.id === "collateral"
      ? "collateral"
      : flow.id === "debt"
        ? flow.kind === "owed"
          ? "owed to lender"
          : "repaid"
        : "reserve";

function FlowLine({
  model,
  flow,
  index,
  pulse,
}: {
  model: SceneModel;
  flow: Flow;
  index: number;
  pulse: React.RefObject<number>;
}) {
  const from = endpoint(model, flow.from);
  const to = endpoint(model, flow.to);
  // Parallel flows between the same endpoints are offset in depth.
  const z = (index % 3) * 0.25 - 0.25;
  // Reserves curve in from above; the other flows run straight.
  const bend = flow.id.startsWith("reserve-") ? 0.55 : 0;
  const { curve, points, b, mid, arrow } = useMemo(() => {
    const start = new Vector3(from[0], from[1], from[2] + z);
    const end = new Vector3(to[0], to[1], to[2] + z);
    const dir = end.clone().sub(start).normalize();
    // Lines start and end at the surfaces, not the centres.
    start.addScaledVector(dir, flow.from === "agreement" ? 1.2 : 0.74);
    end.addScaledVector(dir, -(flow.to === "agreement" ? 1.25 : 0.8));
    const side = new Vector3(-dir.y, dir.x, 0).multiplyScalar(
      bend * (start.x > end.x ? -1 : 1),
    );
    const control = start.clone().add(end).multiplyScalar(0.5).add(side);
    const curve = new QuadraticBezierCurve3(start, control, end);
    const tip = curve.getTangent(1).normalize();
    // The line stops short of the tip so the arrowhead caps it.
    const lineEnd = end.clone().addScaledVector(tip, -0.18);
    const drawn = new QuadraticBezierCurve3(start, control, lineEnd);
    return {
      curve,
      points: drawn
        .getPoints(bend ? 24 : 1)
        .map((p) => p.toArray() as [number, number, number]),
      // The cone's centre sits half its height back from the tip.
      b: end.clone().addScaledVector(tip, -0.17).toArray() as [
        number,
        number,
        number,
      ],
      mid: [(start.x + end.x) / 2, (start.y + end.y) / 2 + 0.4, z] as [
        number,
        number,
        number,
      ],
      arrow: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), tip),
    };
  }, [from, to, z, flow.from, flow.to, bend]);
  const dot = useRef<Group>(null);
  useFrame(() => {
    const t = pulse.current;
    if (!dot.current) return;
    // Shown by scale, not visibility, so its shader compiles with the rest.
    const on = t >= 0 && t <= 1;
    dot.current.scale.setScalar(on ? 1 : 0);
    if (on) dot.current.position.copy(curve.getPoint(t));
  });
  const color = flowColor(flow);
  return (
    <group
      name={`flow:${flow.id}`}
      userData={{
        kind: "flow",
        id: flow.id,
        from: flow.from,
        to: flow.to,
        asset: flow.asset,
        amount: flow.amount,
        flowKind: flow.kind,
      }}
    >
      <Line
        points={points}
        color={color}
        lineWidth={flow.kind === "scenario" ? 2 : 3}
        dashed={flow.kind === "scenario"}
        dashSize={0.2}
        gapSize={0.12}
      />
      <mesh position={b} quaternion={arrow}>
        <coneGeometry args={[0.13, 0.34, 16]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <group ref={dot} scale={0}>
        <mesh>
          <sphereGeometry args={[0.1, 12, 8]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </group>
      {flow.id.startsWith("reserve-") && flow.kind === "locked" ? null : (
        <group position={mid}>
          <Tag
            title={`${flow.kind === "scenario" ? "Scenario: " : ""}${amountText(flow)}`}
            sub={`(${CAPTION(flow)})`}
          />
        </group>
      )}
    </group>
  );
}

/** Counts rendered frames and runs the short highlight pulse on demand. */
function Driver({
  pulse,
  reducedMotion,
  onFrame,
  revision,
}: {
  pulse: React.RefObject<number>;
  reducedMotion: boolean;
  onFrame: () => void;
  revision: string;
}) {
  const started = useRef(0);
  const { invalidate: redraw } = useThree();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new revision restarts the pulse
  useEffect(() => {
    if (reducedMotion) {
      pulse.current = -1;
      redraw();
      return;
    }
    started.current = performance.now();
    pulse.current = 0;
    redraw();
  }, [revision, reducedMotion, pulse, redraw]);
  useFrame(() => {
    onFrame();
    if (pulse.current < 0) return;
    const t = (performance.now() - started.current) / (PULSE_SECONDS * 1000);
    if (t >= 1) {
      pulse.current = -1;
      redraw();
    } else {
      pulse.current = t;
      redraw();
    }
  });
  return null;
}

/** Publishes the rendered scene graph so tests can compare it with the 2D. */
function Probe({
  revision,
  onGraph,
}: {
  revision: string;
  onGraph: (graph: Record<string, unknown>[]) => void;
}) {
  const scene = useThree((s) => s.scene);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read the graph whenever the model changes
  useEffect(() => {
    const graph: Record<string, unknown>[] = [];
    scene.traverse((o: Object3D) => {
      if (o.userData?.kind) graph.push({ name: o.name, ...o.userData });
    });
    onGraph(graph);
  }, [scene, revision, onGraph]);
  return null;
}

function Scene3D({
  model,
  reducedMotion,
  onStats,
  onGraph,
  probe,
}: {
  model: SceneModel;
  reducedMotion: boolean;
  onStats: (stats: SceneStats) => void;
  onGraph: (graph: Record<string, unknown>[]) => void;
  probe: boolean;
}) {
  const pulse = useRef(-1);
  const frames = useRef(0);
  const mounted = useRef(performance.now());
  const first = useRef<number | null>(null);
  const revision = useMemo(
    () =>
      `${model.loanId}:${model.version}:${model.mode}:${model.flows.length}`,
    [model],
  );
  // While a 3D scene is open the decorative page motion rests, so the
  // scene has the frame budget to itself (styles/motion.css).
  useEffect(holdRestfulMotion, []);
  const onFrame = () => {
    frames.current += 1;
    if (first.current === null) {
      first.current = performance.now() - mounted.current;
      performance.mark("shield-scene-first-frame");
    }
    onStats({ frames: frames.current, firstFrameMs: first.current });
  };
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ position: [0, 0.1, 12.2], fov: 42 }}
      gl={{ antialias: true, powerPreference: "low-power" }}
      onCreated={({ gl, scene, camera }) => {
        // Shader error checks make the page wait on the GPU for every
        // compile; the shipped build skips them, as three.js advises.
        if (import.meta.env.PROD) gl.debug.checkShaderErrors = false;
        // Compile every shader now, not mid-animation.
        gl.compile(scene, camera);
        if (probe)
          (window as unknown as { __shieldGl?: unknown }).__shieldGl =
            gl.getContext();
      }}
      aria-hidden="true"
    >
      <AdaptiveDpr pixelated />
      {/* A small studio made of light panels (generated, not downloaded)
          gives the glass its reflections; it renders once. */}
      <Environment resolution={64} frames={1}>
        <Lightformer intensity={2.2} position={[0, 5, 4]} scale={[10, 3, 1]} />
        <Lightformer
          intensity={1.2}
          position={[-6, 1, 3]}
          scale={[3, 6, 1]}
          color="#ffd6e2"
        />
        <Lightformer
          intensity={1.2}
          position={[6, 1, 3]}
          scale={[3, 6, 1]}
          color="#ffffff"
        />
        <Lightformer
          intensity={0.6}
          position={[0, -5, 2]}
          scale={[10, 2, 1]}
          color="#ffc2d4"
        />
      </Environment>
      <ambientLight intensity={0.45} />
      <directionalLight position={[4, 6, 6]} intensity={1.4} />
      <directionalLight
        position={[-5, 2, 4]}
        intensity={0.55}
        color="#ffd6e2"
      />
      <pointLight position={[0, -1, 5]} intensity={0.6} color="#ffe4ec" />
      <Platform model={model} />
      <StateNode model={model} />
      {model.actors.map((a) => (
        <ActorNode
          key={a.id}
          actor={a}
          caption={(() => {
            const f = model.flows.find(
              (x) => x.from === a.id && x.kind !== "scenario",
            );
            return f ? amountText(f) : undefined;
          })()}
        />
      ))}
      {model.flows.map((f, i) => (
        <FlowLine key={f.id} model={model} flow={f} index={i} pulse={pulse} />
      ))}
      <OrbitControls
        enablePan={false}
        target={[0, -0.35, 0]}
        minDistance={5}
        maxDistance={16}
        enableDamping={!reducedMotion}
      />
      <Driver
        pulse={pulse}
        reducedMotion={reducedMotion}
        onFrame={onFrame}
        revision={revision}
      />
      <Probe revision={revision} onGraph={onGraph} />
    </Canvas>
  );
}

/** Memoised: a page re-render with the same model never redraws the scene. */
export default memo(Scene3D);
