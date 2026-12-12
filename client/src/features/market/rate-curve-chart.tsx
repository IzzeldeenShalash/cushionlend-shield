import { ChartScatter } from "lucide-react";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import { Link } from "react-router";
import { ScrollRegion } from "../../components/ui/primitives";
import { cn } from "../../lib/cn";
import { Panel, Title } from "../dashboard/parts";
import { duration, type OfferView, units } from "./model";
import {
  bestRates,
  bpsText,
  type CurvePoint,
  curvePoints,
  dotSize,
  longestDays,
  type Protection,
  rateAxis,
  rateY,
  TERM_BUCKETS,
  tableOrder,
  termX,
} from "./rate-curve";

/*
 * Open offers by term against their rate, with the best rate of each term
 * range. Drawn like the Analytics charts (SVG grid and lines, HTML marks over
 * them) so every dot is a real, focusable link to the offer.
 */

const H = 240;
const W = 600;
const VIEWS = ["Chart", "Table"] as const;
type View = (typeof VIEWS)[number];

const PROTECTION: Record<Protection, string> = {
  required: "Protection required",
  optional: "Protection allowed",
  none: "No protection",
};

function protectionDetail(p: CurvePoint): string {
  if (p.protection === "required")
    return `Required: ${units(p.minProtection.toString())} to ${units(p.maxProtection.toString())}`;
  if (p.protection === "optional")
    return `Allowed: up to ${units(p.maxProtection.toString())}`;
  return "Not allowed";
}

/** Who may accept a private offer. */
const privacy = (p: CurvePoint) =>
  p.restricted
    ? "private offer for another borrower"
    : p.private
      ? "private offer for you"
      : "";

/** Open native offers are borrowed from their page; others show their terms. */
const borrowable = (p: CurvePoint) => p.lane === "native" && !p.restricted;
const hrefOf = (p: CurvePoint) =>
  borrowable(p)
    ? `/app/borrow/${encodeURIComponent(p.ref)}`
    : `/app/market?offer=${encodeURIComponent(p.ref)}`;

const termText = (p: CurvePoint) => duration(p.durationMs.toString());

function describe(p: CurvePoint, best: boolean): string {
  return `${units(p.principal.toString())} at ${bpsText(p.rateBps)} for ${termText(p)}, ${PROTECTION[p.protection].toLowerCase()}${privacy(p) ? `, ${privacy(p)}` : ""}${best ? ", best rate in its term range" : ""}`;
}

function Mark({ protection, best }: { protection: Protection; best: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block size-full rounded-full border-[2.5px] border-[color:var(--tc-a3112e)]",
        protection === "none"
          ? "bg-white"
          : protection === "required"
            ? "bg-[color:var(--tc-a3112e)]"
            : "bg-[radial-gradient(circle,var(--tc-a3112e)_0_30%,#fff_38%)]",
        best &&
          "shadow-[0_0_0_3px_#fff,0_0_0_5.5px_var(--tc-5c0a1c)] border-[color:var(--tc-5c0a1c)]",
      )}
    />
  );
}

function Legend() {
  const item = "flex items-center gap-[7px]";
  return (
    <ul className="mt-[10px] flex flex-wrap gap-x-[18px] gap-y-[6px] text-[13px] text-[color:var(--tc-2a1218)]">
      <li className={item}>
        <span className="size-[12px]">
          <Mark protection="required" best={false} />
        </span>
        Protection required (filled)
      </li>
      <li className={item}>
        <span className="size-[12px]">
          <Mark protection="optional" best={false} />
        </span>
        Protection allowed (dot in a ring)
      </li>
      <li className={item}>
        <span className="size-[12px]">
          <Mark protection="none" best={false} />
        </span>
        No protection (hollow)
      </li>
      <li className={item}>
        <span className="size-[12px]">
          <Mark protection="optional" best />
        </span>
        Best rate in its range (ringed)
      </li>
      <li className={item}>
        <svg aria-hidden="true" width="22" height="6" className="shrink-0">
          <line
            x1="0"
            x2="22"
            y1="3"
            y2="3"
            stroke="var(--tc-5c0a1c)"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        </svg>
        Best-rate line per term range
      </li>
      <li className={item}>Larger dots lend more</li>
    </ul>
  );
}

