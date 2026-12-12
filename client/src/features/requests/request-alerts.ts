/**
 * Request alerts: a lender's saved criteria for loan requests they would
 * answer, and the rule that decides when an open request matches. Pure and
 * exact (BigInt throughout); the React side keeps the state in this browser
 * and turns new matches into in-app notifications, like the offer watch.
 *
 * A request matches an alert when all of these hold:
 * - it is open (expires after now) and is not the viewer's own;
 * - minPrincipal <= principal, and principal <= maxPrincipal when set;
 * - termDays <= the alert's maximum term in days;
 * - the most interest the borrower allows for the term, as a share of the
 *   principal (maxRateBps / 10,000), is at least the alert's minimum rate
 *   (a percentage, compared as a fraction, with no rounding).
 *
 * A request raises one notification at most, ever: once it matched any
 * alert its ID is remembered as seen and never notifies again.
 */
import type { Notification } from "../activity/notifications.js";
import { boardPath, bpsText, type LoanRequest } from "./board.js";

export type RequestAlert = {
  id: string;
  /** Whole tUSDM. */
  minPrincipal: string;
  /** Whole tUSDM, or null for no upper bound. */
  maxPrincipal: string | null;
  /** Longest term in whole days. */
  maxTermDays: string;
  /** Least interest for the term, a percentage such as "3.5". */
  minRatePct: string;
  createdAt: number;
};

export type AlertInput = {
  minPrincipal: string;
  maxPrincipal: string;
  maxTermDays: string;
  minRatePct: string;
};

export type AlertErrors = Partial<Record<keyof AlertInput, string>>;

export type RequestMatch = {
  requestId: string;
  alertId: string;
  principal: string;
  maxRateBps: number;
  termDays: number;
  /** Wall-clock time the match was first seen. */
  atMs: number;
};

export type AlertState = {
  alerts: RequestAlert[];
  /** Request IDs that already raised a notification. */
  seen: string[];
  matches: RequestMatch[];
};

export const MAX_ALERTS = 10;
export const MAX_SEEN = 500;
export const MAX_MATCHES = 50;
const MAX_TERM_DAYS = 365n;
const MAX_RATE_PCT = 100n;
const AMOUNT = /^\d{1,15}$/;
const RATE = /^\d{1,3}(?:\.\d{1,4})?$/;
const DAYS = /^\d{1,3}$/;
const REQUEST_ID = /^[a-f0-9]{32}$/;

export const emptyAlerts = (): AlertState => ({
  alerts: [],
  seen: [],
  matches: [],
});

/** Local storage key: one alert list per network and wallet address. */
export const alertStorageKey = (network: string, address: string) =>
  `shield.request-alerts.v1:${network}:${address}`;

/** A percentage string as an exact fraction num / den of one. */
export function pctFraction(pct: string): { num: bigint; den: bigint } {
  if (!RATE.test(pct)) throw new RangeError("Invalid rate.");
  const [whole, frac = ""] = pct.split(".");
  return {
    num: BigInt(`${whole}${frac}`),
    den: 100n * 10n ** BigInt(frac.length),
  };
}

/** maxRateBps / 10,000 >= pct / 100, compared exactly. */
export function rateAtLeast(maxRateBps: number, pct: string): boolean {
  if (!Number.isInteger(maxRateBps) || maxRateBps < 0) return false;
  const { num, den } = pctFraction(pct);
  return BigInt(maxRateBps) * den >= num * 10_000n;
}

