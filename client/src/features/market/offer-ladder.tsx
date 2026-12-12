import { ArrowUpRight, ChevronDown, ListOrdered } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Link } from "react-router";
import { StatusPill } from "../../components/screen";
import { cn } from "../../lib/cn";
import { scrollToElement } from "../../lib/motion";
import { Panel, Title } from "../dashboard/parts";
import { useChainNow } from "../loans/model";
import { principalBalance } from "../onboarding/onboarding";
import { useWallet } from "../wallet/wallet-context";
import {
  formatBp,
  MAX_RUNGS,
  MIN_RUNGS,
  PRESETS,
  parseRateBp,
  planLadder,
  type RateBasis,
  type Rung,
  rungFromParams,
  rungHref,
  spacedTerms,
  type Weighting,
} from "./ladder";
import { NATIVE_LANE, rate, units } from "./model";

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const whole = (s: string) => (/^\d{1,15}$/.test(s) ? BigInt(s) : null);
const small = (s: string) => (/^\d{1,3}$/.test(s) ? Number(s) : null);

function Field({
  label,
  htmlFor,
  children,
  wide,
}: {
  label: string;
  /** The id of the control: a separate label, so the name is only this text. */
  htmlFor: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-[4px] text-[12.5px]",
        wide && "col-span-2",
      )}
    >
      <label
        htmlFor={htmlFor}
        className="font-medium text-[color:var(--tc-2a1218)]"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

const box =
  "dash-tile relative flex h-[36px] items-center rounded-[10px] px-[11px]";
const text =
  "figures min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-[color:var(--tc-1e0a10)] outline-none";

function Choice<T extends string>({
  value,
  onChange,
  options,
  name,
  id,
}: {
  id: string;
  value: T;
  onChange: (v: T) => void;
  options: readonly { id: T; label: string }[];
  name: string;
}) {
  return (
    <span className="dash-tile relative flex h-[36px] items-center rounded-[10px]">
      <select
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full cursor-pointer appearance-none bg-transparent pr-[22px] pl-[10px] text-[14px] font-medium text-[color:var(--tc-1e0a10)] outline-none"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        strokeWidth={2}
        className="pointer-events-none absolute right-[7px] size-[14px]"
      />
    </span>
  );
}

const BASES = [
  { id: "annual", label: "Per year (simple, 365 days)" },
  { id: "term", label: "For each rung's term" },
] as const satisfies readonly { id: RateBasis; label: string }[];
const WEIGHTS = [
  { id: "even", label: "Evenly" },
  { id: "shorter", label: "More on shorter rungs" },
  { id: "longer", label: "More on longer rungs" },
] as const satisfies readonly { id: Weighting; label: string }[];
const LAYOUTS = [
  ...PRESETS.map((p) => ({ id: p.id as string, label: p.label })),
  { id: "custom", label: "Custom: count and spacing" },
];

/** Bring the offer form into view once a rung has filled it in. */
function toForm() {
  setTimeout(() => {
    const form = document.querySelector<HTMLFormElement>(
      'form[aria-label="Offer terms"]',
    );
    scrollToElement(form, "center");
    form
      ?.querySelector<HTMLInputElement>('input[name="principal"]')
      ?.focus({ preventScroll: true });
  }, 0);
}

/**
 * "Plan a ladder": a lending total split across several offers with
 * staggered terms. Each rung opens in the offer form above, prefilled for
 * review; every offer is built, checked and signed on its own.
 */
