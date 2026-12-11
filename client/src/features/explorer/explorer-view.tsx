import {
  ArrowRight,
  Box,
  ChartColumnIncreasing,
  ChevronDown,
  Expand,
  Layers as LayersIcon,
  type LucideIcon,
  Minus,
  Network,
  Plus,
  RefreshCw,
  RotateCw,
  Shield,
  Waves,
} from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/preferences";
import { useAnalytics } from "../analytics/model";
import {
  ref as code,
  DAY,
  isNative,
  Panel,
  StatCard,
  TICKER,
} from "../dashboard/parts";
import type { LoanView } from "../loans/model";
import { useOffers } from "../market/model";
import { DEFAULT_INPUTS } from "../risk/model";
import {
  at,
  type Book,
  collateral,
  debt,
  exposures,
  mine,
  pct,
  rateOf,
  reserves,
  SLICES,
  useBook,
  whole,
} from "../risk/portfolio-risk";
import { useWallet } from "../wallet/wallet-context";
import Cubes, { type Block, GLASS, type Layers } from "./cubes";

/** The lab's example prices: no price feed exists (see the Risk Lab). */
const RATE = rateOf(DEFAULT_INPUTS) ?? 0;

type Cell = Block & {
  amount: number;
  positions: number;
  apr: number | null;
  to: string;
};

/** A panel heading as in the design: dark red, bold, with an icon. */
function Head({
  id,
  icon: Icon,
  children,
}: {
  id: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <h2
      id={id}
      className="flex items-center gap-[10px] text-[19px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
    >
      <Icon
        aria-hidden="true"
        strokeWidth={2}
        className="size-[21px] shrink-0 text-[color:var(--tc-c4142f)]"
      />
      {children}
    </h2>
  );
}

/** Simple annual rate of the agreements, weighted by principal. */
function apr(loans: LoanView[]): number | null {
  let w = 0;
  let sum = 0;
  for (const l of loans) {
    const p = Number(l.originalPrincipal);
    const term = Number(l.maturityMs) - Number(l.startedAtMs);
    if (p <= 0 || term <= 0) continue;
    sum += p * ((Number(l.originalInterest) / p) * ((365 * DAY) / term));
    w += p;
  }
  return w > 0 ? sum / w : null;
}