function Tip({
  id,
  p,
  best,
  x,
  y,
}: {
  id: string;
  p: CurvePoint;
  best: boolean;
  x: number;
  y: number;
}) {
  // Kept inside the plot: anchored left near the left edge, right near the right.
  const anchor =
    x < 0.25
      ? "translate-x-[-12px]"
      : x > 0.75
        ? "-translate-x-[calc(100%-12px)]"
        : "-translate-x-1/2";
  const below = y < 0.4;
  return (
    <div
      id={id}
      role="tooltip"
      data-testid="rate-curve-tip"
      className={cn(
        "figures pointer-events-none absolute z-[5] w-max max-w-[260px] rounded-[12px] bg-[color:var(--tc-2a0d14)] px-[12px] py-[9px] text-[13px] leading-[18px] text-white shadow-[0_10px_28px_rgb(42_13_20/0.3)]",
        anchor,
        below ? "translate-y-[22px]" : "-translate-y-[calc(100%+22px)]",
      )}
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
    >
      <p className="text-[14.5px] font-bold">{units(p.principal.toString())}</p>
      <dl className="mt-[3px] grid grid-cols-[auto_1fr] gap-x-[10px]">
        <dt className="text-white/80">Rate</dt>
        <dd>
          {bpsText(p.rateBps)} over the term
          {best ? " · best in range" : ""}
        </dd>
        <dt className="text-white/80">Term</dt>
        <dd>{termText(p)}</dd>
        <dt className="text-white/80">Protection</dt>
        <dd>{protectionDetail(p)}</dd>
      </dl>
      <p className="mt-[4px] text-[12px] text-white/80">
        {p.restricted
          ? "Private offer: only its named borrower can accept. Select to see its terms."
          : borrowable(p)
            ? `${p.private ? "Private offer for you. " : ""}Select to borrow with this offer.`
            : "Select to see its terms."}
      </p>
    </div>
  );
}