export function OfferLadder() {
  const { state: wallet } = useWallet();
  const now = useChainNow();
  const ids = useId();
  const [total, setTotal] = useState("3000");
  const [rateText, setRateText] = useState("8");
  const [basis, setBasis] = useState<RateBasis>("annual");
  const [layout, setLayout] = useState<string>("7-30-90");
  const [count, setCount] = useState("3");
  const [first, setFirst] = useState("7");
  const [spacing, setSpacing] = useState("30");
  const [weighting, setWeighting] = useState<Weighting>("even");
  const [collateral, setCollateral] = useState("300");
  const [perRung, setPerRung] = useState(false);
  const [rungRates, setRungRates] = useState<string[]>([]);
  const [opened, setOpened] = useState<Set<string>>(() => new Set());

  const preset = PRESETS.find((p) => p.id === layout);
  const n = small(count);
  const f = small(first);
  const s = small(spacing);
  const terms: number[] | null = preset
    ? [...preset.days]
    : n !== null && f !== null && s !== null
      ? spacedTerms(n, f, s)
      : null;
  const totalUnits = whole(total);
  const rateBp = parseRateBp(rateText);
  const collateralAda = whole(collateral);
  const startMs = now.data !== undefined ? Number(now.data) : Date.now();

  let problem: string | null = null;
  if (totalUnits === null) problem = "Enter the total as a whole number.";
  else if (rateBp === null)
    problem = "Enter the rate as a percentage with up to two decimals.";
  else if (collateralAda === null)
    problem = "Enter the collateral as whole ADA.";
  else if (terms === null)
    problem = "Enter the rung count, first term and spacing as whole days.";
  const overrides = (terms ?? []).map((_, i) => {
    const t = perRung ? (rungRates[i] ?? "").trim() : "";
    return t === "" ? null : parseRateBp(t);
  });
  if (
    !problem &&
    perRung &&
    (terms ?? []).some(
      (_, i) => (rungRates[i] ?? "").trim() !== "" && overrides[i] === null,
    )
  )
    problem = "Each rung's rate is a percentage with up to two decimals.";
  const ladder =
    problem || totalUnits === null || rateBp === null || terms === null
      ? null
      : planLadder({
          total: totalUnits,
          termsDays: terms,
          rateBp,
          basis,
          rungRatesBp: overrides,
          weighting,
          collateralAda,
          startMs,
        });
  if (ladder && !ladder.ok) problem = ladder.error;
  const plan = ladder?.ok ? ladder : null;
  const balance =
    wallet.status === "connected"
      ? principalBalance(wallet.snapshot.utxos)
      : null;
  const key = (r: Rung) => rungHref(r, plan?.rungs.length ?? 0);

  return (
    <Panel
      aria-labelledby="ladder-title"
      data-testid="offer-ladder"
      className="flex flex-col px-[20px] pt-[14px] pb-[16px]"
    >
      <Title id="ladder-title">
        <ListOrdered
          aria-hidden="true"
          strokeWidth={1.8}
          className="size-[24px] text-[color:var(--tc-b3123a)]"
        />
        Plan a ladder
      </Title>
      <p className="mt-[4px] text-[13px] leading-[18px] text-[color:var(--tc-3a2a31)]">
        Split one amount across offers that mature at different times. Each rung
        opens in the form above for you to review and sign on its own; nothing
        is signed in bulk.
      </p>

      <div className="mt-[10px] grid grid-cols-2 gap-x-[12px] gap-y-[8px]">
        <Field
          label={`Ladder total (${NATIVE_LANE.ticker})`}
          htmlFor={`${ids}-ladderTotal`}
        >
          <span className={box}>
            <input
              id={`${ids}-ladderTotal`}
              name="ladderTotal"
              inputMode="numeric"
              value={total}
              onChange={(e) => setTotal(e.target.value.trim())}
              className={text}
            />
          </span>
        </Field>
        <Field label="Target rate (%)" htmlFor={`${ids}-ladderRate`}>
          <span className={box}>
            <input
              id={`${ids}-ladderRate`}
              name="ladderRate"
              inputMode="decimal"
              value={rateText}
              onChange={(e) => setRateText(e.target.value.trim())}
              className={text}
            />
          </span>
        </Field>
        <Field label="Rate basis" htmlFor={`${ids}-ladderBasis`} wide>
          <Choice
            id={`${ids}-ladderBasis`}
            name="ladderBasis"
            value={basis}
            onChange={setBasis}
            options={BASES}
          />
        </Field>
        <Field label="Rungs" htmlFor={`${ids}-ladderRungs`} wide>
          <Choice
            id={`${ids}-ladderRungs`}
            name="ladderRungs"
            value={layout}
            onChange={setLayout}
            options={LAYOUTS}
          />
        </Field>
        {layout === "custom" ? (
          <div className="col-span-2 grid grid-cols-3 gap-x-[10px]">
            <Field label="How many" htmlFor={`${ids}-ladderCount`}>
              <span className={box}>
                <input
                  id={`${ids}-ladderCount`}
                  name="ladderCount"
                  inputMode="numeric"
                  value={count}
                  aria-describedby={`${ids}-count`}
                  onChange={(e) => setCount(e.target.value.trim())}
                  className={text}
                />
              </span>
            </Field>
            <Field label="First (days)" htmlFor={`${ids}-ladderFirst`}>
              <span className={box}>
                <input
                  id={`${ids}-ladderFirst`}
                  name="ladderFirst"
                  inputMode="numeric"
                  value={first}
                  onChange={(e) => setFirst(e.target.value.trim())}
                  className={text}
                />
              </span>
            </Field>
            <Field label="Spacing (days)" htmlFor={`${ids}-ladderSpacing`}>
              <span className={box}>
                <input
                  id={`${ids}-ladderSpacing`}
                  name="ladderSpacing"
                  inputMode="numeric"
                  value={spacing}
                  onChange={(e) => setSpacing(e.target.value.trim())}
                  className={text}
                />
              </span>
            </Field>
            <span
              id={`${ids}-count`}
              className="col-span-3 mt-[2px] text-[12px] text-[color:var(--tc-3a2a31)]"
            >
              {MIN_RUNGS} to {MAX_RUNGS} rungs, each 1 to 365 days.
            </span>
          </div>
        ) : null}
        <Field label="Split" htmlFor={`${ids}-ladderSplit`}>
          <Choice
            id={`${ids}-ladderSplit`}
            name="ladderSplit"
            value={weighting}
            onChange={setWeighting}
            options={WEIGHTS}
          />
        </Field>
        <Field
          label="Ladder collateral (ADA)"
          htmlFor={`${ids}-ladderCollateral`}
        >
          <span className={box}>
            <input
              id={`${ids}-ladderCollateral`}
              name="ladderCollateral"
              inputMode="numeric"
              value={collateral}
              onChange={(e) => setCollateral(e.target.value.trim())}
              className={text}
            />
          </span>
        </Field>
        <label className="col-span-2 flex items-center gap-[8px] text-[13px] font-medium text-[color:var(--tc-2a1218)]">
          <input
            type="checkbox"
            checked={perRung}
            onChange={(e) => setPerRung(e.target.checked)}
            className="size-[16px] accent-[color:var(--tc-c4142f)]"
          />
          Set a different rate for each rung
        </label>
      </div>

      {problem ? (
        <p
          role="status"
          data-testid="ladder-problem"
          className="mt-[10px] rounded-[12px] bg-[color:var(--tc-fde8ec)] px-[12px] py-[8px] text-[13.5px] text-[color:var(--tc-8a0f2a)]"
        >
          {problem}
        </p>
      ) : null}

      {plan ? (
        <>
          <ol
            aria-label="Ladder rungs"
            className="figures mt-[12px] flex flex-col gap-[8px]"
          >
            {plan.rungs.map((r) => (
              <li
                key={r.index}
                data-rung={r.index}
                className="dash-tile flex flex-col gap-[6px] rounded-[12px] px-[12px] py-[10px]"
              >
                <p className="flex flex-wrap items-center gap-[8px] text-[14px] font-bold text-[color:var(--tc-2a0d14)]">
                  Rung {r.index} · {r.termDays} days
                  <StatusPill tone="rose" className="h-[22px] text-[12.5px]">
                    {formatBp(r.rateBp)}
                    {basis === "annual" ? " a year" : " for the term"}
                  </StatusPill>
                  {opened.has(key(r)) ? (
                    <StatusPill tone="green" className="h-[22px] text-[12.5px]">
                      Opened
                    </StatusPill>
                  ) : null}
                </p>
                <dl className="grid grid-cols-2 gap-x-[12px] gap-y-[2px] text-[13px]">
                  <dt className="text-[color:var(--tc-3a2a31)]">Lend</dt>
                  <dd
                    className="text-right font-semibold text-[color:var(--tc-1e0a10)]"
                    data-field="principal"
                  >
                    {units(r.principal.toString())}
                  </dd>
                  <dt className="text-[color:var(--tc-3a2a31)]">
                    Interest,{" "}
                    {rate(r.interest.toString(), r.principal.toString())} of
                    principal
                  </dt>
                  <dd
                    className="text-right font-semibold text-[color:var(--tc-1e0a10)]"
                    data-field="interest"
                  >
                    {units(r.interest.toString())}
                  </dd>
                  {r.collateralAda !== null ? (
                    <>
                      <dt className="text-[color:var(--tc-3a2a31)]">
                        Collateral asked
                      </dt>
                      <dd
                        className="text-right font-semibold text-[color:var(--tc-1e0a10)]"
                        data-field="collateral"
                      >
                        {r.collateralAda.toLocaleString("en-US")} ADA
                      </dd>
                    </>
                  ) : null}
                  <dt className="text-[color:var(--tc-3a2a31)]">
                    Matures if accepted now
                  </dt>
                  <dd
                    className="text-right font-semibold text-[color:var(--tc-1e0a10)]"
                    data-field="maturity"
                  >
                    {day(r.maturityMs)}
                  </dd>
                </dl>
                {perRung ? (
                  <Field
                    label={`Rate for rung ${r.index} (%)`}
                    htmlFor={`${ids}-ladderRate${r.index}`}
                  >
                    <span className={box}>
                      <input
                        id={`${ids}-ladderRate${r.index}`}
                        name={`ladderRate${r.index}`}
                        inputMode="decimal"
                        placeholder={rateText}
                        value={rungRates[r.index - 1] ?? ""}
                        onChange={(e) => {
                          const next = [...rungRates];
                          next[r.index - 1] = e.target.value;
                          setRungRates(next);
                        }}
                        className={text}
                      />
                    </span>
                  </Field>
                ) : null}
                <Link
                  to={key(r)}
                  onClick={() => {
                    setOpened((o) => new Set(o).add(key(r)));
                    toForm();
                  }}
                  className="dash-accent relative mt-[2px] flex h-[38px] items-center justify-center gap-[8px] rounded-[12px] text-[14.5px] font-semibold text-white"
                >
                  Open in the offer form
                  <span className="sr-only"> rung {r.index}</span>
                  <ArrowUpRight
                    aria-hidden="true"
                    strokeWidth={2.2}
                    className="size-[17px]"
                  />
                </Link>
              </li>
            ))}
          </ol>
          <dl
            data-testid="ladder-totals"
            className="figures mt-[10px] grid grid-cols-2 gap-x-[12px] gap-y-[2px] border-t border-[color:var(--tc-f0e2e8)] pt-[8px] text-[13.5px]"
          >
            <dt className="text-[color:var(--tc-3a2a31)]">
              Total lent ({plan.rungs.length} offers)
            </dt>
            <dd
              className="text-right font-bold text-[color:var(--tc-1e0a10)]"
              data-field="principal"
            >
              {units(plan.totals.principal.toString())}
            </dd>
            <dt className="text-[color:var(--tc-3a2a31)]">Total interest</dt>
            <dd
              className="text-right font-bold text-[color:var(--tc-1e0a10)]"
              data-field="interest"
            >
              {units(plan.totals.interest.toString())}
            </dd>
            <dt className="text-[color:var(--tc-3a2a31)]">Repaid in full</dt>
            <dd
              className="text-right font-bold text-[color:var(--tc-1e0a10)]"
              data-field="repay"
            >
              {units(plan.totals.repay.toString())}
            </dd>
          </dl>
          <p className="mt-[8px] text-[12px] leading-[16px] text-[color:var(--tc-3a2a31)]">
            Amounts are whole {NATIVE_LANE.ticker} and add up exactly to the
            total; interest is rounded to the nearest unit. A term starts when a
            borrower accepts, so maturities move with acceptance.
            {balance !== null && plan.totals.principal > balance
              ? ` Your wallet holds ${units(balance.toString())}; each offer locks its principal when you sign it.`
              : ""}
          </p>
        </>
      ) : null}
    </Panel>
  );
}

/** The form's note when it was filled from a ladder rung. */
export function LadderRungNote({ params }: { params: URLSearchParams }) {
  const rung = rungFromParams(params);
  if (!rung) return null;
  return (
    <p
      data-testid="ladder-draft"
      className="mt-[6px] rounded-[12px] bg-[color:var(--tc-fde8ec)] px-[12px] py-[8px] text-[13.5px] text-[color:var(--tc-8a0f2a)]"
    >
      Rung {rung.index} of {rung.of} from your ladder. Lifetime, protection and
      locked ADA keep their values; maximum protection cannot exceed this rung's
      principal. Nothing is sent until you review and sign this one offer in
      your wallet.
    </p>
  );
}
