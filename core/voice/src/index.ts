import type { Locale } from "@hk/contracts";

// Adapters for read-aloud (text-to-speech) and dictation (speech-to-text) in ar, fr and Darija.
// Read-aloud is built (task K8). Dictation is not built: VoiceAdapter.transcribe has no implementation yet.
export interface VoiceAdapter {
  speak(text: string, locale: string): Promise<void>;
  transcribe(audio: ArrayBuffer, locale: string): Promise<string>;
}

/**
 * The phone's or browser's text-to-speech. The patient app registers one at start (expo-speech);
 * shared screens and zones only call `readAloud()`, so they never import a native module.
 */
export interface ReadAloudEngine {
  speak(text: string, language: string, onDone: () => void): void;
  stop(): void;
}

let engine: ReadAloudEngine | null = null;

export function setReadAloudEngine(e: ReadAloudEngine | null) {
  engine = e;
}

/** Null when no engine is registered (tests, the clinic): the listen button then hides itself. */
export const readAloudEngine = () => engine;

/**
 * The voice language for a patient language. There is no Darija voice on phones, so Darija is read
 * with the Arabic voice (the text itself stays the Darija text).
 */
export function speechLanguage(locale: Locale): string {
  return locale === "fr" ? "fr-FR" : "ar";
}

/** Joins screen lines into one text to read: drops empty lines and decorative symbols, ends each line with a pause. */
export function readableText(lines: readonly (string | null | undefined | false)[]): string {
  return lines
    .filter((l): l is string => typeof l === "string" && l.trim().length > 0)
    .map((l) => l.replace(/[•›‹·]/g, " ").replace(/\s+/g, " ").trim())
    .map((l) => (/[.!?؟:]$/.test(l) ? l : `${l}.`))
    .join(" ");
}
