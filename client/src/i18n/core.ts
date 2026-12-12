/**
 * The interface's message format: a small, dependency-free subset of ICU.
 *
 *   "Hello {name}"                                   a variable
 *   "{count, plural, one {# loan} other {# loans}}"  a plural (Intl.PluralRules)
 *   "{count, plural, =0 {none} other {# loans}}"     an exact match first
 *   "'{'literal'}'" and "''"                          quoted braces, an apostrophe
 *
 * Values are inserted as plain text in one pass: a value that itself looks
 * like "{name}" is never read again as a template. React renders the result
 * as text, so nothing here is ever HTML.
 */

export type Vars = Readonly<Record<string, string | number | bigint>>;
export type Catalog = Readonly<Record<string, string>>;

type Plural = {
  name: string;
  branches: ReadonlyMap<string, readonly Part[]>;
};
export type Part = string | { name: string } | Plural;

const isPlural = (part: Part): part is Plural =>
  typeof part === "object" && "branches" in part;

class Reader {
  index = 0;
  constructor(readonly text: string) {}
  get done() {
    return this.index >= this.text.length;
  }
  peek(offset = 0) {
    return this.text[this.index + offset] ?? "";
  }
  skipSpace() {
    while (/\s/.test(this.peek())) this.index += 1;
  }
  word() {
    const start = this.index;
    while (!this.done && !/[\s,{}]/.test(this.peek())) this.index += 1;
    return this.text.slice(start, this.index);
  }
  expect(char: string) {
    if (this.peek() !== char)
      throw new SyntaxError(
        `Expected "${char}" at ${this.index} in message: ${this.text}`,
      );
    this.index += 1;
  }
}

function parseParts(reader: Reader, inPlural: boolean): Part[] {
  const parts: Part[] = [];
  let text = "";
  const flush = () => {
    if (text) parts.push(text);
    text = "";
  };
  while (!reader.done) {
    const char = reader.peek();
    if (char === "'") {
      const next = reader.peek(1);
      if (next === "'") {
        text += "'";
        reader.index += 2;
        continue;
      }
      if (next === "{" || next === "}" || (inPlural && next === "#")) {
        // Quoted literal up to the next lone apostrophe.
        reader.index += 1;
        while (!reader.done && reader.peek() !== "'") {
          text += reader.peek();
          reader.index += 1;
        }
        reader.index += 1;
        continue;
      }
      text += char;
      reader.index += 1;
      continue;
    }
    if (char === "}") break;
    if (char === "#" && inPlural) {
      flush();
      parts.push({ name: "#" });
      reader.index += 1;
      continue;
    }
    if (char === "{") {
      flush();
      reader.index += 1;
      reader.skipSpace();
      const name = reader.word();
      reader.skipSpace();
      if (reader.peek() === "}") {
        reader.index += 1;
        parts.push({ name });
        continue;
      }
      reader.expect(",");
      reader.skipSpace();
      const kind = reader.word();
      if (kind !== "plural")
        throw new SyntaxError(`Unsupported argument type "${kind}".`);
      reader.skipSpace();
      reader.expect(",");
      const branches = new Map<string, Part[]>();
      for (;;) {
        reader.skipSpace();
        if (reader.peek() === "}") {
          reader.index += 1;
          break;
        }
        const selector = reader.word();
        if (!selector) throw new SyntaxError("Missing plural selector.");
        reader.skipSpace();
        reader.expect("{");
        branches.set(selector, parseParts(reader, true));
        reader.expect("}");
      }
      if (!branches.has("other"))
        throw new SyntaxError(`Plural "${name}" has no "other" branch.`);
      parts.push({ name, branches });
      continue;
    }
    text += char;
    reader.index += 1;
  }
  flush();
  return parts;
}

const parsed = new Map<string, readonly Part[]>();

/** Parses a message once; later calls reuse the result. */
export function parse(message: string): readonly Part[] {
  let parts = parsed.get(message);
  if (!parts) {
    const reader = new Reader(message);
    parts = parseParts(reader, false);
    if (!reader.done)
      throw new SyntaxError(`Unbalanced "}" in message: ${message}`);
    parsed.set(message, parts);
  }
  return parts;
}

const rules = new Map<string, Intl.PluralRules>();

/** The plural category of a number in a locale ("one", "few", "other"…). */
export function pluralCategory(locale: string, value: number): string {
  let rule = rules.get(locale);
  if (!rule) {
    try {
      rule = new Intl.PluralRules(locale);
    } catch {
      rule = new Intl.PluralRules("en");
    }
    rules.set(locale, rule);
  }
  return rule.select(value);
}

function selectBranch(
  plural: Plural,
  value: number,
  locale: string,
): readonly Part[] {
  const exact = plural.branches.get(`=${value}`);
  if (exact) return exact;
  return (
    plural.branches.get(pluralCategory(locale, value)) ??
    plural.branches.get("other") ??
    []
  );
}

