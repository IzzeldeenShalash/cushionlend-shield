import { z } from "zod";

/**
 * Plain-language questions about live data ("which of my loans mature this
 * week?", "protection offers above 8% premium") become a small filter the
 * browser runs against the app's own read API. The model, when used, only
 * proposes the filter; it never sees or produces the rows. Every subject,
 * field and value is on a fixed list, and every number must be one the user
 * wrote (or a fixed reading of a time word such as "this week").
 */
export const QUERY_SUBJECTS = [
  "my-loans",
  "offers",
  "protection-offers",
] as const;
export type QuerySubject = (typeof QUERY_SUBJECTS)[number];

export const FILTER_KEYS = [
  "maturityDays",
  "minRate",
  "maxRate",
  "minDays",
  "maxDays",
  "minAmount",
  "maxAmount",
  "asset",
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type QueryFilter = Partial<Record<FilterKey, string>>;

/** Assets a filter may name: the two lanes' principal tokens. */
export const QUERY_ASSETS = ["tusdm", "cip113"] as const;

/** Fields each subject accepts; maturity applies only to running loans. */
export const SUBJECT_FIELDS: Record<QuerySubject, readonly FilterKey[]> = {
  "my-loans": FILTER_KEYS,
  offers: FILTER_KEYS.filter((k) => k !== "maturityDays"),
  "protection-offers": FILTER_KEYS.filter((k) => k !== "maturityDays"),
};

const MAX_DAYS = 3650;
const Days = z
  .string()
  .regex(/^[1-9]\d{0,3}$/, "whole days")
  .refine((v) => Number(v) <= MAX_DAYS, "at most ten years");
/** A percentage with at most two places, below 10,000%. */
const Rate = z.string().regex(/^(?:0|[1-9]\d{0,3})(?:\.\d{1,2})?$/, "percent");
/** Whole principal units (the tokens have no decimals). */
const Whole = z.string().regex(/^(?:0|[1-9]\d{0,14})$/, "whole units");

const pair = (lo?: string, hi?: string) =>
  lo === undefined || hi === undefined || Number(lo) <= Number(hi);

export const QueryFilterSchema = z
  .strictObject({
    maturityDays: Days.optional(),
    minRate: Rate.optional(),
    maxRate: Rate.optional(),
    minDays: Days.optional(),
    maxDays: Days.optional(),
    minAmount: Whole.optional(),
    maxAmount: Whole.optional(),
    asset: z.enum(QUERY_ASSETS).optional(),
  })
  .refine((f) => pair(f.minRate, f.maxRate), "minRate above maxRate")
  .refine((f) => pair(f.minDays, f.maxDays), "minDays above maxDays")
  .refine((f) => pair(f.minAmount, f.maxAmount), "minAmount above maxAmount");

/** Lower case, thousands separators dropped and "50k" written out. */
function normalise(question: string): string {
  let q = question.toLowerCase();
  for (let i = 0; i < 4; i++) q = q.replace(/(\d),(\d{3})(?!\d)/g, "$1$2");
  return q.replace(/\b(\d+(?:\.\d+)?)\s?k\b/g, (_, n: string) =>
    String(Math.round(Number(n) * 1000)),
  );
}

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};
const UNIT_DAYS = (unit: string) =>
  unit.startsWith("week")
    ? 7
    : unit.startsWith("month")
      ? 30
      : unit.startsWith("year")
        ? 365
        : 1;

/**
 * Numbers a question states without digits, by fixed rules: "this week" is
 * 7 days, "two weeks" 14, "3 months" 90, "today" 1 and "tomorrow" 2.
 */
export function impliedNumbers(question: string): string[] {
  const q = normalise(question);
  const out = new Set<string>();
  if (/\b(this|next|a|one|the coming|coming|within a|in a) week\b/.test(q))
    out.add("7");
  if (/\bfortnight\b/.test(q)) out.add("14");
  if (/\b(this|next|a|one|the coming|coming|within a|in a) month\b/.test(q))
    out.add("30");
  if (/\b(this|next|a|one) year\b/.test(q)) out.add("365");
  if (/\btoday\b/.test(q)) out.add("1");
  if (/\btomorrow\b/.test(q)) out.add("2");
  for (const m of q.matchAll(
    /\b(\d+|a|an|one|two|three|four|five|six)\s*(weeks?|months?|years?)\b/g,
  )) {
    const n = WORD_NUMBERS[m[1] ?? ""] ?? Number(m[1]);
    if (Number.isFinite(n) && n > 0) out.add(String(n * UNIT_DAYS(m[2] ?? "")));
  }
  return [...out];
}

