import type { Locale } from "@hk/contracts";
import type { LocalText } from "../contracts.js";
import strings from "./strings.json";

export type ZoneCStringKey = keyof (typeof strings)["fr"];

/** A zone C string in the patient's language: Darija, else Arabic, else French. `{n}` is replaced from `params`. */
export function tc(locale: Locale, key: ZoneCStringKey, params: Record<string, string | number> = {}): string {
  const own = (strings[locale] as Record<string, string>)[key];
  const text = own ?? (locale === "ar-TN" ? strings.ar[key] : strings.fr[key]);
  return Object.entries(params).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), text);
}

/** Content text (food, tip...) in the patient's language, with the same fallback. */
export const pick = (text: LocalText, locale: Locale): string => (locale === "fr" ? text.fr : (text[locale] ?? text.ar ?? text.fr));
