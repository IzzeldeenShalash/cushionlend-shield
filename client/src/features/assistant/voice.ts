/**
 * Voice questions for the Shield Assistant: the pieces of the browser's Web
 * Speech API (SpeechRecognition, webkitSpeechRecognition in Chromium and
 * Safari) that need no browser to test. Speech only fills the question box;
 * the user reviews, edits and sends it, and nothing is ever sent or done
 * on their behalf.
 *
 * Privacy: recognition is the browser's, not this site's. In some browsers
 * (Chrome, for one) the audio goes to the browser maker's speech service;
 * this app's server never receives it.
 *
 * Self-contained (no app or DOM imports) so the unit tests run the
 * compiled file directly.
 */

/** The part of a SpeechRecognition result list the dock reads. */
export type ResultListLike = ArrayLike<{
  isFinal: boolean;
  0?: { transcript: string } | undefined;
}>;

export type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ResultListLike }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

export type RecognitionCtor = new () => RecognitionLike;

/** The page's SpeechRecognition constructor, or null when unsupported. */
export function recognitionCtor(scope: unknown): RecognitionCtor | null {
  if (!scope || typeof scope !== "object") return null;
  const s = scope as Record<string, unknown>;
  const ctor = s.SpeechRecognition ?? s.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as RecognitionCtor) : null;
}

/** The recognition language: the page's `<html lang>`, else the browser's. */
export function speechLang(
  htmlLang: string | null | undefined,
  browserLang: string | null | undefined,
): string {
  const ok = (l: string | null | undefined) =>
    l && /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(l.trim()) ? l.trim() : null;
  return ok(htmlLang) ?? ok(browserLang) ?? "en-US";
}

/** Final and still-changing words of one recognition session, in order. */
export function readResults(results: ResultListLike): {
  final: string;
  interim: string;
} {
  const final: string[] = [];
  const interim: string[] = [];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const text = r?.[0]?.transcript?.trim();
    if (!text) continue;
    (r?.isFinal ? final : interim).push(text);
  }
  return { final: final.join(" "), interim: interim.join(" ") };
}

/**
 * The question box while speaking: what was typed before, then the spoken
 * words, cut to the question limit.
 */
export function joinTranscript(
  before: string,
  spoken: string,
  max: number,
): string {
  const a = before.replace(/\s+$/, "");
  const b = spoken.replace(/\s+/g, " ").trim();
  const joined = a && b ? `${a} ${b}` : a || b;
  return joined.slice(0, max);
}

/** What to tell the user when recognition fails; null when nothing is due. */
export function voiceErrorText(code: string): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "no-speech":
      return "No speech was heard. Press the microphone and try again.";
    case "audio-capture":
      return "No microphone was found. Check that one is connected.";
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone use is blocked. Allow it for this site in your browser's settings, or type your question.";
    case "network":
      return "Your browser's speech service could not be reached. Type your question instead.";
    case "language-not-supported":
      return "Your browser cannot recognise speech in this language.";
    default:
      return "Speech could not be recognised. Type your question instead.";
  }
}

/** The tooltip on the microphone, honest about where speech goes. */
export const VOICE_PRIVACY =
  "Speak your question; you review it before sending. Recognition is done by your browser, not by this site's server: in some browsers, such as Chrome, the audio is sent to the browser maker's speech service.";
