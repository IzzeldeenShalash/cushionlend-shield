import assert from "node:assert/strict";
import { test } from "node:test";
import {
  joinTranscript,
  readResults,
  recognitionCtor,
  speechLang,
  VOICE_PRIVACY,
  voiceErrorText,
} from "../dist/features/assistant/voice.js";

const result = (transcript, isFinal) => ({ isFinal, 0: { transcript } });

test("feature detection: standard first, then the webkit prefix, else null", () => {
  class Std {}
  class Webkit {}
  assert.equal(recognitionCtor({ SpeechRecognition: Std }), Std);
  assert.equal(recognitionCtor({ webkitSpeechRecognition: Webkit }), Webkit);
  assert.equal(
    recognitionCtor({
      SpeechRecognition: Std,
      webkitSpeechRecognition: Webkit,
    }),
    Std,
  );
  assert.equal(recognitionCtor({}), null);
  assert.equal(recognitionCtor({ SpeechRecognition: "nope" }), null);
  assert.equal(recognitionCtor(null), null);
  assert.equal(recognitionCtor(undefined), null);
});

test("language follows <html lang>, then the browser, then en-US", () => {
  assert.equal(speechLang("en", "fr-FR"), "en");
  assert.equal(speechLang("pt-BR", "en-US"), "pt-BR");
  assert.equal(speechLang("", "de-DE"), "de-DE");
  assert.equal(speechLang(null, undefined), "en-US");
  assert.equal(speechLang("not a tag!", "x"), "en-US");
});

test("results: final words and words still changing, in order", () => {
  const list = [
    result(" which loans ", true),
    result("mature this", true),
    result(" week", false),
    { isFinal: false },
  ];
  assert.deepEqual(readResults(list), {
    final: "which loans mature this",
    interim: "week",
  });
  assert.deepEqual(readResults([]), { final: "", interim: "" });
});

test("the box keeps what was typed, adds speech and stays under the limit", () => {
  assert.equal(joinTranscript("", "hello  there ", 500), "hello there");
  assert.equal(
    joinTranscript("About my loan:  ", "when is it due", 500),
    "About my loan: when is it due",
  );
  assert.equal(joinTranscript("typed", "", 500), "typed");
  assert.equal(joinTranscript("abc", "defgh", 6), "abc de");
});

test("errors read plainly; an abort says nothing", () => {
  assert.equal(voiceErrorText("aborted"), null);
  assert.match(voiceErrorText("not-allowed"), /Microphone use is blocked/);
  assert.match(voiceErrorText("service-not-allowed"), /blocked/);
  assert.match(voiceErrorText("no-speech"), /No speech was heard/);
  assert.match(voiceErrorText("network"), /speech service/);
  assert.match(voiceErrorText("something-new"), /could not be recognised/);
});

test("the privacy note is honest about where speech goes", () => {
  assert.match(VOICE_PRIVACY, /not by this site's server/);
  assert.match(VOICE_PRIVACY, /Chrome/);
  assert.match(VOICE_PRIVACY, /review it before sending/);
});
