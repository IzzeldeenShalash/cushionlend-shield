/**
 * Address labels: names a user gives counterparties ("Ali – lender"),
 * kept in this browser per wallet and network. Pure: validation, storage
 * format, export and import; no browser and no clock.
 *
 * A subject is a payment key hash (56 hex digits) or a Cardano bech32
 * address. A label is plain text: one line, at most LABEL_MAX characters,
 * with no markup characters, control characters or direction overrides.
 * Labels are only ever rendered as text, never as HTML.
 */

export const LABEL_MAX = 40;
export const LABELS_MAX = 500;
/** The largest import file read, in characters. */
export const IMPORT_MAX = 256 * 1024;
export const LABELS_FORMAT = "cushionlend-shield-labels";

export type LabelBook = ReadonlyMap<string, string>;

const KEY_HASH = /^[0-9a-f]{56}$/;
/** bech32 data characters: digits but 1, letters but b, i and o. */
const ADDRESS = /^addr(_test)?1[02-9ac-hj-np-z]{20,110}$/;

/** The subject in its stored form, or null when it is neither form. */
export function normalizeSubject(subject: string): string | null {
  const s = subject.trim().toLowerCase();
  return KEY_HASH.test(s) || ADDRESS.test(s) ? s : null;
}

/** First 8 and last 6 characters of a key hash; 12 and 6 of an address. */
export function shortSubject(subject: string): string {
  if (subject.length <= 24) return subject;
  return subject.startsWith("addr")
    ? `${subject.slice(0, 12)}…${subject.slice(-6)}`
    : `${subject.slice(0, 8)}…${subject.slice(-6)}`;
}

const CONTROL = /\p{Cc}/u;
/** Marks that reorder text (bidirectional embeddings and isolates). */
const BIDI = /[؜‎‏‪-‮⁦-⁩]/u;
const MARKUP = /[<>]/;

export type LabelCheck =
  | { ok: true; label: string }
  | { ok: false; error: string };

/**
 * A label as typed, made canonical (NFC, runs of whitespace as one space,
 * trimmed) and checked.
 */
export function cleanLabel(raw: string): LabelCheck {
  const label = raw.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (label === "") return { ok: false, error: "Enter a label." };
  if (CONTROL.test(label) || BIDI.test(label))
    return {
      ok: false,
      error: "Labels cannot contain control or text-direction characters.",
    };
  if (MARKUP.test(label))
    return { ok: false, error: "Labels cannot contain < or >." };
  if ([...label].length > LABEL_MAX)
    return {
      ok: false,
      error: `Keep labels to ${LABEL_MAX} characters.`,
    };
  return { ok: true, label };
}

/** The localStorage key of one wallet's labels on one network. */
export const labelsKey = (network: string, wallet: string) =>
  `shield.labels.v1.${network}.${wallet}`;

/** Valid entries of an untrusted list, at most LABELS_MAX. */
function entriesOf(list: unknown): {
  entries: [string, string][];
  skipped: number;
} {
  const entries: [string, string][] = [];
  let skipped = 0;
  if (!Array.isArray(list)) return { entries, skipped };
  const seen = new Set<string>();
  for (const item of list) {
    const subject =
      item && typeof item === "object" && "subject" in item
        ? (item as { subject: unknown }).subject
        : null;
    const label =
      item && typeof item === "object" && "label" in item
        ? (item as { label: unknown }).label
        : null;
    const s = typeof subject === "string" ? normalizeSubject(subject) : null;
    const l = typeof label === "string" ? cleanLabel(label) : null;
    if (!s || !l?.ok || seen.has(s)) {
      skipped++;
      continue;
    }
    seen.add(s);
    entries.push([s, l.label]);
  }
  return { entries, skipped };
}

