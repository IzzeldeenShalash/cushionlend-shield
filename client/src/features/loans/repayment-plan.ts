/**
 * A repayment plan for one agreement: the remaining debt split into 2 to 6
 * payments between now and maturity, and the plan as an iCalendar file.
 * Pure and exact (bigint); the caller passes ledger time. The plan follows
 * the protocol's rules (spec/ECONOMICS.md, spec/PROTOCOL_SPEC.md):
 *
 * - every payment but the last is a partial repayment of x with
 *   minimum ≤ x < D, the debt then outstanding;
 * - the last pays what remains through the full-repayment branch (a partial
 *   payment can never close an agreement);
 * - every repayment must be confirmed entirely before maturity, so the last
 *   is due a lead time before it;
 * - collateral left after each payment is ceil(C0 × D′ ÷ D0), the
 *   validator's cumulative formula.
 */
import { icsDate, icsFold, icsText, shortLoanId } from "./reminders.js";

export const MIN_PAYMENTS = 2;
export const MAX_PAYMENTS = 6;
export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
/** The repay screen's signing window (repayment/model.ts WINDOW_MS). */
export const SIGNING_WINDOW_MS = 120_000;
/** Instalments are at least this far apart, and from now. */
export const MIN_GAP_MS = 10 * MINUTE_MS;
/** The last payment is due a tenth of the time left before maturity,
 * between these bounds. */
export const MIN_LEAD_MS = 10 * MINUTE_MS;
export const MAX_LEAD_MS = DAY_MS;

export type PlanInput = {
  /** Debt outstanding now, in base units. */
  remainingDebt: bigint;
  /** Ledger time now and maturity, POSIX milliseconds. */
  nowMs: number;
  maturityMs: number;
  payments: number;
  /** The deployment's minimum partial payment; one base unit by default. */
  minPartial?: bigint;
  /** D0 = P0 + I0 and C0 (lovelace), to show collateral after each payment. */
  originalDebt?: bigint | null;
  originalCollateral?: bigint | null;
};

export type Instalment = {
  /** 1-based. */
  index: number;
  dueMs: number;
  amount: bigint;
  /** "partial" keeps the agreement open; "full" settles it. */
  kind: "partial" | "full";
  debtAfter: bigint;
  /** Lovelace still locked after this payment, when C0 and D0 are known. */
  collateralAfter: bigint | null;
};

export type Plan =
  | { ok: true; instalments: Instalment[]; leadMs: number }
  | { ok: false; reason: string };

/** Collateral left at debt d: ceil(C0 × d ÷ D0); nothing once d is zero. */
export function collateralAt(c0: bigint, d0: bigint, debt: bigint): bigint {
  if (debt <= 0n || d0 <= 0n) return 0n;
  return (c0 * debt + d0 - 1n) / d0;
}

/**
 * Equal amounts that sum exactly to the debt: floor(D ÷ n) each, with the
 * leftover units on the last, full payment.
 */
export function splitDebt(debt: bigint, n: number): bigint[] {
  const k = BigInt(n);
  const base = debt / k;
  return Array.from({ length: n }, (_, i) =>
    i === n - 1 ? base + (debt % k) : base,
  );
}

/** How long before maturity the last payment is due. */
export function leadTime(spanMs: number): number {
  return Math.min(MAX_LEAD_MS, Math.max(MIN_LEAD_MS, Math.floor(spanMs / 10)));
}