/** Check the form and return an alert's criteria, or the errors by field. */
export function validateAlert(input: AlertInput): {
  errors: AlertErrors;
  criteria?: Omit<RequestAlert, "id" | "createdAt">;
} {
  const errors: AlertErrors = {};
  const v = {
    minPrincipal: input.minPrincipal.trim(),
    maxPrincipal: input.maxPrincipal.trim(),
    maxTermDays: input.maxTermDays.trim(),
    minRatePct: input.minRatePct.trim(),
  };
  if (!AMOUNT.test(v.minPrincipal))
    errors.minPrincipal = "Minimum amount must be a whole number.";
  if (v.maxPrincipal !== "" && !AMOUNT.test(v.maxPrincipal))
    errors.maxPrincipal = "Maximum amount must be a whole number.";
  else if (
    v.maxPrincipal !== "" &&
    !errors.minPrincipal &&
    BigInt(v.maxPrincipal) < BigInt(v.minPrincipal)
  )
    errors.maxPrincipal = "Maximum amount must be at least the minimum.";
  if (
    !DAYS.test(v.maxTermDays) ||
    BigInt(v.maxTermDays) < 1n ||
    BigInt(v.maxTermDays) > MAX_TERM_DAYS
  )
    errors.maxTermDays = `Maximum term must be between 1 and ${MAX_TERM_DAYS} days.`;
  if (!RATE.test(v.minRatePct))
    errors.minRatePct =
      "Minimum rate must be a number with at most 4 decimals.";
  else {
    const { num, den } = pctFraction(v.minRatePct);
    if (num * 100n > MAX_RATE_PCT * den)
      errors.minRatePct = `Minimum rate must be at most ${MAX_RATE_PCT}%.`;
  }
  if (Object.keys(errors).length) return { errors };
  const strip = (n: string) => BigInt(n).toString();
  return {
    errors,
    criteria: {
      minPrincipal: strip(v.minPrincipal),
      maxPrincipal: v.maxPrincipal === "" ? null : strip(v.maxPrincipal),
      maxTermDays: strip(v.maxTermDays),
      minRatePct: v.minRatePct,
    },
  };
}

/** The form's values for an existing alert, for editing. */
export const alertInput = (a: RequestAlert): AlertInput => ({
  minPrincipal: a.minPrincipal,
  maxPrincipal: a.maxPrincipal ?? "",
  maxTermDays: a.maxTermDays,
  minRatePct: a.minRatePct,
});

/** Whether one request meets one alert, for the viewer, at nowMs. */
export function matchesAlert(
  r: LoanRequest,
  a: RequestAlert,
  ctx: { viewer: string | null; nowMs: number },
): boolean {
  try {
    if (!(Date.parse(r.expiresAt) > ctx.nowMs)) return false;
    if (ctx.viewer !== null && r.borrower === ctx.viewer) return false;
    const principal = BigInt(r.principal);
    if (principal < BigInt(a.minPrincipal)) return false;
    if (a.maxPrincipal !== null && principal > BigInt(a.maxPrincipal))
      return false;
    if (!Number.isInteger(r.termDays)) return false;
    if (BigInt(r.termDays) > BigInt(a.maxTermDays)) return false;
    return rateAtLeast(r.maxRateBps, a.minRatePct);
  } catch {
    // A malformed number on either side is never a match.
    return false;
  }
}

/**
 * Requests that match an alert and have not notified before, each once
 * (the first alert it meets, in list order).
 */
export function findNewRequestMatches(
  requests: readonly LoanRequest[],
  alerts: readonly RequestAlert[],
  seen: Iterable<string>,
  ctx: { viewer: string | null; nowMs: number },
): { request: LoanRequest; alertId: string }[] {
  const done = new Set(seen);
  const out: { request: LoanRequest; alertId: string }[] = [];
  for (const request of requests) {
    if (done.has(request.requestId)) continue;
    const alert = alerts.find((a) => matchesAlert(request, a, ctx));
    if (!alert) continue;
    done.add(request.requestId);
    out.push({ request, alertId: alert.id });
  }
  return out;
}

/** The state after new matches: matches added and their requests seen. */
export function recordRequestMatches(
  state: AlertState,
  found: readonly { request: LoanRequest; alertId: string }[],
  atMs: number,
): AlertState {
  if (found.length === 0) return state;
  const matches: RequestMatch[] = found.map(({ request, alertId }) => ({
    requestId: request.requestId,
    alertId,
    principal: request.principal,
    maxRateBps: request.maxRateBps,
    termDays: request.termDays,
    atMs,
  }));
  return {
    ...state,
    seen: [...state.seen, ...found.map((f) => f.request.requestId)].slice(
      -MAX_SEEN,
    ),
    matches: [...matches, ...state.matches].slice(0, MAX_MATCHES),
  };
}

