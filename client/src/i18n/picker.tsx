import { Globe, Languages, X } from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { cn } from "../lib/cn";
import { useLanguage } from "./context";
import { CURATED, DEVICE_LANGUAGES, nativeName, shortCode } from "./languages";

/**
 * The language picker: a native select (keyboard, screen reader and touch
 * friendly everywhere) dressed as a compact globe button. Each language is
 * named in its own script; the second group is translated on the device.
 */
export function LanguagePicker({ className }: { className?: string }) {
  const { code, kind, setLanguage, t } = useLanguage();
  const id = useId();
  const device = useMemo(
    () =>
      DEVICE_LANGUAGES.map((tag) => ({
        code: tag,
        name: nativeName(tag),
      })).sort((a, b) => a.name.localeCompare(b.name)),
    [],
  );
  // A detected language outside both lists still shows as chosen.
  const extra =
    kind === "device" && !DEVICE_LANGUAGES.includes(code)
      ? [{ code, name: nativeName(code) }]
      : [];
  return (
    <div
      data-testid="language-picker"
      className={cn(
        "dash-glass relative flex h-[46px] shrink-0 items-center gap-[7px] rounded-[16px] px-[12px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)] focus-within:ring-2 focus-within:ring-[color:var(--tc-c4142f)] hover:bg-white/80",
        className,
      )}
    >
      <Globe
        aria-hidden="true"
        strokeWidth={2}
        className="size-[19px] shrink-0 text-[color:var(--tc-b3123a)]"
      />
      <span aria-hidden="true" className="relative z-[1]">
        {shortCode(code)}
      </span>
      <label htmlFor={id} className="sr-only">
        {t("language.label")}
      </label>
      <select
        id={id}
        value={code}
        onChange={(event) => setLanguage(event.target.value)}
        title={t("language.label")}
        className="absolute inset-0 z-[2] w-full cursor-pointer appearance-none rounded-[16px] opacity-0"
      >
        <optgroup label={t("language.curated")}>
          {CURATED.map((language) => (
            <option
              key={language.code}
              value={language.code}
              lang={language.code}
            >
              {language.name}
            </option>
          ))}
        </optgroup>
        <optgroup label={t("language.device")}>
          {[...extra, ...device].map((language) => (
            <option
              key={language.code}
              value={language.code}
              lang={language.code}
            >
              {language.name}
            </option>
          ))}
        </optgroup>
      </select>
    </div>
  );
}

/**
 * The on-device translation notices: progress, the ready banner (text is
 * machine-translated, figures and addresses are not, assistant answers stay
 * English), a download prompt, and the English fallback note.
 */
export function TranslationNotice() {
  const { code, kind, device, progress, setLanguage, translateOnDevice, t } =
    useLanguage();
  const [hidden, setHidden] = useState<string | null>(null);
  if (kind !== "device" || device === "idle") return null;
  if (hidden === `${code}:${device}`) return null;
  const name = nativeName(code);
  const english = (
    <button
      type="button"
      onClick={() => setLanguage("en")}
      className="font-semibold underline underline-offset-2"
      lang="en"
    >
      Switch to English
    </button>
  );
  let body: ReactNode;
  if (device === "ready")
    body = (
      <>
        <span data-testid="machine-banner">{t("language.machineBanner")}</span>{" "}
        <button
          type="button"
          onClick={() => setLanguage("en")}
          className="font-semibold underline underline-offset-2"
        >
          {t("language.switchToEnglish")}
        </button>
      </>
    );
  else if (device === "checking" || device === "translating")
    body = (
      <span lang="en" data-testid="machine-progress">
        Translating into {name} on your device… {Math.round(progress * 100)}%
      </span>
    );
  else if (device === "needs-download")
    body = (
      <span lang="en">
        {name} can be translated on this device once the browser downloads its
        language model. No text leaves your device.{" "}
        <button
          type="button"
          onClick={translateOnDevice}
          className="font-semibold underline underline-offset-2"
          data-testid="machine-download"
        >
          Translate on this device
        </button>{" "}
        · {english}
      </span>
    );
  else
    body = (
      <span lang="en" data-testid="machine-fallback">
        {device === "failed"
          ? `On-device translation into ${name} could not finish, so the app is shown in English.`
          : `On-device translation into ${name} is not available in this browser, so the app is shown in English.`}{" "}
        Pick a translated language from the language menu, or use a browser with
        built-in translation.
      </span>
    );
  return (
    <div
      role="status"
      dir={device === "ready" ? undefined : "ltr"}
      className="fixed bottom-[14px] z-[60] flex max-w-[460px] items-start gap-[10px] rounded-[16px] border border-[color:var(--tc-e36a86)] bg-white/95 px-[14px] py-[10px] text-[13.5px] leading-[19px] text-[color:var(--tc-2a0d14)] shadow-[var(--shadow-lift)] backdrop-blur [inset-inline-start:14px] max-sm:inset-x-3 max-sm:bottom-[64px] max-sm:max-w-none"
    >
      <Languages
        aria-hidden="true"
        className="mt-[1px] size-[18px] shrink-0 text-[color:var(--tc-c4142f)]"
      />
      <p className="min-w-0 flex-1">{body}</p>
      {device === "checking" || device === "translating" ? null : (
        <button
          type="button"
          onClick={() => setHidden(`${code}:${device}`)}
          aria-label={device === "ready" ? t("language.dismiss") : "Dismiss"}
          className="-m-[4px] grid size-[28px] shrink-0 place-items-center rounded-full hover:bg-[color:var(--tc-fde6ec)]"
        >
          <X aria-hidden="true" className="size-[16px]" />
        </button>
      )}
    </div>
  );
}
