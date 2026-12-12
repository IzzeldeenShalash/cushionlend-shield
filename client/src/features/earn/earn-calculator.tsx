import {
  ArrowRight,
  Calculator,
  HandCoins,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import {
  ada,
  EARN_EXAMPLE,
  type EarnInput,
  earn,
  money,
  percent,
  whole,
} from "./calculator";

/**
 * "Earn with protection" (home page): what a lender earns if a loan is
 * repaid and recovers if it defaults, from the visitor's own entries. No
 * wallet and no server: the arithmetic is the protocol's (calculator.ts).
 */

type Field = {
  key: keyof EarnInput;
  label: string;
  unit: string;
  hint?: string;
  optional?: boolean;
};

const LOAN: Field[] = [
  { key: "principal", label: "Amount to lend", unit: "tUSDM" },
  { key: "rate", label: "Interest for the term", unit: "%" },
  { key: "days", label: "Term", unit: "days" },
];
const SAFETY: Field[] = [
  {
    key: "protection",
    label: "Protection reserve",
    unit: "tUSDM",
    hint: "Funded by protectors; 0 for none.",
    optional: true,
  },
  { key: "collateral", label: "Borrower's collateral", unit: "ADA" },
  {
    key: "adaPrice",
    label: "ADA price at default (your assumption)",
    unit: "tUSDM",
  },
];

const INPUT =
  "figures h-[50px] w-full min-w-0 rounded-[14px] border border-white bg-white/85 pr-[64px] pl-[14px] text-[17px] text-[color:var(--tc-1e0a10)] outline-none focus:outline-2 focus:outline-[color:var(--tc-a3112e)] aria-[invalid=true]:border-[#b3123a]";

function Entry({
  field,
  value,
  error,
  onChange,
}: {
  field: Field;
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  const id = `earn-${field.key}`;
  const note = error ? `${id}-error` : field.hint ? `${id}-hint` : undefined;
  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="block text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]"
      >
        {field.label}
        {field.optional ? (
          <span className="font-normal text-[color:var(--tc-5a464e)]">
            {" "}
            (optional)
          </span>
        ) : null}
      </label>
      <div className="relative mt-[6px]">
        <input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={note}
          className={INPUT}
          data-testid={id}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-[14px] -translate-y-1/2 text-[14px] font-semibold text-[color:var(--tc-5a464e)]"
        >
          {field.unit}
        </span>
      </div>
      {error ? (
        <p
          id={`${id}-error`}
          className="mt-[4px] text-[13.5px] font-medium text-[#9b0f2e]"
        >
          {error}
        </p>
      ) : field.hint ? (
        <p
          id={`${id}-hint`}
          className="mt-[4px] text-[13.5px] text-[color:var(--tc-5a464e)]"
        >
          {field.hint}
        </p>
      ) : null}
    </div>
  );
}

function Figure({
  label,
  value,
  sub,
  tone,
  testId,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "bad";
  testId: string;
}) {
  return (
    <div className="rounded-[16px] bg-white/65 px-[14px] py-[12px]">
      <dt className="text-[14px] text-[color:var(--tc-5a464e)]">{label}</dt>
      <dd
        className={cn(
          "figures mt-[2px] text-[24px] leading-[30px] font-bold text-[color:var(--tc-2a0d14)]",
          tone === "good" && "text-[#17663a]",
          tone === "bad" && "text-[#9b0f2e]",
        )}
        data-testid={testId}
      >
        {value}
      </dd>
      {sub ? (
        <dd className="mt-[2px] text-[13.5px] leading-[19px] text-[color:var(--tc-5a464e)]">
          {sub}
        </dd>
      ) : null}
    </div>
  );
}

export function EarnCalculator() {
  const [input, setInput] = useState<EarnInput>(EARN_EXAMPLE);
  const out = useMemo(() => earn(input), [input]);
  const set = (key: keyof EarnInput) => (v: string) =>
    setInput((i) => ({ ...i, [key]: v }));
  const errors = out.ok ? {} : out.errors;
  const r = out.ok ? out.result : null;
  const fields = (list: Field[]) =>
    list.map((f) => (
      <Entry
        key={f.key}
        field={f}
        value={input[f.key]}
        error={errors[f.key]}
        onChange={set(f.key)}
      />
    ));
  // Bar widths: collateral value and reserve against the larger of debt and recovery.
  // Display only: Number precision is plenty for a bar.
  const scale = r ? Math.max(Number(r.recovered), Number(r.debtMicro), 1) : 1;
  const pct = (v: bigint) => `${Math.max(0, (Number(v) / scale) * 100)}%`;

  return (
    <section
      id="earn"
      aria-labelledby="earn-title"
      data-testid="earn-calculator"
      className="dash-glass relative scroll-mt-6 rounded-[28px] px-[30px] pt-[26px] pb-[28px] max-sm:px-[16px]"
    >
      <div className="flex flex-wrap items-start gap-x-[18px] gap-y-3">
        <span className="flex size-[56px] shrink-0 items-center justify-center rounded-[16px] bg-[color:var(--tc-fde6ec)]">
          <Calculator
            aria-hidden
            className="size-[28px] text-[color:var(--tc-c8102e)]"
          />
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id="earn-title"
            className="text-[26px] leading-[32px] font-bold tracking-[-0.02em] text-[color:var(--tc-2a0d14)]"
          >
            Earn with protection
          </h2>
          <p className="mt-[4px] max-w-[760px] text-[16px] leading-[23px] text-[color:var(--tc-2a0d14)]">
            See what a loan earns if it is repaid, and what you get back if the
            borrower defaults: the collateral plus the protectors' reserve, paid
            to you in kind. No wallet needed.
          </p>
        </div>
        <Link
          to="/app/market"
          className="dash-accent relative flex h-[48px] items-center gap-[10px] rounded-[16px] px-[20px] text-[16px] font-semibold whitespace-nowrap"
        >
          See live offers
          <ArrowRight aria-hidden className="size-[18px]" />
        </Link>
      </div>

      <div className="mt-[22px] grid gap-[22px] xl:grid-cols-[minmax(0,560fr)_minmax(0,1000fr)]">
        <form
          aria-label="Loan to illustrate"
          onSubmit={(e) => e.preventDefault()}
          className="flex flex-col gap-[16px]"
        >
          <fieldset className="grid gap-[14px] sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
            <legend className="mb-[10px] text-[15px] font-bold text-[color:var(--tc-5c0a1c)]">
              The loan
            </legend>
            {fields(LOAN)}
          </fieldset>
          <fieldset className="grid gap-[14px] sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
            <legend className="mb-[10px] text-[15px] font-bold text-[color:var(--tc-5c0a1c)]">
              If it defaults
            </legend>
            {fields(SAFETY)}
          </fieldset>
          <button
            type="button"
            onClick={() => setInput(EARN_EXAMPLE)}
            className="flex w-fit items-center gap-[8px] rounded-[12px] px-[10px] py-[6px] text-[14.5px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70"
          >
            <RotateCcw aria-hidden className="size-[16px]" />
            Reset to the example
          </button>
        </form>

        <div className="min-w-0" data-testid="earn-results">
          {r ? (
            <div className="grid gap-[16px] lg:grid-cols-2">
              <div className="rounded-[20px] border border-white/80 bg-white/40 px-[18px] pt-[14px] pb-[16px]">
                <h3 className="flex items-center gap-[8px] text-[18px] font-bold text-[color:var(--tc-2a0d14)]">
                  <HandCoins
                    aria-hidden
                    className="size-[20px] text-[color:var(--tc-c8102e)]"
                  />
                  If it is repaid
                </h3>
                <dl className="mt-[12px] grid gap-[10px]">
                  <Figure
                    label="Interest you earn"
                    value={`${whole(r.interest)} tUSDM`}
                    sub={`${percent(r.termRateBp)} of principal for ${whole(r.days)} ${r.days === 1n ? "day" : "days"} · about ${percent(r.annualRateBp)} a year (simple, 365 days)`}
                    tone="good"
                    testId="earn-interest"
                  />
                  <Figure
                    label="You are repaid"
                    value={`${whole(r.debt)} tUSDM`}
                    sub="Principal plus the fixed interest. Interest is rounded down to whole tUSDM."
                    testId="earn-debt"
                  />
                </dl>
              </div>
              <div className="rounded-[20px] border border-white/80 bg-white/40 px-[18px] pt-[14px] pb-[16px]">
                <h3 className="flex items-center gap-[8px] text-[18px] font-bold text-[color:var(--tc-2a0d14)]">
                  <ShieldCheck
                    aria-hidden
                    className="size-[20px] text-[color:var(--tc-c8102e)]"
                  />
                  Worst case: it defaults
                </h3>
                <dl className="mt-[12px] grid gap-[10px]">
                  <Figure
                    label="You recover"
                    value={`${money(r.recovered)} tUSDM`}
                    sub={`${ada(r.collateralLovelace)} ADA worth ${money(r.collateralValue)} tUSDM at your price, plus ${whole(r.reserve)} tUSDM of reserve. Debt: ${whole(r.debt)} tUSDM.`}
                    testId="earn-recovered"
                  />
                  <Figure
                    label="Your loss with this protection"
                    value={`${money(r.loss)} tUSDM`}
                    sub={
                      r.surplus > 0n
                        ? `Covered: ${money(r.surplus)} tUSDM above the debt at this price.`
                        : `${percent(r.coverageBp)} of the debt is covered at this price.`
                    }
                    tone={r.loss > 0n ? "bad" : "good"}
                    testId="earn-loss"
                  />
                </dl>
                <div className="mt-[12px]" aria-hidden="true">
                  <div className="relative h-[14px] overflow-hidden rounded-full bg-white/70">
                    <span
                      className="absolute inset-y-0 left-0 bg-[color:var(--tc-e36a86,#e36a86)]"
                      style={{ width: pct(r.collateralValue) }}
                    />
                    <span
                      className="absolute inset-y-0 bg-[#5c0a1c]"
                      style={{
                        left: pct(r.collateralValue),
                        width: pct(r.reserve * 1_000_000n),
                      }}
                    />
                    <span
                      className="absolute inset-y-[-2px] w-[3px] bg-[#1e0a10]"
                      style={{ left: pct(r.debtMicro) }}
                    />
                  </div>
                  <p className="mt-[6px] flex flex-wrap gap-x-[14px] text-[12.5px] text-[color:var(--tc-5a464e)]">
                    <span>
                      <span className="mr-[5px] inline-block size-[9px] rounded-full bg-[#e36a86]" />
                      Collateral
                    </span>
                    <span>
                      <span className="mr-[5px] inline-block size-[9px] rounded-full bg-[#5c0a1c]" />
                      Reserve
                    </span>
                    <span>
                      <span className="mr-[5px] inline-block h-[9px] w-[3px] bg-[#1e0a10]" />
                      Debt
                    </span>
                  </p>
                </div>
              </div>
              <p
                className="rounded-[14px] bg-white/60 px-[14px] py-[10px] text-[15px] leading-[22px] text-[color:var(--tc-2a0d14)] lg:col-span-2"
                data-testid="earn-absorbed"
              >
                {r.unprotectedLoss > 0n ? (
                  <>
                    Without protection you would lose{" "}
                    <strong className="figures">
                      {money(r.unprotectedLoss)} tUSDM
                    </strong>{" "}
                    at this price; the reserve absorbs{" "}
                    <strong className="figures">
                      {money(r.absorbed)} tUSDM
                    </strong>{" "}
                    of it.
                  </>
                ) : (
                  <>
                    At this price the collateral alone covers the debt; the
                    reserve is a cushion if ADA falls further.
                  </>
                )}
              </p>
              {r.reserveCapped ? (
                <p
                  className="rounded-[14px] border border-[#f1d29b] bg-[#fdf3e3] px-[14px] py-[10px] text-[14.5px] text-[#8a4a06] lg:col-span-2"
                  data-testid="earn-capped"
                >
                  Protection is counted up to the debt, {whole(r.debt)} tUSDM:
                  the protocol does not accept a total reserve above the debt.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="rounded-[16px] bg-white/60 px-[16px] py-[14px] text-[15.5px] text-[color:var(--tc-2a0d14)]">
              Fix the highlighted entries to see the illustration.
            </p>
          )}
        </div>
      </div>
      <p
        className="mt-[18px] flex gap-[10px] rounded-[14px] border border-[#f1d29b] bg-[#fdf3e3] px-[16px] py-[12px] text-[14.5px] leading-[21px] text-[#8a4a06]"
        data-testid="earn-disclaimer"
      >
        <TriangleAlert aria-hidden className="mt-[2px] size-[18px] shrink-0" />
        <span>
          An illustration on the Preprod testnet, where assets have no monetary
          value. The ADA price is your assumption: the protocol uses no price
          oracle and pays the collateral and reserves in kind, whatever ADA is
          worth then. Not financial advice.
        </span>
      </p>
    </section>
  );
}