/** Every number the user wrote, as plain decimals. */
function statedNumbers(question: string): number[] {
  return (normalise(question).match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

const ASSET_WORDS: Record<(typeof QUERY_ASSETS)[number], RegExp> = {
  tusdm: /\bt?usdm\b/,
  cip113: /\bcip-?113\b|\bprogrammable\b/,
};

/**
 * A query is valid when its subject is on the list, its filter passes the
 * schema with only the subject's fields and at least one condition, every
 * number is one the user stated (or a fixed reading of a time word) and an
 * asset is named in the question.
 */
export function validQuery(
  subject: string,
  filter: unknown,
  question: string,
): boolean {
  if (!(QUERY_SUBJECTS as readonly string[]).includes(subject)) return false;
  const parsed = QueryFilterSchema.safeParse(filter);
  if (!parsed.success) return false;
  const f = parsed.data as QueryFilter;
  const keys = Object.keys(f) as FilterKey[];
  const allowed = SUBJECT_FIELDS[subject as QuerySubject];
  if (keys.some((k) => !allowed.includes(k))) return false;
  if (!keys.some((k) => k !== "asset")) return false;
  const said = [
    ...statedNumbers(question),
    ...impliedNumbers(question).map(Number),
  ];
  const q = normalise(question);
  for (const k of keys) {
    const v = f[k];
    if (v === undefined) continue;
    if (k === "asset") {
      if (!ASSET_WORDS[v as (typeof QUERY_ASSETS)[number]].test(q))
        return false;
      continue;
    }
    if (!said.includes(Number(v))) return false;
  }
  return true;
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
/** A number that is not a percentage, a duration or an ADA amount. */
const PLAIN = String.raw`(\d+)\b(?![.,]\d)(?!\s*(?:%|percent|d\b|days?|weeks?|months?|years?|ada|lovelace))`;
const PERCENT = String.raw`\s*(?:%|percent)`;
const SPAN = "(days?|weeks?|months?|years?)";
const MORE = String.raw`(?:\b(?:above|over|more than|greater than|higher than|bigger than|larger than|at least|minimum(?: of)?|min(?:imum)?|no less than)|>=?)`;
const LESS = String.raw`(?:\b(?:below|under|less than|lower than|smaller than|at most|maximum(?: of)?|max|up to|no more than)|<=?)`;
const SHORTER =
  "(?:at most|up to|under|less than|no more than|shorter than|within|maximum(?: of)?|max)";
const LONGER =
  "(?:at least|over|more than|longer than|above|minimum(?: of)?|min)";

const days = (n: string, unit: string) =>
  String(Math.round(Number(n) * UNIT_DAYS(unit)));
const whole = (n: string | undefined) =>
  n && /^\d+$/.test(n) ? String(Number(n)) : undefined;
const rate = (n: string | undefined) =>
  n && /^\d+(?:\.\d{1,2})?$/.test(n) ? String(Number(n)) : undefined;

/** The subject a question asks about, if it names one. */
function subjectOf(q: string): QuerySubject | null {
  if (
    /\b(my|mine)\b[^.?!]{0,25}\b(loans?|debts?|agreements?|borrowing|lending|positions?)\b|\bloans? (of mine|i (have|took|owe|lent|made))\b/.test(
      q,
    )
  )
    return "my-loans";
  if (
    /\bprotection (offers?|requests?|opportunities|deals?)\b|\boffers?\b[^.?!]{0,40}\b(protect\w*|premiums?)\b|\b(protect\w*|premiums?)\b[^.?!]{0,40}\boffers?\b/.test(
      q,
    )
  )
    return "protection-offers";
  if (/\b(offers?|deals?|loans? (available|on offer|to borrow))\b/.test(q))
    return "offers";
  return null;
}

/**
 * The deterministic reading of a data question: a subject and at least one
 * numeric condition, or null. Works with the model off.
 */
export function queryFor(
  question: string,
): { subject: QuerySubject; filter: QueryFilter } | null {
  const q = normalise(question);
  const subject = subjectOf(q);
  if (!subject) return null;
  const f: QueryFilter = {};

  // Maturity of the user's own loans: "mature this week", "due in 10 days".
  let maturityText = "";
  if (
    subject === "my-loans" &&
    /\b(matur\w*|due|expir\w*|end(s|ing)?|run(s|ning)? out|coming up)\b/.test(q)
  ) {
    const span = q.match(
      new RegExp(
        String.raw`\b(?:within|in the next|in the coming|over the next|next|in|before)\s+(\d+|a|an|one|two|three|four|five|six)\s*${SPAN}`,
      ),
    );
    if (span) {
      const n = WORD_NUMBERS[span[1] ?? ""] ?? Number(span[1]);
      f.maturityDays = String(n * UNIT_DAYS(span[2] ?? ""));
      maturityText = span[0];
    } else if (/\b(this|next|the coming|within a|in a) week\b/.test(q))
      f.maturityDays = "7";
    else if (/\b(this|next|the coming|within a|in a) month\b/.test(q))
      f.maturityDays = "30";
    else if (/\bfortnight\b/.test(q)) f.maturityDays = "14";
    else if (/\btoday\b/.test(q)) f.maturityDays = "1";
    else if (/\btomorrow\b/.test(q)) f.maturityDays = "2";
  }
  const rest = maturityText ? q.replace(maturityText, " ") : q;

  // Rate or premium as a percentage.
  const between = rest.match(
    new RegExp(
      String.raw`\bbetween\s+${NUM}(?:${PERCENT})?\s*(?:and|to|-)\s*${NUM}${PERCENT}`,
    ),
  );
  if (between) {
    f.minRate = rate(between[1]);
    f.maxRate = rate(between[2]);
  } else {
    f.minRate =
      rate(rest.match(new RegExp(`${MORE}\\s*${NUM}${PERCENT}`))?.[1]) ??
      rate(
        rest.match(
          new RegExp(
            `${NUM}${PERCENT}\\s*(?:or more|or higher|and up|plus|\\+)`,
          ),
        )?.[1],
      );
    f.maxRate =
      rate(rest.match(new RegExp(`${LESS}\\s*${NUM}${PERCENT}`))?.[1]) ??
      rate(
        rest.match(
          new RegExp(`${NUM}${PERCENT}\\s*(?:or less|or lower|and under|max)`),
        )?.[1],
      );
  }

  // Term in days, weeks or months.
  const maxTerm =
    rest.match(new RegExp(`\\b${SHORTER}\\s*${NUM}\\s*${SPAN}`)) ??
    rest.match(
      new RegExp(
        `${NUM}\\s*${SPAN}\\s*(?:or less|or shorter|or fewer|at most|max(?:imum)?)`,
      ),
    );
  const minTerm =
    rest.match(new RegExp(`\\b${LONGER}\\s*${NUM}\\s*${SPAN}`)) ??
    rest.match(
      new RegExp(
        `${NUM}\\s*${SPAN}\\s*(?:or more|or longer|plus|\\+|at least|min(?:imum)?)`,
      ),
    );
  if (maxTerm?.[1] && /^\d+$/.test(maxTerm[1]))
    f.maxDays = days(maxTerm[1], maxTerm[2] ?? "");
  if (minTerm?.[1] && /^\d+$/.test(minTerm[1]))
    f.minDays = days(minTerm[1], minTerm[2] ?? "");

  // Principal amount (tUSDM).
  const amountBetween = rest.match(
    new RegExp(
      String.raw`\bbetween\s+(\d+)\s*(?:t?usdm|tokens?)?\s*(?:and|to|-)\s*${PLAIN}`,
    ),
  );
  if (amountBetween) {
    f.minAmount = whole(amountBetween[1]);
    f.maxAmount = whole(amountBetween[2]);
  } else {
    f.minAmount = whole(rest.match(new RegExp(`${MORE}\\s*${PLAIN}`))?.[1]);
    f.maxAmount = whole(rest.match(new RegExp(`${LESS}\\s*${PLAIN}`))?.[1]);
  }

  for (const [asset, re] of Object.entries(ASSET_WORDS))
    if (re.test(q)) f.asset = asset;
  for (const k of FILTER_KEYS) if (f[k] === undefined) delete f[k];
  for (const k of Object.keys(f) as FilterKey[])
    if (!SUBJECT_FIELDS[subject].includes(k)) delete f[k];
  if (!Object.keys(f).some((k) => k !== "asset")) return null;
  const checked = QueryFilterSchema.safeParse(f);
  return checked.success
    ? { subject, filter: checked.data as QueryFilter }
    : null;
}

const SUBJECT_TEXT: Record<QuerySubject, string> = {
  "my-loans": "your active loans",
  offers: "the open lending offers",
  "protection-offers": "the open offers that accept protection",
};

/** The filter in words, for the answer and the task card. */
export function describeQuery(subject: QuerySubject, f: QueryFilter): string {
  const rateName =
    subject === "protection-offers" ? "premium" : "interest rate";
  const parts: string[] = [];
  if (f.maturityDays) parts.push(`maturing within ${f.maturityDays} days`);
  if (f.minRate && f.maxRate)
    parts.push(`${rateName} between ${f.minRate}% and ${f.maxRate}%`);
  else if (f.minRate) parts.push(`${rateName} at least ${f.minRate}%`);
  else if (f.maxRate) parts.push(`${rateName} at most ${f.maxRate}%`);
  if (f.minDays) parts.push(`term at least ${f.minDays} days`);
  if (f.maxDays) parts.push(`term at most ${f.maxDays} days`);
  if (f.minAmount) parts.push(`principal at least ${f.minAmount}`);
  if (f.maxAmount) parts.push(`principal at most ${f.maxAmount}`);
  if (f.asset)
    parts.push(f.asset === "tusdm" ? "in tUSDM" : "in the CIP-113 lane");
  return `${SUBJECT_TEXT[subject]}: ${parts.join(", ")}`;
}
