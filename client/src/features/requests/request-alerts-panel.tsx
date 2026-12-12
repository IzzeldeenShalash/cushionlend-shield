import { BellRing, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import { Panel, Title } from "../dashboard/parts";
import { NATIVE_LANE } from "../market/model";
import { boardPath, bpsText } from "./board";
import {
  type AlertErrors,
  type AlertInput,
  alertInput,
  describeAlert,
  MAX_ALERTS,
  validateAlert,
} from "./request-alerts";
import { useRequestAlerts } from "./request-alerts-context";

/*
 * Request alerts on the request board: a lender's saved criteria for loan
 * requests they would answer. New matches arrive as in-app notifications
 * ("Matching Loan Request"); nothing is sent anywhere and alerts stay in
 * this browser, per wallet.
 */

const BLANK: AlertInput = {
  minPrincipal: "1000",
  maxPrincipal: "",
  maxTermDays: "30",
  minRatePct: "3",
};

const FIELDS: {
  key: keyof AlertInput;
  label: string;
  hint: string;
  suffix: string;
}[] = [
  {
    key: "minPrincipal",
    label: "Minimum amount",
    hint: "The least you would lend.",
    suffix: NATIVE_LANE.ticker,
  },
  {
    key: "maxPrincipal",
    label: "Maximum amount (optional)",
    hint: "The most you would lend. Leave empty for any.",
    suffix: NATIVE_LANE.ticker,
  },
  {
    key: "maxTermDays",
    label: "Longest term",
    hint: "1 to 365 days.",
    suffix: "days",
  },
  {
    key: "minRatePct",
    label: "Minimum rate for the term",
    hint: "The borrower must allow at least this much interest.",
    suffix: "%",
  },
];

const BTN =
  "relative inline-flex h-[34px] items-center justify-center gap-[6px] rounded-[10px] px-[12px] text-[13.5px] font-semibold whitespace-nowrap";

export function RequestAlertsPanel() {
  const w = useRequestAlerts();
  const id = useId();
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<AlertInput>(BLANK);
  const [errors, setErrors] = useState<AlertErrors>({});
  const [notice, setNotice] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  // Announce matches that arrive while the page is open.
  const count = w.matches.length;
  const seenCount = useRef(count);
  useEffect(() => {
    if (count > seenCount.current) {
      const n = count - seenCount.current;
      setNotice(
        `${n} new matching ${n === 1 ? "request" : "requests"}. See Notifications.`,
      );
    }
    seenCount.current = count;
  }, [count]);

  useEffect(() => {
    if (editing)
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [editing]);

  const open = (alertId: string | null) => {
    const existing = w.alerts.find((x) => x.id === alertId);
    setForm(existing ? alertInput(existing) : BLANK);
    setErrors({});
    setEditing(existing ? existing.id : "new");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { errors: found, criteria } = validateAlert(form);
    setErrors(found);
    if (!criteria) return;
    if (editing && editing !== "new") {
      w.update(editing, criteria);
      setNotice("Alert updated.");
    } else {
      w.add(criteria);
      setNotice("Alert saved. Matching requests appear in your notifications.");
    }
    setEditing(null);
  };

  const full = w.alerts.length >= MAX_ALERTS;

  return (
    <Panel
      aria-labelledby="request-alerts-title"
      className="px-[20px] pt-[16px] pb-[16px]"
      data-testid="request-alerts"
    >
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <Title id="request-alerts-title">
          <BellRing
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[22px] text-[color:var(--tc-b3123a)]"
          />
          Request Alerts
        </Title>
        {w.ready && !editing && !full ? (
          <button
            type="button"
            onClick={() => open(null)}
            className={cn(BTN, "dash-accent text-white")}
          >
            <Plus
              aria-hidden="true"
              strokeWidth={2.2}
              className="size-[16px]"
            />
            Alert me to requests
          </button>
        ) : null}
      </div>
      <p className="mt-[4px] text-[14px] text-[color:var(--tc-2a1218)]">
        For lenders: save the requests you would answer. When a new one matches,
        it appears in your notifications with a link to it.
      </p>
      <p role="status" className="sr-only" data-testid="request-alerts-status">
        {notice}
      </p>
      {notice ? (
        <p
          aria-hidden="true"
          className="mt-[8px] rounded-[10px] bg-[color:var(--tc-fde8ec)] px-[12px] py-[6px] text-[13.5px] text-[color:var(--tc-8a0f2a)]"
        >
          {notice}
        </p>
      ) : null}

      {!w.ready ? (
        <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Connect a wallet to set request alerts. Alerts stay in this browser,
          for each wallet.
        </p>
      ) : (
        <>
          {w.alerts.length === 0 && !editing ? (
            <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
              No alerts yet.
            </p>
          ) : null}
          {w.alerts.length > 0 ? (
            <ul className="mt-[10px] flex flex-col gap-[6px]">
              {w.alerts.map((x, i) => {
                const n = w.matching[x.id];
                return (
                  <li
                    key={x.id}
                    data-request-alert={x.id}
                    className="dash-tile relative flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-[12px] px-[12px] py-[8px]"
                  >
                    <span className="relative min-w-0 flex-1">
                      <span className="block text-[14.5px] font-semibold text-[color:var(--tc-1e0a10)]">
                        Alert {i + 1}
                      </span>
                      <span className="figures block text-[13.5px] text-[color:var(--tc-2a1218)]">
                        {describeAlert(x, NATIVE_LANE.ticker)}
                      </span>
                      <span
                        className="block text-[12.5px] text-[color:var(--tc-3a2a31)]"
                        data-testid="alert-matching"
                      >
                        {w.failed
                          ? "Open requests could not be read; retrying."
                          : n === undefined || !w.checked
                            ? "Checking open requests…"
                            : `${n} open ${n === 1 ? "request matches" : "requests match"} now`}
                      </span>
                    </span>
                    <span className="relative flex gap-[6px]">
                      <button
                        type="button"
                        onClick={() => open(x.id)}
                        aria-label={`Edit alert ${i + 1}`}
                        className={cn(
                          BTN,
                          "bg-white/60 text-[color:var(--tc-a3112e)]",
                        )}
                      >
                        <Pencil
                          aria-hidden="true"
                          strokeWidth={2}
                          className="size-[15px]"
                        />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          w.remove(x.id);
                          if (editing === x.id) setEditing(null);
                          setNotice(`Alert ${i + 1} removed.`);
                        }}
                        aria-label={`Remove alert ${i + 1}`}
                        className={cn(
                          BTN,
                          "bg-white/60 text-[color:var(--tc-a3112e)]",
                        )}
                      >
                        <Trash2
                          aria-hidden="true"
                          strokeWidth={2}
                          className="size-[15px]"
                        />
                        Remove
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {editing ? (
            <form
              ref={formRef}
              onSubmit={submit}
              aria-label={
                editing === "new" ? "New request alert" : "Edit request alert"
              }
              className="mt-[12px] grid gap-x-[12px] gap-y-[8px] sm:grid-cols-2"
              noValidate
            >
              {FIELDS.map((f) => {
                const err = errors[f.key];
                const hintId = `${id}-${f.key}-hint`;
                return (
                  <label
                    key={f.key}
                    className="flex min-w-0 flex-col gap-[4px] text-[12.5px]"
                  >
                    <span className="font-medium text-[color:var(--tc-2a1218)]">
                      {f.label}
                    </span>
                    <span
                      className={cn(
                        "dash-tile relative flex h-[36px] items-center rounded-[10px] px-[11px]",
                        err && "ring-2 ring-[color:var(--tc-c4142f)]",
                      )}
                    >
                      <input
                        name={f.key}
                        value={form[f.key]}
                        inputMode={
                          f.key === "minRatePct" ? "decimal" : "numeric"
                        }
                        aria-invalid={Boolean(err)}
                        aria-describedby={hintId}
                        onChange={(e) =>
                          setForm({ ...form, [f.key]: e.target.value })
                        }
                        className="figures min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-[color:var(--tc-1e0a10)] outline-none"
                      />
                      <span className="ml-[6px] shrink-0 text-[12.5px] font-medium text-[color:var(--tc-3a2a31)]">
                        {f.suffix}
                      </span>
                    </span>
                    <span
                      id={hintId}
                      className={
                        err
                          ? "text-[12.5px] leading-[16px] text-[color:var(--tc-b3102c)]"
                          : "text-[12px] leading-[16px] text-[color:var(--tc-3a2a31)]"
                      }
                    >
                      {err ?? f.hint}
                    </span>
                  </label>
                );
              })}
              <div className="flex gap-[8px] sm:col-span-2">
                <button
                  type="submit"
                  className={cn(BTN, "dash-accent h-[40px] flex-1 text-white")}
                >
                  {editing === "new" ? "Save alert" : "Save changes"}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className={cn(
                    BTN,
                    "dash-tile h-[40px] text-[color:var(--tc-a3112e)]",
                  )}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          {full && !editing ? (
            <p className="mt-[8px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
              Up to {MAX_ALERTS} alerts; remove one to add another.
            </p>
          ) : null}

          {w.matches.length > 0 ? (
            <div className="mt-[14px]">
              <h3 className="text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                Recent matches
              </h3>
              <ul
                className="mt-[6px] flex flex-col gap-[5px]"
                data-testid="request-alert-matches"
              >
                {w.matches.slice(0, 3).map((m) => (
                  <li
                    key={m.requestId}
                    data-request-match={m.requestId}
                    className="figures flex items-center gap-[10px] rounded-[10px] bg-white/40 px-[12px] py-[6px] text-[13.5px] text-[color:var(--tc-1e0a10)]"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {BigInt(m.principal).toLocaleString("en-US")}{" "}
                      {NATIVE_LANE.ticker} for {m.termDays}{" "}
                      {m.termDays === 1 ? "day" : "days"} · up to{" "}
                      {bpsText(m.maxRateBps)}%
                    </span>
                    <Link
                      to={boardPath(m.requestId)}
                      className="shrink-0 font-semibold text-[color:var(--tc-a3112e)] hover:underline"
                    >
                      View
                      <span className="sr-only">
                        {" "}
                        the request for{" "}
                        {BigInt(m.principal).toLocaleString("en-US")}{" "}
                        {NATIVE_LANE.ticker}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}
