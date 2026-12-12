/**
 * Maturity reminders for one agreement: an iCalendar file (RFC 5545) with
 * an event at maturity and alerts before it, and the countdown wording the
 * agreement page shows in its last week. Pure: no clock and no browser; the
 * caller passes ledger time.
 */

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
/** The countdown banner shows from this long before maturity. */
export const REMINDER_WINDOW_MS = 7 * DAY_MS;

/** The calendar alerts, as RFC 5545 durations before the event. */
export const ALARMS = [
  { trigger: "-P7D", before: "in 7 days" },
  { trigger: "-P1D", before: "in 1 day" },
  { trigger: "-PT1H", before: "in 1 hour" },
] as const;

export type ReminderInput = {
  loanId: string;
  /** Maturity in POSIX milliseconds (ledger time). */
  maturityMs: string | number | bigint;
  /** The amount due, ready to read, e.g. "2,100 tUSDM". */
  amountDue: string;
  /** Absolute link to the agreement's repay page. */
  repayUrl: string;
  /** When the file is made, in POSIX milliseconds (DTSTAMP). */
  stampMs: string | number | bigint;
};

/** "20261219T143000Z": a UTC date-time in the iCalendar basic format. */
export function icsDate(ms: string | number | bigint): string {
  return `${new Date(Number(ms)).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function icsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

const utf8Length = (codePoint: number) =>
  codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;

/**
 * Fold a content line to at most 75 octets per physical line (RFC 5545
 * §3.1), never inside a UTF-8 character; continuation lines start with a
 * space.
 */
export function icsFold(line: string): string {
  const out: string[] = [];
  let current = "";
  let octets = 0;
  for (const ch of line) {
    const size = utf8Length(ch.codePointAt(0) ?? 0);
    // The first line holds 75 octets; continuations 74 after their space.
    const limit = out.length === 0 ? 75 : 74;
    if (octets + size > limit) {
      out.push(current);
      current = "";
      octets = 0;
    }
    current += ch;
    octets += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

/** The agreement's short name in titles: its first eight hex digits. */
export const shortLoanId = (loanId: string) => loanId.slice(0, 8);

export const reminderTitle = (loanId: string) =>
  `Repay CushionLend loan ${shortLoanId(loanId)}`;

export const reminderFileName = (loanId: string) =>
  `cushionlend-loan-${shortLoanId(loanId)}-maturity.ics`;

/** The .ics file: one event at maturity with alerts 7 days, 1 day and 1 hour before. */
export function maturityCalendar(input: ReminderInput): string {
  const title = reminderTitle(input.loanId);
  const description = [
    `Amount due: ${input.amountDue}.`,
    `The agreement matures at ${new Date(Number(input.maturityMs)).toISOString().slice(0, 16).replace("T", " ")} UTC (ledger time). Until then the borrower may repay; from maturity on only the lender's claim on the collateral is valid.`,
    `Repay: ${input.repayUrl}`,
  ].join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CushionLend Shield//Maturity reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${input.loanId}-maturity@cushionlend-shield`,
    `DTSTAMP:${icsDate(input.stampMs)}`,
    // No DTEND: a date-time event without one ends when it starts (§3.6.1).
    `DTSTART:${icsDate(input.maturityMs)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(description)}`,
    `URL:${input.repayUrl}`,
    "TRANSP:TRANSPARENT",
    ...ALARMS.flatMap((a) => [
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsText(`${title}: due ${a.before}`)}`,
      `TRIGGER:${a.trigger}`,
      "END:VALARM",
    ]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(icsFold).join("\r\n")}\r\n`;
}

/**
 * Time left in words: "3 days 4 hours", "5 hours 12 minutes", "8 minutes",
 * "under a minute". Two units at most, rounded down.
 */
export function dueIn(ms: number): string {
  if (ms < 60_000) return "under a minute";
  const word = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((ms % HOUR_MS) / 60_000);
  if (days > 0)
    return hours
      ? `${word(days, "day")} ${word(hours, "hour")}`
      : word(days, "day");
  if (hours > 0)
    return minutes
      ? `${word(hours, "hour")} ${word(minutes, "minute")}`
      : word(hours, "hour");
  return word(minutes, "minute");
}

/** Whether the countdown banner shows: an active loan in its last week. */
export function dueSoon(
  status: string,
  maturityMs: string | number | bigint,
  nowMs: number | bigint | null,
): boolean {
  if (status !== "active" || nowMs === null) return false;
  const left = Number(maturityMs) - Number(nowMs);
  return left > 0 && left <= REMINDER_WINDOW_MS;
}
