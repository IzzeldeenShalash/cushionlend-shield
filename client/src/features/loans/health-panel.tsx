import {
  CircleAlert,
  HeartPulse,
  type LucideIcon,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  GlassPanel,
  PanelHead,
  quietAction,
  StatusPill,
  type Tone,
} from "../../components/screen";
import { cn } from "../../lib/cn";
import { useActivity } from "../activity/activity-context";
import { DEFAULT_INPUTS } from "../risk/model";
import { rateOf } from "../risk/portfolio-risk";
import {
  type AlertPrices,
  alertReasons,
  breakEven,
  coverage,
  type HealthInput,
  type HealthState,
  healthNotification,
  healthState,
  parsePrice,
  percentText,
  priceText,
  readAlertPrices,
  type View,
  withAlertPrice,
} from "./health";
import type { LoanView, roleOf } from "./model";

const ALERTS_KEY = "shield.health.alert-prices.v1";

function loadPrices(): AlertPrices {
  try {
    return readAlertPrices(window.localStorage.getItem(ALERTS_KEY));
  } catch {
    return {};
  }
}
function savePrices(p: AlertPrices) {
  try {
    window.localStorage.setItem(ALERTS_KEY, JSON.stringify(p));
  } catch {
    // Storage is optional; the alert price then lasts for the session.
  }
}

/**
 * The reference price the Risk Lab assumes by default: its ADA price over
 * its tUSDM price, at market (no sale haircut).
 */
export function labReference(): string {
  const rate = rateOf({ ...DEFAULT_INPUTS, haircut: "0" });
  const text = rate === null ? "" : String(Number(rate.toFixed(6)));
  return parsePrice(text) ? text : "1";
}

const STATE: Record<
  HealthState,
  { label: string; icon: LucideIcon; tone: Tone }
> = {
  healthy: { label: "Healthy", icon: ShieldCheck, tone: "green" },
  thin: { label: "Thin cushion", icon: CircleAlert, tone: "amber" },
  below: { label: "Below break-even", icon: ShieldAlert, tone: "red" },
  settled: { label: "No debt", icon: ShieldCheck, tone: "grey" },
};

function StateBadge({ state, testId }: { state: HealthState; testId: string }) {
  const s = STATE[state];
  return (
    <StatusPill
      tone={s.tone}
      className="gap-[6px] normal-case"
      data-testid={testId}
      data-state={state}
    >
      <s.icon aria-hidden="true" strokeWidth={2.2} className="size-[15px]" />
      {s.label}
    </StatusPill>
  );
}

const field =
  "h-[44px] w-full rounded-[14px] border border-[color:var(--tc-ead3dc)] bg-white/80 px-[14px] text-[16px] font-semibold text-[color:var(--tc-2a0d14)] focus:border-[color:var(--tc-c4142f)] focus-visible:outline-2 focus-visible:outline-[color:var(--tc-c4142f)]";

/**
 * Collateral health at a price the user assumes. Nothing on chain reacts to
 * price: the panel says what the claim at maturity would be worth, and
 * raises an in-app alert when the assumed price is at or below the user's
 * alert price or below the break-even.
 */