/** Shares, largest first, each rank in its glass tint from the design. */
function cells(
  items: Omit<Cell, "share" | "collateral" | "color">[],
  backing: number[],
): Cell[] {
  const total = items.reduce((s, x) => s + x.amount, 0);
  return items
    .map((x, i) => ({
      ...x,
      share: total > 0 ? x.amount / total : 0,
      collateral: total > 0 ? (backing[i] ?? 0) / total : 0,
    }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((x, i) => ({
      ...x,
      color: (GLASS[i % GLASS.length] ?? GLASS[0]).text,
    }));
}

function roleCells(book: Book): Cell[] {
  const rows = exposures(book);
  const groups = SLICES.filter((s) => s.id !== "other").map((s) => {
    const own = rows.filter((r) => r.kind === s.id);
    const loans = own.map((r) => r.l);
    const lost = own.reduce(
      (a, r) =>
        a + Math.max(0, debt(r.l) - reserves(r.l) - collateral(r.l, RATE)),
      0,
    );
    const amount = own.reduce((a, r) => a + r.v, 0);
    return {
      item: {
        id: s.id,
        label: s.label,
        amount,
        value: `${whole(amount)} ${TICKER}`,
        risk: amount > 0 ? Math.min(1, lost / amount) : 0,
        positions: own.length,
        apr: apr(loans),
        to:
          s.id === "borrowing"
            ? "/app/market"
            : s.id === "protection"
              ? "/app/protection"
              : s.id === "listed"
                ? "/app/positions"
                : "/app/portfolio",
      },
      backing: loans.reduce((a, l) => a + collateral(l, RATE), 0),
    };
  });
  return cells(
    groups.map((g) => g.item),
    groups.map((g) => g.backing),
  );
}

function roleOf(kind: string, book: Book, l: LoanView) {
  return kind === "borrowing"
    ? "Borrow"
    : kind === "protection" || book.protecting.includes(l)
      ? "Protect"
      : "Lend";
}

function agreementCells(book: Book): Cell[] {
  const rows = exposures(book);
  return cells(
    rows.map((r) => {
      const lost = Math.max(
        0,
        debt(r.l) - reserves(r.l) - collateral(r.l, RATE),
      );
      return {
        id: `${r.kind}:${r.l.loanId}`,
        label: code(roleOf(r.kind, book, r.l), r.l.loanId),
        amount: r.v,
        value: `${whole(r.v)} ${TICKER}`,
        risk: debt(r.l) > 0 ? Math.min(1, lost / debt(r.l)) : 0,
        positions: 1,
        apr: apr([r.l]),
        to: `/app/loans/${r.l.loanId}`,
      };
    }),
    rows.map((r) => collateral(r.l, RATE)),
  );
}

const pctText = (v: number | null) =>
  v === null ? "—" : `${(v * 100).toFixed(1)}%`;

const VIEWS = [
  { id: "portfolio", label: "3D Portfolio View" },
  { id: "market", label: "Market Map" },
  { id: "risk", label: "Risk Surface" },
  { id: "liquidity", label: "Liquidity Landscape" },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

const LAYERS: { id: keyof Layers; label: string; icon: LucideIcon }[] = [
  { id: "positions", label: "Positions", icon: Box },
  { id: "collateral", label: "Collateral", icon: Shield },
  { id: "heatmap", label: "Risk Heatmap", icon: ChartColumnIncreasing },
  { id: "liquidity", label: "Liquidity Depth", icon: Waves },
  { id: "protocol", label: "Protocol Exposure", icon: Network },
];

const NOTES: Record<ViewId, string> = {
  portfolio:
    "Your agreements: debt owed to or by you and the reserves you committed, in tUSDM.",
  market:
    "The protocol's open debt and committed reserves per asset, from the chain index.",
  risk: "Each of your agreements. With the heatmap on, the glow is the share left uncovered if its borrower defaulted.",
  liquidity:
    "Open lending offers by term, from the newest offers the index returns.",
};

function Distribution({ blocks, total }: { blocks: Cell[]; total: string }) {
  const R = 70;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const [amount, unit] = total.split(" ");
  return (
    <Panel
      aria-labelledby="dist-title"
      className="px-[18px] pt-[16px] pb-[16px] 2xl:h-[232px]"
    >
      <Head id="dist-title" icon={Box}>
        Portfolio Distribution
      </Head>
      {blocks.length === 0 ? (
        <p className="py-[24px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Nothing to distribute in this view.
        </p>
      ) : (
        <div className="mt-[8px] grid items-center gap-[16px] sm:grid-cols-[172px_1fr]">
          <div className="relative mx-auto size-[172px]">
            <svg
              viewBox="0 0 176 176"
              role="img"
              aria-label={`Total ${total}: ${blocks
                .map((b) => `${b.label} ${pctText(b.share)}`)
                .join(", ")}`}
              className="size-full -rotate-90 drop-shadow-[0_6px_14px_color-mix(in_oklab,var(--tc-c4142f)_18%,transparent)]"
            >
              <circle
                cx="88"
                cy="88"
                r={R}
                fill="none"
                stroke="rgb(255 255 255 / 0.75)"
                strokeWidth="27"
              />
              {blocks.map((b) => {
                const len = b.share * C;
                const el = (
                  <circle
                    key={b.id}
                    cx="88"
                    cy="88"
                    r={R}
                    fill="none"
                    stroke={b.color}
                    strokeWidth="27"
                    strokeDasharray={`${Math.max(0, len - 1.5)} ${C - Math.max(0, len - 1.5)}`}
                    strokeDashoffset={-offset}
                  />
                );
                offset += len;
                return el;
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="figures text-[19px] leading-[24px] font-bold text-[color:var(--tc-1e0a10)]">
                {amount}
              </span>
              <span className="text-[13.5px] leading-[18px] text-[color:var(--tc-2a1218)]">
                {unit ? (
                  <>
                    {unit}
                    <br />
                    Total
                  </>
                ) : (
                  "Total"
                )}
              </span>
            </div>
          </div>
          <ul className="figures flex flex-col gap-[6px] rounded-[14px] bg-white/55 px-[10px] py-[8px] text-[14px] text-[color:var(--tc-1e0a10)] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.7)]">
            {blocks.slice(0, 6).map((b) => (
              <li
                key={b.id}
                data-distribution={b.id}
                className="grid grid-cols-[11px_1fr_auto] items-center gap-x-[9px]"
              >
                <span
                  aria-hidden="true"
                  className="size-[11px] rounded-full"
                  style={{ background: b.color }}
                />
                <span className="truncate">{b.label}</span>
                <span className="font-semibold">{pctText(b.share)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------ risk surface */

/** Where each agreement's hill stands on the plate (u, v), largest first. */
const HILLS: [number, number][] = [
  [0.55, 0.3],
  [0.3, 0.45],
  [0.74, 0.62],
  [0.4, 0.74],
  [0.76, 0.3],
  [0.2, 0.22],
  [0.84, 0.84],
  [0.58, 0.56],
];
const N = 36;
const SHOCK = -25;

/** Each agreement's loss if ADA fell SHOCK% and its borrower defaulted. */
function losses(book: Book, rate: number) {
  return exposures(book)
    .filter((r) => r.kind !== "borrowing")
    .map((r) => {
      const l = r.l;
      const res = reserves(l);
      const v =
        r.kind === "protection" || book.protecting.includes(l)
          ? res > 0
            ? mine(l, book.pkh) * Math.min(1, debt(l) / res)
            : 0
          : Math.max(0, debt(l) - res - collateral(l, rate));
      return {
        id: l.loanId,
        label: code(roleOf(r.kind, book, l), l.loanId),
        v,
      };
    })
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
    .slice(0, HILLS.length);
}

function Surface({ book }: { book: Book | null }) {
  const hills = useMemo(
    () => (book ? losses(book, RATE * (1 + SHOCK / 100)) : []),
    [book],
  );
  const top = hills[0]?.v ?? 0;
  const height = useMemo(() => {
    const peaks = hills.map((h, k) => {
      const [u, v] = HILLS[k] ?? [0.5, 0.5];
      const s = 0.11 + 0.08 * Math.sqrt(top > 0 ? h.v / top : 0);
      return { u, v, a: top > 0 ? h.v / top : 0, s2: 2 * s * s };
    });
    return Array.from({ length: N + 1 }, (_, j) =>
      Array.from({ length: N + 1 }, (_, i) => {
        const u = i / N;
        const v = j / N;
        let z = 0;
        for (const p of peaks)
          z += p.a * Math.exp(-((u - p.u) ** 2 + (v - p.v) ** 2) / p.s2);
        return Math.min(1.08, z);
      }),
    );
  }, [hills, top]);

  const W = 300;
  const D = 104;
  const X = 166;
  const Y = 76;
  const LIFT = 70;
  const flat = (u: number, v: number) =>
    [X + (u - v) * (W / 2), Y + (u + v) * (D / 2)] as const;
  const pt = (i: number, j: number) => {
    const [x, y] = flat(i / N, j / N);
    return [x, y - (height[j]?.[i] ?? 0) * LIFT] as const;
  };
  const plate = (m: number, dy = 0) =>
    [flat(-m, -m), flat(1 + m, -m), flat(1 + m, 1 + m), flat(-m, 1 + m)]
      .map(([x, y]) => `${x.toFixed(1)},${(y + dy).toFixed(1)}`)
      .join(" ");

  // Painter's order: the far corner of the plate first.
  const quads: ReactNode[] = [];
  let peak: readonly [number, number] | null = null;
  let best = 0.02;
  for (let s = 0; s <= 2 * (N - 1); s++)
    for (let j = Math.max(0, s - (N - 1)); j <= Math.min(N - 1, s); j++) {
      const i = s - j;
      const c = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
      const z =
        ((height[j]?.[i] ?? 0) +
          (height[j]?.[i + 1] ?? 0) +
          (height[j + 1]?.[i] ?? 0) +
          (height[j + 1]?.[i + 1] ?? 0)) /
        4;
      // Light from the upper left: slopes facing it are brighter.
      const slope =
        (height[j]?.[i] ?? 0) +
        (height[j + 1]?.[i] ?? 0) -
        (height[j]?.[i + 1] ?? 0) -
        (height[j + 1]?.[i + 1] ?? 0);
      const t = Math.min(1, z);
      const lit = Math.max(-0.25, Math.min(0.25, slope * 1.8));
      const purple = Math.max(0, Math.min(1, (j - i) / N + 0.35));
      const r = Math.round((248 - 70 * t) * (1 + lit * 0.35) - purple * 30 * t);
      const g = Math.round((196 - 178 * t) * (1 + lit * 0.5));
      const b = Math.round((214 - 140 * t) * (1 + lit * 0.3) + purple * 40 * t);
      const d = `M${c.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}Z`;
      quads.push(
        <path
          key={`f${i}-${j}`}
          d={d}
          fill={`rgb(${Math.min(255, r)} ${Math.min(255, g)} ${Math.min(255, b)})`}
          fillOpacity={0.7 + 0.3 * t}
        />,
      );
      const [x0, y0] = c[0] ?? [0, 0];
      const [x1, y1] = c[1] ?? [0, 0];
      const [x3, y3] = c[3] ?? [0, 0];
      if (j % 3 === 0)
        quads.push(
          <path
            key={`u${i}-${j}`}
            d={`M${x0.toFixed(1)},${y0.toFixed(1)}L${x1.toFixed(1)},${y1.toFixed(1)}`}
            stroke="#fff"
            strokeOpacity={0.62}
            strokeWidth={0.7}
          />,
        );
      if (i % 3 === 0)
        quads.push(
          <path
            key={`v${i}-${j}`}
            d={`M${x0.toFixed(1)},${y0.toFixed(1)}L${x3.toFixed(1)},${y3.toFixed(1)}`}
            stroke="#fff"
            strokeOpacity={0.62}
            strokeWidth={0.7}
          />,
        );
      const hz = height[j]?.[i] ?? 0;
      if (hz > best) {
        best = hz;
        peak = pt(i, j);
      }
    }

  const exposure = book ? exposures(book).reduce((s, r) => s + r.v, 0) : 0;
  const lossAt = (s: number) =>
    book ? at(book, RATE * (1 + s / 100)).loss : null;
  const worst = lossAt(-90);
  const drawdown =
    worst !== null && exposure > 0 ? -(worst / exposure) * 100 : null;
  const facts: [string, ReactNode][] = [
    [
      "Loss (ADA −25%)",
      lossAt(-25) === null ? "—" : `${whole(lossAt(-25) ?? 0)} ${TICKER}`,
    ],
    [
      "Loss (ADA −60%)",
      lossAt(-60) === null ? "—" : `${whole(lossAt(-60) ?? 0)} ${TICKER}`,
    ],
    [
      "Max Drawdown",
      <span
        key="dd"
        className="inline-block rounded-[10px] bg-[color:var(--tc-fbdbe3)] px-[12px] py-[2px] text-[color:var(--tc-c4142f)]"
      >
        {drawdown === null ? "—" : `${drawdown.toFixed(1)}%`}
      </span>,
    ],
  ];
  const p = peak as readonly [number, number] | null;
  return (
    <Panel
      aria-labelledby="surface-title"
      className="px-[18px] pt-[16px] pb-[14px] 2xl:h-[232px]"
    >
      <Head id="surface-title" icon={LayersIcon}>
        Risk Surface (Loss)
      </Head>
      <div className="grid items-center gap-[10px] sm:grid-cols-[1fr_150px]">
        {book ? (
          <svg
            viewBox="0 0 332 196"
            role="img"
            aria-label={
              hills.length
                ? `Each hill is one of your agreements; its height is your loss on it if ADA fell ${-SHOCK}% and its borrower defaulted: ${hills
                    .map((h) => `${h.label} ${whole(h.v)} ${TICKER}`)
                    .join(", ")}.`
                : `None of your agreements would lose anything if ADA fell ${-SHOCK}%.`
            }
            className="w-full overflow-visible"
          >
            <defs>
              <radialGradient id="peak-glow">
                <stop offset="0" stopColor="#ffffff" />
                <stop
                  offset="0.3"
                  stopColor="var(--tc-ff5c86)"
                  stopOpacity="0.85"
                />
                <stop offset="1" stopColor="var(--tc-ff5c86)" stopOpacity="0" />
              </radialGradient>
              <filter
                id="plate-glow"
                x="-20%"
                y="-40%"
                width="140%"
                height="180%"
              >
                <feGaussianBlur stdDeviation="4" />
              </filter>
            </defs>
            <polygon
              points={plate(0.07, 8)}
              fill="var(--tc-f590b2)"
              fillOpacity="0.45"
              filter="url(#plate-glow)"
            />
            <polygon
              points={plate(0.07, 6)}
              fill="var(--tc-f7a9c3)"
              stroke="var(--tc-f7a9c3)"
              strokeWidth="10"
              strokeLinejoin="round"
              fillOpacity="0.9"
            />
            <polygon
              points={plate(0.07)}
              fill="var(--tc-fde3ec)"
              stroke="var(--tc-fde3ec)"
              strokeWidth="10"
              strokeLinejoin="round"
            />
            <polygon
              points={plate(0.085)}
              fill="none"
              stroke="#ffffff"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {quads}
            {p ? (
              <>
                <circle cx={p[0]} cy={p[1] - 2} r="15" fill="url(#peak-glow)" />
                <circle cx={p[0]} cy={p[1] - 2} r="5.5" fill="#fff" />
              </>
            ) : null}
          </svg>
        ) : (
          <p className="py-[40px] text-[14px] text-[color:var(--tc-3a2a31)]">
            Connect a wallet to see where your losses would be.
          </p>
        )}
        <dl className="flex flex-col gap-[6px]">
          {facts.map(([label, v]) => (
            <div
              key={label}
              className="rounded-[13px] bg-white/70 px-[11px] py-[5px] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent),inset_0_0_0_1px_rgb(255_255_255/0.8)]"
            >
              <dt className="text-[13px] whitespace-nowrap text-[#232845]">
                {label}
              </dt>
              <dd className="figures text-[16px] leading-[23px] font-bold whitespace-nowrap text-[#141021]">
                {v}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Panel>
  );
}

/** The designed 3D view: the wallet, the market and the protocol (F17). */
export function ExplorerView({ part }: { part: "stats" | "panels" }) {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const { book, loading } = useBook(address);
  const analytics = useAnalytics().data;
  const offers = useOffers({});
  const [view, setView] = useState<ViewId>("portfolio");
  const [by, setBy] = useState<"role" | "agreement">("role");
  const [picked, setPicked] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [reset, setReset] = useState(0);
  const [turn, setTurn] = useState(0);
  const [layers, setLayers] = useState<Layers>({
    positions: true,
    collateral: true,
    heatmap: true,
    liquidity: false,
    protocol: false,
  });
  const [reducedMotion] = useState(prefersReducedMotion);
  const stage = useRef<HTMLDivElement>(null);

  const open = useMemo(
    () =>
      (offers.data?.pages.flatMap((p) => p.items) ?? []).filter((o) =>
        isNative(o.asset),
      ),
    [offers.data],
  );
  const openTotal = open.reduce((s, o) => s + Number(o.principal), 0);
  const native = analytics?.assets.find((a) => isNative(a.unit));
  const protocolTotal = native
    ? Number(native.outstandingDebt) + Number(native.activeReserves)
    : null;

  const blocks = useMemo<Cell[]>(() => {
    if (view === "portfolio")
      return book
        ? by === "role"
          ? roleCells(book)
          : agreementCells(book)
        : [];
    if (view === "risk") return book ? agreementCells(book) : [];
    if (view === "market")
      return cells(
        (analytics?.assets ?? []).flatMap((a) => {
          const t = isNative(a.unit) ? TICKER : "CIP-113";
          const d = Number(a.outstandingDebt);
          const r = Number(a.activeReserves);
          return [
            {
              id: `${a.unit}:debt`,
              label: `${t} debt`,
              amount: d,
              value: `${whole(d)} ${t}`,
              risk: d > 0 ? Math.max(0, 1 - r / d) : 0,
              positions: a.active,
              apr: null,
              to: "/app/analytics",
            },
            {
              id: `${a.unit}:reserves`,
              label: `${t} reserves`,
              amount: r,
              value: `${whole(r)} ${t}`,
              risk: 0,
              positions: a.active,
              apr: null,
              to: "/app/protection",
            },
          ];
        }),
        [],
      );
    const buckets = [
      ["≤ 7 days", 0, 7],
      ["8–30 days", 7, 30],
      ["31–90 days", 30, 90],
      ["> 90 days", 90, Number.POSITIVE_INFINITY],
    ] as const;
    return cells(
      buckets.map(([label, lo, hi]) => {
        const own = open.filter((o) => {
          const d = Number(o.durationMs) / DAY;
          return d > lo && d <= hi;
        });
        const amount = own.reduce((s, o) => s + Number(o.principal), 0);
        const rate = own.reduce(
          (s, o) =>
            s +
            Number(o.principal) *
              (Number(o.interest) / Math.max(1, Number(o.principal))) *
              ((365 * DAY) / Math.max(1, Number(o.durationMs))),
          0,
        );
        return {
          id: label,
          label,
          amount,
          value: `${whole(amount)} ${TICKER}`,
          risk: 0,
          positions: own.length,
          apr: amount > 0 ? rate / amount : null,
          to: "/app/market",
        };
      }),
      [],
    );
  }, [view, by, book, analytics, open]);

  const total = blocks.reduce((s, b) => s + b.amount, 0);
  const selected = blocks.find((b) => b.id === picked) ?? blocks[0] ?? null;
  const unitOf =
    view === "market" && blocks.some((b) => b.label.startsWith("CIP"))
      ? "mixed units"
      : TICKER;
  const totalText =
    unitOf === TICKER ? `${whole(total)} ${TICKER}` : "Per asset";

  const rows = book ? exposures(book) : [];
  const mineTotal = rows.reduce((s, r) => s + r.v, 0);
  const assets = book
    ? [
        rows.length ? TICKER : null,
        rows.some((r) => Number(r.l.remainingCollateralLovelace) > 0)
          ? "ADA"
          : null,
        book.other > 0 ? "CIP-113" : null,
      ].filter((x): x is string => Boolean(x))
    : [];

  const needsWallet = (view === "portfolio" || view === "risk") && !address;
  const emptyText = needsWallet
    ? "Connect a wallet to build your agreements in 3D."
    : view === "liquidity"
      ? offers.isPending
        ? "Loading open offers…"
        : "No open lending offers are indexed."
      : view === "market"
        ? analytics
          ? "No open debt or reserves are indexed."
          : "Loading the protocol's figures…"
        : loading
          ? "Loading your agreements…"
          : "You have no active agreements to show.";

  if (part === "stats")
    return (
      <div className="stat-grid mt-[14px] grid gap-[20px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[316fr_218fr_222fr_206fr]">
        <StatCard
          icon={LayersIcon}
          label="Total Assets (3D View)"
          variant="activity"
          compact
          wide
          loading={loading}
          value={address && book ? whole(mineTotal) : null}
          sub={
            address
              ? "Debt and reserves in your agreements"
              : "Connect a wallet"
          }
        />
        <StatCard
          icon={Box}
          label="Visualized Positions"
          variant="activity"
          compact
          unit={null}
          loading={loading}
          value={address && book ? String(rows.length + book.other) : null}
          sub={address ? "Active agreements" : ""}
        />
        <StatCard
          icon={LayersIcon}
          label="Asset Types"
          variant="activity"
          compact
          unit={null}
          loading={loading}
          value={address && book ? String(assets.length) : null}
          sub={address ? assets.join(", ") || "None yet" : ""}
        />
        <StatCard
          icon={Network}
          label="Network Exposure"
          variant="activity"
          compact
          unit={null}
          loading={loading || (Boolean(address) && !analytics)}
          value={
            address && book && protocolTotal
              ? pct(mineTotal / protocolTotal)
              : null
          }
          sub={address ? "Of the protocol on Cardano (Preprod)" : ""}
        />
      </div>
    );

  const groupLabel =
    view === "market"
      ? "Protocol by Asset"
      : view === "risk"
        ? "Risk by Agreement"
        : view === "liquidity"
          ? "Open Offers by Term"
          : null;
  const square =
    "grid h-[40px] w-[40px] place-items-center rounded-[12px] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_10%,transparent)] sm:w-[54px]";

  return (
    <>
      <div
        role="tablist"
        aria-label="3D views"
        className="dash-glass relative mt-[18px] flex w-fit max-w-full gap-[8px] overflow-x-auto rounded-[18px] p-[6px]"
      >
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            aria-controls="explorer-stage"
            onClick={() => {
              setView(v.id);
              setPicked(null);
            }}
            className={cn(
              "relative flex h-[38px] shrink-0 items-center rounded-[14px] px-[34px] text-[15.5px] whitespace-nowrap",
              view === v.id
                ? "dash-accent font-semibold text-white"
                : "bg-white/55 font-medium text-[color:var(--tc-1e0a10)] hover:bg-white/80",
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      <div className="mt-[14px] grid items-start gap-[20px] 2xl:grid-cols-[1046fr_312fr]">
        <div ref={stage} className="min-w-0">
          <Panel
            id="explorer-stage"
            role="tabpanel"
            aria-label={VIEWS.find((v) => v.id === view)?.label}
            aria-describedby="explorer-note"
            className="relative h-[330px] overflow-hidden p-0 sm:h-[312px]"
          >
            <p id="explorer-note" className="sr-only">
              {NOTES[view]}
            </p>
            <div
              data-testid="explorer-3d"
              data-view={view}
              data-blocks={blocks.length}
              className="absolute inset-0"
            >
              {blocks.length === 0 ? (
                <p className="absolute inset-0 grid place-items-center px-[20px] text-center text-[15px] text-[color:var(--tc-3a2a31)]">
                  {emptyText}
                </p>
              ) : (
                <Cubes
                  blocks={blocks}
                  layers={layers}
                  selected={selected?.id ?? null}
                  onSelect={setPicked}
                  zoom={zoom}
                  onZoom={setZoom}
                  reset={reset}
                  turn={turn}
                  reducedMotion={reducedMotion}
                  liquidity={
                    openTotal > 0 && unitOf === TICKER
                      ? {
                          label: `Open offers ${whole(openTotal)} ${TICKER}`,
                          share: openTotal / Math.max(total, openTotal),
                        }
                      : null
                  }
                  protocol={
                    protocolTotal && unitOf === TICKER
                      ? {
                          label: `Protocol ${whole(protocolTotal)} ${TICKER}`,
                          share: protocolTotal / Math.max(total, protocolTotal),
                        }
                      : null
                  }
                />
              )}
            </div>

            <div className="absolute top-[14px] left-[14px] flex h-[40px] max-w-[calc(100%-178px)] items-center gap-[8px] rounded-[14px] bg-white/85 pr-[10px] pl-[12px] shadow-[0_3px_12px_color-mix(in_oklab,var(--tc-a0143c)_10%,transparent)] sm:max-w-none sm:gap-[10px] sm:pr-[12px] sm:pl-[14px]">
              <LayersIcon
                aria-hidden="true"
                strokeWidth={2}
                className="size-[20px] text-[color:var(--tc-c4142f)]"
              />
              {groupLabel ? (
                <span className="truncate text-[14px] font-medium text-[color:var(--tc-1e0a10)] sm:text-[15px]">
                  {groupLabel}
                </span>
              ) : (
                <label className="relative flex min-w-0 items-center">
                  <span className="sr-only">Group the view</span>
                  <select
                    value={by}
                    onChange={(e) => {
                      setBy(e.target.value as "role" | "agreement");
                      setPicked(null);
                    }}
                    className="w-full min-w-0 appearance-none truncate bg-transparent pr-[22px] text-[14px] font-medium text-[color:var(--tc-1e0a10)] outline-none focus-visible:underline sm:text-[15px]"
                  >
                    <option value="role">Portfolio by Role</option>
                    <option value="agreement">Portfolio by Agreement</option>
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-0 size-[17px]"
                  />
                </label>
              )}
            </div>

            <div className="absolute top-[14px] right-[14px] flex gap-[8px] sm:gap-[10px]">
              <button
                type="button"
                aria-label="Reset the view"
                onClick={() => {
                  setZoom(1);
                  setReset((n) => n + 1);
                }}
                className={cn(square, "dash-accent text-white")}
              >
                <Box aria-hidden className="size-[20px]" />
              </button>
              <button
                type="button"
                aria-label="Turn the view"
                onClick={() => setTurn((n) => n + 1)}
                className={cn(
                  square,
                  "bg-white/90 text-[color:var(--tc-2a0d14)] hover:bg-white",
                )}
              >
                <RotateCw aria-hidden className="size-[19px]" />
              </button>
              <button
                type="button"
                aria-label="Full screen"
                onClick={() => {
                  const el = stage.current;
                  if (!el) return;
                  if (document.fullscreenElement)
                    void document.exitFullscreen();
                  else void el.requestFullscreen?.();
                }}
                className={cn(
                  square,
                  "bg-white/90 text-[color:var(--tc-2a0d14)] hover:bg-white",
                )}
              >
                <Expand aria-hidden className="size-[19px]" />
              </button>
            </div>

            {blocks.length ? (
              <div className="absolute right-[14px] bottom-[16px] flex w-[40px] flex-col overflow-hidden rounded-[14px] bg-white/90 shadow-[0_3px_12px_color-mix(in_oklab,var(--tc-a0143c)_10%,transparent)]">
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(1.6, z + 0.15))}
                  className="grid h-[42px] place-items-center hover:bg-white"
                >
                  <Plus aria-hidden className="size-[19px]" />
                </button>
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))}
                  className="grid h-[42px] place-items-center hover:bg-white"
                >
                  <Minus aria-hidden className="size-[19px]" />
                </button>
              </div>
            ) : null}

            <p className="absolute bottom-[12px] left-[14px] flex max-w-[calc(100%-80px)] items-center gap-[10px] text-[12.5px] text-[color:var(--tc-1e0a10)] sm:max-w-none sm:text-[14px]">
              <span className="grid size-[32px] shrink-0 place-items-center rounded-full bg-white/90 shadow-[0_2px_8px_color-mix(in_oklab,var(--tc-a0143c)_10%,transparent)]">
                <RefreshCw aria-hidden className="size-[16px]" />
              </span>
              Drag to rotate • Scroll to zoom • Shift to pan
            </p>
          </Panel>
        </div>

        <Panel
          aria-labelledby="selected-title"
          className="px-[18px] pt-[16px] pb-[16px] 2xl:h-[312px]"
        >
          <Head id="selected-title" icon={LayersIcon}>
            Selected Asset
          </Head>
          {selected ? (
            <>
              <div className="mt-[14px] flex items-center justify-between gap-2">
                <span
                  data-testid="selected-block"
                  className="flex min-w-0 items-center gap-[10px] text-[24px] leading-[30px] font-bold text-[color:var(--tc-1e0a10)]"
                >
                  <Box
                    aria-hidden="true"
                    strokeWidth={2.2}
                    className="size-[26px] shrink-0"
                    style={{ color: selected.color }}
                  />
                  <span className="truncate">{selected.label}</span>
                </span>
                {selected.id === blocks[0]?.id ? (
                  <span className="shrink-0 rounded-[9px] bg-[color:var(--tc-fbdbe3)] px-[9px] py-[3px] text-[13px] font-medium text-[color:var(--tc-c4142f)]">
                    Largest Position
                  </span>
                ) : null}
              </div>
              <dl className="figures mt-[12px] flex flex-col gap-[9px] text-[15.5px] text-[color:var(--tc-1e0a10)]">
                {(
                  [
                    ["Allocation", pctText(selected.share)],
                    ["Value", selected.value],
                    ["Positions", String(selected.positions)],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2">
                    <dt>{k}</dt>
                    <dd className="font-semibold">{v}</dd>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2">
                  <dt>Avg. APR</dt>
                  <dd className="rounded-[9px] bg-[color:var(--tc-fbdbe3)] px-[9px] py-[1px] font-semibold text-[color:var(--tc-c4142f)]">
                    {pctText(selected.apr)}
                  </dd>
                </div>
              </dl>
              <Link
                to={selected.to}
                className="dash-accent mt-[16px] flex h-[42px] items-center justify-center gap-[10px] rounded-[13px] text-[16.5px] font-semibold text-white"
              >
                View Positions
                <ArrowRight aria-hidden className="size-[18px]" />
              </Link>
            </>
          ) : (
            <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
              {emptyText}
            </p>
          )}
        </Panel>
      </div>

      <div className="mt-[16px] grid items-start gap-[20px] xl:grid-cols-2 2xl:grid-cols-[404fr_536fr_400fr]">
        <Distribution blocks={blocks} total={totalText} />
        <Surface book={book} />
        <Panel
          aria-labelledby="layers-title"
          className="px-[18px] pt-[16px] pb-[14px] 2xl:h-[232px]"
        >
          <Head id="layers-title" icon={LayersIcon}>
            Explorer Layers
          </Head>
          <ul className="mt-[8px] flex flex-col">
            {LAYERS.map((l, i) => (
              <li
                key={l.id}
                className={cn(
                  "flex items-center gap-[16px] px-[4px] py-[5px] text-[15.5px] text-[color:var(--tc-1e0a10)]",
                  i > 0 && "border-t border-white/70",
                )}
              >
                <l.icon
                  aria-hidden="true"
                  strokeWidth={1.9}
                  className="size-[21px] text-[color:var(--tc-2a0d14)]"
                />
                <span className="flex-1">{l.label}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={layers[l.id]}
                  aria-label={l.label}
                  data-layer={l.id}
                  onClick={() => setLayers((x) => ({ ...x, [l.id]: !x[l.id] }))}
                  className={cn(
                    "relative h-[24px] w-[40px] shrink-0 rounded-full shadow-[inset_0_1px_3px_rgb(0_0_0/0.15)] transition-colors",
                    layers[l.id]
                      ? "bg-[color:var(--tc-b5102f)]"
                      : "bg-[color:var(--tc-d8c9d0)]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute top-[3px] size-[18px] rounded-full bg-white shadow transition-[left]",
                      layers[l.id] ? "left-[19px]" : "left-[3px]",
                    )}
                  />
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
