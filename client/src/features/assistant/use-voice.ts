import { useCallback, useEffect, useRef, useState } from "react";
import {
  joinTranscript,
  type RecognitionLike,
  readResults,
  recognitionCtor,
  speechLang,
  voiceErrorText,
} from "./voice";

/**
 * Speech into the assistant's question box with the browser's Web Speech
 * API. Feature-detected: `supported` is false where the browser has none.
 * One press starts listening; it stops on a pause, on a second press, or
 * when the dock closes. Words appear in the box as they are heard; the user
 * then edits and sends. Nothing is submitted from here.
 */
export function useVoiceInput({
  max,
  onText,
}: {
  max: number;
  onText: (text: string) => void;
}) {
  const [supported] = useState(
    () => typeof window !== "undefined" && recognitionCtor(window) !== null,
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const recognition = useRef<RecognitionLike | null>(null);
  const write = useRef(onText);
  write.current = onText;

  const stop = useCallback(() => recognition.current?.stop(), []);
  const abort = useCallback(() => {
    const r = recognition.current;
    if (!r) return;
    recognition.current = null;
    r.onresult = null;
    r.onerror = null;
    r.onend = null;
    r.abort();
    setListening(false);
  }, []);

  const start = useCallback(
    (before: string) => {
      const Ctor = recognitionCtor(window);
      if (!Ctor || recognition.current) return;
      const r = new Ctor();
      r.lang = speechLang(
        document.documentElement.lang,
        navigator.language ?? null,
      );
      r.continuous = false;
      r.interimResults = true;
      r.maxAlternatives = 1;
      let heard = false;
      r.onresult = (event) => {
        const { final, interim } = readResults(event.results);
        const spoken = `${final} ${interim}`.trim();
        if (spoken) heard = true;
        write.current(joinTranscript(before, spoken, max));
      };
      r.onerror = (event) => {
        const text = voiceErrorText(event.error);
        if (text) {
          setError(text);
          setAnnounce(text);
        }
      };
      r.onend = () => {
        recognition.current = null;
        setListening(false);
        setAnnounce((current) =>
          heard
            ? "Stopped listening. Review your question, then send it."
            : current.startsWith("Listening")
              ? "Stopped listening."
              : current,
        );
      };
      recognition.current = r;
      setError(null);
      try {
        r.start();
        setListening(true);
        setAnnounce("Listening. Speak your question.");
      } catch {
        recognition.current = null;
        const text = voiceErrorText("unknown");
        setError(text);
        setAnnounce(text ?? "");
      }
    },
    [max],
  );

  useEffect(() => abort, [abort]);

  return { supported, listening, error, announce, start, stop, abort };
}