const whole = (v: string) => BigInt(v).toLocaleString("en-US");
const days = (n: number | string) =>
  `${n} ${String(n) === "1" ? "day" : "days"}`;

/** One line describing an alert's criteria. */
export function describeAlert(a: RequestAlert, ticker: string): string {
  return [
    a.maxPrincipal === null
      ? `At least ${whole(a.minPrincipal)} ${ticker}`
      : `${whole(a.minPrincipal)} to ${whole(a.maxPrincipal)} ${ticker}`,
    `up to ${days(a.maxTermDays)}`,
    `at least ${a.minRatePct}% for the term`,
  ].join(" · ");
}

/** A match as an in-app notification (it links to the request). */
export function requestNotification(
  m: RequestMatch,
  ticker: string,
): Notification {
  return {
    id: `request:${m.requestId}`,
    kind: "request",
    loanId: m.requestId,
    role: "lender",
    title: "Matching request",
    body: `A borrower asks for ${whole(m.principal)} ${ticker} for ${days(m.termDays)}, up to ${bpsText(m.maxRateBps)}% for the term. It matches your request alert.`,
    txHash: null,
    blockHeight: null,
    atMs: m.atMs,
    rolledBack: false,
    href: boardPath(m.requestId),
  };
}

/* ------------------------------------------------------------- storage */

const isText = (v: unknown, re: RegExp): v is string =>
  typeof v === "string" && re.test(v);

function parseAlert(v: unknown): RequestAlert | null {
  if (typeof v !== "object" || v === null) return null;
  const a = v as Record<string, unknown>;
  if (typeof a.id !== "string" || !/^[\w-]{1,40}$/.test(a.id)) return null;
  const text = (x: unknown) => (typeof x === "string" ? x : "");
  const { criteria } = validateAlert({
    minPrincipal: text(a.minPrincipal),
    maxPrincipal: a.maxPrincipal === null ? "" : text(a.maxPrincipal),
    maxTermDays: text(a.maxTermDays),
    minRatePct: text(a.minRatePct),
  });
  if (!criteria) return null;
  return {
    id: a.id,
    ...criteria,
    createdAt:
      typeof a.createdAt === "number" && Number.isFinite(a.createdAt)
        ? a.createdAt
        : 0,
  };
}

function parseMatch(v: unknown): RequestMatch | null {
  if (typeof v !== "object" || v === null) return null;
  const m = v as Record<string, unknown>;
  if (
    !isText(m.requestId, REQUEST_ID) ||
    typeof m.alertId !== "string" ||
    !isText(m.principal, AMOUNT) ||
    typeof m.maxRateBps !== "number" ||
    !Number.isInteger(m.maxRateBps) ||
    m.maxRateBps < 0 ||
    m.maxRateBps > 10_000 ||
    typeof m.termDays !== "number" ||
    !Number.isInteger(m.termDays) ||
    m.termDays < 1 ||
    m.termDays > 365 ||
    typeof m.atMs !== "number" ||
    !Number.isFinite(m.atMs)
  )
    return null;
  return {
    requestId: m.requestId,
    alertId: m.alertId,
    principal: m.principal,
    maxRateBps: m.maxRateBps,
    termDays: m.termDays,
    atMs: m.atMs,
  };
}

/** Stored state, checked field by field; anything malformed is dropped. */
export function parseAlertState(raw: unknown): AlertState {
  if (typeof raw !== "object" || raw === null) return emptyAlerts();
  const r = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    alerts: list(r.alerts)
      .map(parseAlert)
      .filter((a): a is RequestAlert => a !== null)
      .slice(0, MAX_ALERTS),
    seen: [
      ...new Set(
        list(r.seen).filter((x): x is string => isText(x, REQUEST_ID)),
      ),
    ].slice(-MAX_SEEN),
    matches: list(r.matches)
      .map(parseMatch)
      .filter((m): m is RequestMatch => m !== null)
      .slice(0, MAX_MATCHES),
  };
}