function render(
  parts: readonly Part[],
  vars: Vars | undefined,
  locale: string,
  count: string | number | bigint | undefined,
): string {
  let out = "";
  for (const part of parts) {
    if (typeof part === "string") out += part;
    else if (isPlural(part)) {
      const raw = vars?.[part.name];
      const value = Number(raw ?? Number.NaN);
      out += render(selectBranch(part, value, locale), vars, locale, raw);
    } else if (part.name === "#") out += String(count ?? "#");
    else {
      const value = vars?.[part.name];
      out += value === undefined ? `{${part.name}}` : String(value);
    }
  }
  return out;
}

/** Fills a message with values for a locale. */
export function format(
  message: string,
  vars: Vars | undefined,
  locale: string,
): string {
  if (!vars && !message.includes("{") && !message.includes("'")) return message;
  try {
    return render(parse(message), vars, locale, undefined);
  } catch {
    // A broken translation must not break the screen: show it unfilled.
    return message;
  }
}

/**
 * Like format, but a value may be any object (a React element, say): the
 * result is a list of text runs and those values, in order.
 */
export function formatParts<T>(
  message: string,
  vars: Readonly<Record<string, string | number | bigint | T>>,
  locale: string,
): (string | T)[] {
  let parts: readonly Part[];
  try {
    parts = parse(message);
  } catch {
    return [message];
  }
  const text: Record<string, string | number | bigint> = {};
  for (const [name, value] of Object.entries(vars))
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "bigint"
    )
      text[name] = value;
  const out: (string | T)[] = [];
  const push = (run: string) => {
    if (!run) return;
    const last = out[out.length - 1];
    if (typeof last === "string") out[out.length - 1] = last + run;
    else out.push(run);
  };
  for (const part of parts) {
    if (typeof part === "string") push(part);
    else if (isPlural(part)) push(render([part], text, locale, undefined));
    else if (part.name in text) push(String(text[part.name]));
    else if (part.name in vars) out.push(vars[part.name] as T);
    else push(`{${part.name}}`);
  }
  return out;
}

/** A key's message: the chosen catalog first, then the English source. */
export function lookup(
  key: string,
  catalog: Catalog | null | undefined,
  source: Catalog,
): string {
  const own = catalog?.[key];
  if (typeof own === "string" && own.length > 0) return own;
  return source[key] ?? key;
}

/** Every variable a message reads, plural selectors included, sorted. */
export function placeholders(message: string): string[] {
  const names = new Set<string>();
  const walk = (parts: readonly Part[]) => {
    for (const part of parts) {
      if (typeof part === "string") continue;
      if (part.name !== "#") names.add(part.name);
      if (isPlural(part))
        for (const branch of part.branches.values()) walk(branch);
    }
  };
  walk(parse(message));
  return [...names].sort();
}

/** True when the whole message is one plural (the shape machine translation handles). */
export function wholePlural(message: string): boolean {
  const parts = parse(message);
  return parts.length === 1 && isPlural(parts[0] as Part);
}

export type CatalogProblem = {
  key: string;
  problem: "missing" | "extra" | "empty" | "placeholders" | "syntax";
  detail?: string;
};

/**
 * Compares a translation with the English source: every key present, none
 * extra, none empty, the same variables, and a message that parses.
 */
export function checkCatalog(
  source: Catalog,
  catalog: Catalog,
): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  for (const key of Object.keys(source)) {
    const message = catalog[key];
    if (message === undefined) {
      problems.push({ key, problem: "missing" });
      continue;
    }
    if (!message.trim()) {
      problems.push({ key, problem: "empty" });
      continue;
    }
    let mine: string[];
    try {
      mine = placeholders(message);
    } catch (error) {
      problems.push({
        key,
        problem: "syntax",
        detail: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const theirs = placeholders(source[key] ?? "");
    if (mine.join(",") !== theirs.join(","))
      problems.push({
        key,
        problem: "placeholders",
        detail: `expected [${theirs}] got [${mine}]`,
      });
  }
  for (const key of Object.keys(catalog))
    if (!(key in source)) problems.push({ key, problem: "extra" });
  return problems;
}

/** A short, stable fingerprint of a catalog (FNV-1a), to key caches by. */
export function fingerprint(catalog: Catalog): string {
  let hash = 0x811c9dc5;
  for (const key of Object.keys(catalog).sort()) {
    const entry = `${key}\u0000${catalog[key]}\u0001`;
    for (let i = 0; i < entry.length; i += 1) {
      hash ^= entry.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return hash.toString(36);
}

/**
 * An exact decimal string ("12,345.678900") with a locale's separators.
 * Only the separators change: every digit, and so the precision, stays.
 */
export function localizeExact(exact: string, locale: string): string {
  const match = /^(-?)([\d,]+)(?:\.(\d+))?(.*)$/.exec(exact);
  if (!match) return exact;
  const [, sign = "", whole = "", fraction, rest = ""] = match;
  let group = ",";
  let decimal = ".";
  try {
    for (const part of new Intl.NumberFormat(locale, {
      numberingSystem: "latn",
    }).formatToParts(12345.6)) {
      if (part.type === "group") group = part.value;
      if (part.type === "decimal") decimal = part.value;
    }
  } catch {
    return exact;
  }
  const grouped = whole.split(",").join(group);
  return `${sign}${grouped}${fraction === undefined ? "" : decimal + fraction}${rest}`;
}
