import {
  Box,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  Database,
  ExternalLink,
  FileText,
  Handshake,
  Info,
  Layers,
  LayoutList,
  Link2,
  type LucideIcon,
  Percent,
  ShieldCheck,
  Sparkles,
  UserRound,
  Zap,
} from "lucide-react";
import {
  Component,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { RetryPanel } from "../../components/status";
import { Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/preferences";
import { holdRestfulMotion } from "../../lib/rest-motion";
import { explorerLink, slotDate } from "../analytics/model";
import { TICKER } from "../dashboard/parts";
import { type LoanView, short, useChainNow, useLoan } from "../loans/model";
import { duration, rate, units } from "../market/model";
import {
  amountText,
  endpoint,
  type SceneModel,
  STATE_LABEL,
  sceneModel,
  type TimelineEntry,
  webglAvailable,
} from "./model";
import type { SceneStats } from "./scene3d";

const Scene3D = lazy(() => import("./scene3d"));

class SceneBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/* --------------------------------------------------------------- helpers */

/** A chain time as "YYYY-MM-DD HH:MM UTC". */
const when = (ms: string) =>
  `${new Date(Number(ms)).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const ada = (lovelace: string | bigint) =>
  `${(Number(BigInt(lovelace)) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} ADA`;
const refShort = (ref: string) => {
  const [tx = "", ix = "0"] = ref.split("#");
  return `${short(tx)}#${ix}`;
};

const GOOD = new Set<SceneModel["state"]>([
  "active",
  "partial",
  "assigned",
  "repaid",
]);

function StatePill({
  state,
  className,
}: {
  state: SceneModel["state"];
  className?: string;
}) {
  const tone =
    state === "defaulted"
      ? "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-c4142f)]"
      : state === "refinanced"
        ? "bg-[#fdebc9] text-[#8a5200]"
        : "bg-[#dcf3e2] text-[#17702f]";
  return (
    <span
      className={cn(
        "inline-flex h-[24px] items-center gap-[6px] rounded-full px-[10px] text-[12.5px] font-semibold whitespace-nowrap",
        tone,
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-[7px] rounded-full",
          GOOD.has(state)
            ? "bg-[#1f9d45]"
            : state === "defaulted"
              ? "bg-[color:var(--tc-c4142f)]"
              : "bg-[#c27803]",
        )}
      />
      {STATE_LABEL[state]}
    </span>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        });
      }}
      className="grid size-[22px] shrink-0 place-items-center rounded-[6px] text-[color:var(--tc-c4142f)] hover:bg-white/80"
    >
      {copied ? (
        <Check aria-hidden className="size-[14px]" />
      ) : (
        <Copy aria-hidden className="size-[14px]" />
      )}
    </button>
  );
}

const linkText =
  "font-semibold text-[color:var(--tc-c4142f)] hover:underline focus-visible:underline";