/** The stored book; anything unreadable reads as no labels. */
export function parseBook(raw: string | null): LabelBook {
  if (!raw) return new Map();
  try {
    const data = JSON.parse(raw) as unknown;
    const list =
      data && typeof data === "object" && "labels" in data
        ? (data as { labels: unknown }).labels
        : null;
    return new Map(entriesOf(list).entries.slice(0, LABELS_MAX));
  } catch {
    return new Map();
  }
}

const listOf = (book: LabelBook) =>
  [...book]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([subject, label]) => ({ subject, label }));

/** The book in its stored form. */
export function serializeBook(book: LabelBook): string {
  return JSON.stringify({ v: 1, labels: listOf(book) });
}

export type LabelChange =
  | { ok: true; book: LabelBook }
  | { ok: false; error: string };

/** Set or replace one label. */
export function setLabel(
  book: LabelBook,
  subject: string,
  raw: string,
): LabelChange {
  const s = normalizeSubject(subject);
  if (!s) return { ok: false, error: "This is not an address or key hash." };
  const check = cleanLabel(raw);
  if (!check.ok) return check;
  if (!book.has(s) && book.size >= LABELS_MAX)
    return {
      ok: false,
      error: `You have ${LABELS_MAX} labels, the most kept. Delete one first.`,
    };
  const next = new Map(book);
  next.set(s, check.label);
  return { ok: true, book: next };
}

export function removeLabel(book: LabelBook, subject: string): LabelBook {
  const s = normalizeSubject(subject);
  if (!s || !book.has(s)) return book;
  const next = new Map(book);
  next.delete(s);
  return next;
}

/** The label of a subject, if one is set. */
export function labelOf(book: LabelBook, subject: string): string | null {
  const s = normalizeSubject(subject);
  return s ? (book.get(s) ?? null) : null;
}

/** An export file: the format, its network and the labels. */
export function exportLabels(book: LabelBook, network: string): string {
  return `${JSON.stringify(
    { format: LABELS_FORMAT, version: 1, network, labels: listOf(book) },
    null,
    2,
  )}\n`;
}

export const labelsFileName = (network: string) =>
  `cushionlend-labels-${network}.json`;

export type ImportResult =
  | {
      ok: true;
      book: LabelBook;
      added: number;
      updated: number;
      unchanged: number;
      skipped: number;
    }
  | { ok: false; error: string };

/**
 * Merge an export file into a book. Imported labels replace existing
 * ones for the same subject; invalid entries are skipped and counted.
 */
export function importLabels(
  book: LabelBook,
  text: string,
  network: string,
): ImportResult {
  if (text.length > IMPORT_MAX)
    return { ok: false, error: "This file is too large to be a labels file." };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file is not JSON." };
  }
  const file =
    data && typeof data === "object"
      ? (data as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  if (file.format !== LABELS_FORMAT || file.version !== 1)
    return {
      ok: false,
      error: "This is not a CushionLend Shield labels file.",
    };
  if (file.network !== network)
    return {
      ok: false,
      error: `These labels are for ${typeof file.network === "string" ? file.network.slice(0, 20) : "another network"}; this app is on ${network}.`,
    };
  const { entries, skipped: invalid } = entriesOf(file.labels);
  const next = new Map(book);
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let skipped = invalid;
  for (const [s, label] of entries) {
    const before = next.get(s);
    if (before === label) unchanged++;
    else if (before !== undefined) {
      next.set(s, label);
      updated++;
    } else if (next.size >= LABELS_MAX) skipped++;
    else {
      next.set(s, label);
      added++;
    }
  }
  return { ok: true, book: next, added, updated, unchanged, skipped };
}

/** A one-line summary of an import. */
export function importSummary(r: Extract<ImportResult, { ok: true }>) {
  const n = (count: number, word: string) =>
    `${count} ${count === 1 ? "label" : "labels"} ${word}`;
  const parts = [n(r.added, "added"), n(r.updated, "updated")];
  if (r.unchanged) parts.push(`${r.unchanged} already the same`);
  if (r.skipped) parts.push(`${r.skipped} skipped (invalid or over the limit)`);
  return `${parts.join(", ")}.`;
}
