import { FileText, FlaskConical } from "lucide-react";
import { type HTMLAttributes, type ReactNode, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import heroArt from "../../assets/dashboard/risk-hero.webp";
import { Term } from "../../components/term";
import { Button } from "../../components/ui/button";
import { ScrollRegion } from "../../components/ui/primitives";
import { cn } from "../../lib/cn";
import { slotDate } from "../analytics/model";
import { Panel } from "../dashboard/parts";
import { short, useLoan } from "../loans/model";
import { AssistantPanel } from "./assistant/assistant-panel";
import {
  asPercent,
  DEFAULT_INPUTS,
  type FieldErrors,
  type Inputs,
  type LabResult,
  less,
  NEW_PROTECTOR,
  negative,
  positive,
  runLab,
  shown,
  toLabInput,
} from "./model";
import { PortfolioRisk } from "./portfolio-risk";
import { decodeNote, decodeScenario } from "./scenario-link";
import { ShareScenario } from "./share-scenario";

/** The model's cards, in the designed frame's glass. */
function Card({
  className,
  children,
  ...rest
}: { className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <Panel className={cn("px-[18px] pt-[14px] pb-[16px]", className)} {...rest}>
      {children}
    </Panel>
  );
}

// Validated categorical palette (dataviz): distinguishable in light and dark.
const SERIES = {
  unprotected: "#c2410c",
  protected: "#2563eb",
  debt: "#475569",
  protectors: "#16a34a",
};
const DONUT = ["#2563eb", "#16a34a", "#9333ea", "#cbd5e1"];

/** Range + exact text field for one model input; the text is the truth. */
function Control({
  id,
  label,
  unit,
  value,
  min,
  max,
  step,
  error,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  value: string;
  min: number;
  max: number;
  step: number;
  error?: string;
  onChange: (value: string) => void;
}) {
  const numeric = Number(value);
  const position = Number.isFinite(numeric)
    ? Math.min(max, Math.max(min, numeric))
    : min;
  return (
    <div className="flex flex-col gap-1" data-control={id}>
      <label htmlFor={`${id}-text`} className="text-sm font-medium">
        {label} <span className="text-ink-muted">({unit})</span>
      </label>
      <div className="flex items-center gap-2">
        <input
          type="range"
          aria-label={`${label} slider`}
          aria-valuetext={`${value} ${unit}`}
          data-slider={id}
          min={min}
          max={max}
          step={step}
          value={position}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-11 flex-1 accent-[var(--color-accent)]"
        />
        <input
          id={`${id}-text`}
          data-input={id}
          inputMode="decimal"
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => onChange(e.target.value.trim())}
          className="figures w-32 rounded-lg border border-line bg-canvas px-2 py-2 text-right"
        />
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** One exact model output: rounded on screen, exact in data-value. */
function Out({
  id,
  label,
  value,
  format = shown,
  tip,
}: {
  id: string;
  label: string;
  value: string | null;
  format?: (v: string | null) => string;
  /** An "Explain this" button beside the label (components/term.tsx). */
  tip?: ReactNode;
}) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-1 text-sm">
      <dt>
        {label}
        {tip}
      </dt>
      <dd className="figures" data-out={id} data-value={value ?? "null"}>
        {format(value)}
      </dd>
    </div>
  );
}

