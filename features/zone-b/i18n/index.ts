import type { Locale } from "@hk/contracts";
import strings from "./strings.json";

export type ZoneBStringKey = keyof (typeof strings)["fr"];

/** A zone B string in the patient's language: Darija, else Arabic, else French. `{n}` is replaced from `params`. */
export function tb(locale: Locale, key: ZoneBStringKey, params: Record<string, string | number> = {}): string {
  const own = (strings[locale] as Record<string, string>)[key];
  const text = own ?? (locale === "ar-TN" ? strings.ar[key] : strings.fr[key]);
  return Object.entries(params).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), text);
}