export function CollateralHealth({
  loan,
  role,
}: {
  loan: LoanView;
  role: ReturnType<typeof roleOf>;
}) {
  const activity = useActivity();
  const [reference, setReference] = useState(labReference);
  // Notifications follow the user's own input: a price they entered or an
  // alert price they saved, never the default assumption alone.
  const [entered, setEntered] = useState(false);
  const [prices, setPrices] = useState(loadPrices);
  const saved = prices[loan.loanId] ?? null;
  const [draft, setDraft] = useState(saved ?? "");
  const [note, setNote] = useState<string | null>(null);

  const input: HealthInput = {
    debt: BigInt(loan.remainingDebt),
    collateralLovelace: BigInt(loan.remainingCollateralLovelace),
    reserve: loan.protectors.reduce(
      (n, p) => n + BigInt(p.remainingReserve),
      0n,
    ),
  };
  const view: View = role === "borrower" ? "borrower" : "lender";
  const party = role === "borrower" || role === "lender";
  const price = parsePrice(reference);
  const threshold = saved ? parsePrice(saved) : null;
  const reasons = price ? alertReasons(input, view, price, threshold) : [];
  const mine = breakEven(input, view);
  const alert =
    price && reasons.length
      ? healthNotification({
          loanId: loan.loanId,
          role: view,
          reference: reference.trim(),
          threshold: saved,
          breakEven: mine,
          reasons,
          atMs: 0,
        })
      : null;

  // Raise the alert once the typed price settles; the ID dedupes repeats.
  const { raiseAlert } = activity;
  const latest = useRef(alert);
  latest.current = alert;
  const engaged = entered || saved !== null;
  const alertId = party && engaged ? (alert?.id ?? null) : null;
  useEffect(() => {
    if (!alertId) return;
    const t = window.setTimeout(() => {
      const n = latest.current;
      if (n && n.id === alertId) raiseAlert({ ...n, atMs: Date.now() });
    }, 500);
    return () => window.clearTimeout(t);
  }, [alertId, raiseAlert]);

  if (loan.status !== "active") return null;

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!parsePrice(draft)) {
      setNote("Enter a price such as 8 or 0.75.");
      return;
    }
    const next = withAlertPrice(prices, loan.loanId, draft.trim());
    savePrices(next);
    setPrices(next);
    setDraft(draft.trim());
    setNote(`Alert saved: at or below ${draft.trim()} tUSDM per ADA.`);
  };
  const remove = () => {
    const next = withAlertPrice(prices, loan.loanId, null);
    savePrices(next);
    setPrices(next);
    setDraft("");
    setNote("Alert removed.");
  };

  const rows: { view: View; label: string }[] = [
    {
      view: "borrower",
      label: role === "borrower" ? "Borrower (you)" : "Borrower",
    },
    {
      view: "lender",
      label:
        role === "lender"
          ? "Lender (you), with reserves"
          : "Lender, with reserves",
    },
  ];
  const refError = price ? null : "Enter a price such as 10 or 0.85.";

  return (
    <GlassPanel
      aria-labelledby="health-title"
      data-testid="collateral-health"
      data-state={price ? healthState(input, view, price) : "unknown"}
    >
      <PanelHead
        id="health-title"
        icon={HeartPulse}
        sub="At an ADA price you assume. The protocol reads no price feed."
        aside={
          price ? (
            <StateBadge
              state={healthState(input, view, price)}
              testId="health-state"
            />
          ) : null
        }
      >
        Collateral health
      </PanelHead>

      <div className="mt-[12px] flex flex-col gap-[4px]">
        <label
          htmlFor="health-reference"
          className="text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]"
        >
          Reference ADA price (tUSDM per ADA)
        </label>
        <input
          id="health-reference"
          inputMode="decimal"
          autoComplete="off"
          value={reference}
          onChange={(e) => {
            setReference(e.target.value);
            setEntered(true);
          }}
          aria-invalid={Boolean(refError)}
          aria-describedby="health-reference-hint"
          className={field}
        />
        <span
          id="health-reference-hint"
          className={cn(
            "text-[13.5px]",
            refError
              ? "text-[color:var(--tc-8a0f2a)]"
              : "text-[color:var(--tc-5a464e)]",
          )}
        >
          {refError ??
            `Your assumption, not a feed. It starts at the Risk Lab's default: ADA at ${DEFAULT_INPUTS.adaPrice} and tUSDM at ${DEFAULT_INPUTS.tokenPrice} in the same currency.`}
        </span>
      </div>

      <table className="figures mt-[12px] w-full text-[14.5px] text-[color:var(--tc-2a0d14)]">
        <caption className="sr-only">
          Break-even ADA price and coverage at the reference price
        </caption>
        <thead>
          <tr className="border-b border-[color:var(--tc-ead3dc)] text-left text-[13px] text-[color:var(--tc-5a464e)]">
            <th scope="col" className="py-[7px] pr-2 font-semibold">
              Position
            </th>
            <th scope="col" className="py-[7px] pr-2 font-semibold">
              Break-even
            </th>
            <th scope="col" className="py-[7px] pr-2 font-semibold">
              Coverage
            </th>
            <th scope="col" className="py-[7px] font-semibold">
              <span className="sr-only">State</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const be = breakEven(input, r.view);
            const cov = price ? coverage(input, r.view, price) : null;
            return (
              <tr
                key={r.view}
                data-view={r.view}
                className="border-b border-[color:var(--tc-f0e2e8)] last:border-0"
              >
                <th
                  scope="row"
                  className="py-[9px] pr-2 text-left font-normal text-[color:var(--tc-5a464e)]"
                >
                  {r.label}
                </th>
                <td
                  className="py-[9px] pr-2 font-semibold"
                  data-testid={`break-even-${r.view}`}
                >
                  {be ? `${priceText(be)} tUSDM` : "No price covers it"}
                </td>
                <td
                  className="py-[9px] pr-2 font-semibold"
                  data-testid={`coverage-${r.view}`}
                >
                  {cov ? percentText(cov) : "—"}
                </td>
                <td className="py-[9px] text-right">
                  {price ? (
                    <StateBadge
                      state={healthState(input, r.view, price)}
                      testId={`state-${r.view}`}
                    />
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {alert ? (
        <div
          role={engaged ? "alert" : "status"}
          data-testid="health-alert"
          data-notified={String(Boolean(alertId))}
          className="mt-[12px] flex gap-[10px] rounded-[14px] border border-[color:var(--tc-f3b8c5)] bg-[color:var(--tc-fde8ec)]/80 px-[14px] py-[10px] text-[14.5px] text-[color:var(--tc-8a0f2a)]"
        >
          <TriangleAlert
            aria-hidden="true"
            strokeWidth={2.2}
            className="mt-[2px] size-[19px] shrink-0"
          />
          <p>
            {alert.body}{" "}
            {!party
              ? "Only the borrower and lender get it in notifications."
              : engaged
                ? "It is in your notifications."
                : "Enter your own price or save an alert price to get it in your notifications."}
          </p>
        </div>
      ) : null}

      <form
        onSubmit={save}
        aria-label="Price alert"
        className="mt-[12px] flex flex-col gap-[6px]"
      >
        <label
          htmlFor="health-threshold"
          className="text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]"
        >
          Alert me at or below (tUSDM per ADA)
        </label>
        <div className="flex flex-wrap gap-[8px]">
          <input
            id="health-threshold"
            inputMode="decimal"
            autoComplete="off"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-describedby="health-threshold-note"
            className={cn(field, "min-w-0 flex-1 basis-[140px]")}
          />
          <button type="submit" className={quietAction}>
            Save alert
          </button>
          {saved ? (
            <button type="button" onClick={remove} className={quietAction}>
              Remove
            </button>
          ) : null}
        </div>
        <p
          id="health-threshold-note"
          role="status"
          className="text-[13.5px] text-[color:var(--tc-5a464e)]"
        >
          {note ??
            (saved
              ? `Saved in this browser: at or below ${saved} tUSDM per ADA.`
              : "Saved in this browser only; nothing is sent anywhere.")}
        </p>
      </form>

      <details className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
        <summary className="cursor-pointer font-semibold text-[color:var(--tc-5c0a1c)]">
          What happens if the price falls
        </summary>
        <p className="mt-[6px]">
          Nothing automatic: there is no price oracle and no liquidation, so the
          agreement runs to maturity whatever ADA does. The borrower may repay
          until maturity. If the debt is still unpaid at maturity, the lender
          may claim the remaining collateral and the protectors' remaining
          reserves in kind; the borrower owes nothing more and gets nothing
          back. Below the break-even, that claim is worth less than the debt: a
          borrower may rationally walk away, and the lender recovers less than
          owed (reserves soften it). Break-evens are at market value, before any
          sale haircut.
        </p>
        <Link
          to="/app/risk"
          className="mt-[4px] inline-block font-semibold text-[color:var(--tc-a3112e)] underline"
        >
          Model haircuts and default odds in the Risk Lab
        </Link>
      </details>
    </GlassPanel>
  );
}
