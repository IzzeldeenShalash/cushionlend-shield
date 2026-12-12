import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CircleCheck,
  Coins,
  HandCoins,
  PenLine,
  Percent,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { RetryPanel } from "../../components/status";
import { Skeleton } from "../../components/ui/primitives";
import { useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { scrollToElement } from "../../lib/motion";
import { Panel, Title } from "../dashboard/parts";
import { isDemo } from "../demo/demo-mode";
import { shortAddress } from "../leaderboard/board";
import { NATIVE_LANE } from "../market/model";
import { paymentKeyHash } from "../transactions/flow";
import { useWallet } from "../wallet/wallet-context";
import {
  cancelRequest,
  postRequest,
  type RequestFilters,
  requestsKey,
  useMyRequests,
  useRequests,
} from "./api";
import {
  adaOf,
  bpsText,
  describeRequest,
  expiresText,
  type LoanRequest,
  MAX_OPEN_REQUESTS,
  MAX_REQUEST_DAYS,
  maxInterest,
  offerPath,
  pctToBps,
  type RequestErrors,
  type RequestInput,
  requestMessage,
  validateRequest,
} from "./board";
import { BorrowerCheck } from "./borrower-check";
import { RequestAlertsPanel } from "./request-alerts-panel";

/*
 * The loan request board (/app/requests). Borrowers post what they would
 * borrow, signed with their wallet; lenders browse open requests, check the
 * borrower's record and answer with a private offer, prefilled in the
 * create-offer form for them to review and sign. Requests are nonbinding,
 * off chain and expire by themselves; nothing here moves funds.
 */

const TICKER = NATIVE_LANE.ticker;
const whole = (v: string) => BigInt(v).toLocaleString("en-US");
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

const BTN =
  "relative inline-flex h-[36px] items-center justify-center gap-[6px] rounded-[11px] px-[14px] text-[14px] font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60";
const FIELD =
  "dash-tile figures relative h-[40px] w-full min-w-0 rounded-[11px] px-[12px] text-[15px] font-semibold text-[color:var(--tc-1e0a10)] outline-none placeholder:font-normal placeholder:text-[color:var(--tc-6a5560)]";

function useViewer() {
  const { state: wallet } = useWallet();
  if (wallet.status !== "connected")
    return { wallet, address: null, key: null };
  return {
    wallet,
    address: wallet.snapshot.changeAddress,
    key: paymentKeyHash(wallet.snapshot.changeAddressHex),
  };
}

/* ------------------------------------------------------------ the card */

function RequestCard({
  r,
  mine,
  selected,
  now,
}: {
  r: LoanRequest;
  mine: boolean;
  selected: boolean;
  now: number;
}) {
  const headingId = useId();
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (selected) scrollToElement(ref.current, "center");
  }, [selected]);
  return (
    <li
      ref={ref}
      data-request={r.requestId}
      data-selected={String(selected)}
      className={cn(
        "relative flex flex-col gap-[8px] rounded-[14px] px-[14px] py-[12px] text-[color:var(--tc-1e0a10)]",
        selected
          ? "dash-tile ring-2 ring-[color:var(--tc-c4142f)]"
          : "bg-white/40",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-[12px] gap-y-[6px]">
        <div className="min-w-0">
          <h3
            id={headingId}
            className="figures text-[18px] leading-[24px] font-bold"
          >
            {whole(r.principal)} {TICKER}{" "}
            <span className="font-semibold text-[color:var(--tc-2a1218)]">
              for {days(r.termDays)}
            </span>
            <span className="sr-only">. {describeRequest(r, TICKER)}</span>
          </h3>
          <p className="text-[13px] text-[color:var(--tc-3a2a31)]">
            <span title={r.borrowerAddress}>
              Borrower {shortAddress(r.borrowerAddress)}
            </span>{" "}
            ·{" "}
            <span data-testid="request-expiry">
              {expiresText(r.expiresAt, now)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[6px]">
          {mine ? (
            <span className="rounded-full bg-[color:var(--tc-f9dfe7)] px-[10px] py-[2px] text-[12.5px] font-semibold text-[color:var(--tc-a3112e)]">
              Your request
            </span>
          ) : null}
          <span
            className={cn(
              "rounded-full px-[10px] py-[2px] text-[12.5px] font-semibold",
              r.wantsProtection
                ? "bg-[#d5f2db] text-[#17702f]"
                : "bg-[color:var(--tc-efe6ea)] text-[color:var(--tc-5a464e)]",
            )}
          >
            {r.wantsProtection ? "Protection wanted" : "No protection needed"}
          </span>
        </div>
      </div>
      <ul
        aria-label="Terms asked for"
        className="figures grid grid-cols-1 gap-[6px] text-[13.5px] sm:grid-cols-3"
      >
        <li className="flex items-center gap-[8px] rounded-[10px] bg-white/50 px-[10px] py-[6px]">
          <Percent
            aria-hidden="true"
            className="size-[15px] shrink-0 text-[color:var(--tc-b3123a)]"
          />
          <span>
            Up to <strong>{bpsText(r.maxRateBps)}%</strong> for the term (
            {whole(r.maxInterest)} {TICKER})
          </span>
        </li>
        <li className="flex items-center gap-[8px] rounded-[10px] bg-white/50 px-[10px] py-[6px]">
          <Coins
            aria-hidden="true"
            className="size-[15px] shrink-0 text-[color:var(--tc-b3123a)]"
          />
          <span>
            Collateral up to{" "}
            <strong>{whole(adaOf(r.maxCollateralLovelace))} ADA</strong>
          </span>
        </li>
        <li className="flex items-center gap-[8px] rounded-[10px] bg-white/50 px-[10px] py-[6px]">
          <CalendarClock
            aria-hidden="true"
            className="size-[15px] shrink-0 text-[color:var(--tc-b3123a)]"
          />
          <span>
            Repays{" "}
            <strong>
              {whole((BigInt(r.principal) + BigInt(r.maxInterest)).toString())}{" "}
              {TICKER}
            </strong>{" "}
            at most
          </span>
        </li>
      </ul>
      {mine ? null : (
        <div className="flex flex-col gap-[8px] sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <BorrowerCheck address={r.borrowerAddress} compact />
          </div>
          <Link
            to={offerPath(r)}
            data-testid="private-offer-link"
            className={cn(BTN, "dash-accent h-[40px] text-white")}
          >
            <HandCoins aria-hidden="true" className="size-[17px]" />
            Make a private offer
            <span className="sr-only">
              {" "}
              for {whole(r.principal)} {TICKER} over {days(r.termDays)}
            </span>
          </Link>
        </div>
      )}
    </li>
  );
}

/* -------------------------------------------------------------- board */

function Board({ viewer, now }: { viewer: string | null; now: number }) {
  const [params] = useSearchParams();
  const selected = params.get("request");
  const [filters, setFilters] = useState<RequestFilters>({});
  const [filterError, setFilterError] = useState("");
  const requests = useRequests(filters);
  const items = (requests.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (r) => Date.parse(r.expiresAt) > now,
  );

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (k: string) => String(data.get(k) ?? "").trim();
    const num = (k: string) => {
      const v = text(k);
      return /^\d{1,12}$/.test(v) ? BigInt(v).toString() : undefined;
    };
    const rateText = text("minRate");
    const bps = rateText === "" ? null : pctToBps(rateText);
    if (rateText !== "" && bps === null) {
      setFilterError("Minimum rate: a number with at most 2 decimals.");
      return;
    }
    setFilterError("");
    const term = num("maxDays");
    const protection = text("protection");
    setFilters({
      minPrincipal: num("minPrincipal"),
      maxPrincipal: num("maxPrincipal"),
      maxTermDays:
        term && Number(term) >= 1 && Number(term) <= 365 ? term : undefined,
      minRateBps: bps === null ? undefined : String(Math.min(bps, 10_000)),
      protection:
        protection === "wanted" || protection === "not-needed"
          ? protection
          : undefined,
    });
  };

  return (
    <Panel
      aria-labelledby="open-requests-title"
      className="flex flex-col px-[20px] pt-[16px] pb-[18px]"
      data-testid="request-board"
    >
      <Title id="open-requests-title">
        <HandCoins
          aria-hidden="true"
          strokeWidth={1.8}
          className="size-[22px] text-[color:var(--tc-b3123a)]"
        />
        Open Requests
      </Title>
      <p className="text-[14px] text-[color:var(--tc-2a1218)]">
        What borrowers would take. Check a borrower's record, then answer with a
        private offer only they can accept.
      </p>
      <form
        onSubmit={apply}
        aria-label="Filter requests"
        className="mt-[12px] grid grid-cols-2 gap-[10px] sm:grid-cols-3 lg:grid-cols-6"
      >
        {(
          [
            ["minPrincipal", `Min amount (${TICKER})`, "numeric"],
            ["maxPrincipal", `Max amount (${TICKER})`, "numeric"],
            ["maxDays", "Max term (days)", "numeric"],
            ["minRate", "Min rate (%)", "decimal"],
          ] as const
        ).map(([name, label, mode]) => (
          <label
            key={name}
            className="flex min-w-0 flex-col gap-[5px] text-[13px] font-medium text-[color:var(--tc-2a1218)]"
          >
            {label}
            <input
              name={name}
              inputMode={mode}
              placeholder="Any"
              aria-invalid={name === "minRate" && Boolean(filterError)}
              className={FIELD}
            />
          </label>
        ))}
        <label className="flex min-w-0 flex-col gap-[5px] text-[13px] font-medium text-[color:var(--tc-2a1218)]">
          Protection
          <select name="protection" defaultValue="" className={FIELD}>
            <option value="">Any</option>
            <option value="wanted">Wanted</option>
            <option value="not-needed">Not needed</option>
          </select>
        </label>
        <div className="flex items-end">
          <button
            type="submit"
            className={cn(BTN, "dash-accent h-[40px] w-full text-white")}
          >
            <Search aria-hidden="true" className="size-[16px]" />
            Apply
          </button>
        </div>
      </form>
      <p
        role="status"
        className="mt-[6px] min-h-[18px] text-[13px] text-[color:var(--tc-b3102c)]"
      >
        {filterError}
      </p>
      {requests.isError ? (
        <RetryPanel
          title="Requests are unavailable"
          message={requests.error.message}
          onRetry={() => void requests.refetch()}
        />
      ) : requests.isPending ? (
        <div className="grid gap-2" role="status">
          <span className="sr-only">Loading requests</span>
          <Skeleton className="h-[120px]" />
          <Skeleton className="h-[120px]" />
        </div>
      ) : items.length === 0 ? (
        <div className="py-[18px] text-center" data-testid="no-requests">
          <h3 className="text-[16px] font-semibold text-[color:var(--tc-2a0d14)]">
            No open requests match
          </h3>
          <p className="mt-1 text-[14px] text-[color:var(--tc-3a2a31)]">
            {Object.values(filters).some(Boolean)
              ? "Widen the filters to see more requests."
              : "Nobody is asking right now. Post the first request."}
          </p>
        </div>
      ) : (
        <>
          <ul
            aria-label="Open loan requests"
            className="flex flex-col gap-[8px]"
            data-testid="request-list"
          >
            {items.map((r) => (
              <RequestCard
                key={r.requestId}
                r={r}
                mine={r.borrower === viewer}
                selected={r.requestId === selected}
                now={now}
              />
            ))}
          </ul>
          {requests.hasNextPage ? (
            <button
              type="button"
              className={cn(
                BTN,
                "dash-tile mt-[10px] self-center text-[color:var(--tc-a3112e)]",
              )}
              disabled={requests.isFetchingNextPage}
              onClick={() => void requests.fetchNextPage()}
            >
              {requests.isFetchingNextPage ? "Loading…" : "Load more requests"}
            </button>
          ) : null}
        </>
      )}
      <p className="mt-[12px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
        Requests are nonbinding and off chain. A borrower is never committed by
        a request, and nothing moves until a lender posts an offer and the
        borrower accepts it.
      </p>
    </Panel>
  );
}

/* ---------------------------------------------------- post and cancel */

const BLANK: RequestInput = {
  principal: "1000",
  maxRatePct: "4",
  termDays: "30",
  maxCollateralAda: "1500",
  wantsProtection: true,
  expiryDays: "7",
};

const FIELDS: {
  key: Exclude<keyof RequestInput, "wantsProtection">;
  label: string;
  hint: string;
  suffix: string;
  mode: "numeric" | "decimal";
}[] = [
  {
    key: "principal",
    label: "Amount",
    hint: "Whole tUSDM you want to borrow.",
    suffix: TICKER,
    mode: "numeric",
  },
  {
    key: "maxRatePct",
    label: "Most interest for the term",
    hint: "As a share of the amount, for the whole term.",
    suffix: "%",
    mode: "decimal",
  },
  {
    key: "termDays",
    label: "Term",
    hint: "1 to 365 days.",
    suffix: "days",
    mode: "numeric",
  },
  {
    key: "maxCollateralAda",
    label: "Most collateral",
    hint: "Whole ADA you would lock.",
    suffix: "ADA",
    mode: "numeric",
  },
  {
    key: "expiryDays",
    label: "Open for",
    hint: `The request expires by itself, at most ${MAX_REQUEST_DAYS} days.`,
    suffix: "days",
    mode: "numeric",
  },
];

type Notice = { tone: "ok" | "error"; text: string } | null;

function PostPanel({ now }: { now: number }) {
  const { wallet, address } = useViewer();
  const demo = isDemo();
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const mine = useMyRequests(address);
  const own = (mine.data?.items ?? []).filter(
    (r) => Date.parse(r.expiresAt) > now,
  );
  const id = useId();
  const [form, setForm] = useState<RequestInput>(BLANK);
  const [errors, setErrors] = useState<RequestErrors>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const full = own.length >= MAX_OPEN_REQUESTS;
  const preview = validateRequest(form).terms;

  const refresh = async () => {
    if (scope)
      await queryClient.invalidateQueries({ queryKey: requestsKey(scope) });
  };
  const fail = (error: unknown) =>
    setNotice({
      tone: "error",
      text: ((error as { message?: string }).message ?? "The request failed.")
        .toString()
        .slice(0, 200),
    });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const { errors: found, terms } = validateRequest(form);
    setErrors(found);
    if (!terms || wallet.status !== "connected" || demo || full) return;
    setBusy("post");
    setNotice(null);
    try {
      await postRequest(wallet.api, wallet.snapshot, terms);
      setNotice({
        tone: "ok",
        text: "Your request is on the board. Nothing moved on chain.",
      });
      await refresh();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  const cancel = async (r: LoanRequest) => {
    if (wallet.status !== "connected" || demo) return;
    setBusy(r.requestId);
    setNotice(null);
    try {
      await cancelRequest(wallet.api, wallet.snapshot, r.requestId);
      setNotice({ tone: "ok", text: "Your request was cancelled." });
      await refresh();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel
      aria-labelledby="post-request-title"
      className="px-[20px] pt-[16px] pb-[16px]"
      data-testid="post-request"
    >
      <Title id="post-request-title">
        <PenLine
          aria-hidden="true"
          strokeWidth={1.8}
          className="size-[22px] text-[color:var(--tc-b3123a)]"
        />
        Post a Request
      </Title>
      <p className="mt-[4px] text-[14px] text-[color:var(--tc-2a1218)]">
        Say what you would borrow. Lenders can answer with a private offer you
        then accept, or not, on the Borrow page.
      </p>
      {!address ? (
        <p className="mt-[10px] text-[14px] text-[color:var(--tc-3a2a31)]">
          Connect a wallet to post a request. Your wallet signs a message that
          names your terms; it moves nothing.
        </p>
      ) : (
        <>
          <form
            onSubmit={submit}
            aria-label="New loan request"
            noValidate
            className="mt-[12px] grid gap-x-[12px] gap-y-[8px] sm:grid-cols-2"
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
                      "dash-tile relative flex h-[38px] items-center rounded-[10px] px-[11px]",
                      err && "ring-2 ring-[color:var(--tc-c4142f)]",
                    )}
                  >
                    <input
                      name={f.key}
                      value={form[f.key]}
                      inputMode={f.mode}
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
            <label className="flex min-h-[38px] cursor-pointer items-center gap-[10px] self-start rounded-[10px] bg-white/40 px-[11px] py-[9px] text-[14px] font-medium text-[color:var(--tc-1e0a10)]">
              <input
                type="checkbox"
                name="wantsProtection"
                checked={form.wantsProtection}
                onChange={(e) =>
                  setForm({ ...form, wantsProtection: e.target.checked })
                }
                className="size-[18px] accent-[color:var(--tc-c4142f)]"
              />
              <ShieldCheck
                aria-hidden="true"
                className="size-[17px] text-[color:var(--tc-b3123a)]"
              />
              I want protection on this loan
            </label>
            <div className="sm:col-span-2">
              <p className="text-[13px] text-[color:var(--tc-3a2a31)]">
                Your wallet signs this text, with a one-time code from the
                server:
              </p>
              <p
                data-testid="request-message"
                className="figures dash-tile mt-[6px] rounded-[12px] px-[12px] py-[8px] text-[13px] break-words text-[color:var(--tc-1e0a10)]"
              >
                {preview
                  ? requestMessage("post", preview, "<one-time code>")
                  : "Fix the fields above to see the text."}
              </p>
              {preview ? (
                <p className="mt-[4px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
                  At most{" "}
                  {whole(maxInterest(preview.principal, preview.maxRateBps))}{" "}
                  {TICKER} interest on {whole(preview.principal)} {TICKER}.
                </p>
              ) : null}
            </div>
            <button
              type="submit"
              disabled={busy !== null || demo || full}
              className={cn(
                BTN,
                "dash-accent h-[44px] text-white sm:col-span-2",
              )}
            >
              <PenLine aria-hidden="true" className="size-[17px]" />
              {busy === "post"
                ? "Waiting for your wallet…"
                : "Sign and post request"}
            </button>
          </form>
          {demo ? (
            <p className="mt-[8px] text-[13.5px] text-[color:var(--tc-3a2a31)]">
              Demo mode is read-only: signing is disabled.
            </p>
          ) : full ? (
            <p className="mt-[8px] text-[13.5px] text-[color:var(--tc-3a2a31)]">
              You have {MAX_OPEN_REQUESTS} open requests, the most allowed.
              Cancel one to post another.
            </p>
          ) : null}

          <h3 className="mt-[16px] text-[15px] font-semibold text-[color:var(--tc-2a0d14)]">
            Your open requests
          </h3>
          {mine.isPending ? (
            <Skeleton className="mt-[6px] h-[44px]" />
          ) : own.length === 0 ? (
            <p className="mt-[4px] text-[13.5px] text-[color:var(--tc-3a2a31)]">
              None. Requests you post appear here until they expire.
            </p>
          ) : (
            <ul
              className="mt-[6px] flex flex-col gap-[6px]"
              data-testid="my-requests"
            >
              {own.map((r) => (
                <li
                  key={r.requestId}
                  data-my-request={r.requestId}
                  className="dash-tile figures relative flex flex-wrap items-center gap-x-[10px] gap-y-[4px] rounded-[12px] px-[12px] py-[8px] text-[13.5px]"
                >
                  <span className="relative min-w-0 flex-1">
                    <span className="block font-semibold">
                      {whole(r.principal)} {TICKER} for {days(r.termDays)} · up
                      to {bpsText(r.maxRateBps)}%
                    </span>
                    <span className="block text-[12.5px] text-[color:var(--tc-3a2a31)]">
                      {expiresText(r.expiresAt, now)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void cancel(r)}
                    disabled={busy !== null || demo}
                    className={cn(
                      BTN,
                      "bg-white/60 text-[color:var(--tc-a3112e)]",
                    )}
                  >
                    <Trash2 aria-hidden="true" className="size-[15px]" />
                    {busy === r.requestId ? "Waiting…" : "Cancel"}
                    <span className="sr-only">
                      {" "}
                      the request for {whole(r.principal)} {TICKER}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p
        role="status"
        data-testid="request-notice"
        className={cn(
          "mt-[10px] min-h-[20px] text-[14px] font-medium",
          notice?.tone === "error"
            ? "text-[color:var(--tc-c4142f)]"
            : "text-[#17702f]",
        )}
      >
        {notice?.tone === "ok" ? (
          <CircleCheck aria-hidden className="mr-[6px] inline size-[16px]" />
        ) : null}
        {notice?.text ?? ""}
      </p>
    </Panel>
  );
}

/* --------------------------------------------------------------- page */

/** The wall clock, ticking each minute, for expiry countdowns. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

export default function RequestsPage() {
  const { key } = useViewer();
  const now = useNow();
  return (
    <div className="flex flex-col">
      <header className="pt-[16px]">
        <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
          Loan Requests
          <HandCoins
            aria-hidden="true"
            strokeWidth={1.9}
            className="size-[30px] text-[color:var(--tc-c4142f)]"
          />
        </h1>
        <p className="mt-[4px] max-w-[760px] text-[16px] text-[color:var(--tc-3a2a31)]">
          Borrowers say what they need; lenders answer with a private offer.
          Requests are nonbinding and expire by themselves.
        </p>
      </header>
      <div className="mt-[20px] grid items-start gap-[22px] 2xl:grid-cols-[1.35fr_1fr]">
        <Board viewer={key} now={now} />
        <div className="flex min-w-0 flex-col gap-[20px]">
          <PostPanel now={now} />
          <RequestAlertsPanel />
        </div>
      </div>
    </div>
  );
}
