import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALARMS,
  DAY_MS,
  dueIn,
  dueSoon,
  HOUR_MS,
  icsDate,
  icsFold,
  icsText,
  maturityCalendar,
  reminderFileName,
} from "../dist/features/loans/reminders.js";

const LOAN = "21fe4fb17025f1634bf800777148e9cd18ab7be70157c6c15edbd65c7356b9a2";
// 2026-12-19 14:30:00 UTC, and the file made a week earlier at 09:05:07.
const MATURITY = Date.UTC(2026, 11, 19, 14, 30, 0);
const STAMP = Date.UTC(2026, 11, 12, 9, 5, 7);
const REPAY = `https://shield.example/app/loans/${LOAN}/repay`;

const file = () =>
  maturityCalendar({
    loanId: LOAN,
    maturityMs: String(MATURITY),
    amountDue: "2,100 tUSDM",
    repayUrl: REPAY,
    stampMs: STAMP,
  });
/** Physical lines unfolded back into content lines (RFC 5545 §3.1). */
const unfold = (text) => text.replace(/\r\n /g, "").split("\r\n");

test("times are UTC in the iCalendar basic format", () => {
  assert.equal(icsDate(MATURITY), "20261219T143000Z");
  assert.equal(icsDate(BigInt(STAMP)), "20261212T090507Z");
  assert.equal(
    icsDate(String(Date.UTC(2027, 0, 1, 0, 0, 0))),
    "20270101T000000Z",
  );
});

test("the file is one VEVENT at maturity with CRLF line endings", () => {
  const text = file();
  assert.ok(text.endsWith("\r\n"));
  assert.doesNotMatch(text.replace(/\r\n/g, ""), /[\r\n]/);
  const lines = unfold(text);
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.ok(lines.includes("VERSION:2.0"));
  assert.ok(lines.some((l) => l.startsWith("PRODID:")));
  assert.equal(lines.filter((l) => l === "BEGIN:VEVENT").length, 1);
  assert.ok(lines.includes("DTSTART:20261219T143000Z"));
  assert.ok(lines.includes("DTSTAMP:20261212T090507Z"));
  assert.ok(lines.includes(`UID:${LOAN}-maturity@cushionlend-shield`));
  assert.ok(lines.includes("SUMMARY:Repay CushionLend loan 21fe4fb1"));
  assert.ok(lines.includes(`URL:${REPAY}`));
  assert.equal(lines.at(-2), "END:VCALENDAR");
  assert.equal(lines.at(-1), "");
});

test("the description states the amount due and links to the repay page", () => {
  const description = unfold(file()).find((l) => l.startsWith("DESCRIPTION:"));
  assert.ok(description);
  assert.match(description, /Amount due: 2\\,100 tUSDM\./);
  assert.match(description, /2026-12-19 14:30 UTC/);
  assert.ok(description.includes(`\\nRepay: ${REPAY}`));
});

test("three alarms: 7 days, 1 day and 1 hour before maturity", () => {
  const lines = unfold(file());
  assert.equal(lines.filter((l) => l === "BEGIN:VALARM").length, 3);
  assert.equal(lines.filter((l) => l === "END:VALARM").length, 3);
  const triggers = lines.filter((l) => l.startsWith("TRIGGER:"));
  assert.deepEqual(triggers, ["TRIGGER:-P7D", "TRIGGER:-P1D", "TRIGGER:-PT1H"]);
  assert.deepEqual(
    ALARMS.map((a) => a.trigger),
    ["-P7D", "-P1D", "-PT1H"],
  );
  assert.equal(lines.filter((l) => l === "ACTION:DISPLAY").length, 3);
  // Each alarm is inside the event, and each alerts in UTC terms of maturity:
  // 7 days, 1 day and 1 hour before 2026-12-19 14:30 UTC.
  const at = (trigger) => {
    const m = trigger.match(/^-P(?:(\d+)D)?(?:T(\d+)H)?$/);
    return MATURITY - Number(m[1] ?? 0) * DAY_MS - Number(m[2] ?? 0) * HOUR_MS;
  };
  assert.deepEqual(
    triggers.map((t) => icsDate(at(t.slice("TRIGGER:".length)))),
    ["20261212T143000Z", "20261218T143000Z", "20261219T133000Z"],
  );
  const event = lines.indexOf("BEGIN:VEVENT");
  const end = lines.indexOf("END:VEVENT");
  assert.ok(
    lines.every((l, i) => l !== "BEGIN:VALARM" || (i > event && i < end)),
  );
});

test("long lines fold at 75 octets without splitting a character", () => {
  for (const physical of file().split("\r\n"))
    assert.ok(Buffer.byteLength(physical, "utf8") <= 75, physical);
  const folded = icsFold(`DESCRIPTION:${"é".repeat(60)}`);
  for (const physical of folded.split("\r\n"))
    assert.ok(Buffer.byteLength(physical, "utf8") <= 75);
  assert.equal(folded.replace(/\r\n /g, ""), `DESCRIPTION:${"é".repeat(60)}`);
});

test("text values escape backslashes, separators and newlines", () => {
  assert.equal(icsText("a\\b;c,d\ne"), "a\\\\b\\;c\\,d\\ne");
});

test("the file is named after the agreement", () => {
  assert.equal(
    reminderFileName(LOAN),
    "cushionlend-loan-21fe4fb1-maturity.ics",
  );
});

test("the countdown reads in at most two units, rounded down", () => {
  assert.equal(dueIn(3 * DAY_MS + 4 * HOUR_MS + 59 * 60_000), "3 days 4 hours");
  assert.equal(dueIn(1 * DAY_MS), "1 day");
  assert.equal(dueIn(DAY_MS + HOUR_MS), "1 day 1 hour");
  assert.equal(dueIn(5 * HOUR_MS + 12 * 60_000), "5 hours 12 minutes");
  assert.equal(dueIn(2 * HOUR_MS), "2 hours");
  assert.equal(dueIn(8 * 60_000 + 30_000), "8 minutes");
  assert.equal(dueIn(30_000), "under a minute");
});

test("the banner shows only for an active loan in its last week", () => {
  const now = MATURITY - 3 * DAY_MS;
  assert.equal(dueSoon("active", MATURITY, now), true);
  assert.equal(
    dueSoon("active", MATURITY, BigInt(MATURITY - 7 * DAY_MS)),
    true,
  );
  assert.equal(dueSoon("active", MATURITY, MATURITY - 7 * DAY_MS - 1), false);
  assert.equal(dueSoon("active", MATURITY, MATURITY), false);
  assert.equal(dueSoon("closed", MATURITY, now), false);
  assert.equal(dueSoon("active", MATURITY, null), false);
});
