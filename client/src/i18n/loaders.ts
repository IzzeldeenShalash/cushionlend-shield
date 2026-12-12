import type { Messages } from "./en.js";

type Loader = () => Promise<{ default: Messages }>;

/**
 * One code-split chunk per curated language: only the chosen one is ever
 * downloaded, so the main bundle carries English alone.
 */
export const LOADERS: Readonly<Record<string, Loader>> = {
  ar: () => import("./locales/ar.js"),
  es: () => import("./locales/es.js"),
  fr: () => import("./locales/fr.js"),
  de: () => import("./locales/de.js"),
  "pt-BR": () => import("./locales/pt-BR.js"),
  "zh-CN": () => import("./locales/zh-CN.js"),
  ja: () => import("./locales/ja.js"),
  ko: () => import("./locales/ko.js"),
  hi: () => import("./locales/hi.js"),
  id: () => import("./locales/id.js"),
  tr: () => import("./locales/tr.js"),
  ru: () => import("./locales/ru.js"),
  it: () => import("./locales/it.js"),
  vi: () => import("./locales/vi.js"),
  th: () => import("./locales/th.js"),
  fa: () => import("./locales/fa.js"),
  ur: () => import("./locales/ur.js"),
  sw: () => import("./locales/sw.js"),
  he: () => import("./locales/he.js"),
};