/** A panel in the screen's glass, sized for one-screen layouts. */
function Panel({
  title,
  icon: Icon,
  id,
  aside,
  className,
  children,
}: {
  title: ReactNode;
  icon: LucideIcon;
  id: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "dash-glass relative flex min-w-0 flex-col rounded-[18px] px-[18px] pt-[14px] pb-[14px]",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <h2
          id={id}
          className="flex min-w-0 flex-1 items-center gap-[8px] text-[17px] leading-[24px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
        >
          <Icon
            aria-hidden="true"
            strokeWidth={2}
            className="size-[20px] shrink-0 text-[color:var(--tc-c4142f)]"
          />
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Label and value rows: one line each, values right-aligned. */
function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="figures mt-[8px] flex flex-col">
      {rows.map(([k, v]) => (
        <div
          key={k}
          className="flex min-h-[30px] items-center justify-between gap-3 border-b border-[color:var(--tc-f0e2e8)] py-[4px] last:border-b-0"
        >
          <dt className="shrink-0 text-[13.5px] whitespace-nowrap text-[color:var(--tc-5a464e)]">
            {k}
          </dt>
          <dd className="flex min-w-0 items-center justify-end gap-[4px] text-right text-[13.5px] font-semibold text-[color:var(--tc-2a0d14)]">
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Key({ value, label }: { value: string; label: string }) {
  return (
    <>
      <span className="truncate font-mono text-[13px]">{short(value)}</span>
      <CopyButton value={value} label={label} />
    </>
  );
}

function Tile({
  icon: Icon,
  label,
  value,
  unit,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  unit?: string;
}) {
  return (
    <div className="dash-glass relative flex min-w-0 items-center gap-[12px] rounded-[16px] px-[14px] py-[11px]">
      <Icon
        aria-hidden="true"
        strokeWidth={1.8}
        className="size-[28px] shrink-0 text-[color:var(--tc-c4142f)]"
      />
      <div className="min-w-0">
        <p className="truncate text-[12.5px] text-[color:var(--tc-3a2a31)]">
          {label}
        </p>
        <p className="figures truncate text-[16px] leading-[22px] font-bold text-[color:var(--tc-2a0d14)] 2xl:text-[18px] 2xl:leading-[24px]">
          {value}
          {unit ? (
            <span className="ml-[4px] text-[12px] font-medium text-[color:var(--tc-5a464e)]">
              {unit}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
}

function Mini({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-[10px] rounded-[13px] border border-white/80 bg-white/60 px-[12px] py-[9px]">
      <Icon
        aria-hidden="true"
        strokeWidth={1.8}
        className="size-[22px] shrink-0 text-[color:var(--tc-c4142f)]"
      />
      <div className="min-w-0">
        <p className="truncate text-[12px] text-[color:var(--tc-3a2a31)]">
          {label}
        </p>
        <div className="figures truncate text-[15.5px] font-bold text-[color:var(--tc-2a0d14)]">
          {value}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- timeline */

function describe(t: TimelineEntry): string {
  switch (t.detail) {
    case "PartialTag":
      return "Part of the debt repaid.";
    case "RepayTag":
      return "Debt repaid in full; collateral returned.";
    case "DefaultTag":
      return "Collateral and reserves claimed by the lender.";
    case "RefinanceTag":
      return "Moved into a new agreement.";
    case "AssignLenderTag":
    case "AssignProtectorTag":
      return "Position transferred to a new holder.";
  }
  return t.action === "agreement-created"
    ? "Agreement created and collateral locked."
    : t.action === "agreement-closed"
      ? "Agreement settled."
      : "Agreement state updated.";
}

function Timeline({
  model,
  network,
  maturityMs,
}: {
  model: SceneModel;
  network?: string;
  maturityMs: string;
}) {
  const open = model.status === "active";
  return (
    <ol className="relative mt-[10px] flex flex-col" data-testid="timeline">
      {model.timeline.map((t, i) => {
        const href = explorerLink(network, "transaction", t.txHash);
        const line = i < model.timeline.length - 1 || open;
        return (
          <li
            key={`${t.txHash}-${t.action}`}
            data-timeline={t.txHash}
            data-detail={t.detail ?? ""}
            className="relative flex gap-[12px] pb-[12px]"
          >
            {line ? (
              <span
                aria-hidden="true"
                className="absolute top-[24px] bottom-0 left-[10px] w-[2px] bg-[color:var(--tc-f0cedc)]"
              />
            ) : null}
            <span className="relative grid size-[22px] shrink-0 place-items-center rounded-full bg-[#1f9d45] text-white shadow-[0_2px_6px_rgb(31_157_69/0.35)]">
              <Check aria-hidden strokeWidth={3} className="size-[13px]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] leading-[19px] font-semibold text-[color:var(--tc-2a0d14)]">
                {t.label}
                {t.version !== null ? (
                  <span className="font-medium text-[color:var(--tc-5a464e)]">
                    {" "}
                    — v{t.version}
                  </span>
                ) : null}
              </p>
              <p className="figures text-[12px] leading-[16px] text-[color:var(--tc-5a464e)]">
                {slotDate(t.slot)} UTC
              </p>
              <p className="figures flex flex-wrap items-center gap-x-[6px] text-[12px] leading-[16px] text-[color:var(--tc-5a464e)]">
                Block {t.blockHeight.toLocaleString("en-US")} ·
                <Link to={`/app/explorer?q=${t.txHash}`} className={linkText}>
                  {short(t.txHash)}
                </Link>
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${short(t.txHash)} on Cardanoscan (Preprod)`}
                    className="text-[color:var(--tc-c4142f)]"
                  >
                    <ExternalLink aria-hidden className="size-[12px]" />
                  </a>
                ) : null}
              </p>
              <p className="text-[12px] leading-[16px] text-[color:var(--tc-3a2a31)]">
                {describe(t)}
              </p>
            </div>
          </li>
        );
      })}
      {open ? (
        <li className="relative flex gap-[12px]">
          <span className="grid size-[22px] shrink-0 place-items-center rounded-full border-[2.5px] border-[color:var(--tc-c4142f)] bg-white" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-[8px] text-[14px] leading-[19px] font-semibold text-[color:var(--tc-2a0d14)]">
              Maturity
              <span className="rounded-full bg-[color:var(--tc-fbd9e3)] px-[8px] text-[11.5px] font-semibold text-[color:var(--tc-a3112e)]">
                upcoming
              </span>
            </p>
            <p className="figures text-[12px] leading-[16px] text-[color:var(--tc-5a464e)]">
              {when(maturityMs)}
            </p>
            <p className="text-[12px] leading-[16px] text-[color:var(--tc-3a2a31)]">
              Repayment due; after it the lender may claim.
            </p>
          </div>
        </li>
      ) : null}
    </ol>
  );
}

/* ---------------------------------------------------------- 2D drawings */

const ROLE_TONE = {
  borrower: "bg-[#e0294c]",
  lender: "bg-[#2f6fe4]",
  protector: "bg-[#3f9e4a]",
} as const;

/** The 2D drawing of the same model, shown when WebGL is missing. */
function Drawing({ model }: { model: SceneModel }) {
  const x = (v: number) => 200 + v * 50;
  const y = (v: number) => 170 - v * 50;
  const fill = { borrower: "#e0294c", lender: "#2f6fe4", protector: "#3f9e4a" };
  return (
    <svg
      viewBox="0 0 400 320"
      className="mx-auto h-full max-h-[420px] w-full max-w-xl"
      role="img"
      aria-labelledby="drawing-title"
    >
      <title id="drawing-title">
        Agreement {short(model.loanId)}: {STATE_LABEL[model.state]}, version{" "}
        {model.version}
      </title>
      <defs>
        <marker
          id="arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#8a0f2a" />
        </marker>
      </defs>
      {model.flows.map((f, i) => {
        const a = endpoint(model, f.from);
        const b = endpoint(model, f.to);
        const off = (i % 3) * 6 - 6;
        return (
          <line
            key={f.id}
            data-flow-line={f.id}
            x1={x(a[0]) + off}
            y1={y(a[1]) + off}
            x2={x(b[0]) + off}
            y2={y(b[1]) + off}
            stroke={f.kind === "scenario" ? "#d97706" : "#8a0f2a"}
            strokeDasharray={
              f.kind === "scenario" || f.kind === "owed" ? "5 4" : undefined
            }
            markerEnd="url(#arrow)"
          />
        );
      })}
      <polygon
        points={[0, 1, 2, 3, 4, 5]
          .map((k) => {
            const r = (Math.PI / 3) * k + Math.PI / 6;
            return `${x(0) + 34 * Math.cos(r)},${y(0) + 34 * Math.sin(r)}`;
          })
          .join(" ")}
        fill="#c8173f"
        opacity={model.status === "closed" ? 0.5 : 1}
      />
      <text x={x(0)} y={y(0) + 4} textAnchor="middle" fontSize="11" fill="#fff">
        v{model.version}
      </text>
      {model.actors.map((a) => (
        <g key={a.id}>
          <circle
            cx={x(a.position[0])}
            cy={y(a.position[1])}
            r="18"
            fill={fill[a.role]}
          />
          <text
            x={x(a.position[0])}
            y={y(a.position[1]) + 34}
            textAnchor="middle"
            fontSize="12"
            fill="#2a0d14"
          >
            {a.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

/**
 * The equivalent accessible diagram: every party and every flow of the
 * scene, as text, from the same model. Tabs choose which list shows.
 */
const ROW =
  "flex items-center gap-[9px] border-b border-[color:var(--tc-f0e2e8)] py-[5px] last:border-0";

function Diagram({ model }: { model: SceneModel }) {
  const [tab, setTab] = useState<"parties" | "flows">(
    model.mode === "scenario" ? "flows" : "parties",
  );
  useEffect(() => {
    setTab(model.mode === "scenario" ? "flows" : "parties");
  }, [model.mode]);
  const tabs = [
    ["parties", "Diagram"],
    ["flows", "Holdings & State"],
  ] as const;
  const of = (id: string) =>
    model.flows.find((f) => f.from === id && f.kind !== "scenario") ??
    model.flows.find((f) => f.to === id && f.kind !== "scenario");
  return (
    <figure
      data-testid="diagram"
      data-state={model.state}
      data-version={model.version}
      data-mode={model.mode}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div
        role="tablist"
        aria-label="Diagram view"
        className="grid grid-cols-2 gap-[4px] rounded-[12px] bg-white/60 p-[4px]"
      >
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => setTab(id)}
            className={cn(
              "h-[32px] rounded-[9px] text-[13.5px] font-semibold",
              tab === id
                ? "dash-accent text-white"
                : "text-[color:var(--tc-2a0d14)] hover:bg-white/80",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="panel-parties"
        aria-labelledby="tab-parties"
        hidden={tab !== "parties"}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling tab panel must take focus (WAI-ARIA tabs; axe scrollable-region-focusable)
        tabIndex={0}
        className="app-scroll mt-[8px] min-h-0 flex-1 overflow-y-auto"
      >
        <ul aria-label="Parties" className="flex flex-col">
          {model.actors.map((a) => {
            const f = of(a.id);
            return (
              <li
                key={a.id}
                data-actor={a.id}
                data-key={a.key}
                title={a.key}
                className={ROW}
              >
                <span
                  className={cn(
                    "grid size-[24px] shrink-0 place-items-center rounded-full text-white shadow-[inset_0_-3px_6px_rgb(0_0_0/0.2)]",
                    ROLE_TONE[a.role],
                  )}
                >
                  {a.role === "protector" ? (
                    <ShieldCheck aria-hidden className="size-[13px]" />
                  ) : (
                    <UserRound aria-hidden className="size-[13px]" />
                  )}
                </span>
                <span className="w-[82px] shrink-0 truncate text-[12.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                  {a.label}
                  <span className="sr-only"> {short(a.key)}</span>
                </span>
                {f ? (
                  <span className="figures min-w-0 flex-1 text-right text-[11.5px] leading-[14px] text-[color:var(--tc-3a2a31)]">
                    {f.label}:{" "}
                    <strong className="text-[color:var(--tc-2a0d14)]">
                      {amountText(f)}
                    </strong>
                  </span>
                ) : null}
              </li>
            );
          })}
          <li className={ROW}>
            <span className="dash-accent grid size-[24px] shrink-0 place-items-center rounded-full text-white">
              <Layers aria-hidden className="size-[13px]" />
            </span>
            <span className="w-[82px] shrink-0 text-[12.5px] leading-[15px] font-semibold text-[color:var(--tc-2a0d14)]">
              Agreement (Core)
            </span>
            <span className="min-w-0 flex-1 text-right text-[11.5px] leading-[14px] text-[color:var(--tc-3a2a31)]">
              Holds the collateral and reserves; enforces the terms
            </span>
          </li>
          {model.status === "active" ? (
            <li className={ROW}>
              <span className="grid size-[24px] shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_30%,#c4b5fd,#7c3aed)] text-white">
                <Sparkles aria-hidden className="size-[13px]" />
              </span>
              <span className="w-[82px] shrink-0 text-[12.5px] leading-[15px] font-semibold text-[color:var(--tc-2a0d14)]">
                ADA Collateral
              </span>
              <span className="figures min-w-0 flex-1 text-right text-[11.5px] leading-[14px] text-[color:var(--tc-3a2a31)]">
                Locked:{" "}
                <strong className="text-[color:var(--tc-2a0d14)]">
                  {amountText({
                    asset: "ADA",
                    amount: model.collateralLovelace,
                  })}
                </strong>
              </span>
            </li>
          ) : null}
        </ul>
      </div>
      <div
        role="tabpanel"
        id="panel-flows"
        aria-labelledby="tab-flows"
        hidden={tab !== "flows"}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling tab panel must take focus (WAI-ARIA tabs; axe scrollable-region-focusable)
        tabIndex={0}
        className="app-scroll mt-[8px] min-h-0 flex-1 overflow-y-auto"
      >
        <ul aria-label="Asset flows" className="flex flex-col">
          {model.flows.map((f) => (
            <li
              key={f.id}
              data-flow={f.id}
              data-from={f.from}
              data-to={f.to}
              data-asset={f.asset}
              data-amount={f.amount}
              data-kind={f.kind}
              className={cn(
                "flex items-baseline justify-between gap-3 border-b border-[color:var(--tc-f0e2e8)] py-[6px] text-[13px]",
                f.kind === "scenario" && "text-[#8a5200]",
              )}
            >
              <span className="min-w-0">
                {f.kind === "scenario" ? (
                  <strong>Scenario — not on chain: </strong>
                ) : null}
                {f.label}
              </span>
              <span className="figures shrink-0 font-semibold">
                {amountText(f)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

/** Its own component, so chain time arriving never re-renders the scene. */
function TimeLeft({ loan, as }: { loan: LoanView; as: "mini" | "text" }) {
  const now = useChainNow().data;
  const left =
    loan.status === "active" && now != null
      ? BigInt(loan.maturityMs) - BigInt(now)
      : null;
  const value =
    loan.status !== "active"
      ? "Closed"
      : left === null
        ? "—"
        : left > 0n
          ? duration(left.toString())
          : "Matured";
  return as === "mini" ? (
    <Mini icon={Clock} label="Time to maturity" value={value} />
  ) : (
    value
  );
}

/* ------------------------------------------------------------------ page */

/** Agreement detail with its contract visualizer (MCP F19). */
export default function VisualizerPage() {
  const { id } = useParams();
  // The page's own decoration rests too, for the scene or its 2D diagram.
  useEffect(holdRestfulMotion, []);
  const [search, setSearch] = useSearchParams();
  const scenario = search.get("view") === "scenario";
  const probe = search.get("probe") === "1";
  const loan = useLoan(id);
  const networkInfo = useNetworkInfo();
  const network = networkInfo.data?.network;
  const [webgl] = useState(webglAvailable);
  const [reducedMotion] = useState(prefersReducedMotion);
  const [graph, setGraph] = useState<Record<string, unknown>[]>([]);
  const [copied, setCopied] = useState(false);
  const stats = useRef<HTMLDivElement>(null);
  const onStats = useCallback((s: SceneStats) => {
    const el = stats.current;
    if (!el) return;
    el.dataset.frames = String(s.frames);
    if (s.firstFrameMs !== null)
      el.dataset.firstFrameMs = s.firstFrameMs.toFixed(1);
  }, []);
  const model = useMemo(
    () =>
      loan.data
        ? sceneModel(loan.data, scenario ? "scenario" : "verified")
        : null,
    [loan.data, scenario],
  );
  if (loan.isPending)
    return (
      <div className="flex flex-col gap-3 pt-[16px]" aria-busy>
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-20" />
        <Skeleton className="h-96" />
      </div>
    );
  if (loan.isError || !model || !loan.data)
    return (
      <RetryPanel
        title="This agreement could not be loaded"
        message={loan.error?.message ?? "Unknown agreement."}
        onRetry={() => void loan.refetch()}
      />
    );
  const l = loan.data.loan;
  const lastTx = explorerLink(network, "transaction", model.lastTx);
  const owed = BigInt(l.originalPrincipal) + BigInt(l.originalInterest);
  const remaining = BigInt(l.remainingDebt);
  const repaid = owed > remaining ? owed - remaining : 0n;
  const repaidPct = owed > 0n ? Number((repaid * 1000n) / owed) / 10 : 0;
  const reserves = l.protectors.reduce(
    (sum, x) => sum + BigInt(x.remainingReserve),
    0n,
  );
  const reserveParts =
    l.protectors.length > 1
      ? ` (${l.protectors.map((p) => BigInt(p.remainingReserve).toLocaleString("en-US")).join(" + ")})`
      : "";
  const cover =
    remaining > 0n ? rate(reserves.toString(), remaining.toString()) : "—";
  const termMs = (BigInt(l.maturityMs) - BigInt(l.startedAtMs)).toString();
  const [collTx = ""] = l.currentRef.split("#");
  const fallback = (
    <div className="flex h-full flex-col gap-3 p-[16px]">
      <p
        className="rounded-[12px] bg-white/70 p-3 text-[13.5px] text-[color:var(--tc-3a2a31)]"
        data-testid="webgl-fallback"
      >
        The 3D view needs WebGL, which this browser does not provide. This
        drawing and the diagram beside it show the same verified state and
        flows.
      </p>
      <div className="min-h-0 flex-1">
        <Drawing model={model} />
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-[14px] pb-[8px]">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-[8px] pt-[8px] text-[14px] text-[color:var(--tc-2a0d14)]"
      >
        <Box
          aria-hidden="true"
          strokeWidth={1.9}
          className="size-[18px] text-[color:var(--tc-c4142f)]"
        />
        <Link
          to={`/app/explorer?q=${model.loanId}`}
          className="font-medium hover:underline"
        >
          Explorer
        </Link>
        <ChevronRight aria-hidden className="size-[15px]" />
        <span aria-current="page">Agreement Detail</span>
      </nav>

      {/* Title, state and actions */}
      <header className="flex flex-wrap items-start gap-x-[16px] gap-y-[10px]">
        <span className="dash-accent grid size-[56px] shrink-0 place-items-center rounded-[16px] text-white">
          <FileText aria-hidden strokeWidth={1.8} className="size-[28px]" />
        </span>
        <div className="min-w-0 flex-1 basis-[340px]">
          <h1 className="text-[28px] leading-[32px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[23px]">
            Agreement
            <br />
            <span className="figures">{short(model.loanId)}</span>
          </h1>
          <div className="mt-[6px] flex flex-wrap items-center gap-x-[10px] gap-y-1">
            <StatePill state={model.state} />
          </div>
          <p className="mt-[5px] max-w-[460px] text-[13.5px] leading-[19px] text-[color:var(--tc-3a2a31)]">
            A fixed-term {TICKER} loan between a lender and a borrower, secured
            by ADA collateral on chain.
          </p>
          <p
            className="figures mt-[2px] text-[12px] text-[color:var(--tc-5a464e)]"
            data-testid="state-line"
          >
            Immutable state version {model.version} · confirmed{" "}
            {slotDate(model.confirmedSlot)} UTC
            {model.refinanceFrom ? (
              <>
                {" "}
                · refinanced from{" "}
                <Link
                  to={`/app/explorer/${model.refinanceFrom}`}
                  className={linkText}
                >
                  {short(model.refinanceFrom)}
                </Link>
              </>
            ) : null}
            {model.successor ? (
              <>
                {" "}
                · refinanced into{" "}
                <Link
                  to={`/app/explorer/${model.successor}`}
                  className={linkText}
                >
                  {short(model.successor)}
                </Link>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[10px]">
          {lastTx ? (
            <a
              href={lastTx}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-[40px] items-center gap-[7px] rounded-[13px] border-[1.5px] border-[color:var(--tc-c4142f)] bg-white/70 px-[15px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white"
            >
              View on Cardanoscan
              <ExternalLink aria-hidden className="size-[15px]" />
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(model.loanId).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              });
            }}
            className="dash-glass relative inline-flex h-[40px] items-center gap-[7px] rounded-[13px] px-[15px] text-[14px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white/80"
          >
            {copied ? (
              <Check aria-hidden className="size-[15px]" />
            ) : (
              <Copy aria-hidden className="size-[15px]" />
            )}
            {copied ? "Copied" : "Copy ID"}
          </button>
          <Link
            to={`/app/loans/${model.loanId}`}
            className="dash-accent relative inline-flex h-[40px] items-center gap-[7px] rounded-[13px] px-[16px] text-[14px] font-semibold text-white"
          >
            <LayoutList aria-hidden className="size-[16px]" />
            Agreement Page
          </Link>
        </div>
      </header>

      {/* Key terms */}
      <div className="grid grid-cols-2 gap-[10px] sm:grid-cols-3 sm:gap-[12px] xl:grid-cols-5">
        <Tile
          icon={Handshake}
          label="Agreement Type"
          value={l.lane === "native" ? "Lending" : "Lending · CIP-113"}
        />
        <Tile
          icon={Database}
          label="Principal Amount"
          value={units(l.originalPrincipal)}
        />
        <Tile
          icon={Percent}
          label="Interest"
          value={rate(l.originalInterest, l.originalPrincipal)}
          unit="fixed"
        />
        <Tile icon={CalendarDays} label="Duration" value={duration(termMs)} />
        <Tile
          icon={CalendarCheck}
          label="Maturity Date"
          value={when(l.maturityMs).slice(0, 10)}
        />
      </div>

      {/* Details, collateral, timeline */}
      <div className="grid gap-[12px] lg:grid-cols-2 xl:grid-cols-[1fr_0.92fr_1.05fr]">
        <Panel id="details-title" icon={FileText} title="Agreement Details">
          <Rows
            rows={[
              [
                "Agreement ID",
                <Key key="id" value={model.loanId} label="agreement ID" />,
              ],
              [
                "Borrower",
                <Key key="b" value={l.borrower} label="borrower key" />,
              ],
              ["Lender", <Key key="l" value={l.lender} label="lender key" />],
              ["Principal", units(l.originalPrincipal)],
              ["Interest", units(l.originalInterest)],
              ["Repayment", "By maturity, part or whole"],
              ["Start date", when(l.startedAtMs)],
              ["Maturity date", when(l.maturityMs)],
              ["Status", <StatePill key="s" state={model.state} />],
            ]}
          />
        </Panel>

        <Panel id="collateral-title" icon={Link2} title="Collateral (On-Chain)">
          <div className="mt-[10px] flex items-center gap-[12px] rounded-[14px] border border-white/80 bg-white/65 px-[12px] py-[10px]">
            <span className="dash-accent grid size-[42px] shrink-0 place-items-center rounded-[12px] text-white">
              <Coins aria-hidden strokeWidth={1.8} className="size-[21px]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-bold text-[color:var(--tc-2a0d14)]">
                ADA collateral
              </p>
              <p className="figures truncate text-[12px] text-[color:var(--tc-5a464e)]">
                Locked at {refShort(l.currentRef)}
              </p>
            </div>
            <Link
              to={`/app/explorer?q=${collTx}`}
              aria-label="Find the collateral output in the explorer"
              className="grid size-[30px] place-items-center rounded-[9px] text-[color:var(--tc-c4142f)] hover:bg-white"
            >
              <ExternalLink aria-hidden className="size-[16px]" />
            </Link>
          </div>
          <Rows
            rows={[
              ["Collateral locked", ada(l.remainingCollateralLovelace)],
              ["Debt still owed", units(l.remainingDebt)],
              ["Protection reserves", units(reserves.toString())],
              ["Protectors", String(l.protectors.length)],
              ["Asset lane", l.lane === "native" ? "Native tUSDM" : "CIP-113"],
            ]}
          />
        </Panel>

        <Panel
          id="timeline-heading"
          icon={CalendarClock}
          title="Agreement Timeline"
          className="lg:col-span-2 xl:col-span-1"
        >
          <div className="app-scroll -mr-[8px] max-h-[330px] overflow-y-auto pr-[8px]">
            <Timeline
              model={model}
              network={network}
              maturityMs={l.maturityMs}
            />
          </div>
        </Panel>
      </div>

      {/* Repayment and references */}
      <div className="grid gap-[12px] xl:grid-cols-[1.25fr_1fr]">
        <Panel
          id="repayment-title"
          icon={CalendarDays}
          title="Repayment Overview"
        >
          <div className="figures mt-[10px] flex items-baseline justify-between text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
            <span>{repaidPct.toLocaleString("en-US")}% repaid</span>
            <span>{units(l.remainingDebt)} due</span>
          </div>
          <div
            role="progressbar"
            aria-label="Share of the debt repaid"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={repaidPct}
            className="mt-[7px] h-[9px] overflow-hidden rounded-full bg-[color:var(--tc-efe6ea)]"
          >
            <div
              className="dash-accent h-full rounded-full"
              style={{ width: `${Math.min(100, repaidPct)}%` }}
            />
          </div>
          <div className="mt-[12px] grid gap-[10px] sm:grid-cols-3">
            <Mini
              icon={Database}
              label="Repaid"
              value={units(repaid.toString())}
            />
            <Mini
              icon={Clock}
              label="Remaining"
              value={units(l.remainingDebt)}
            />
            <Mini
              icon={Percent}
              label="Fixed interest"
              value={units(l.originalInterest)}
            />
          </div>
        </Panel>

        <Panel id="refs-title" icon={Link2} title="On-Chain References">
          <Rows
            rows={[
              [
                "Last transaction",
                <>
                  <Link
                    key="tx"
                    to={`/app/explorer?q=${model.lastTx}`}
                    className={cn(linkText, "font-mono text-[13px]")}
                  >
                    {short(model.lastTx)}
                  </Link>
                  <CopyButton
                    key="c"
                    value={model.lastTx}
                    label="last transaction"
                  />
                </>,
              ],
              [
                "Current output",
                <>
                  <span key="o" className="font-mono text-[13px]">
                    {refShort(l.currentRef)}
                  </span>
                  <CopyButton
                    key="c"
                    value={l.currentRef}
                    label="current output"
                  />
                </>,
              ],
              ["Confirmed transactions", String(model.timeline.length)],
              [
                "Refinanced from",
                model.refinanceFrom ? (
                  <Link
                    key="r"
                    to={`/app/explorer/${model.refinanceFrom}`}
                    className={linkText}
                  >
                    {short(model.refinanceFrom)}
                  </Link>
                ) : (
                  "—"
                ),
              ],
            ]}
          />
        </Panel>
      </div>

      {/* Risk strip */}
      <section
        aria-label="Risk and health"
        className="dash-glass relative grid items-center gap-[10px] rounded-[18px] px-[16px] py-[12px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[auto_1fr_1fr_1fr_1fr]"
      >
        <p className="flex items-center gap-[9px] pr-[8px] text-[19px] font-bold text-[color:var(--tc-5c0a1c)] sm:col-span-2 lg:col-span-4 2xl:col-span-1">
          <ShieldCheck
            aria-hidden
            strokeWidth={1.8}
            className="size-[30px] text-[color:var(--tc-c4142f)]"
          />
          Risk &amp; Health
        </p>
        <Mini icon={ShieldCheck} label="Protection cover" value={cover} />
        <Mini
          icon={Coins}
          label="Collateral"
          value={ada(l.remainingCollateralLovelace)}
        />
        <TimeLeft loan={l} as="mini" />
        <Mini
          icon={Zap}
          label="Status"
          value={<StatePill state={model.state} className="mt-[1px]" />}
        />
      </section>

      {/* The agreement in 3D, with its accessible diagram, on a plain light
          surface so the scene reads clearly. */}
      <section
        aria-labelledby="visual-title"
        className="relative min-w-0 rounded-[18px] border border-white/80 bg-[rgb(255_250_252/0.82)] px-[16px] pt-[14px] pb-[14px] shadow-[0_8px_30px_rgb(90_20_40/0.08)]"
      >
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2
              id="visual-title"
              className="flex items-center gap-[8px] text-[19px] font-bold text-[color:var(--tc-5c0a1c)]"
            >
              <Box
                aria-hidden
                strokeWidth={2}
                className="size-[21px] text-[color:var(--tc-c4142f)]"
              />
              Agreement in 3D
            </h2>
            <p className="text-[13px] text-[color:var(--tc-3a2a31)]">
              Every party, asset and flow, drawn from the verified chain state.
              Drag to turn it.
            </p>
          </div>
          <fieldset className="flex flex-wrap items-center gap-[6px]">
            <legend className="sr-only">What to show</legend>
            {(["verified", "scenario"] as const).map((v) => (
              <label
                key={v}
                className={cn(
                  "flex h-[34px] cursor-pointer items-center gap-[7px] rounded-full border px-[12px] text-[13px] font-semibold has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55",
                  (v === "scenario") === scenario
                    ? "dash-accent border-transparent text-white"
                    : "border-white/80 bg-white/75 text-[color:var(--tc-2a0d14)]",
                )}
              >
                <input
                  type="radio"
                  name="view"
                  value={v}
                  className="accent-white"
                  checked={(v === "scenario") === scenario}
                  disabled={
                    v === "scenario" && model.scenarioUnavailable !== null
                  }
                  onChange={() =>
                    setSearch(
                      v === "scenario"
                        ? {
                            view: "scenario",
                            ...(probe ? { probe: "1" } : {}),
                          }
                        : probe
                          ? { probe: "1" }
                          : {},
                    )
                  }
                />
                {v === "verified"
                  ? "Verified chain state"
                  : "Default scenario (illustrative)"}
              </label>
            ))}
          </fieldset>
        </div>
        {model.scenarioUnavailable ? (
          <p className="mt-[4px] text-[12.5px] text-[color:var(--tc-5a464e)]">
            {model.scenarioUnavailable}
          </p>
        ) : null}
        {model.mode === "scenario" ? (
          <p
            className="mt-[8px] inline-block rounded-full bg-[#fdebc9] px-3 py-[3px] text-[13px] font-semibold text-[#8a5200]"
            data-testid="scenario-badge"
          >
            Scenario — not on chain
          </p>
        ) : null}
        <div className="mt-[12px] grid gap-[12px] xl:grid-cols-[minmax(0,1fr)_356px]">
          <section
            aria-label="3D view"
            className="relative h-[540px] overflow-hidden rounded-[16px] border border-white/80 bg-[radial-gradient(ellipse_at_50%_35%,#fff_0%,#fdf1f5_55%,#f8e2ea_100%)]"
          >
            <div
              ref={stats}
              data-testid="scene"
              data-webgl={String(webgl)}
              data-reduced-motion={String(reducedMotion)}
              className="h-full"
            >
              {webgl ? (
                <SceneBoundary fallback={fallback}>
                  <Suspense fallback={<Skeleton className="h-full" />}>
                    <Scene3D
                      model={model}
                      reducedMotion={reducedMotion}
                      onStats={onStats}
                      onGraph={setGraph}
                      probe={probe}
                    />
                  </Suspense>
                </SceneBoundary>
              ) : (
                fallback
              )}
            </div>
            <output hidden data-scene-graph={JSON.stringify(graph)} />
          </section>
          <div className="flex min-h-0 flex-col gap-[12px] xl:h-[540px]">
            <div className="flex min-h-[220px] flex-1 flex-col rounded-[16px] border border-white/80 bg-white/70 p-[10px]">
              <Diagram model={model} />
            </div>
            <div className="rounded-[16px] border border-white/80 bg-white/70 px-[14px] py-[10px]">
              <h3 className="flex items-center gap-[7px] text-[15px] font-bold text-[color:var(--tc-5c0a1c)]">
                <Info
                  aria-hidden
                  className="size-[17px] text-[color:var(--tc-c4142f)]"
                />
                Key State
              </h3>
              <Rows
                rows={[
                  [
                    "Agreement state",
                    <StatePill key="s" state={model.state} />,
                  ],
                  [
                    "Repaid",
                    `${units(repaid.toString())} (${repaidPct.toLocaleString("en-US")}%)`,
                  ],
                  ["Debt still owed", units(l.remainingDebt)],
                  [
                    "Protection reserves",
                    `${units(reserves.toString())}${reserveParts}`,
                  ],
                  ["Time to maturity", <TimeLeft key="t" loan={l} as="text" />],
                ]}
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
