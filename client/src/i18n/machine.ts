/**
 * On-device machine translation with the browser's built-in Translator API
 * (Chrome 138+). Text never leaves the device: there is no network fallback.
 * Every call is defensive, since the API may be absent, may need a model
 * download first, or may refuse a language pair.
 */
import { type Catalog, parse, placeholders, wholePlural } from "./core.js";

export type Availability =
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable";

export type TranslatorLike = {
  translate(text: string): Promise<string>;
  destroy?(): void;
};

type Options = { sourceLanguage: string; targetLanguage: string };

/** The part of a download monitor this app listens to. */
export type DownloadMonitor = {
  addEventListener(
    type: "downloadprogress",
    listener: (event: { loaded?: number }) => void,
  ): void;
};

/** The part of localStorage the cache needs. */
export type KeyValueStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type TranslatorApi = {
  availability(options: Options): Promise<string>;
  create(
    options: Options & {
      monitor?: (monitor: DownloadMonitor) => void;
    },
  ): Promise<TranslatorLike>;
};

/** The global Translator API, or null where this browser has none. */
export function translatorApi(
  scope: unknown = globalThis,
): TranslatorApi | null {
  const api = (scope as { Translator?: unknown } | undefined)?.Translator;
  if (
    api &&
    (typeof api === "object" || typeof api === "function") &&
    typeof (api as TranslatorApi).availability === "function" &&
    typeof (api as TranslatorApi).create === "function"
  )
    return api as TranslatorApi;
  return null;
}

/** Whether English can be translated into a language on this device. */
export async function deviceAvailability(
  api: TranslatorApi | null,
  targetLanguage: string,
): Promise<Availability> {
  if (!api) return "unavailable";
  try {
    const state = await api.availability({
      sourceLanguage: "en",
      targetLanguage,
    });
    return state === "available" ||
      state === "downloadable" ||
      state === "downloading"
      ? state
      : // Older builds answered "readily" or "after-download".
        state === "readily"
        ? "available"
        : state === "after-download"
          ? "downloadable"
          : "unavailable";
  } catch {
    return "unavailable";
  }
}

const TOKEN = /[[［]\s*([0-9０-９]+)\s*[\]］]/g;
const toAscii = (digits: string) =>
  digits.replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10));

/**
 * Replaces each variable with a numbered token ([0], [1]…) the translator
 * leaves alone, and returns how to put them back.
 */
export function protect(text: string): {
  text: string;
  restore: (translated: string) => string | null;
} {
  const names: string[] = [];
  const masked = text.replace(/\{([^{},\s]+)\}|#/g, (whole, name?: string) => {
    names.push(name ? whole : "#");
    return `[${names.length - 1}]`;
  });
  return {
    text: masked,
    restore(translated) {
      const seen = new Set<number>();
      const out = translated.replace(TOKEN, (whole, digits: string) => {
        const index = Number(toAscii(digits));
        const name = names[index];
        if (name === undefined) return whole;
        seen.add(index);
        return name;
      });
      // A lost variable would drop a figure: refuse the translation.
      return seen.size === names.length ? out : null;
    },
  };
}

/**
 * Translates one run of text. Whatever the translator writes is literal:
 * apostrophes, braces (and "#" in a plural branch) are quoted before the
 * tokens turn back into the source's own variables.
 */
async function translateBranch(
  translator: TranslatorLike,
  source: string,
  inPlural: boolean,
): Promise<string | null> {
  if (!source.trim()) return source;
  const masked = protect(source);
  const translated = await translator.translate(masked.text);
  const literal = translated
    .replace(/'/g, "''")
    .replace(inPlural ? /[{}#]/g : /[{}]/g, (char) => `'${char}'`);
  return masked.restore(literal);
}

/** The source text of one plural branch, with "#" and variables kept. */
function branchSource(message: string, selector: string): string | null {
  // Re-read the branch from the message itself, so its spelling is kept.
  const start = message.indexOf(`${selector} {`);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start + selector.length + 1; i < message.length; i += 1) {
    const char = message[i];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return message.slice(start + selector.length + 2, i);
    }
  }
  return null;
}

/**
 * Translates one message, keeping its variables; a whole-message plural is
 * translated branch by branch. Null when the result would lose a variable.
 */
export async function translateMessage(
  translator: TranslatorLike,
  message: string,
): Promise<string | null> {
  const parts = parse(message);
  if (wholePlural(message)) {
    const plural = parts[0] as {
      name: string;
      branches: ReadonlyMap<string, unknown>;
    };
    const out: string[] = [];
    for (const selector of plural.branches.keys()) {
      const source = branchSource(message, selector);
      if (source === null) return null;
      const translated = await translateBranch(translator, source, true);
      if (translated === null) return null;
      out.push(`${selector} {${translated}}`);
    }
    return `{${plural.name}, plural, ${out.join(" ")}}`;
  }
  // Mixed plurals inside running text stay English (rare by design).
  if (parts.some((part) => typeof part === "object" && "branches" in part))
    return null;
  const source = parts
    .map((part) =>
      typeof part === "string" ? part : `{${(part as { name: string }).name}}`,
    )
    .join("");
  const translated = await translateBranch(translator, source, false);
  if (translated === null) return null;
  try {
    return placeholders(translated).join() === placeholders(message).join()
      ? translated
      : null;
  } catch {
    return null;
  }
}

/**
 * Translates a whole catalog on the device, a few messages at a time. A
 * message that cannot be translated safely is left out, so it shows in
 * English.
 */
export async function translateCatalog(
  translator: TranslatorLike,
  source: Catalog,
  onProgress?: (done: number, total: number) => void,
  concurrency = 4,
): Promise<Record<string, string>> {
  const keys = Object.keys(source);
  const out: Record<string, string> = {};
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < keys.length) {
      const key = keys[next] as string;
      next += 1;
      try {
        const translated = await translateMessage(
          translator,
          source[key] as string,
        );
        if (translated) out[key] = translated;
      } catch {
        // Leave this message in English.
      }
      done += 1;
      onProgress?.(done, keys.length);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, () => worker()),
  );
  return out;
}

/** The storage key of a language's on-device catalog. */
export const cacheKey = (code: string) => `cushionlend.i18n.device.${code}`;

type Cached = { source: string; messages: Record<string, string> };

/** A cached on-device catalog, if it was made from the current English. */
export function readCached(
  storage: Pick<KeyValueStore, "getItem"> | undefined,
  code: string,
  sourceFingerprint: string,
): Record<string, string> | null {
  try {
    const raw = storage?.getItem(cacheKey(code));
    if (!raw) return null;
    const cached = JSON.parse(raw) as Cached;
    return cached.source === sourceFingerprint &&
      cached.messages &&
      typeof cached.messages === "object"
      ? cached.messages
      : null;
  } catch {
    return null;
  }
}

export function writeCached(
  storage: Pick<KeyValueStore, "setItem"> | undefined,
  code: string,
  sourceFingerprint: string,
  messages: Record<string, string>,
): void {
  try {
    storage?.setItem(
      cacheKey(code),
      JSON.stringify({ source: sourceFingerprint, messages } satisfies Cached),
    );
  } catch {
    // Storage full or blocked: translate again next visit.
  }
}