/** The chart's exact figures as a table (AccessibleChartTable). */
function ChartTable({
  id,
  caption,
  columns,
  rows,
}: {
  id: string;
  caption: string;
  columns: {
    key: string;
    label: string;
    format?: (v: string | null) => string;
  }[];
  rows: Record<string, string | null>[];
}) {
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-sm font-medium">
        Show the figures as a table
      </summary>
      <ScrollRegion className="max-h-72 overflow-auto" label={caption}>
        <table className="figures w-full text-sm" data-chart={id}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className="text-left">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, n) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: grid rows are positional (x values may repeat)
              <tr key={n}>
                {columns.map((c, n) =>
                  n === 0 ? (
                    <th
                      key={c.key}
                      scope="row"
                      className="text-left"
                      data-key={c.key}
                      data-value={r[c.key] ?? "null"}
                    >
                      {(c.format ?? shown)(r[c.key] ?? null)}
                    </th>
                  ) : (
                    <td
                      key={c.key}
                      data-key={c.key}
                      data-value={r[c.key] ?? "null"}
                    >
                      {(c.format ?? shown)(r[c.key] ?? null)}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </details>
  );
}

const ratioPct = (v: string | null) => (v === null ? null : Number(v) * 100);

function Charts({ r, adaPrice }: { r: LabResult; adaPrice: string }) {
  const { point } = r;
  const recovery = r.recovery.map((x) => ({
    price: Number(x.adaPrice),
    unprotected: ratioPct(x.unprotectedCoverage),
    protected: ratioPct(x.protectedCoverage),
  }));
  const payoff = r.payoff.map((x) => ({
    p: Number(x.defaultProbability) * 100,
    lenderUnprotected: Number(x.lenderUnprotected),
    lenderProtected: Number(x.lenderProtected),
    protectors: Number(x.protectors),
  }));
  const bars = [
    { name: "Debt", value: Number(point.debtValue), fill: SERIES.debt },
    {
      name: "Unprotected",
      value: Number(point.unprotected.recovered),
      fill: SERIES.unprotected,
    },
    {
      name: "Protected",
      value: Number(point.protected.recovered),
      fill: SERIES.protected,
    },
  ];
  const reserves = point.protectors.map((_, n) => n);
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card aria-labelledby="chart-recovery-title" data-figure-chart="recovery">
        <h3 id="chart-recovery-title" className="font-semibold">
          Coverage of the debt on default, by ADA price
        </h3>
        <p className="text-xs text-ink-muted">
          Below 100% the lender has a shortfall; above it the lender
          over-recovers. Prices from 0 to twice your assumption.
        </p>
        <div className="h-64" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              accessibilityLayer={false}
              data={recovery}
              margin={{ top: 8, right: 16, bottom: 8, left: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" />
              <XAxis
                dataKey="price"
                type="number"
                domain={[0, "dataMax"]}
                tickFormatter={(v: number) => v.toFixed(2)}
              />
              <YAxis unit="%" width={56} />
              <Tooltip formatter={(v) => `${Number(v).toFixed(2)}%`} />
              <Legend />
              <ReferenceLine
                y={100}
                stroke={SERIES.debt}
                strokeDasharray="4 4"
              />
              <ReferenceLine
                x={Number(adaPrice)}
                stroke="var(--color-ink)"
                label="Assumed"
              />
              {point.strategicDefaultPrice ? (
                <ReferenceLine
                  x={Number(point.strategicDefaultPrice)}
                  stroke={SERIES.unprotected}
                  strokeDasharray="2 2"
                  label="Strategic default"
                />
              ) : null}
              <Line
                dataKey="unprotected"
                name="Unprotected"
                stroke={SERIES.unprotected}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="protected"
                name="Protected"
                stroke={SERIES.protected}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <ChartTable
          id="recovery"
          caption="Coverage by ADA price"
          columns={[
            { key: "adaPrice", label: "ADA price" },
            {
              key: "unprotectedCoverage",
              label: "Unprotected",
              format: asPercent,
            },
            { key: "protectedCoverage", label: "Protected", format: asPercent },
          ]}
          rows={r.recovery}
        />
      </Card>

      <Card aria-labelledby="chart-payoff-title" data-figure-chart="payoff">
        <h3 id="chart-payoff-title" className="font-semibold">
          Expected payoff by default probability
        </h3>
        <p className="text-xs text-ink-muted">
          Lender profit against principal and the protectors' combined expected
          payoff, in quote units.
        </p>
        <div className="h-64" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              accessibilityLayer={false}
              data={payoff}
              margin={{ top: 8, right: 16, bottom: 8, left: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" />
              <XAxis dataKey="p" type="number" unit="%" domain={[0, 100]} />
              <YAxis width={64} />
              <Tooltip />
              <Legend />
              <ReferenceLine y={0} stroke={SERIES.debt} />
              <Line
                dataKey="lenderUnprotected"
                name="Lender, unprotected"
                stroke={SERIES.unprotected}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="lenderProtected"
                name="Lender, protected"
                stroke={SERIES.protected}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="protectors"
                name="Protectors"
                stroke={SERIES.protectors}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <ChartTable
          id="payoff"
          caption="Expected payoff by default probability"
          columns={[
            {
              key: "defaultProbability",
              label: "Default probability",
              format: asPercent,
            },
            { key: "lenderUnprotected", label: "Lender, unprotected" },
            { key: "lenderProtected", label: "Lender, protected" },
            { key: "protectors", label: "Protectors" },
          ]}
          rows={r.payoff}
        />
      </Card>

      <Card aria-labelledby="chart-bars-title" data-figure-chart="recovered">
        <h3 id="chart-bars-title" className="font-semibold">
          Recovery on default at your assumptions
        </h3>
        <div className="h-56" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              accessibilityLayer={false}
              data={bars}
              margin={{ top: 8, right: 16, bottom: 8, left: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" />
              <XAxis dataKey="name" />
              <YAxis width={64} />
              <Tooltip />
              <Bar dataKey="value" name="Quote units" isAnimationActive={false}>
                {bars.map((b) => (
                  <Cell key={b.name} fill={b.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <ChartTable
          id="recovered"
          caption="Recovery on default"
          columns={[
            { key: "name", label: "Amount", format: (v) => v ?? "" },
            { key: "value", label: "Quote units" },
          ]}
          rows={[
            { name: "Debt", value: point.debtValue },
            { name: "Unprotected", value: point.unprotected.recovered },
            { name: "Protected", value: point.protected.recovered },
          ]}
        />
      </Card>

      <Card aria-labelledby="chart-donut-title" data-figure-chart="reserves">
        <h3 id="chart-donut-title" className="font-semibold">
          Reserve allocation of the debt
        </h3>
        <ReserveDonut r={r} reserves={reserves} />
      </Card>
    </div>
  );
}

function ReserveDonut({ r, reserves }: { r: LabResult; reserves: number[] }) {
  const { point } = r;
  const protectedPart = reserves.map((n) => {
    const reserveValue =
      Number(point.protectors[n]?.performing ?? 0) -
      Number(point.protectors[n]?.onDefault ?? 0);
    return { name: `Protector ${n + 1}`, value: reserveValue };
  });
  const covered = protectedPart.reduce((s, x) => s + x.value, 0);
  const data = [
    ...protectedPart,
    {
      name: "Not reserved",
      value: Math.max(0, Number(point.debtValue) - covered),
    },
  ];
  return (
    <>
      <div className="h-56" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart accessibilityLayer={false}>
            <Pie
              rootTabIndex={-1}
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="55%"
              outerRadius="85%"
              isAnimationActive={false}
            >
              {data.map((d, n) => (
                <Cell
                  key={d.name}
                  fill={n === data.length - 1 ? DONUT[3] : DONUT[n]}
                />
              ))}
            </Pie>
            <Tooltip />
            <Legend />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-ink-muted">
        Reserves pay the lender only on default, up to the remaining debt.
      </p>
    </>
  );
}

function Warnings({ r, i }: { r: LabResult; i: Inputs }) {
  const { point } = r;
  const list: [string, string][] = [];
  if (point.debtValue === "0" || Number(point.debtValue) === 0)
    list.push([
      "zero-debt",
      "The debt is worth nothing at these inputs, so coverage is not defined.",
    ]);
  if (less(i.adaPrice, point.strategicDefaultPrice))
    list.push([
      "strategic-default",
      `At ${i.adaPrice} per ADA the collateral is worth less than the debt. Below ${shown(point.strategicDefaultPrice)} per ADA a borrower may rationally choose to default and walk away from the collateral.`,
    ]);
  if (positive(point.protected.overRecovery))
    list.push([
      "over-recovery",
      `On default the lender would over-recover by ${shown(point.protected.overRecovery)}: the lender keeps all collateral and reserves, and no surplus is returned to the borrower.`,
    ]);
  if (positive(point.protected.shortfall))
    list.push([
      "shortfall",
      `Even with protection, a default leaves the lender ${shown(point.protected.shortfall)} short.`,
    ]);
  point.protectors.forEach((x, n) => {
    if (negative(x.expected))
      list.push([
        `protector-${n + 1}-negative`,
        `Protector ${n + 1} expects to lose ${shown(x.expected.replace("-", ""))} at a ${i.probability}% default probability (break-even ${asPercent(x.breakEvenDefaultProbability)}, before costs).`,
      ]);
  });
  if (!list.length) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label="Scenario warnings">
      {list.map(([id, text]) => (
        <li
          key={id}
          data-warning={id}
          className="rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm"
        >
          {text}
        </li>
      ))}
    </ul>
  );
}

function Results({ r, i }: { r: LabResult; i: Inputs }) {
  const { point } = r;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card aria-labelledby="out-recovery">
        <h3 id="out-recovery" className="font-semibold">
          Recovery on default
        </h3>
        <dl>
          <Out id="debtValue" label="Debt value" value={point.debtValue} />
          <Out
            id="unprotected.recovered"
            label="Unprotected recovery"
            value={point.unprotected.recovered}
          />
          <Out
            id="unprotected.shortfall"
            label="Unprotected shortfall"
            value={point.unprotected.shortfall}
          />
          <Out
            id="unprotected.coverage"
            label="Unprotected coverage"
            value={point.unprotected.coverage}
            format={asPercent}
          />
          <Out
            id="protected.recovered"
            label="Protected recovery"
            value={point.protected.recovered}
          />
          <Out
            id="protected.shortfall"
            label="Protected shortfall"
            value={point.protected.shortfall}
          />
          <Out
            id="protected.overRecovery"
            label="Over-recovery"
            value={point.protected.overRecovery}
          />
          <Out
            id="protected.coverage"
            label="Protected coverage"
            value={point.protected.coverage}
            format={asPercent}
          />
        </dl>
      </Card>
      <Card aria-labelledby="out-lender">
        <h3 id="out-lender" className="font-semibold">
          Lender: repayment vs default in kind
        </h3>
        <dl>
          <Out
            id="lender.performing"
            label="Full repayment (profit)"
            value={point.lender.performing}
          />
          <Out
            id="lender.onDefaultUnprotected"
            label="Default, unprotected"
            value={point.lender.onDefaultUnprotected}
          />
          <Out
            id="lender.onDefaultProtected"
            label="Default, protected"
            value={point.lender.onDefaultProtected}
          />
          <Out
            id="lender.expectedUnprotected"
            label="Expected, unprotected"
            value={point.lender.expectedUnprotected}
          />
          <Out
            id="lender.expectedProtected"
            label="Expected, protected"
            value={point.lender.expectedProtected}
          />
          <Out
            id="strategicDefaultPrice"
            label="Strategic-default ADA price"
            value={point.strategicDefaultPrice}
          />
          <Out
            id="overRecoveryPrice"
            label="Over-recovery ADA price"
            value={point.overRecoveryPrice}
          />
        </dl>
        {r.rates ? (
          <p
            className="mt-2 text-xs text-ink-muted"
            data-testid="interest-rates"
          >
            Interest {asPercent(r.rates.termRate)} for {i.termDays} days, simple
            annualized {asPercent(r.rates.simpleAnnualizedRate)}.
          </p>
        ) : null}
      </Card>
      <Card aria-labelledby="out-protectors">
        <h3 id="out-protectors" className="font-semibold">
          Protectors: premium return and risk
        </h3>
        {point.protectors.length ? (
          point.protectors.map((x, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: protectors are positional slots
            <dl key={n} className="mb-2" data-protector-out={n}>
              <dt className="mt-1 text-sm font-medium">Protector {n + 1}</dt>
              <dd>
                <dl>
                  <Out
                    id={`protectors.${n}.performing`}
                    label="If repaid"
                    value={x.performing}
                  />
                  <Out
                    id={`protectors.${n}.onDefault`}
                    label="If defaulted"
                    value={x.onDefault}
                  />
                  <Out
                    id={`protectors.${n}.expected`}
                    label="Expected"
                    value={x.expected}
                  />
                  <Out
                    id={`protectors.${n}.breakEvenDefaultProbability`}
                    label="Break-even probability"
                    tip={n === 0 ? <Term id="break-even" /> : undefined}
                    value={x.breakEvenDefaultProbability}
                    format={asPercent}
                  />
                </dl>
                {r.premiumReturns[n] ? (
                  <p className="text-xs text-ink-muted">
                    Premium return{" "}
                    {asPercent(r.premiumReturns[n]?.termRate ?? null)} on
                    reserve, simple annualized{" "}
                    {asPercent(
                      r.premiumReturns[n]?.simpleAnnualizedRate ?? null,
                    )}
                    .
                  </p>
                ) : null}
              </dd>
            </dl>
          ))
        ) : (
          <p className="text-sm" data-testid="no-protectors">
            No protection: on default the lender has only the collateral.
          </p>
        )}
      </Card>
    </div>
  );
}

function Timeline({ i }: { i: Inputs }) {
  return (
    <Card aria-labelledby="timeline-title">
      <h3 id="timeline-title" className="font-semibold">
        Maturity timeline
      </h3>
      <ol
        className="mt-2 grid gap-2 text-sm sm:grid-cols-3"
        data-testid="timeline"
      >
        <li className="rounded-lg border border-line p-2">
          <strong>Day 0 · origination.</strong> The borrower locks the
          collateral and pays the premiums; the lender advances the principal;
          reserves are locked.
        </li>
        <li className="rounded-lg border border-line p-2">
          <strong>Until day {i.termDays} · repayment.</strong> Full or partial
          repayment releases collateral and reserves in proportion.
        </li>
        <li className="rounded-lg border border-line p-2">
          <strong>After day {i.termDays} · default claim.</strong> If debt
          remains, the lender may claim the collateral and reserves in kind.
        </li>
      </ol>
    </Card>
  );
}

/** Actual chain state of an agreement, kept apart from the model inputs. */
function ChainData({
  id,
  onUse,
}: {
  id: string;
  onUse: (i: Partial<Inputs>) => void;
}) {
  const loan = useLoan(id);
  if (loan.isPending)
    return <p className="text-sm">Loading agreement {short(id)}…</p>;
  if (loan.isError)
    return (
      <p role="alert" className="text-sm text-danger">
        Agreement {short(id)} could not be loaded: {loan.error.message}
      </p>
    );
  const l = loan.data.loan;
  return (
    <Card aria-labelledby="chain-title" data-testid="chain-data">
      <h2 id="chain-title" className="text-lg font-semibold">
        Actual agreement {short(l.loanId)} (chain data)
      </h2>
      <p className="figures text-sm">
        Confirmed at {slotDate(l.confirmedSlot)} UTC · version {l.version} ·{" "}
        {l.status} · remaining debt {l.remainingDebt} · collateral{" "}
        {Number(l.remainingCollateralLovelace) / 1e6} ADA ·{" "}
        {l.protectors.length} protector(s)
      </p>
      <Button
        variant="secondary"
        className="mt-2"
        onClick={() =>
          onUse({
            principal: l.originalPrincipal,
            debt: l.remainingDebt,
            decimals: "0",
            collateralAda: (
              Number(l.remainingCollateralLovelace) / 1e6
            ).toString(),
            termDays: String(
              Math.max(
                1,
                Math.round(
                  Number(BigInt(l.maturityMs) - BigInt(l.startedAtMs)) /
                    86_400_000,
                ),
              ),
            ),
            protectors: l.protectors.map((p) => ({
              reserve: p.remainingReserve,
              premium: p.premiumPaid,
              costs: "0",
            })),
          })
        }
      >
        Start the model from this agreement
      </Button>
      <p className="mt-1 text-xs text-ink-muted">
        Prices, haircut and default probability stay your assumptions.
      </p>
    </Card>
  );
}

/** Risk Lab (MCP F15): a deterministic scenario model; not chain data. */
export default function RiskPage() {
  const [search] = useSearchParams();
  const loanId = search.get("loan");
  // A shared scenario link seeds the inputs once, when the Lab opens.
  const [opened] = useState(() => decodeScenario(search));
  const [inputs, setInputs] = useState<Inputs>(opened.inputs);
  const [shocks, setShocks] = useState<number[]>(opened.shocks);
  const linkNote = decodeNote(opened);
  const set = (patch: Partial<Inputs>) =>
    setInputs((i) => ({ ...i, ...patch }));
  const setProtector = (
    n: number,
    patch: Partial<Inputs["protectors"][number]>,
  ) =>
    setInputs((i) => ({
      ...i,
      protectors: i.protectors.map((p, k) =>
        k === n ? { ...p, ...patch } : p,
      ),
    }));
  const parsed = useMemo(() => toLabInput(inputs), [inputs]);
  const lab = useMemo(
    () => (parsed.input ? runLab(parsed.input, Number(inputs.termDays)) : null),
    [parsed, inputs.termDays],
  );
  const errors: FieldErrors = parsed.errors ?? {};
  const unit = `asset units`;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="grid gap-x-[22px] 2xl:grid-cols-[1016fr_340fr]">
          <div className="min-w-0">
            <header id="risk-top" className="scroll-mt-[20px] pt-[16px]">
              <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[6px]">
                <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
                  Risk Lab
                  <FlaskConical
                    aria-hidden="true"
                    strokeWidth={1.9}
                    className="size-[30px] text-[color:var(--tc-c4142f)]"
                  />
                </h1>
                <p
                  className="rounded-full bg-[#fde8c8] px-3 py-[3px] text-[13.5px] font-semibold text-[#7a4005]"
                  data-testid="scenario-badge"
                >
                  Scenario — not on chain
                </p>
              </div>
              <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
                Model and stress-test your positions with your own price
                assumptions; nothing here is a live price, a forecast or advice.
              </p>
              <Link
                to="/app/report"
                className="mt-[10px] inline-flex min-h-11 items-center gap-2 rounded-[12px] px-1 text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:underline"
              >
                <FileText aria-hidden="true" className="size-[17px]" />
                Treasury report of your positions
              </Link>
            </header>
            <PortfolioRisk inputs={inputs} part="stats" />
          </div>
          <div aria-hidden="true" className="relative hidden 2xl:block">
            <img
              src={heroArt}
              alt=""
              className="absolute top-[0px] -right-[4px] h-[280px] w-[330px] max-w-none object-contain"
            />
          </div>
        </div>
        <PortfolioRisk
          inputs={inputs}
          part="panels"
          shocks={shocks}
          onShocks={setShocks}
        />
      </div>

      {loanId ? <ChainData id={loanId} onUse={set} /> : null}

      <Card aria-labelledby="inputs-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2
            id="inputs-title"
            className="scroll-mt-[20px] text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]"
          >
            Model inputs (assumptions)
          </h2>
          <ShareScenario
            inputs={inputs}
            shocks={shocks}
            invalid={Boolean(parsed.errors)}
          />
        </div>
        {opened.shared ? (
          <p
            role="status"
            data-testid="scenario-link-note"
            data-link-valid={linkNote ? "false" : "true"}
            className={cn(
              "mt-2 rounded-lg border p-3 text-sm",
              linkNote
                ? "border-warning/40 bg-warning-soft"
                : "border-[color:var(--tc-dcc8d2)] bg-white/40",
            )}
          >
            {linkNote ?? "Scenario opened from a shared link."}
          </p>
        ) : null}
        <p className="text-xs text-ink-muted">
          Amounts are in display units of the settlement asset; ADA is in ADA.
          Prices are in one quote currency of your choice.
        </p>
        <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Control
            id="principal"
            label="Principal"
            unit={unit}
            value={inputs.principal}
            min={0}
            max={10000}
            step={1}
            error={errors.principal}
            onChange={(principal) => set({ principal })}
          />
          <Control
            id="debt"
            label="Remaining debt"
            unit={unit}
            value={inputs.debt}
            min={0}
            max={10000}
            step={1}
            error={errors.debt}
            onChange={(debt) => set({ debt })}
          />
          <Control
            id="collateralAda"
            label="Collateral"
            unit="ADA"
            value={inputs.collateralAda}
            min={0}
            max={50000}
            step={1}
            error={errors.collateralAda}
            onChange={(collateralAda) => set({ collateralAda })}
          />
          <Control
            id="adaPrice"
            label="ADA price"
            unit="quote per ADA"
            value={inputs.adaPrice}
            min={0}
            max={5}
            step={0.01}
            error={errors.adaPrice}
            onChange={(adaPrice) => set({ adaPrice })}
          />
          <Control
            id="tokenPrice"
            label="Settlement asset price"
            unit="quote per unit"
            value={inputs.tokenPrice}
            min={0}
            max={2}
            step={0.01}
            error={errors.tokenPrice}
            onChange={(tokenPrice) => set({ tokenPrice })}
          />
          <Control
            id="haircut"
            label="Sale haircut (slippage and fees)"
            unit="%"
            value={inputs.haircut}
            min={0}
            max={100}
            step={1}
            error={errors.haircut}
            onChange={(haircut) => set({ haircut })}
          />
          <Control
            id="probability"
            label="Default probability"
            unit="%"
            value={inputs.probability}
            min={0}
            max={100}
            step={0.5}
            error={errors.probability}
            onChange={(probability) => set({ probability })}
          />
          <Control
            id="termDays"
            label="Term"
            unit="days"
            value={inputs.termDays}
            min={1}
            max={365}
            step={1}
            error={errors.termDays}
            onChange={(termDays) => set({ termDays })}
          />
          <div className="flex flex-col gap-1">
            <label htmlFor="decimals-text" className="text-sm font-medium">
              Settlement asset decimals
            </label>
            <input
              id="decimals-text"
              data-input="decimals"
              inputMode="numeric"
              value={inputs.decimals}
              aria-invalid={Boolean(errors.decimals)}
              onChange={(e) => set({ decimals: e.target.value.trim() })}
              className="figures w-24 rounded-lg border border-line bg-canvas px-2 py-2 text-right"
            />
            {errors.decimals ? (
              <p className="text-xs text-danger">{errors.decimals}</p>
            ) : null}
          </div>
        </div>

        <fieldset className="mt-4">
          <legend className="text-sm font-medium">Protectors (0 to 3)</legend>
          <div
            className="mt-1 flex gap-2"
            role="radiogroup"
            aria-label="Number of protectors"
          >
            {[0, 1, 2, 3].map((n) => (
              <label
                key={n}
                className="flex min-h-11 items-center gap-1 rounded-lg border border-line px-3"
              >
                <input
                  type="radio"
                  name="protector-count"
                  value={n}
                  checked={inputs.protectors.length === n}
                  onChange={() =>
                    set({
                      protectors: Array.from(
                        { length: n },
                        (_, k) => inputs.protectors[k] ?? NEW_PROTECTOR,
                      ),
                    })
                  }
                />
                {n}
              </label>
            ))}
          </div>
          <div className="mt-3 grid gap-4 lg:grid-cols-3">
            {inputs.protectors.map((p, n) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: protectors are positional slots
                key={n}
                className="flex flex-col gap-3 rounded-lg border border-line p-3"
                data-protector-in={n}
              >
                <p className="text-sm font-semibold">Protector {n + 1}</p>
                <Control
                  id={`reserve-${n}`}
                  label={`Protector ${n + 1} reserve`}
                  unit={unit}
                  value={p.reserve}
                  min={0}
                  max={10000}
                  step={1}
                  error={errors[`reserve-${n}`]}
                  onChange={(reserve) => setProtector(n, { reserve })}
                />
                <Control
                  id={`premium-${n}`}
                  label={`Protector ${n + 1} premium`}
                  unit={unit}
                  value={p.premium}
                  min={0}
                  max={1000}
                  step={1}
                  error={errors[`premium-${n}`]}
                  onChange={(premium) => setProtector(n, { premium })}
                />
                <Control
                  id={`costs-${n}`}
                  label={`Protector ${n + 1} costs`}
                  unit="quote"
                  value={p.costs}
                  min={0}
                  max={100}
                  step={0.01}
                  error={errors[`costs-${n}`]}
                  onChange={(costs) => setProtector(n, { costs })}
                />
              </div>
            ))}
          </div>
        </fieldset>
        <Button
          variant="ghost"
          className="mt-3"
          onClick={() => setInputs(DEFAULT_INPUTS)}
        >
          Reset to the example
        </Button>
      </Card>

      <section
        aria-labelledby="results-title"
        aria-live="polite"
        className="flex flex-col gap-4"
      >
        <h2 id="results-title" className="text-lg font-semibold">
          Model outputs (quote units)
        </h2>
        {parsed.errors ? (
          <p
            role="alert"
            className="text-sm text-danger"
            data-testid="input-errors"
          >
            Fix the highlighted inputs to see results.
          </p>
        ) : lab?.error !== null && lab ? (
          <p
            role="alert"
            className="text-sm text-danger"
            data-testid="bounds-error"
          >
            {lab.error ===
            "Scenario protection exceeds protector or remaining debt bounds."
              ? "Reserves cannot exceed the remaining debt, and at most three protectors can join."
              : lab.error}
          </p>
        ) : lab?.result ? (
          <>
            <Warnings r={lab.result} i={inputs} />
            <Results r={lab.result} i={inputs} />
            <Charts r={lab.result} adaPrice={parsed.input?.adaPrice ?? "0"} />
            <Timeline i={inputs} />
          </>
        ) : null}
      </section>

      <AssistantPanel
        input={parsed.input && lab && lab.error === null ? parsed.input : null}
      />

      <Card aria-labelledby="disclosures-title">
        <h2 id="disclosures-title" className="text-lg font-semibold">
          What the model leaves out
        </h2>
        <ul className="list-disc pl-5 text-sm" data-testid="disclosures">
          <li>
            Liquidity: selling claimed ADA may cost more than the haircut you
            set.
          </li>
          <li>
            Price: prices are your assumptions, not a live feed or a forecast.
          </li>
          <li>
            Premiums: the borrower pays them at origination; they are not
            refunded on repayment.
          </li>
          <li>
            Time: no discounting, no fees over time, and no partial repayment
            path.
          </li>
          <li>
            Strategic default: a borrower may walk away when the collateral is
            worth less than the debt.
          </li>
          <li>
            Over-recovery: a defaulted lender keeps everything claimed, even
            above the debt.
          </li>
        </ul>
      </Card>
    </div>
  );
}
