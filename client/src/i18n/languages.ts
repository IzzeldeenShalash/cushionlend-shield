/**
 * The languages the interface speaks and how a browser's preference maps to
 * one. Curated languages ship a reviewed translation; any other language the
 * browser's on-device translator supports is translated on the device.
 */

export const SOURCE_LANGUAGE = "en";

export type Curated = {
  /** The catalog's code, a BCP 47 tag. */
  code: string;
  /** The language named in its own script. */
  name: string;
  /** The English name, for search and documentation. */
  english: string;
};

/** English first (the source), then the reviewed translations. */
export const CURATED: readonly Curated[] = [
  { code: "en", name: "English", english: "English" },
  { code: "ar", name: "العربية", english: "Arabic" },
  { code: "es", name: "Español", english: "Spanish" },
  { code: "fr", name: "Français", english: "French" },
  { code: "de", name: "Deutsch", english: "German" },
  { code: "pt-BR", name: "Português (Brasil)", english: "Portuguese (Brazil)" },
  { code: "zh-CN", name: "简体中文", english: "Chinese (Simplified)" },
  { code: "ja", name: "日本語", english: "Japanese" },
  { code: "ko", name: "한국어", english: "Korean" },
  { code: "hi", name: "हिन्दी", english: "Hindi" },
  { code: "id", name: "Bahasa Indonesia", english: "Indonesian" },
  { code: "tr", name: "Türkçe", english: "Turkish" },
  { code: "ru", name: "Русский", english: "Russian" },
  { code: "it", name: "Italiano", english: "Italian" },
  { code: "vi", name: "Tiếng Việt", english: "Vietnamese" },
  { code: "th", name: "ไทย", english: "Thai" },
  { code: "fa", name: "فارسی", english: "Persian" },
  { code: "ur", name: "اردو", english: "Urdu" },
  { code: "sw", name: "Kiswahili", english: "Swahili" },
  { code: "he", name: "עברית", english: "Hebrew" },
];

/**
 * Languages offered for on-device translation. The browser decides what it
 * can really translate; this list only fills the picker's second group.
 */
export const DEVICE_LANGUAGES: readonly string[] = [
  "bg",
  "bn",
  "ca",
  "cs",
  "da",
  "el",
  "et",
  "fi",
  "fil",
  "gu",
  "hr",
  "hu",
  "kn",
  "lt",
  "lv",
  "ml",
  "mr",
  "ms",
  "nb",
  "nl",
  "pa",
  "pl",
  "ro",
  "sk",
  "sl",
  "sr",
  "sv",
  "ta",
  "te",
  "uk",
  "zh-Hant",
];

const RTL = new Set([
  "ar",
  "he",
  "iw",
  "fa",
  "ur",
  "ps",
  "sd",
  "yi",
  "dv",
  "ug",
  "ckb",
]);

/** The language subtag of a tag, lower case ("pt-BR" → "pt"). */
export function baseLanguage(tag: string): string {
  return (tag.split(/[-_]/)[0] ?? "").toLowerCase();
}

/** True for languages written right to left. */
export function isRtl(tag: string): boolean {
  if (/-arab\b/i.test(tag)) return true;
  return RTL.has(baseLanguage(tag));
}

/** A tag in canonical form, or null when it is not a valid tag. */
export function canonicalTag(tag: string): string | null {
  try {
    return Intl.getCanonicalLocales(tag.replace(/_/g, "-"))[0] ?? null;
  } catch {
    return null;
  }
}

export type LanguageChoice = {
  code: string;
  /** "curated": a shipped catalog (English included); "device": on-device. */
  kind: "curated" | "device";
};

const CURATED_BY_CODE = new Map(
  CURATED.map((language) => [language.code.toLowerCase(), language]),
);
const CURATED_BY_BASE = new Map(
  CURATED.map((language) => [baseLanguage(language.code), language]),
);
/** Retired or alternative codes for a curated language. */
const ALIASES: Record<string, string> = { iw: "he", in: "id", pt: "pt-BR" };

function traditionalChinese(tag: string): boolean {
  return /-(hant|tw|hk|mo)\b/i.test(tag);
}

/**
 * The closest language for one tag: a curated catalog when one serves its
 * language (es-MX → es, pt-PT → pt-BR, en-GB → en), else on-device
 * translation into it. Traditional Chinese goes on-device as zh-Hant rather
 * than show Simplified characters.
 */
export function matchLanguage(tag: string): LanguageChoice | null {
  const canonical = canonicalTag(tag);
  if (!canonical) return null;
  const exact = CURATED_BY_CODE.get(canonical.toLowerCase());
  if (exact) return { code: exact.code, kind: "curated" };
  const base = baseLanguage(canonical);
  if (base === "zh")
    return traditionalChinese(canonical)
      ? { code: "zh-Hant", kind: "device" }
      : { code: "zh-CN", kind: "curated" };
  const aliased = ALIASES[base];
  if (aliased) return { code: aliased, kind: "curated" };
  const curated = CURATED_BY_BASE.get(base);
  if (curated) return { code: curated.code, kind: "curated" };
  if (base === "no" || base === "nn") return { code: "nb", kind: "device" };
  return { code: base, kind: "device" };
}

/**
 * The language to show. A stored choice wins. Otherwise the browser's
 * preferences in order: the first one a curated catalog serves; failing
 * that, on-device translation into the first preference; else English.
 */
export function detectLanguage(
  preferred: readonly string[],
  stored?: string | null,
): LanguageChoice {
  if (stored) {
    const choice = matchLanguage(stored);
    if (choice) return choice;
  }
  const matches = preferred
    .map(matchLanguage)
    .filter((choice): choice is LanguageChoice => choice !== null);
  return (
    matches.find((choice) => choice.kind === "curated") ??
    matches[0] ?? { code: SOURCE_LANGUAGE, kind: "curated" }
  );
}

/** The locale handed to Intl for a language (English keeps en-US figures). */
export function intlLocale(code: string): string {
  return code === SOURCE_LANGUAGE ? "en-US" : code;
}

/** A short code for the compact picker ("EN", "PT", "ZH"). */
export function shortCode(code: string): string {
  return baseLanguage(code).toUpperCase();
}

/** A language's name in its own script, from Intl where it can say. */
export function nativeName(code: string): string {
  const curated = CURATED_BY_CODE.get(code.toLowerCase());
  if (curated) return curated.name;
  try {
    const name = new Intl.DisplayNames([code], { type: "language" }).of(code);
    if (name && name !== code)
      return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
  } catch {
    // An engine without this language's data: fall back to the code.
  }
  return code;
}
