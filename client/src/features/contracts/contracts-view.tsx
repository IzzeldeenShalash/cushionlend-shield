import contractsIndex, {
  type ContractEntry,
  type ContractKind,
} from "virtual:contracts-index";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  ChartColumn,
  CircleCheck,
  CodeXml,
  Copy,
  Download,
  ExternalLink,
  Filter,
  FlaskConical,
  Hexagon,
  Play,
  Search,
  ShieldCheck,
  SquareArrowOutUpRight,
  Zap,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ScrollRegion } from "../../components/ui/primitives";
import { type ApiTx, apiGet } from "../../lib/api";
import { useChainScope, useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { chainKeys } from "../../query-keys";
import { explorerLink, useAnalytics } from "../analytics/model";
import { DAY, Panel, slotMs, smooth } from "../dashboard/parts";
import { EncodeError, encodeData, type Json, sample } from "./plutus-data";

/**
 * The panels of Smart Contracts (design/contracts-reference.png). Every
 * figure is the deployment manifest, the blueprints, the latest release
 * run's ledger check, the security report or the chain index.
 */

export const CONTRACTS = contractsIndex.contracts;
export const FILES = "/contracts-files/";

/* ------------------------------------------------------------------ data */

export type SecurityReport = {
  generatedAt: string;
  sources: Record<string, number>;
  summary: {
    total: number;
    pass: number;
    fail: number;
    unresolvedCriticalOrHigh: number;
  };
  budgets: {
    measured: number;
    withinLimits: boolean;
    highestShare: number | null;
    fees?: { medianLovelace: number | null; maxLovelace: number | null };
    transactions: { transaction: string; share: number }[];
  };
  preprodLedgerRun: { attacks: number; rejectedInPhase2: number } | null;
};

/** The machine-made security report the Security Inspector reads. */
export function useSecurityReport() {
  return useQuery({
    queryKey: ["security-manifest"],
    queryFn: async ({ signal }) => {
      const r = await fetch("/security-manifest.json", { signal });
      if (!r.ok)
        throw new Error(
          `The security report is not available (HTTP ${r.status}).`,
        );
      return (await r.json()) as SecurityReport;
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** When each script was created: the block time of its creating transaction. */
export function useCreated(): Map<string, number | null> {
  const scope = useChainScope();
  const hashes = [
    ...new Set([
      ...CONTRACTS.map((c) => c.origin),
      contractsIndex.nativeAnchor.txHash,
      ...Object.values(contractsIndex.genesis ?? {}).map((r) => r.txHash),
    ]),
  ];
  const results = useQueries({
    queries: hashes.map((hash) => ({
      queryKey: scope
        ? [...chainKeys.tx(scope, hash), "slot"]
        : ["chain", "pending", hash],
      enabled: Boolean(scope),
      staleTime: Number.POSITIVE_INFINITY,
      retry: false,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const tx = await apiGet<ApiTx>(`/api/v1/tx/${hash}`, signal);
        return tx.slot ? slotMs(tx.slot) : null;
      },
    })),
  });
  return new Map(hashes.map((h, i) => [h, results[i]?.data ?? null]));
}

/* --------------------------------------------------------------- pieces */

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});
const timeFmt = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "UTC",
});
export const fmtDate = (ms: number | null | undefined) =>
  ms ? dateFmt.format(ms) : "—";
export const short = (h: string, a = 4, b = 4) =>
  h.length > a + b + 1 ? `${h.slice(0, a)}…${h.slice(-b)}` : h;
const kb = (n: number | null) =>
  n == null ? "—" : `${(n / 1024).toFixed(1)} KB`;

export const KIND_TONE: Record<ContractKind, string> = {
  Core: "bg-[color:var(--tc-fbd9e3)] text-[color:var(--tc-a3112e)]",
  Module: "bg-[#eee0fb] text-[#55248f]",
  Standard: "bg-[#d9ecfb] text-[#1d5a8c]",
  Authority: "bg-[#fdf0c4] text-[#7a5200]",
};