function Chart({
  points,
  bestRefs,
}: {
  points: CurvePoint[];
  bestRefs: Set<string>;
}) {
  const tipId = useId();
  const [active, setActive] = useState<string | null>(null);
  const summaries = useMemo(() => bestRates(points), [points]);
  const longest = longestDays(points);
  // Bigints: Math.max does not take them.
  let maxBps = 0n;
  let largest = 0n;
  for (const p of points) {
    if (p.rateBps > maxBps) maxBps = p.rateBps;
    if (p.principal > largest) largest = p.principal;
  }
  const { step, top } = rateAxis(maxBps);
  const ticks: bigint[] = [];
  for (let t = 0n; t <= top; t += step) ticks.push(t);
  // Largest dots first so smaller ones stay on top and reachable.
  const drawn = [...points].sort((a, b) =>
    a.principal === b.principal ? 0 : a.principal > b.principal ? -1 : 1,
  );
  const current = points.find((p) => p.ref === active) ?? null;
  const n = TERM_BUCKETS.length;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") setActive(null);
  };
  return (
    <div data-testid="rate-curve-chart" className="mt-[14px]">
      <div className="grid grid-cols-[46px_minmax(0,1fr)] gap-x-[8px]">
        <div
          aria-hidden="true"
          className="relative text-[12px] text-[color:var(--tc-2a0d14)]"
          style={{ height: H }}
        >
          {ticks.map((t) => (
            <span
              key={t.toString()}
              className="figures absolute right-0 -translate-y-1/2"
              style={{ top: `${rateY(t, top) * 100}%` }}
            >
              {`${t / 100n}${t % 100n ? `.${(t % 100n).toString().padStart(2, "0")}` : ""}%`}
            </span>
          ))}
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: Escape only dismisses the tooltip; the links inside are the controls */}
        <div
          className="relative"
          style={{ height: H }}
          onMouseLeave={() => setActive(null)}
          onKeyDown={onKey}
        >
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
          >
            {summaries.map((_, i) =>
              i % 2 ? (
                <rect
                  key={`band-${TERM_BUCKETS[i]?.id}`}
                  x={(i / n) * W}
                  y="0"
                  width={W / n}
                  height={H}
                  fill="rgb(255 255 255 / 0.28)"
                />
              ) : null,
            )}
            {ticks.slice(1).map((t) => (
              <line
                key={t.toString()}
                x1="0"
                x2={W}
                y1={rateY(t, top) * H}
                y2={rateY(t, top) * H}
                stroke="var(--tc-ecd5de)"
                strokeDasharray="3 4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <line
              x1="0"
              x2={W}
              y1={H}
              y2={H}
              stroke="var(--tc-dcc8d2)"
              vectorEffect="non-scaling-stroke"
            />
            {summaries.map((s, i) =>
              s.best ? (
                <line
                  key={s.bucket.id}
                  data-best-line={s.bucket.id}
                  data-rate-bps={s.best.rateBps.toString()}
                  x1={(i / n) * W + 4}
                  x2={((i + 1) / n) * W - 4}
                  y1={rateY(s.best.rateBps, top) * H}
                  y2={rateY(s.best.rateBps, top) * H}
                  stroke="var(--tc-5c0a1c)"
                  strokeWidth="2"
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null,
            )}
          </svg>
          {summaries.map((s, i) =>
            s.best ? (
              <span
                key={s.bucket.id}
                aria-hidden="true"
                className="figures pointer-events-none absolute z-[1] -translate-y-[calc(100%+3px)] rounded-[6px] bg-white/80 px-[5px] text-[11.5px] leading-[16px] font-semibold whitespace-nowrap text-[color:var(--tc-5c0a1c)]"
                style={{
                  left: `calc(${(i / n) * 100}% + 4px)`,
                  top: `${rateY(s.best.rateBps, top) * 100}%`,
                }}
              >
                Best {bpsText(s.best.rateBps)}
              </span>
            ) : s.count === 0 ? (
              <span
                key={s.bucket.id}
                aria-hidden="true"
                className="pointer-events-none absolute bottom-[8px] -translate-x-1/2 text-[12px] whitespace-nowrap text-[color:var(--tc-5a464e)]"
                style={{ left: `${((i + 0.5) / n) * 100}%` }}
              >
                No offers
              </span>
            ) : null,
          )}
          <ul
            aria-label="Open offers on the rate curve"
            className="pointer-events-none absolute inset-0"
          >
            {drawn.map((p) => {
              const size = dotSize(p.principal, largest);
              const hit = Math.max(size, 28);
              const x = termX(p.durationMs, longest);
              const y = rateY(p.rateBps, top);
              const best = bestRefs.has(p.ref);
              return (
                <li
                  key={p.ref}
                  className="pointer-events-auto absolute z-[2] -translate-x-1/2 -translate-y-1/2"
                  style={{
                    left: `${x * 100}%`,
                    top: `${y * 100}%`,
                    width: hit,
                    height: hit,
                  }}
                >
                  <Link
                    to={hrefOf(p)}
                    data-curve-dot={p.ref}
                    data-rate-bps={p.rateBps.toString()}
                    data-bucket={p.bucket}
                    data-best={best ? "true" : undefined}
                    aria-label={describe(p, best)}
                    aria-describedby={active === p.ref ? tipId : undefined}
                    onMouseEnter={() => setActive(p.ref)}
                    onFocus={() => setActive(p.ref)}
                    onBlur={() => setActive(null)}
                    className="grid size-full place-items-center rounded-full"
                  >
                    <span
                      className="block transition-transform hover:scale-110"
                      style={{ width: size, height: size }}
                    >
                      <Mark protection={p.protection} best={best} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {current ? (
            <Tip
              id={tipId}
              p={current}
              best={bestRefs.has(current.ref)}
              x={termX(current.durationMs, longest)}
              y={rateY(current.rateBps, top)}
            />
          ) : null}
        </div>
      </div>
      <div className="grid grid-cols-[46px_minmax(0,1fr)] gap-x-[8px]">
        <span />
        <div
          aria-hidden="true"
          className="mt-[6px] grid text-center text-[12px] leading-[15px] text-[color:var(--tc-2a0d14)]"
          style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}
        >
          {summaries.map((s) => (
            <span key={s.bucket.id} className="px-[2px]">
              <span className="block font-semibold">{s.bucket.short}</span>
              <span className="block text-[color:var(--tc-5a464e)]">
                {s.count} {s.count === 1 ? "offer" : "offers"}
              </span>
            </span>
          ))}
        </div>
      </div>
      <p
        aria-hidden="true"
        className="mt-[4px] text-center text-[12px] text-[color:var(--tc-5a464e)]"
      >
        Term range (each range is a quarter of the axis; the last ends at{" "}
        {longest.toString()} days)
      </p>
    </div>
  );
}

const th = "py-[6px] pr-3 text-left font-semibold";
const td = "py-[7px] pr-3";

function Table({
  points,
  bestRefs,
}: {
  points: CurvePoint[];
  bestRefs: Set<string>;
}) {
  const label = Object.fromEntries(TERM_BUCKETS.map((b) => [b.id, b.label]));
  return (
    <ScrollRegion
      className="mt-[12px] overflow-x-auto"
      label="Rate curve as a table"
    >
      <table
        className="figures w-full min-w-[600px] text-[14px] text-[color:var(--tc-1e0a10)]"
        data-testid="rate-table"
      >
        <caption className="sr-only">
          Open offers by term range, lowest rate first in each range
        </caption>
        <thead>
          <tr className="border-b border-[color:var(--tc-ead3dc)] text-[13px] text-[color:var(--tc-5a464e)]">
            <th scope="col" className={th}>
              Term range
            </th>
            <th scope="col" className={th}>
              Rate over the term
            </th>
            <th scope="col" className={th}>
              Term
            </th>
            <th scope="col" className={th}>
              Principal
            </th>
            <th scope="col" className={th}>
              Protection
            </th>
            <th scope="col" className="py-[6px] text-left font-semibold">
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {tableOrder(points).map((p) => {
            const best = bestRefs.has(p.ref);
            return (
              <tr
                key={p.ref}
                data-curve-row={p.ref}
                data-best={best ? "true" : undefined}
                className="border-b border-[color:var(--tc-f0e2e8)] last:border-0"
              >
                <th scope="row" className={cn(td, "text-left font-medium")}>
                  {label[p.bucket]}
                </th>
                <td className={cn(td, "font-semibold")}>
                  {bpsText(p.rateBps)}
                  {best ? (
                    <span className="ml-[6px] rounded-full bg-[color:var(--tc-f9dfe7)] px-[7px] text-[12px] text-[color:var(--tc-a3112e)]">
                      Best in range
                    </span>
                  ) : null}
                </td>
                <td className={td}>{termText(p)}</td>
                <td className={td}>{units(p.principal.toString())}</td>
                <td className={td}>
                  {protectionDetail(p)}
                  {privacy(p) ? ` · ${privacy(p)}` : ""}
                </td>
                <td className="py-[7px]">
                  <Link
                    to={hrefOf(p)}
                    aria-label={`${borrowable(p) ? "Borrow" : "View terms"}: ${describe(p, best)}`}
                    className="font-semibold text-[color:var(--tc-a3112e)] underline"
                  >
                    {borrowable(p) ? "Borrow" : "View terms"}
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/** The rate curve of the offers on screen; nothing while there are none. */
export function RateCurve({
  offers,
  more,
  viewer,
}: {
  offers: readonly OfferView[];
  /** More offers exist beyond the loaded pages. */
  more: boolean;
  /** The connected wallet's payment key hash: its own private offers count. */
  viewer: string | null;
}) {
  const [view, setView] = useState<View>("Chart");
  const points = useMemo(() => curvePoints(offers, viewer), [offers, viewer]);
  const bestRefs = useMemo(
    () =>
      new Set(bestRates(points).flatMap((s) => (s.best ? [s.best.ref] : []))),
    [points],
  );
  if (points.length === 0) return null;
  return (
    <Panel
      aria-labelledby="rate-curve-title"
      data-testid="rate-curve"
      data-view={view.toLowerCase()}
      className="px-[20px] pt-[16px] pb-[16px]"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-[220px] flex-1">
          <Title id="rate-curve-title">
            <ChartScatter
              aria-hidden="true"
              strokeWidth={1.8}
              className="size-[22px] text-[color:var(--tc-b3123a)]"
            />
            Rate Curve
          </Title>
          <p className="text-[13.5px] text-[color:var(--tc-3a2a31)]">
            Each dot is an open offer: its term against the interest it charges
            over that term, as a share of principal. Select a dot to borrow.
          </p>
        </div>
        <fieldset className="flex gap-[4px] rounded-full bg-white/55 p-[3px]">
          <legend className="sr-only">Rate curve view</legend>
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                "h-[30px] rounded-full px-[14px] text-[13.5px] font-medium",
                view === v
                  ? "dash-accent text-white"
                  : "text-[color:var(--tc-2a0d14)] hover:bg-white/80",
              )}
            >
              {v}
            </button>
          ))}
        </fieldset>
      </div>
      {view === "Chart" ? (
        <>
          <Chart points={points} bestRefs={bestRefs} />
          <Legend />
        </>
      ) : (
        <Table points={points} bestRefs={bestRefs} />
      )}
      <p className="mt-[8px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
        {points.length} {points.length === 1 ? "offer" : "offers"} shown
        {more ? "; load more offers below to add them" : ""}. Rates are exact
        and not annualized.
      </p>
    </Panel>
  );
}