/** Propose the schedule, or say plainly why it cannot be planned. */
export function planRepayments(input: PlanInput): Plan {
  const n = input.payments;
  const min = input.minPartial ?? 1n;
  const debt = input.remainingDebt;
  if (!Number.isInteger(n) || n < MIN_PAYMENTS || n > MAX_PAYMENTS)
    return {
      ok: false,
      reason: `Choose ${MIN_PAYMENTS} to ${MAX_PAYMENTS} payments.`,
    };
  if (debt <= 0n) return { ok: false, reason: "Nothing is left to repay." };
  const span = input.maturityMs - input.nowMs;
  if (span <= SIGNING_WINDOW_MS)
    return {
      ok: false,
      reason:
        "The agreement is at or too close to maturity for repayment to be accepted.",
    };
  const lead = leadTime(span);
  const usable = span - lead;
  if (usable < n * MIN_GAP_MS)
    return {
      ok: false,
      reason: `Too little time is left before maturity for ${n} payments at least ${MIN_GAP_MS / MINUTE_MS} minutes apart; choose fewer.`,
    };
  const amounts = splitDebt(debt, n);
  if ((amounts[0] as bigint) < min)
    return {
      ok: false,
      reason: `A debt of ${debt} cannot be split into ${n} payments of at least ${min} each; choose fewer.`,
    };
  const known =
    input.originalDebt != null &&
    input.originalCollateral != null &&
    input.originalDebt > 0n &&
    debt <= input.originalDebt;
  let left = debt;
  const instalments: Instalment[] = amounts.map((amount, i) => {
    left -= amount;
    // Evenly spaced and rounded down to the minute; the last is at least
    // the lead time before maturity, so every payment is due before it.
    const due = input.nowMs + Math.floor(((i + 1) * usable) / n);
    return {
      index: i + 1,
      dueMs: due - (due % MINUTE_MS),
      amount,
      kind: i === n - 1 ? "full" : "partial",
      debtAfter: left,
      collateralAfter: known
        ? collateralAt(
            input.originalCollateral as bigint,
            input.originalDebt as bigint,
            left,
          )
        : null,
    };
  });
  return { ok: true, instalments, leadMs: lead };
}

/** Where to pay one instalment: partial with the amount, or in full. */
export function instalmentPath(loanId: string, i: Instalment): string {
  const base = `/app/loans/${loanId}/repay`;
  return i.kind === "full"
    ? base
    : `${base}?mode=partial&amount=${i.amount.toString()}`;
}

export const scheduleFileName = (loanId: string) =>
  `cushionlend-loan-${shortLoanId(loanId)}-repayment-plan.ics`;

export type ScheduleCalendarInput = {
  loanId: string;
  instalments: Instalment[];
  maturityMs: number;
  /** Reads an amount, e.g. (n) => "700 tUSDM". */
  amount: (n: bigint) => string;
  /** The app's origin, for absolute repay links. */
  origin: string;
  /** When the file is made (DTSTAMP). */
  stampMs: number;
};

/**
 * The plan as an .ics file (RFC 5545): one event per payment with the
 * amount, the debt after it and a link that opens the repay screen for it,
 * each with an alert a day before.
 */
export function scheduleCalendar(input: ScheduleCalendarInput): string {
  const n = input.instalments.length;
  const short = shortLoanId(input.loanId);
  const maturity = new Date(input.maturityMs)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
  const events = input.instalments.flatMap((i) => {
    const url = `${input.origin}${instalmentPath(input.loanId, i)}`;
    const title = `CushionLend loan ${short}: payment ${i.index} of ${n}, ${input.amount(i.amount)}`;
    const description = [
      `Pay ${input.amount(i.amount)}${i.kind === "full" ? " to repay the agreement in full" : " as a partial repayment"}.`,
      i.kind === "full"
        ? "This settles the agreement and returns the remaining collateral."
        : `Debt after this payment: ${input.amount(i.debtAfter)}.`,
      `Every repayment must be confirmed before maturity, ${maturity} UTC (ledger time).`,
      `Pay: ${url}`,
    ].join("\n");
    return [
      "BEGIN:VEVENT",
      `UID:${input.loanId}-payment-${i.index}-of-${n}@cushionlend-shield`,
      `DTSTAMP:${icsDate(input.stampMs)}`,
      `DTSTART:${icsDate(i.dueMs)}`,
      `SUMMARY:${icsText(title)}`,
      `DESCRIPTION:${icsText(description)}`,
      `URL:${url}`,
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsText(`${title}: due in 1 day`)}`,
      "TRIGGER:-P1D",
      "END:VALARM",
      "END:VEVENT",
    ];
  });
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CushionLend Shield//Repayment plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...events,
    "END:VCALENDAR",
  ];
  return `${lines.map(icsFold).join("\r\n")}\r\n`;
}