export function Pill({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[23px] items-center justify-center rounded-[9px] px-[10px] text-[13px] leading-none font-medium whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Head({
  id,
  icon: Icon,
  sub,
  children,
}: {
  id: string;
  icon?: typeof CodeXml;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <h2
        id={id}
        className="flex min-w-0 items-center gap-[9px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
        {Icon ? (
          <Icon
            aria-hidden="true"
            strokeWidth={2}
            className="size-[24px] shrink-0 text-[color:var(--tc-c4142f)]"
          />
        ) : null}
        {children}
      </h2>
      {sub ? (
        <p className="mt-[2px] text-[13.5px] leading-[18px] text-[color:var(--tc-2a1218)]">
          {sub}
        </p>
      ) : null}
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={done ? `${label} copied` : `Copy ${label}`}
      title={text}
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
      className="grid size-[22px] place-items-center rounded-[6px] text-[color:var(--tc-1e0a10)] hover:bg-white/70 hover:text-[color:var(--tc-c4142f)]"
    >
      {done ? (
        <CircleCheck
          aria-hidden="true"
          className="size-[15px] text-[#1b6e31]"
        />
      ) : (
        <Copy aria-hidden="true" strokeWidth={2} className="size-[15px]" />
      )}
    </button>
  );
}

/* ------------------------------------------------------- contract explorer */

const FILTERS: {
  id: ContractKind | "all" | "native" | "programmable";
  label: string;
}[] = [
  { id: "all", label: "All Contracts" },
  { id: "native", label: "Native Lane" },
  { id: "programmable", label: "Programmable Lane" },
  { id: "Core", label: "Core" },
  { id: "Module", label: "Modules" },
  { id: "Authority", label: "Authorities" },
  { id: "Standard", label: "CIP-113 Standard" },
];

export function ContractExplorer({
  selected,
  select,
  created,
}: {
  selected: ContractEntry;
  select: (id: string) => void;
  created: Map<string, number | null>;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [byName, setByName] = useState<1 | -1 | null>(null);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CONTRACTS.filter(
      (c) =>
        (filter === "all" || c.kind === filter || c.lane === filter) &&
        (!q ||
          c.name.toLowerCase().includes(q) ||
          c.hash.includes(q) ||
          c.validator.toLowerCase().includes(q) ||
          (c.reference?.txHash.includes(q) ?? false)),
    ).sort((a, b) => (byName ? a.name.localeCompare(b.name) * byName : 0));
  }, [query, filter, byName]);
  return (
    <Panel
      id="contracts-explorer"
      aria-labelledby="explorer-title"
      className="flex scroll-mt-[20px] flex-col px-[14px] pt-[12px] pb-[10px] 2xl:h-[293px]"
    >
      <div className="px-[4px]">
        <Head
          id="explorer-title"
          sub="Browse and inspect the deployed Preprod scripts."
        >
          Contract Explorer
        </Head>
      </div>
      <div className="mt-[9px] flex flex-wrap gap-[10px]">
        <label className="flex h-[32px] min-w-[200px] flex-1 items-center gap-[8px] rounded-[11px] bg-white/80 px-[10px] shadow-[0_2px_8px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)]">
          <Search
            aria-hidden="true"
            strokeWidth={2.2}
            className="size-[17px] shrink-0 text-[color:var(--tc-c4142f)]"
          />
          <span className="sr-only">Search contracts</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search contracts, hash, or policy ID..."
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-[color:var(--tc-1e0a10)] outline-none placeholder:text-[color:var(--tc-1e0a10)]"
          />
        </label>
        <label className="relative flex h-[32px] items-center rounded-[11px] bg-white/80 shadow-[0_2px_8px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)]">
          <Filter
            aria-hidden="true"
            strokeWidth={2}
            className="pointer-events-none absolute left-[10px] size-[15px] text-[color:var(--tc-1e0a10)]"
          />
          <span className="sr-only">Filter contracts</span>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            className="h-full appearance-none rounded-[11px] bg-transparent pr-[30px] pl-[32px] text-[13.5px] font-medium text-[color:var(--tc-1e0a10)] outline-none"
          >
            {FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
          <svg
            aria-hidden="true"
            viewBox="0 0 10 6"
            className="pointer-events-none absolute right-[11px] w-[10px] text-[color:var(--tc-1e0a10)]"
          >
            <path
              d="M1 1l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
          </svg>
        </label>
      </div>
      <ScrollRegion
        label="Deployed contracts"
        className="mt-[8px] max-h-[360px] min-h-0 flex-1 overflow-auto 2xl:max-h-none"
      >
        <table
          data-testid="contracts-list"
          className="w-full min-w-[500px] table-fixed text-[13.5px] text-[color:var(--tc-1e0a10)]"
        >
          <colgroup>
            <col />
            <col className="w-[86px]" />
            <col className="w-[96px]" />
            <col className="w-[72px]" />
            <col className="w-[96px]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-[color:var(--tc-f7eef2)]/90 text-[13px] backdrop-blur-sm">
            <tr className="text-left">
              <th
                scope="col"
                className="py-[5px] pl-[12px] font-medium"
                aria-sort={
                  byName === 1
                    ? "ascending"
                    : byName === -1
                      ? "descending"
                      : undefined
                }
              >
                <button
                  type="button"
                  onClick={() => setByName(byName === 1 ? -1 : 1)}
                  className="inline-flex items-center gap-[4px] hover:text-[color:var(--tc-c4142f)]"
                >
                  Contract
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 8 12"
                    className="w-[7px]"
                  >
                    <path
                      d="M1 4.5L4 1.5 7 4.5M1 7.5L4 10.5 7 7.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                  </svg>
                </button>
              </th>
              <th scope="col" className="text-center font-medium">
                Type
              </th>
              <th scope="col" className="text-center font-medium">
                Status
              </th>
              <th scope="col" className="text-center font-medium">
                Version
              </th>
              <th scope="col" className="pr-[8px] text-right font-medium">
                Deployed
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const on = c.id === selected.id;
              return (
                <tr
                  key={c.id}
                  data-contract={c.id}
                  aria-current={on ? "true" : undefined}
                  className={cn(
                    "h-[31px] [&>td:first-child]:rounded-l-[10px] [&>td:last-child]:rounded-r-[10px]",
                    on ? "bg-[color:var(--tc-fbd9e3)]/80" : "hover:bg-white/50",
                  )}
                >
                  <td className="pl-[12px]">
                    <button
                      type="button"
                      title={c.name}
                      onClick={() => select(c.id)}
                      className="flex w-full items-center gap-[10px] text-left font-medium hover:text-[color:var(--tc-c4142f)]"
                    >
                      <Hexagon
                        aria-hidden="true"
                        strokeWidth={2}
                        className="size-[16px] shrink-0 text-[color:var(--tc-c4142f)]"
                      />
                      <span className="truncate">{c.name}</span>
                    </button>
                  </td>
                  <td className="text-center">
                    <Pill className={cn("w-[74px] px-0", KIND_TONE[c.kind])}>
                      {c.kind}
                    </Pill>
                  </td>
                  <td className="text-center">
                    {c.verified ? (
                      <Pill className="gap-[5px] bg-[#d5f2db] px-[8px] text-[#17702f]">
                        <CircleCheck
                          aria-hidden="true"
                          strokeWidth={2.2}
                          className="size-[14px]"
                        />
                        Verified
                      </Pill>
                    ) : (
                      <Pill className="bg-[#fdebc9] text-[#8a5200]">
                        Unverified
                      </Pill>
                    )}
                  </td>
                  <td className="truncate text-center" title={c.version}>
                    {c.version.startsWith("CIP") ? "CIP-113" : c.version}
                  </td>
                  <td className="pr-[8px] text-right whitespace-nowrap">
                    {fmtDate(created.get(c.origin))}
                  </td>
                </tr>
              );
            })}
            {rows.length ? null : (
              <tr>
                <td
                  colSpan={5}
                  className="py-[18px] text-center text-[color:var(--tc-3a2a31)]"
                >
                  No contract matches.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollRegion>
    </Panel>
  );
}

/* --------------------------------------------------------- contract details */

/* The isometric code stack of the design, drawn as vectors: rounded glass
 * slabs under a deep-pink top slab carrying the code glyph. */
const SX = 80;
const SW = 66;
const SH = 33;
const SF = 15 / Math.hypot(SW, SH);
type Pt = [number, number];
const lerp = (a: Pt, b: Pt, t: number): Pt => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
const P = (p: Pt) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
const corners = (y: number): Pt[] => [
  [SX, y],
  [SX + SW, y + SH],
  [SX, y + 2 * SH],
  [SX - SW, y + SH],
];
function slabFace(y: number): string {
  const cs = corners(y);
  return `${cs
    .map((c, i) => {
      const a = lerp(c, cs[(i + 3) % 4] as Pt, SF);
      const b = lerp(c, cs[(i + 1) % 4] as Pt, SF);
      return `${i ? "L" : "M"}${P(a)} Q${P(c)} ${P(b)}`;
    })
    .join(" ")} Z`;
}
/** The rounded front half of the outline, left to right, dy lower. */
function slabFront(y: number, dy: number): Pt[] {
  const [T, R, B, L] = corners(y) as [Pt, Pt, Pt, Pt];
  return [
    lerp(L, T, SF),
    L,
    lerp(L, B, SF),
    lerp(B, L, SF),
    B,
    lerp(B, R, SF),
    lerp(R, B, SF),
    R,
    lerp(R, T, SF),
  ].map((p): Pt => [p[0], p[1] + dy]);
}
function frontPath(pts: Pt[], lead = "M"): string {
  const [a, L, b, c, B, d, e, R, g] = pts as Pt[] & { length: 9 };
  return `${lead}${P(a as Pt)} Q${P(L as Pt)} ${P(b as Pt)} L${P(c as Pt)} Q${P(B as Pt)} ${P(d as Pt)} L${P(e as Pt)} Q${P(R as Pt)} ${P(g as Pt)}`;
}
function slabSide(y: number, t: number): string {
  const [g, R, e, d, B, c, b, L, a] = slabFront(y, t).reverse() as Pt[];
  return `${frontPath(slabFront(y, 0))} L${P(g as Pt)} Q${P(R as Pt)} ${P(e as Pt)} L${P(d as Pt)} Q${P(B as Pt)} ${P(c as Pt)} L${P(b as Pt)} Q${P(L as Pt)} ${P(a as Pt)} Z`;
}
const rimPath = (y: number, dy: number) => frontPath(slabFront(y, dy));
const TOP = { y: 6, t: 17 };
const LOWER = (
  [
    [19, "url(#sl-pale)", "var(--tc-ff7aa2)"],
    [19, "url(#sl-pale)", "var(--tc-ff5f8f)"],
    [19, "url(#sl-pale2)", "var(--tc-ff3d7f)"],
    [20, "url(#sl-deep)", "var(--tc-ff6fb0)"],
  ] as const
).reduce<{ y: number; t: number; fill: string; glow: string }[]>(
  (out, [t, fill, glow]) => {
    const prev = out.at(-1);
    out.push({
      y: prev ? prev.y + prev.t + 2 : TOP.y + TOP.t + 2,
      t,
      fill,
      glow,
    });
    return out;
  },
  [],
);
const BASE = LOWER.at(-1) as (typeof LOWER)[number];

function StackArt() {
  const grad = (id: string, stops: [number, string][]) => (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
      {stops.map(([o, c]) => (
        <stop key={o} offset={o} stopColor={c} />
      ))}
    </linearGradient>
  );
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 200"
      className="h-[204px] w-[164px] shrink-0"
    >
      <defs>
        <radialGradient id="sl-face" cx="0.5" cy="0.5" r="0.62">
          <stop offset="0" stopColor="var(--tc-d9134d)" />
          <stop offset="0.6" stopColor="var(--tc-ea2d62)" />
          <stop offset="1" stopColor="var(--tc-ff6f9a)" />
        </radialGradient>
        <linearGradient id="sl-bevel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--tc-ffc1d3)" />
          <stop offset="0.5" stopColor="var(--tc-ff8db0)" />
          <stop offset="1" stopColor="var(--tc-ffb0c6)" />
        </linearGradient>
        {grad("sl-top-side", [
          [0, "var(--tc-f6608d)"],
          [0.495, "var(--tc-e02a5e)"],
          [0.505, "var(--tc-bf0f3e)"],
          [1, "var(--tc-d9245a)"],
        ])}
        {grad("sl-pale", [
          [0, "var(--tc-fff1f5)"],
          [0.495, "var(--tc-f9b9cc)"],
          [0.505, "var(--tc-f08eae)"],
          [1, "var(--tc-f9c6d6)"],
        ])}
        {grad("sl-pale2", [
          [0, "var(--tc-ffebf1)"],
          [0.495, "var(--tc-f598b4)"],
          [0.505, "var(--tc-ea5f89)"],
          [1, "var(--tc-f6b5c9)"],
        ])}
        {grad("sl-deep", [
          [0, "var(--tc-ff86bf)"],
          [0.495, "var(--tc-ec3f8c)"],
          [0.505, "var(--tc-cc1166)"],
          [1, "var(--tc-e8458f)"],
        ])}
        <linearGradient id="sl-gloss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="0.05" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id="sl-glyph" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="1.8" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id="sl-soft" x="-10%" y="-50%" width="120%" height="200%">
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
        <filter id="sl-halo" x="-40%" y="-30%" width="180%" height="160%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <path
        d={`${slabFace(TOP.y)} ${slabSide(TOP.y, BASE.y + BASE.t - TOP.y)}`}
        fill="var(--tc-ff4f93)"
        opacity="0.28"
        filter="url(#sl-halo)"
      />
      {[...LOWER].reverse().map((s) => (
        <g key={s.y}>
          <path d={slabSide(s.y, s.t)} fill={s.fill} />
          <path d={slabSide(s.y, s.t)} fill="url(#sl-gloss)" />
          <path
            d={rimPath(s.y, s.t - 3)}
            fill="none"
            stroke={s.glow}
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.8"
            filter="url(#sl-soft)"
          />
          <path
            d={rimPath(s.y, 0.6)}
            fill="none"
            stroke="#fff"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d={rimPath(s.y, s.t - 0.6)}
            fill="none"
            stroke="#fff"
            strokeOpacity="0.7"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </g>
      ))}
      <path d={slabSide(TOP.y, TOP.t)} fill="url(#sl-top-side)" />
      <path d={slabSide(TOP.y, TOP.t)} fill="url(#sl-gloss)" />
      <path
        d={rimPath(TOP.y, TOP.t - 0.6)}
        fill="none"
        stroke="var(--tc-ffb3c8)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path d={slabFace(TOP.y)} fill="url(#sl-face)" />
      <path
        d={slabFace(TOP.y)}
        fill="none"
        stroke="url(#sl-bevel)"
        strokeWidth="3.2"
      />
      <path
        d={slabFace(TOP.y)}
        fill="none"
        stroke="#fff"
        strokeOpacity="0.85"
        strokeWidth="1"
      />
      <g
        transform={`translate(${SX} ${TOP.y + SH}) scale(1 0.7)`}
        fill="none"
        stroke="var(--tc-ffe9ef)"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#sl-glyph)"
      >
        <path d="M-16 -12 L-29 0 L-16 12" />
        <path d="M16 -12 L29 0 L16 12" />
        <path d="M5.5 -16 L-5.5 16" />
      </g>
    </svg>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-[23px] items-center justify-between gap-[10px]">
      <dt className="shrink-0">{label}</dt>
      <dd className="flex min-w-0 items-center gap-[4px] font-medium">
        {children}
      </dd>
    </div>
  );
}

export function ContractDetails({
  c,
  created,
}: {
  c: ContractEntry;
  created: Map<string, number | null>;
}) {
  const at = created.get(c.origin);
  const policy = c.purposes.includes("mint");
  return (
    <Panel
      aria-labelledby="details-title"
      data-testid="contract-details"
      data-contract={c.id}
      className="px-[18px] pt-[12px] pb-[12px] 2xl:h-[293px]"
    >
      <Head id="details-title" icon={CodeXml}>
        Contract Details
      </Head>
      <div className="mt-[10px] flex gap-[12px]">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-[10px]">
            <Hexagon
              aria-hidden="true"
              strokeWidth={2}
              className="mt-[3px] size-[26px] shrink-0 text-[color:var(--tc-c4142f)]"
            />
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-[10px]">
                <span className="text-[18px] leading-[24px] font-bold text-[color:var(--tc-1e0a10)]">
                  {c.name}
                </span>
                {c.verified ? (
                  <Pill className="bg-[#d5f2db] text-[#17702f]">Verified</Pill>
                ) : (
                  <Pill className="bg-[#fdebc9] text-[#8a5200]">
                    Unverified
                  </Pill>
                )}
              </p>
              <p className="line-clamp-2 text-[13px] leading-[17px] text-[color:var(--tc-2a1218)]">
                {c.role}
              </p>
            </div>
          </div>
          <dl className="mt-[10px] pl-[14px] text-[13.5px] text-[color:var(--tc-1e0a10)]">
            <Row label="Script Hash">
              <span className="figures">{short(c.hash)}</span>
              <CopyButton text={c.hash} label="script hash" />
            </Row>
            {policy ? (
              <Row label="Policy ID">
                <span className="figures">{short(c.hash)}</span>
                <CopyButton text={c.hash} label="policy ID" />
              </Row>
            ) : c.address ? (
              <Row label="Address">
                <span className="figures">{short(c.address, 9, 4)}</span>
                <CopyButton text={c.address} label="address" />
              </Row>
            ) : (
              <Row label="Purposes">{c.purposes.join(" · ") || "—"}</Row>
            )}
            <Row label="Version">
              <span title={c.version}>{c.version}</span>
            </Row>
            <Row label="Type">
              <Pill className={KIND_TONE[c.kind]}>{c.kind}</Pill>
            </Row>
            <Row label="Deployed">
              {at ? `${fmtDate(at)}, ${timeFmt.format(at)} UTC` : "—"}
            </Row>
            <Row label="Lane">
              {c.lane === "native" ? "Native" : "Programmable"}
            </Row>
            <Row label="Code Size">
              <span title="Compiled size before parameters are applied">
                {kb(c.size)}
              </span>
            </Row>
          </dl>
        </div>
        <div className="hidden items-center sm:flex">
          <StackArt />
        </div>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------ quick actions */

async function download(c: ContractEntry) {
  const file = c.blueprint === "shield" ? "plutus.json" : "cip113-core.json";
  const res = await fetch(`${FILES}blueprint/${file}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blueprint = (await res.json()) as {
    validators: { title: string }[];
  };
  const body = {
    contract: c.name,
    network: contractsIndex.network,
    appliedScriptHash: c.hash,
    note: "Unapplied validators from the blueprint; the deployed script applies the parameters recorded in deployments/preprod.json.",
    parameters: c.parameters,
    validators: blueprint.validators.filter((v) =>
      v.title.startsWith(`${c.validator}.`),
    ),
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${c.id}.blueprint.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function viewSource(path: string) {
  const tab = window.open("", "_blank");
  const res = await fetch(`${FILES}${path}`);
  const text = res.ok
    ? await res.text()
    : `Not available (HTTP ${res.status}).`;
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  if (tab) tab.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function QuickActions({
  c,
  jump,
}: {
  c: ContractEntry;
  jump: (id: string) => void;
}) {
  const network = useNetworkInfo().data?.network;
  const explorer = c.address
    ? explorerLink(network, "address", c.address)
    : c.purposes.includes("mint")
      ? explorerLink(network, "tokenPolicy", c.hash)
      : explorerLink(network, "transaction", c.origin);
  const upstream = contractsIndex.cip113?.repository
    ? `${contractsIndex.cip113.repository}/tree/${contractsIndex.cip113.commit}`
    : null;
  const [error, setError] = useState<string | null>(null);
  const item =
    "dash-tile relative flex h-[36px] w-full items-center gap-[14px] rounded-[12px] px-[14px] text-[14.5px] font-medium text-[color:var(--tc-1e0a10)] hover:bg-white/80";
  const out = (
    <SquareArrowOutUpRight
      aria-hidden="true"
      strokeWidth={2}
      className="ml-auto size-[15px] shrink-0"
    />
  );
  const icon = "size-[19px] shrink-0 text-[color:var(--tc-c4142f)]";
  return (
    <Panel
      aria-labelledby="actions-title"
      data-testid="contract-actions"
      className="px-[16px] pt-[12px] pb-[12px] 2xl:h-[293px]"
    >
      <Head id="actions-title" icon={Zap}>
        Quick Actions
      </Head>
      <div className="mt-[12px] flex flex-col gap-[9px]">
        <button
          type="button"
          onClick={() => jump("contracts-interaction")}
          className="dash-accent relative flex h-[38px] w-full items-center gap-[14px] rounded-[12px] px-[14px] text-[14.5px] font-medium text-white"
        >
          <Play
            aria-hidden="true"
            strokeWidth={2}
            className="size-[19px] shrink-0"
          />
          Interact (Test)
          <SquareArrowOutUpRight
            aria-hidden="true"
            strokeWidth={2}
            className="ml-auto size-[15px]"
          />
        </button>
        {explorer ? (
          <a href={explorer} target="_blank" rel="noreferrer" className={item}>
            <ExternalLink aria-hidden="true" strokeWidth={2} className={icon} />
            View on Explorer
            <span className="sr-only"> (opens in a new tab)</span>
            {out}
          </a>
        ) : (
          <span className={cn(item, "opacity-50")}>
            <ExternalLink aria-hidden="true" strokeWidth={2} className={icon} />
            View on Explorer
          </span>
        )}
        <button
          type="button"
          onClick={() => jump("contracts-verification")}
          className={item}
        >
          <ShieldCheck aria-hidden="true" strokeWidth={2} className={icon} />
          Verify Contract
          {out}
        </button>
        <button
          type="button"
          aria-label={`Download Blueprint of ${c.name}`}
          onClick={() =>
            download(c).then(
              () => setError(null),
              (e: Error) => setError(`Download failed: ${e.message}`),
            )
          }
          className={item}
        >
          <Download aria-hidden="true" strokeWidth={2} className={icon} />
          Download Blueprint
          {out}
        </button>
        {c.source ? (
          <button
            type="button"
            onClick={() => void viewSource(c.source as string)}
            className={item}
          >
            <CodeXml aria-hidden="true" strokeWidth={2} className={icon} />
            View Source (Aiken)
            <span className="sr-only"> (opens in a new tab)</span>
            {out}
          </button>
        ) : upstream ? (
          <a href={upstream} target="_blank" rel="noreferrer" className={item}>
            <CodeXml aria-hidden="true" strokeWidth={2} className={icon} />
            View Source (CIP-113)
            <span className="sr-only"> (opens in a new tab)</span>
            {out}
          </a>
        ) : null}
        {error ? (
          <p role="alert" className="text-[13px] text-[color:var(--tc-c4142f)]">
            {error}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}

/* ---------------------------------------------------------- security panel */

export function SecurityPanel() {
  const report = useSecurityReport().data;
  const release = contractsIndex.release;
  const s = report?.summary;
  const run = report?.preprodLedgerRun;
  const status = s ? (
    <Pill
      className={
        s.fail
          ? "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-c4142f)]"
          : "bg-[#d5f2db] text-[#17702f]"
      }
    >
      {s.fail ? `${s.fail} failing` : "Passed"}
    </Pill>
  ) : (
    "—"
  );
  const rows: [string, ReactNode, boolean][] = [
    ["Test Status", status, Boolean(s && !s.fail)],
    [
      "Open Findings",
      s ? String(s.unresolvedCriticalOrHigh) : "—",
      Boolean(s && !s.unresolvedCriticalOrHigh),
    ],
    [
      "Ledger Rejections",
      run ? `${run.rejectedInPhase2} / ${run.attacks}` : "—",
      Boolean(run && run.rejectedInPhase2 === run.attacks),
    ],
    [
      "Verified By",
      release ? `Release run ${release.commit}` : "—",
      Boolean(release?.passed),
    ],
  ];
  return (
    <Panel
      id="contracts-security"
      aria-labelledby="security-title"
      data-testid="contracts-security"
      className="scroll-mt-[20px] px-[18px] pt-[14px] pb-[12px] 2xl:h-[256px]"
    >
      <Head id="security-title" icon={ShieldCheck}>
        Security &amp; Verification
      </Head>
      <dl className="mt-[12px] flex flex-col gap-[8px] text-[14.5px] text-[color:var(--tc-1e0a10)]">
        {rows.map(([label, value, ok]) => (
          <div key={label} className="flex h-[28px] items-center gap-[12px]">
            <CircleCheck
              aria-hidden="true"
              strokeWidth={2}
              className={cn(
                "size-[22px] shrink-0",
                ok ? "text-[#1b8a3a]" : "text-[color:var(--tc-b9a5ad)]",
              )}
            />
            <dt className="flex-1">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/* ---------------------------------------------------------- contract activity */

const RANGES = [
  { id: "1D", days: 2 },
  { id: "7D", days: 7 },
  { id: "30D", days: 30 },
  { id: "90D", days: 90 },
] as const;
const dayFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function ContractActivity() {
  const series = useAnalytics().data?.transactions ?? null;
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30D");
  const days = RANGES.find((r) => r.id === range)?.days ?? 30;
  const points = useMemo(() => {
    if (!series?.daily?.length) return [];
    const end = slotMs(series.endSlot) ?? 0;
    return series.daily
      .map((d, i) => ({ ...d, at: end - (series.daily.length - 1 - i) * DAY }))
      .slice(-days);
  }, [series, days]);
  const W = 470;
  const H = 150;
  const top = Math.max(4, ...points.map((p) => p.total));
  const step = Math.max(1, Math.ceil(top / 4));
  const max = step * 4;
  const x = (i: number) =>
    points.length > 1 ? (i / (points.length - 1)) * W : W / 2;
  const y = (v: number) => H - (v / max) * H;
  const line = smooth(points.map((p, i) => [x(i), y(p.total)]));
  const total = points.reduce((n, p) => n + p.total, 0);
  const every = Math.max(1, Math.ceil((points.length - 1) / 7));
  const labels = points.length
    ? [
        ...Array.from(
          { length: Math.floor((points.length - 1) / every) + 1 },
          (_, k) => k * every,
        ).filter((i) => points.length - 1 - i >= every),
        points.length - 1,
      ]
    : [];
  const last = points.at(-1);
  return (
    <Panel
      aria-labelledby="activity-title"
      className="px-[17px] pt-[13px] pb-[10px] 2xl:h-[256px]"
    >
      <div className="relative">
        <Head
          id="activity-title"
          icon={ChartColumn}
          sub="Daily protocol transactions across both lanes."
        >
          Contract Activity
        </Head>
        <fieldset className="mt-[8px] flex gap-[6px] sm:absolute sm:top-[0px] sm:right-0 sm:mt-0">
          <legend className="sr-only">Range</legend>
          {RANGES.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={range === o.id}
              onClick={() => setRange(o.id)}
              className={cn(
                "h-[26px] rounded-full px-[11px] text-[13.5px] font-medium",
                range === o.id
                  ? "dash-accent text-white"
                  : "text-[color:var(--tc-1e0a10)] hover:bg-white/70",
              )}
            >
              {o.id}
            </button>
          ))}
        </fieldset>
      </div>
      {points.length ? (
        <div
          data-testid="activity-chart"
          data-range={range}
          data-total={total}
          className="mt-[10px] grid grid-cols-[30px_1fr] gap-x-[8px]"
        >
          <div
            aria-hidden="true"
            className="relative h-[150px] text-[12.5px] text-[color:var(--tc-1e0a10)]"
          >
            {[4, 3, 2, 1, 0].map((k) => (
              <span
                key={k}
                className="absolute right-0 -translate-y-1/2"
                style={{ top: `${((4 - k) / 4) * 100}%` }}
              >
                {k * step}
              </span>
            ))}
          </div>
          <div className="relative">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`${total} protocol transactions over ${points.length} days.`}
              className="h-[150px] w-full overflow-visible"
            >
              <defs>
                <linearGradient id="contract-area" x1="0" x2="0" y1="0" y2="1">
                  <stop
                    offset="0"
                    stopColor="var(--tc-f2385f)"
                    stopOpacity="0.5"
                  />
                  <stop
                    offset="1"
                    stopColor="var(--tc-f2385f)"
                    stopOpacity="0.04"
                  />
                </linearGradient>
              </defs>
              {line ? (
                <>
                  <path
                    d={`${line} L ${W} ${H} L 0 ${H} Z`}
                    fill="url(#contract-area)"
                  />
                  <path
                    d={line}
                    fill="none"
                    stroke="var(--tc-e0164a)"
                    strokeWidth="2.4"
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              ) : null}
            </svg>
            {last ? (
              <>
                <span
                  aria-hidden="true"
                  className="absolute size-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[color:var(--tc-e0164a)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--tc-e0164a)_25%,transparent)]"
                  style={{
                    left: `${(x(points.length - 1) / W) * 100}%`,
                    top: `${(y(last.total) / H) * 100}%`,
                  }}
                />
                <span
                  className="pointer-events-none absolute -translate-x-[85%] rounded-[8px] bg-[color:var(--tc-9c0a2c)] px-[9px] py-[3px] text-[14px] font-medium whitespace-nowrap text-white shadow-[0_4px_10px_color-mix(in_oklab,var(--tc-a0143c)_30%,transparent)]"
                  style={{
                    left: `${(x(points.length - 1) / W) * 100}%`,
                    top: `${Math.max(-6, (y(last.total) / H) * 100 - 30)}%`,
                  }}
                >
                  {last.total.toLocaleString("en-US")}
                  <span className="sr-only"> transactions on the last day</span>
                </span>
              </>
            ) : null}
            <div
              aria-hidden="true"
              className="relative mt-[6px] h-[18px] text-[12.5px] text-[color:var(--tc-1e0a10)]"
            >
              {labels.map((i) => (
                <span
                  key={i}
                  className={cn(
                    "absolute whitespace-nowrap",
                    i === 0
                      ? ""
                      : i === points.length - 1
                        ? "-translate-x-full"
                        : "-translate-x-1/2",
                  )}
                  style={{ left: `${(x(i) / W) * 100}%` }}
                >
                  {dayFmt.format(points[i]?.at ?? 0)}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-[14px] text-[14px] text-[color:var(--tc-3a2a31)]">
          The chain index has not counted protocol transactions yet.
        </p>
      )}
    </Panel>
  );
}

/* ---------------------------------------------------------- test interaction */

type Fn = { id: string; root: "spend" | "mint"; kind: string; label: string };

function functions(): Fn[] {
  const abi = contractsIndex.abi;
  if (!abi) return [];
  type Variant = { kind: string; index: number; fields: [string, string][] };
  const variants = (name: string): Variant[] => {
    const s = abi.schemas[name];
    return s && typeof s === "object" && "variants" in s ? s.variants : [];
  };
  return [
    ...variants("shield/types/AuthAction").map((v) => ({
      id: `mint:${v.kind}`,
      root: "mint" as const,
      kind: v.kind,
      label: `${v.kind} (mint)`,
    })),
    ...variants("shield/types/SpendAction").map((v) => ({
      id: `spend:${v.kind}`,
      root: "spend" as const,
      kind: v.kind,
      label: `${v.kind} (spend)`,
    })),
  ];
}

function template(fn: Fn): string {
  const abi = contractsIndex.abi;
  if (!abi) return "";
  const value: Json =
    fn.root === "mint"
      ? {
          kind: "AuthRedeemer",
          actions: [sample(abi.schemas, "shield/types/AuthAction", fn.kind)],
        }
      : {
          kind: "SpendRedeemer",
          action: sample(abi.schemas, "shield/types/SpendAction", fn.kind),
          funding: [],
        };
  return JSON.stringify(value, null, 2);
}

export function TestInteraction() {
  const fns = useMemo(functions, []);
  const [fnId, setFnId] = useState(fns[0]?.id ?? "");
  const fn = fns.find((f) => f.id === fnId) ?? fns[0];
  const [text, setText] = useState(() => (fn ? template(fn) : ""));
  const [result, setResult] = useState<
    { ok: true; cbor: string } | { ok: false; error: string } | null
  >(null);
  const abi = contractsIndex.abi;
  const run = () => {
    if (!abi || !fn) return;
    try {
      const value = JSON.parse(text) as Json;
      setResult({
        ok: true,
        cbor: encodeData(abi.schemas, abi.roots[fn.root], value),
      });
    } catch (e) {
      setResult({
        ok: false,
        error:
          e instanceof EncodeError
            ? e.message
            : e instanceof SyntaxError
              ? `Not valid JSON: ${e.message}`
              : "The parameters could not be encoded.",
      });
    }
  };
  return (
    <Panel
      id="contracts-interaction"
      aria-labelledby="interaction-title"
      data-testid="contract-interaction"
      className="flex scroll-mt-[20px] flex-col px-[18px] pt-[13px] pb-[12px] 2xl:h-[256px]"
    >
      <Head
        id="interaction-title"
        icon={FlaskConical}
        sub="Encode a redeemer as the Preprod scripts read it."
      >
        Test Interaction (Preprod)
      </Head>
      {abi && fn ? (
        <div className="mt-[8px] flex min-h-0 flex-1 gap-[14px]">
          <div className="flex min-w-0 flex-1 flex-col">
            <label className="flex items-center gap-[14px] text-[14.5px] font-medium text-[color:var(--tc-1e0a10)]">
              <span className="w-[76px] shrink-0">Function</span>
              <span className="relative flex-1">
                <select
                  value={fn.id}
                  onChange={(e) => {
                    const next = fns.find((f) => f.id === e.target.value);
                    if (!next) return;
                    setFnId(next.id);
                    setText(template(next));
                    setResult(null);
                  }}
                  className="h-[32px] w-full appearance-none rounded-[10px] bg-white/80 pr-[30px] pl-[12px] text-[14px] text-[color:var(--tc-1e0a10)] outline-none"
                >
                  {fns.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 10 6"
                  className="pointer-events-none absolute top-1/2 right-[11px] w-[10px] -translate-y-1/2"
                >
                  <path
                    d="M1 1l4 4 4-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  />
                </svg>
              </span>
            </label>
            <label
              htmlFor="interaction-json"
              className="mt-[8px] text-[13px] font-medium text-[color:var(--tc-1e0a10)]"
            >
              Parameters (JSON)
            </label>
            <textarea
              id="interaction-json"
              spellCheck={false}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setResult(null);
              }}
              className="mt-[4px] min-h-[84px] flex-1 resize-none rounded-[10px] bg-white/80 px-[12px] py-[8px] font-mono text-[12.5px] leading-[17px] text-[color:var(--tc-1e0a10)] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tc-c4142f)]"
            />
            <p
              role="status"
              data-testid="interaction-result"
              className={cn(
                "mt-[5px] min-h-[18px] truncate text-[12.5px]",
                result?.ok === false
                  ? "text-[color:var(--tc-c4142f)]"
                  : "text-[#17702f]",
              )}
              title={result?.ok ? result.cbor : undefined}
            >
              {result
                ? result.ok
                  ? `Valid · ${result.cbor.length / 2} bytes · ${result.cbor}`
                  : result.error
                : null}
            </p>
          </div>
          <button
            type="button"
            onClick={run}
            className="dash-accent relative flex w-[86px] shrink-0 flex-col items-center justify-center gap-[6px] self-stretch rounded-[16px] text-[15px] leading-[19px] font-medium text-white sm:my-[24px]"
          >
            <Play aria-hidden="true" strokeWidth={2} className="size-[24px]" />
            Run
            <br />
            (Test)
          </button>
        </div>
      ) : (
        <p className="mt-[12px] text-[14px] text-[color:var(--tc-3a2a31)]">
          The Shield ABI is not built yet: run the on-chain build to enable test
          encoding.
        </p>
      )}
    </Panel>
  );
}
