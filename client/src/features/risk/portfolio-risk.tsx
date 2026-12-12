import {
  ArrowRight,
  Bolt,
  CalendarClock,
  ChartColumnIncreasing,
  CircleGauge,
  Droplet,
  Gauge,
  Layers,
  type LucideIcon,
  Network,
  Percent,
  Shield,
  ShieldAlert,
  TrendingDown,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { ScrollRegion } from "../../components/ui/primitives";
import { cn } from "../../lib/cn";
import { useCredit } from "../analytics/model";
import {
  isNative,
  Panel,
  Performance,
  StatCard,
  Title,
  tokens,
} from "../dashboard/parts";
import { type LoanView, useLoanPositions } from "../loans/model";
import { useListings } from "../positions/model";
import { useWallet } from "../wallet/wallet-context";
import type { Inputs } from "./model";
import { addShock, parseShock } from "./scenario-link";

const DAY = 86_400_000;

/** tUSDM a unit of ADA collateral fetches at the lab's assumptions. */
export function rateOf(i: Inputs): number | null {
  const ada = Number(i.adaPrice);
  const token = Number(i.tokenPrice);
  const cut = Number(i.haircut);
  if (![ada, token, cut].every(Number.isFinite) || token <= 0) return null;
  if (cut < 0 || cut > 100) return null;
  return (ada / token) * (1 - cut / 100);
}

export type Book = {
  lending: LoanView[];
  borrowing: LoanView[];
  protecting: LoanView[];
  other: number;
  pkh: string;
  listed: Set<string>;
};

export const debt = (l: LoanView) => Number(l.remainingDebt);
export const reserves = (l: LoanView) =>
  l.protectors.reduce((s, p) => s + Number(p.remainingReserve), 0);
export const collateral = (l: LoanView, rate: number) =>
  (Number(l.remainingCollateralLovelace) / 1e6) * rate;
export const mine = (l: LoanView, pkh: string) =>
  l.protectors
    .filter((p) => p.protector === pkh)
    .reduce((s, p) => s + Number(p.remainingReserve), 0);

/** The book's risk if every borrower defaulted at this collateral rate. */
export function at(book: Book, rate: number) {
  const lenderLoss = book.lending.reduce(
    (s, l) => s + Math.max(0, debt(l) - reserves(l) - collateral(l, rate)),
    0,
  );
  // Reserves pay the lender first, pro rata, up to the remaining debt.
  const protectorLoss = book.protecting.reduce((s, l) => {
    const r = reserves(l);
    return s + (r > 0 ? mine(l, book.pkh) * Math.min(1, debt(l) / r) : 0);
  }, 0);
  const loans = [
    ...new Map(
      [...book.lending, ...book.borrowing].map((l) => [l.loanId, l]),
    ).values(),
  ];
  const owed = loans.reduce((s, l) => s + debt(l), 0);
  const value = loans.reduce((s, l) => s + collateral(l, rate), 0);
  const gap = loans.reduce(
    (s, l) => s + Math.max(0, debt(l) - reserves(l) - collateral(l, rate)),
    0,
  );
  return {
    loss: lenderLoss + protectorLoss,
    lenderLoss,
    protectorLoss,
    collateral: value,
    health: owed > 0 ? value / owed : null,
    shortfall: owed > 0 ? gap / owed : null,
  };
}

export function useBook(address: string | null): {
  book: Book | null;
  loading: boolean;
} {
  const positions = useLoanPositions(address);
  const listings = useListings({ seller: address ?? undefined });
  const p = positions.data;
  if (!address || !p) return { book: null, loading: Boolean(address) };
  const live = (xs: LoanView[]) => xs.filter((l) => l.status === "active");
  const native = (xs: LoanView[]) =>
    live(xs).filter((l) => isNative(l.principalAsset));
  const all = [...live(p.lending), ...live(p.borrowing), ...live(p.protecting)];
  return {
    loading: false,
    book: {
      lending: native(p.lending),
      borrowing: native(p.borrowing),
      protecting: native(p.protecting),
      other: new Set(
        all.filter((l) => !isNative(l.principalAsset)).map((l) => l.loanId),
      ).size,
      pkh: p.paymentKeyHash,
      listed: new Set(
        (listings.data?.items ?? [])
          .filter((l) => l.validity === "valid")
          .map((l) => `${l.role}:${l.loanId}`),
      ),
    },
  };
}

/** Each position's exposure: debt owed to or by the wallet, or its reserve. */
export function exposures(book: Book) {
  return [
    ...book.lending.map((l) => ({
      l,
      kind: book.listed.has(`lender:${l.loanId}`) ? "listed" : "lending",
      v: debt(l),
    })),
    ...book.borrowing.map((l) => ({ l, kind: "borrowing", v: debt(l) })),
    ...book.protecting.map((l) => ({
      l,
      kind: book.listed.has(`protector:${l.loanId}`) ? "listed" : "protection",
      v: mine(l, book.pkh),
    })),
  ];
}

export const pct = (v: number | null, digits = 1) =>
  v === null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(digits)}%`;
export const whole = (v: number) => tokens(BigInt(Math.round(v)));

export function level(score: number) {
  return score < 34
    ? ["Low Risk", "bg-[#dcf1e0] text-[#1b6e31]"]
    : score < 67
      ? ["Moderate Risk", "bg-[#fde8c8] text-[#7a4005]"]
      : [
          "High Risk",
          "bg-[color:var(--tc-fbe0e5)] text-[color:var(--tc-9c0c28)]",
        ];
}

/* ---------------------------------------------------------------- exposure */

export const SLICES = [
  { id: "lending", label: "Lending", color: "var(--tc-8f0c26)" },
  { id: "borrowing", label: "Borrowing", color: "var(--tc-c4142f)" },
  { id: "protection", label: "Protection", color: "var(--tc-e0466b)" },
  { id: "listed", label: "Secondary Market", color: "var(--tc-f08aa4)" },
  { id: "other", label: "Other", color: "var(--tc-f6c3d1)" },
] as const;

function Exposure({
  book,
  connected,
}: {
  book: Book | null;
  connected: boolean;
}) {
  const rows = book ? exposures(book) : [];
  const total = rows.reduce((s, r) => s + r.v, 0);
  const parts = SLICES.map((s) => {
    const v = rows.filter((r) => r.kind === s.id).reduce((a, r) => a + r.v, 0);
    return { ...s, v, share: total > 0 ? v / total : 0 };
  });
  const R = 70;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <Panel
      aria-labelledby="exposure-title"
      className="px-[20px] pt-[16px] pb-[16px]"
    >
      <Title id="exposure-title">Risk Exposure</Title>
      <p className="text-[14px] text-[color:var(--tc-2a1218)]">
        Where your positions sit: debt owed to you or by you, and reserves you
        committed (tUSDM).
      </p>
      {!connected ? (
        <p className="py-[30px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Connect a wallet to see your exposure.
        </p>
      ) : (
        <div className="mt-[10px] grid items-center gap-[18px] sm:grid-cols-[190px_1fr]">
          <div className="relative mx-auto size-[180px]">
            <svg
              viewBox="0 0 180 180"
              role="img"
              aria-label={`Total exposure ${whole(total)} tUSDM: ${parts
                .filter((p) => p.v > 0)
                .map((p) => `${p.label} ${pct(p.share)}`)
                .join(", ")}`}
              className="size-full -rotate-90"
            >
              <circle
                cx="90"
                cy="90"
                r={R}
                fill="none"
                stroke="rgb(255 255 255 / 0.7)"
                strokeWidth="26"
              />
              {parts.map((p) => {
                if (p.v <= 0) return null;
                const len = p.share * C;
                const el = (
                  <circle
                    key={p.id}
                    cx="90"
                    cy="90"
                    r={R}
                    fill="none"
                    stroke={p.color}
                    strokeWidth="26"
                    strokeDasharray={`${len} ${C - len}`}
                    strokeDashoffset={-offset}
                  />
                );
                offset += len;
                return el;
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="figures text-[22px] leading-[28px] font-bold text-[color:var(--tc-1e0a10)]">
                {whole(total)}
              </span>
              <span className="text-[13px] text-[color:var(--tc-2a1218)]">
                Total Exposure
              </span>
            </div>
          </div>
          <ul className="figures flex flex-col gap-[9px] text-[14.5px] text-[color:var(--tc-1e0a10)]">
            {parts.map((p) => (
              <li
                key={p.id}
                data-exposure={p.id}
                className="grid grid-cols-[14px_1fr_auto_auto] items-center gap-x-[12px]"
              >
                <span
                  aria-hidden="true"
                  className="size-[12px] rounded-full"
                  style={{ background: p.color }}
                />
                <span>{p.label}</span>
                <span className="text-right">{pct(p.share)}</span>
                <span className="min-w-[84px] text-right font-semibold">
                  {p.id === "other"
                    ? `${book?.other ?? 0} CIP-113`
                    : `${whole(p.v)} tUSDM`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------- stress test */

export const SCENARIOS: { name: string; shock: number; icon: LucideIcon }[] = [
  { name: "Mild Bear", shock: -10, icon: ChartColumnIncreasing },
  { name: "Moderate Bear", shock: -25, icon: ChartColumnIncreasing },
  { name: "Severe Bear", shock: -40, icon: ChartColumnIncreasing },
  { name: "Black Swan", shock: -60, icon: Bolt },
];

function Stress({
  book,
  rate,
  custom,
  onCustom,
}: {
  book: Book | null;
  rate: number | null;
  custom: number[];
  onCustom: (shocks: number[]) => void;
}) {
  const [text, setText] = useState("-50");
  const [error, setError] = useState<string | null>(null);
  const base = book && rate !== null ? at(book, rate) : null;
  const run = (event: FormEvent) => {
    event.preventDefault();
    const v = parseShock(text);
    if (v === null) {
      setError("Enter a price change from -99 to 99 percent.");
      return;
    }
    setError(null);
    onCustom(addShock(custom, v));
  };
  const rows = [
    ...SCENARIOS,
    ...custom.map((shock) => ({ name: "Your test", shock, icon: Gauge })),
  ];
  return (
    <Panel
      aria-labelledby="stress-title"
      className="px-[18px] pt-[16px] pb-[14px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Title id="stress-title">Stress Test</Title>
        <form onSubmit={run} className="flex items-center gap-[6px]">
          <label className="sr-only" htmlFor="stress-shock">
            ADA price change (%)
          </label>
          <input
            id="stress-shock"
            value={text}
            inputMode="decimal"
            onChange={(e) => setText(e.target.value)}
            className="figures h-[28px] w-[56px] rounded-[8px] bg-white/70 px-[6px] text-right text-[13px] outline-none"
          />
          <span className="text-[13px]">%</span>
          <button
            type="submit"
            className="inline-flex h-[28px] items-center gap-[4px] rounded-[9px] bg-[color:var(--tc-f9dfe7)] px-[10px] text-[13px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-[color:var(--tc-a3112e)] hover:text-white"
          >
            Run New Test
            <ArrowRight aria-hidden className="size-[14px]" />
          </button>
        </form>
      </div>
      <p className="text-[13.5px] text-[color:var(--tc-2a1218)]">
        Your positions if ADA falls from your assumed price, and every borrower
        then defaults.
      </p>
      {error ? (
        <p role="alert" className="text-[13px] text-[color:var(--tc-9c0c28)]">
          {error}
        </p>
      ) : null}
      <ScrollRegion
        label="Stress test results"
        className="mt-[8px] overflow-x-auto"
      >
        <table className="figures w-full min-w-[440px] text-[14px] text-[color:var(--tc-1e0a10)]">
          <thead>
            <tr className="text-left text-[12.5px] text-[color:var(--tc-2a1218)]">
              <th scope="col" className="pb-[4px] font-medium">
                Scenario
              </th>
              <th scope="col" className="font-medium">
                Price Shock
              </th>
              <th scope="col" className="font-medium">
                Health Factor
              </th>
              <th scope="col" className="font-medium">
                Shortfall Risk
              </th>
              <th scope="col" className="text-right font-medium">
                Impact (tUSDM)
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const r =
                book && rate !== null
                  ? at(book, rate * (1 + s.shock / 100))
                  : null;
              const impact = r && base ? base.loss - r.loss : null;
              return (
                <tr
                  key={`${s.name}${s.shock}`}
                  data-scenario={s.shock}
                  className="border-t border-white/60"
                >
                  <th
                    scope="row"
                    className="flex items-center gap-[8px] py-[7px] text-left font-medium"
                  >
                    <s.icon
                      aria-hidden="true"
                      strokeWidth={2}
                      className="size-[16px] text-[color:var(--tc-c4142f)]"
                    />
                    {s.name}
                  </th>
                  <td className="font-semibold text-[color:var(--tc-9c0c28)]">
                    {s.shock > 0 ? "+" : ""}
                    {s.shock}%
                  </td>
                  <td>{r?.health == null ? "—" : r.health.toFixed(2)}</td>
                  <td>{pct(r?.shortfall ?? null)}</td>
                  <td className="text-right">
                    <span
                      className={cn(
                        "rounded-[7px] px-[7px] py-[1px] font-semibold",
                        impact !== null && impact < 0
                          ? "bg-[color:var(--tc-fbe0e5)] text-[color:var(--tc-9c0c28)]"
                          : "bg-white/70",
                      )}
                    >
                      {impact === null
                        ? "—"
                        : impact === 0
                          ? "0"
                          : `${impact < 0 ? "−" : "+"}${whole(Math.abs(impact))}`}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>
    </Panel>
  );
}

/* ------------------------------------------------------------ risk drivers */

function Drivers({
  book,
  rate,
  now,
}: {
  book: Book | null;
  rate: number | null;
  now: number;
}) {
  const rows = book ? exposures(book) : [];
  const total = rows.reduce((s, r) => s + r.v, 0);
  const r = book && rate !== null ? at(book, rate) : null;
  const backed =
    book && rate !== null
      ? book.lending.reduce(
          (s, l) =>
            s +
            Math.min(Math.max(0, debt(l) - reserves(l)), collateral(l, rate)),
          0,
        )
      : 0;
  const share = (v: number) => (total > 0 ? v / total : null);
  const drivers: [string, LucideIcon, number | null][] = [
    ["ADA Price Dependence", TrendingDown, share(backed)],
    [
      "Reserves at Risk",
      Shield,
      share(
        rows
          .filter((x) => x.l && book?.protecting.includes(x.l))
          .reduce((s, x) => s + x.v, 0),
      ),
    ],
    ["Uncovered Debt", Droplet, share(r?.lenderLoss ?? 0)],
    ["Concentration", Network, share(Math.max(0, ...rows.map((x) => x.v)))],
    [
      "Due Within 7 Days",
      CalendarClock,
      share(
        rows
          .filter((x) => Number(x.l.maturityMs) - now <= 7 * DAY)
          .reduce((s, x) => s + x.v, 0),
      ),
    ],
  ];
  return (
    <Panel
      aria-labelledby="drivers-title"
      className="px-[18px] pt-[16px] pb-[14px]"
    >
      <Title id="drivers-title">Risk Drivers</Title>
      <p className="text-[13.5px] text-[color:var(--tc-2a1218)]">
        Share of your exposure behind each factor.
      </p>
      <ul className="mt-[10px] flex flex-col gap-[12px]">
        {drivers.map(([label, Icon, v]) => (
          <li
            key={label}
            data-driver={label}
            className="grid grid-cols-[22px_minmax(0,1fr)_minmax(60px,0.9fr)_48px] items-center gap-x-[10px] text-[14px] text-[color:var(--tc-1e0a10)]"
          >
            <Icon
              aria-hidden="true"
              strokeWidth={1.9}
              className="size-[19px] text-[color:var(--tc-c4142f)]"
            />
            <span className="truncate font-medium">{label}</span>
            <span
              aria-hidden="true"
              className="h-[10px] overflow-hidden rounded-full bg-white/70"
            >
              <span
                className="block h-full rounded-full bg-[linear-gradient(90deg,var(--tc-8f0c26),var(--tc-d6385f))]"
                style={{ width: `${Math.min(100, (v ?? 0) * 100)}%` }}
              />
            </span>
            <span className="figures text-right font-semibold">
              {pct(v, 0)}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ------------------------------------------------------------- correlation */

function pearson(a: number[], b: number[]): number | null {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    const x = (a[i] ?? 0) - ma;
    const y = (b[i] ?? 0) - mb;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  return aa > 1e-12 && bb > 1e-12 ? ab / Math.sqrt(aa * bb) : null;
}

function Correlation({
  book,
  rate,
}: {
  book: Book | null;
  rate: number | null;
}) {
  const shocks = [0, ...SCENARIOS.map((s) => s.shock)];
  const runs =
    book && rate !== null
      ? shocks.map((s) => ({
          p: rate * (1 + s / 100),
          r: at(book, rate * (1 + s / 100)),
        }))
      : [];
  const series: [string, number[]][] = [
    ["ADA", runs.map((x) => x.p)],
    ["Collateral", runs.map((x) => x.r.collateral)],
    ["Health", runs.map((x) => x.r.health ?? 0)],
    ["Shortfall", runs.map((x) => x.r.shortfall ?? 0)],
    ["Loss", runs.map((x) => x.r.loss)],
  ];
  return (
    <Panel
      aria-labelledby="corr-title"
      className="px-[18px] pt-[16px] pb-[14px]"
    >
      <Title id="corr-title">Correlation Matrix</Title>
      <p className="text-[13.5px] text-[color:var(--tc-2a1218)]">
        How your figures move together across the stress tests.
      </p>
      {runs.length === 0 ? (
        <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
          {book
            ? "Fix the price assumptions to compute it."
            : "Connect a wallet to compute it."}
        </p>
      ) : (
        <ScrollRegion
          label="Correlation matrix"
          className="mt-[8px] overflow-x-auto"
        >
          <table className="figures w-full min-w-[330px] text-center text-[13px] text-[color:var(--tc-1e0a10)]">
            <thead>
              <tr>
                <td />
                {series.map(([name]) => (
                  <th
                    key={name}
                    scope="col"
                    className="pb-[4px] text-[12px] font-semibold"
                  >
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map(([row, a]) => (
                <tr key={row}>
                  <th
                    scope="row"
                    className="pr-[6px] text-left text-[12px] font-semibold"
                  >
                    {row}
                  </th>
                  {series.map(([col, b]) => {
                    const v = row === col ? 1 : pearson(a, b);
                    const strength = v === null ? 0 : Math.abs(v);
                    return (
                      <td key={col} className="p-[2px]">
                        <span
                          data-corr={`${row}-${col}`}
                          className={cn(
                            "block rounded-[6px] py-[5px]",
                            strength > 0.95
                              ? "bg-[color:var(--tc-a3112e)] text-white"
                              : strength > 0.6
                                ? "bg-[color:var(--tc-f3b3c4)]"
                                : strength > 0.2
                                  ? "bg-[color:var(--tc-fbe0e5)]"
                                  : "bg-white/70",
                          )}
                        >
                          {v === null ? "—" : v.toFixed(2)}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </Panel>
  );
}

/* ---------------------------------------------------------------- overview */

const JUMPS = [
  { id: "risk-top", label: "Overview", icon: null },
  { id: "stress-title", label: "Stress Test", icon: TrendingDown },
  { id: "inputs-title", label: "Scenario Analysis", icon: Layers },
  { id: "drivers-title", label: "Risk Drivers", icon: CircleGauge },
  { id: "corr-title", label: "Correlation", icon: Network },
] as const;

/** The wallet's agreements through the lab's assumptions (MCP F15). */
export function PortfolioRisk({
  inputs,
  part,
  shocks = [],
  onShocks = () => undefined,
}: {
  inputs: Inputs;
  part: "stats" | "panels";
  /** The stress test's custom price shocks (percent), at most two. */
  shocks?: number[];
  onShocks?: (shocks: number[]) => void;
}) {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const { book, loading } = useBook(address);
  const credit = useCredit(address ?? undefined);
  const [jump, setJump] = useState<string>("risk-top");
  const rate = rateOf(inputs);
  const now = Date.now();
  const r = book && rate !== null ? at(book, rate) : null;
  const total = book ? exposures(book).reduce((s, x) => s + x.v, 0) : 0;
  const score =
    r && total > 0 ? Math.min(100, Math.round((100 * r.loss) / total)) : null;
  const [tag, tone] = level(score ?? 0);
  const ratio =
    rate === null
      ? "invalid price assumptions"
      : `1 ADA = ${rate.toFixed(2)} tUSDM`;

  if (part === "stats")
    return (
      <div className="stat-grid mt-[14px] grid gap-[20px] sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[306fr_232fr_216fr_208fr]">
        <StatCard
          icon={Layers}
          label="Portfolio Risk"
          variant="activity"
          wide
          loading={loading}
          value={address && r ? whole(r.loss) : null}
          sub={
            address ? "Loss if every borrower defaulted" : "Connect a wallet"
          }
        />
        <StatCard
          icon={ShieldAlert}
          label="Risk Score"
          variant="activity"
          unit={null}
          loading={loading}
          value={address && score !== null ? `${score} / 100` : null}
          sub={
            address && score !== null ? (
              <span
                className={cn(
                  "rounded-[8px] px-[10px] py-[2px] font-semibold",
                  tone,
                )}
              >
                {tag}
              </span>
            ) : (
              ""
            )
          }
        />
        <StatCard
          icon={Gauge}
          label="Health Factor"
          variant="activity"
          unit={null}
          loading={loading}
          value={address && r?.health != null ? r.health.toFixed(2) : null}
          sub={address ? `At ${ratio}` : ""}
        />
        <StatCard
          icon={Percent}
          label="Shortfall Risk"
          variant="activity"
          unit={null}
          loading={loading}
          value={address && r ? pct(r.shortfall) : null}
          sub={address ? "Uncovered on default" : ""}
        />
      </div>
    );
  return (
    <>
      <nav
        aria-label="Risk Lab sections"
        className="dash-glass relative mt-[18px] flex w-fit max-w-full gap-[6px] overflow-x-auto rounded-[16px] p-[5px]"
      >
        {JUMPS.map((j) => (
          <button
            key={j.id}
            type="button"
            aria-current={jump === j.id ? "true" : undefined}
            onClick={() => {
              setJump(j.id);
              document
                .getElementById(j.id)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className={cn(
              "relative flex h-[38px] shrink-0 items-center gap-[8px] rounded-[12px] px-[18px] text-[15px] whitespace-nowrap",
              jump === j.id
                ? "dash-accent font-semibold text-white"
                : "font-medium text-[color:var(--tc-1e0a10)] hover:bg-white/50",
            )}
          >
            {j.icon ? (
              <j.icon
                aria-hidden="true"
                strokeWidth={1.8}
                className="size-[18px]"
              />
            ) : null}
            {j.label}
          </button>
        ))}
      </nav>

      <div className="mt-[16px] grid items-start gap-[20px] 2xl:grid-cols-[580fr_766fr]">
        <Exposure book={book} connected={Boolean(address)} />
        <Performance
          title="Exposure Over Time"
          credit={credit.data}
          connected={Boolean(address)}
          loading={Boolean(address) && credit.isPending}
          ranges={["7D", "30D", "90D", "1Y"]}
          initial="30D"
          className="2xl:h-[262px]"
        />
      </div>
      <div className="mt-[20px] grid items-start gap-[20px] xl:grid-cols-2 2xl:grid-cols-[528fr_420fr_390fr]">
        <Stress book={book} rate={rate} custom={shocks} onCustom={onShocks} />
        <Drivers book={book} rate={rate} now={now} />
        <Correlation book={book} rate={rate} />
      </div>
    </>
  );
}
