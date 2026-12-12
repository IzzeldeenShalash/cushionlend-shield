import {
  createElement,
  Fragment,
  type ReactNode,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  type Catalog,
  fingerprint,
  format,
  formatParts,
  lookup,
  type Vars,
} from "./core";
import { en, type MessageKey } from "./en";
import {
  detectLanguage,
  intlLocale,
  isRtl,
  type LanguageChoice,
  matchLanguage,
  SOURCE_LANGUAGE,
} from "./languages";
import { LOADERS } from "./loaders";
import {
  deviceAvailability,
  readCached,
  translateCatalog,
  translatorApi,
  writeCached,
} from "./machine";

/*
 * The interface language: one small store for the whole page (no provider
 * to wrap the app in). It loads the chosen catalog, runs on-device
 * translation, keeps <html lang dir> in step, and components read it with
 * useT() / useLanguage().
 */

/** Where the chosen language is kept (this browser only). */
export const LANGUAGE_KEY = "cushionlend.language";

export type DeviceStatus =
  | "idle"
  | "checking"
  | "needs-download"
  | "translating"
  | "ready"
  | "unavailable"
  | "failed";

type State = {
  choice: LanguageChoice;
  /** The loaded catalog of the chosen language; null shows English. */
  catalog: Catalog | null;
  device: DeviceStatus;
  /** On-device progress, 0 to 1. */
  progress: number;
};

export type Translate = {
  (key: MessageKey, vars?: Vars): string;
  /** A message with elements in it (links, "Explain this" buttons). */
  rich: (
    key: MessageKey,
    vars: Readonly<Record<string, ReactNode | number | bigint>>,
  ) => ReactNode;
};

const SOURCE: Catalog = en;
const SOURCE_PRINT = fingerprint(SOURCE);

function translator(catalog: Catalog | null, locale: string): Translate {
  const message = (key: MessageKey) => lookup(key, catalog, SOURCE);
  return Object.assign(
    (key: MessageKey, vars?: Vars) => format(message(key), vars, locale),
    {
      rich: (
        key: MessageKey,
        vars: Readonly<Record<string, ReactNode | number | bigint>>,
      ) =>
        formatParts(message(key), vars, locale).map((part, index) =>
          createElement(Fragment, { key: index }, part as ReactNode),
        ),
    },
  );
}

export type Language = {
  /** The chosen language (it may still be loading or unavailable). */
  code: string;
  kind: LanguageChoice["kind"];
  /** The language the text on screen is really in. */
  shown: string;
  locale: string;
  dir: "ltr" | "rtl";
  device: DeviceStatus;
  progress: number;
  t: Translate;
  setLanguage: (code: string) => void;
  /** Downloads the on-device model and translates (needs a user gesture). */
  translateOnDevice: () => void;
};

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function initialChoice(): LanguageChoice {
  if (typeof navigator === "undefined")
    return { code: SOURCE_LANGUAGE, kind: "curated" };
  const preferred = navigator.languages?.length
    ? navigator.languages
    : [navigator.language];
  return detectLanguage(preferred, storage()?.getItem(LANGUAGE_KEY));
}

const englishT = translator(null, "en-US");

let state: State = {
  choice: initialChoice(),
  catalog: null,
  device: "idle",
  progress: 0,
};
let snapshot: Language = derive(state);
/** Each load gets a ticket; a later choice makes earlier results stale. */
let run = 0;
const listeners = new Set<() => void>();

function derive(s: State): Language {
  const shown = s.catalog ? s.choice.code : SOURCE_LANGUAGE;
  const locale = intlLocale(shown);
  return {
    code: s.choice.code,
    kind: s.choice.kind,
    shown,
    locale,
    dir: isRtl(shown) ? "rtl" : "ltr",
    device: s.device,
    progress: s.progress,
    t: s.catalog ? translator(s.catalog, locale) : englishT,
    setLanguage,
    translateOnDevice,
  };
}

function update(patch: Partial<State>, ticket = run) {
  if (ticket !== run) return;
  state = { ...state, ...patch };
  snapshot = derive(state);
  // The document follows the language actually on screen.
  if (typeof document !== "undefined") {
    document.documentElement.lang = snapshot.shown;
    document.documentElement.dir = snapshot.dir;
  }
  for (const listener of listeners) listener();
}

async function translate(code: string, ticket: number) {
  const api = translatorApi();
  try {
    if (!api) throw new Error("No on-device translator.");
    update({ device: "translating", progress: 0 }, ticket);
    const device = await api.create({
      sourceLanguage: "en",
      targetLanguage: code,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", (event) =>
          update({ progress: (event.loaded ?? 0) * 0.3 }, ticket),
        );
      },
    });
    const messages = await translateCatalog(device, SOURCE, (done, total) =>
      update({ progress: 0.3 + (done / total) * 0.7 }, ticket),
    );
    device.destroy?.();
    writeCached(storage(), code, SOURCE_PRINT, messages);
    update({ catalog: messages, device: "ready", progress: 1 }, ticket);
  } catch {
    update({ catalog: null, device: "failed" }, ticket);
  }
}

/** Loads the chosen language's catalog. */
function load(choice: LanguageChoice) {
  const ticket = ++run;
  const { code, kind } = choice;
  if (code === SOURCE_LANGUAGE) {
    update({ choice, catalog: null, device: "idle", progress: 0 }, ticket);
    return;
  }
  if (kind === "curated") {
    update({ choice, catalog: null, device: "idle", progress: 0 }, ticket);
    const loader = LOADERS[code];
    if (!loader) return;
    void loader()
      .then((module) => update({ catalog: module.default }, ticket))
      .catch(() => update({ catalog: null }, ticket));
    return;
  }
  const cached = readCached(storage(), code, SOURCE_PRINT);
  if (cached) {
    update({ choice, catalog: cached, device: "ready", progress: 1 }, ticket);
    return;
  }
  update({ choice, catalog: null, device: "checking", progress: 0 }, ticket);
  void deviceAvailability(translatorApi(), code).then((availability) => {
    if (availability === "available") void translate(code, ticket);
    else if (availability === "unavailable")
      update({ device: "unavailable" }, ticket);
    // A model download must start from a click (user activation).
    else update({ device: "needs-download" }, ticket);
  });
}

/** Switches the interface language and remembers it in this browser. */
export function setLanguage(code: string): void {
  const choice = matchLanguage(code);
  if (!choice) return;
  try {
    storage()?.setItem(LANGUAGE_KEY, choice.code);
  } catch {
    // Not kept between visits; still applied now.
  }
  if (choice.code === state.choice.code && choice.kind === state.choice.kind)
    return;
  load(choice);
}

/** Starts the on-device model download and translation (from a click). */
export function translateOnDevice(): void {
  if (state.choice.kind !== "device") return;
  void translate(state.choice.code, run);
}

if (typeof window !== "undefined") load(state.choice);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = () => snapshot;

/** The current language and its controls. */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, read, read);
}

/** The translate function of the language on screen. */
export function useT(): Translate {
  return useLanguage().t;
}

/**
 * Dates and plain counts in the language on screen. On-chain amounts keep
 * their exact formatting (lib/format.ts) and are never rounded here.
 */
export function useFormat() {
  const { locale } = useLanguage();
  return useMemo(() => {
    // Western digits everywhere, as in the exact amounts beside them.
    const figures = locale === "en-US" ? locale : `${locale}-u-nu-latn`;
    return {
      locale,
      count: (value: number) => value.toLocaleString(figures),
      date: (value: Date, options: Intl.DateTimeFormatOptions) =>
        new Intl.DateTimeFormat(figures, options).format(value),
    };
  }, [locale]);
}
