import { BellRing, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import { Panel, Title } from "../dashboard/parts";
import { duration, NATIVE_LANE } from "./model";
import {
  borrowPath,
  describeWatch,
  MAX_WATCHES,
  ratePct,
  validateWatch,
  type WatchErrors,
  type WatchInput,
  watchInput,
} from "./offer-watch";
import { useOfferWatch } from "./offer-watch-context";

/*
 * "Watch for an offer" on the Borrow page: saved criteria for offers the
 * borrower would take. New matches arrive as in-app notifications; nothing
 * is sent anywhere and watches stay in this browser, per wallet.
 */

const BLANK: WatchInput = {
  asset: NATIVE_LANE.principalUnit,
  minPrincipal: "1000",
  maxRatePct: "5",
  maxTermDays: "30",
  minProtection: "",
};

const FIELDS: {
  key: Exclude<keyof WatchInput, "asset">;
  label: string;
  hint: string;
  suffix: string;
}[] = [
  {
    key: "minPrincipal",
    label: "Minimum principal",
    hint: "The least you want to borrow.",
    suffix: NATIVE_LANE.ticker,
  },
  {
    key: "maxRatePct",
    label: "Maximum rate for the term",
    hint: "Interest over the whole term, as a share of the principal.",
    suffix: "%",
  },
  {
    key: "maxTermDays",
    label: "Maximum term",
    hint: "Longest term you accept, 1 to 365 days.",
    suffix: "days",
  },
  {
    key: "minProtection",
    label: "Minimum protection (optional)",
    hint: "Only offers that allow at least this much protection. Leave empty for any.",
    suffix: NATIVE_LANE.ticker,
  },
];

const BTN =
  "relative inline-flex h-[34px] items-center justify-center gap-[6px] rounded-[10px] px-[12px] text-[13.5px] font-semibold whitespace-nowrap";

export function OfferWatchPanel() {
  const w = useOfferWatch();
  const id = useId();
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<WatchInput>(BLANK);
  const [errors, setErrors] = useState<WatchErrors>({});
  const [notice, setNotice] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  // Announce matches that arrive while the page is open.
  const latest = w.alerts[0]?.ref ?? null;
  const seenLatest = useRef(latest);
  const count = w.alerts.length;
  const seenCount = useRef(count);
  useEffect(() => {
    if (latest !== seenLatest.current && count > seenCount.current) {
      const n = count - seenCount.current;
      setNotice(
        `${n} new matching ${n === 1 ? "offer" : "offers"}. See Notifications.`,
      );
    }
    seenLatest.current = latest;
    seenCount.current = count;
  }, [latest, count]);

  useEffect(() => {
    if (editing)
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [editing]);

  const open = (watchId: string | null) => {
    const existing = w.watches.find((x) => x.id === watchId);
    setForm(existing ? watchInput(existing) : BLANK);
    setErrors({});
    setEditing(existing ? existing.id : "new");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { errors: found, criteria } = validateWatch(form);
    setErrors(found);
    if (!criteria) return;
    if (editing && editing !== "new") {
      w.update(editing, criteria);
      setNotice("Watch updated.");
    } else {
      w.add(criteria);
      setNotice("Watch saved. Matching offers appear in your notifications.");
    }
    setEditing(null);
  };

  const full = w.watches.length >= MAX_WATCHES;

  return (
    <Panel
      aria-labelledby="offer-watch-title"
      className="px-[20px] pt-[16px] pb-[16px]"
      data-testid="offer-watch"
    >
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <Title id="offer-watch-title">
          <BellRing
            aria-hidden="true"
            strokeWidth={1.8}
            className="size-[22px] text-[color:var(--tc-b3123a)]"
          />
          Offer Watch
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
            Watch for an offer
          </button>
        ) : null}
      </div>
      <p className="mt-[4px] text-[14px] text-[color:var(--tc-2a1218)]">
        Save what you would borrow. When a new offer matches, it appears in your
        notifications with a link to borrow it.
      </p>
      <p role="status" className="sr-only" data-testid="offer-watch-status">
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
          Connect a wallet to watch for offers. Watches stay in this browser,
          for each wallet.
        </p>
      ) : (
        <>
          {w.watches.length === 0 && !editing ? (
            <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
              No watches yet.
            </p>
          ) : null}
          {w.watches.length > 0 ? (
            <ul
              className="mt-[10px] flex flex-col gap-[6px]"
              data-testid="offer-watches"
            >
              {w.watches.map((x, i) => {
                const text = describeWatch(x, NATIVE_LANE.ticker);
                const n = w.matching[x.id];
                return (
                  <li
                    key={x.id}
                    data-watch={x.id}
                    className="dash-tile relative flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-[12px] px-[12px] py-[8px]"
                  >
                    <span className="relative min-w-0 flex-1">
                      <span className="block text-[14.5px] font-semibold text-[color:var(--tc-1e0a10)]">
                        Watch {i + 1}
                      </span>
                      <span className="figures block text-[13.5px] text-[color:var(--tc-2a1218)]">
                        {text}
                      </span>
                      <span
                        className="block text-[12.5px] text-[color:var(--tc-3a2a31)]"
                        data-testid="watch-matching"
                      >
                        {w.failed
                          ? "Open offers could not be read; retrying."
                          : n === undefined || !w.checked
                            ? "Checking open offers…"
                            : `${n} open ${n === 1 ? "offer matches" : "offers match"} now`}
                      </span>
                    </span>
                    <span className="relative flex gap-[6px]">
                      <button
                        type="button"
                        onClick={() => open(x.id)}
                        aria-label={`Edit watch ${i + 1}`}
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
                          setNotice(`Watch ${i + 1} removed.`);
                        }}
                        aria-label={`Remove watch ${i + 1}`}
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
                editing === "new" ? "New offer watch" : "Edit offer watch"
              }
              className="mt-[12px] grid gap-x-[12px] gap-y-[8px] sm:grid-cols-2"
              noValidate
            >
              <label className="flex min-w-0 flex-col gap-[4px] text-[12.5px] sm:col-span-2">
                <span className="font-medium text-[color:var(--tc-2a1218)]">
                  Asset
                </span>
                <span className="dash-tile relative flex h-[36px] items-center rounded-[10px]">
                  <select
                    name="asset"
                    value={form.asset}
                    onChange={(e) =>
                      setForm({ ...form, asset: e.target.value })
                    }
                    className="w-full cursor-pointer appearance-none bg-transparent pr-[26px] pl-[11px] text-[14px] font-semibold text-[color:var(--tc-1e0a10)] outline-none"
                  >
                    <option value={NATIVE_LANE.principalUnit}>
                      {NATIVE_LANE.ticker}
                    </option>
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    strokeWidth={2}
                    className="pointer-events-none absolute right-[9px] size-[15px]"
                  />
                </span>
              </label>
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
                          f.key === "maxRatePct" ? "decimal" : "numeric"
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
                  {editing === "new" ? "Save watch" : "Save changes"}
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
              Up to {MAX_WATCHES} watches; remove one to add another.
            </p>
          ) : null}

          {w.alerts.length > 0 ? (
            <div className="mt-[14px]">
              <h3 className="text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                Recent matches
              </h3>
              <ul
                className="mt-[6px] flex flex-col gap-[5px]"
                data-testid="watch-alerts"
              >
                {w.alerts.slice(0, 3).map((a) => (
                  <li
                    key={a.ref}
                    data-watch-alert={a.ref}
                    className="figures flex items-center gap-[10px] rounded-[10px] bg-white/40 px-[12px] py-[6px] text-[13.5px] text-[color:var(--tc-1e0a10)]"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {BigInt(a.principal).toLocaleString("en-US")}{" "}
                      {NATIVE_LANE.ticker} at {ratePct(a.interest, a.principal)}{" "}
                      · {duration(a.durationMs)}
                    </span>
                    <Link
                      to={borrowPath(a.ref)}
                      className="shrink-0 font-semibold text-[color:var(--tc-a3112e)] hover:underline"
                    >
                      Borrow
                      <span className="sr-only">
                        {" "}
                        {BigInt(a.principal).toLocaleString("en-US")}{" "}
                        {NATIVE_LANE.ticker} at{" "}
                        {ratePct(a.interest, a.principal)}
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
