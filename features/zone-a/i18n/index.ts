import type { Locale } from "@hk/contracts";
import type { LocalizedText } from "../contracts.js";
import strings from "./strings.json";

export type ZoneAStringKey = keyof (typeof strings)["fr"];

/** A zone A UI string in the patient's language, falling back to French. */
export function ta(locale: Locale, key: ZoneAStringKey): string {
  return (strings[locale] as Record<string, string>)[key] ?? strings.fr[key];
}

/** Text from a question in the patient's language, falling back to the French original. */
export function pick(text: LocalizedText | undefined, locale: Locale): string {
  if (!text) return "";
  return text[locale] ?? text.fr;
}
