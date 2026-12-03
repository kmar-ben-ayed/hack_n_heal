import type { Locale } from "@hk/contracts";
import type { AnswerValue, Question } from "../contracts.js";
import { pick, ta } from "../i18n/index.js";
import { formatMinutes } from "./flow.js";

/** An answer as the patient reads it: option labels, body areas and durations in their language. */
export function showAnswer(q: Question, v: AnswerValue, locale: Locale): string {
  if (v === null) return ta(locale, "a.no-answer");
  const a = q.answer;
  if (typeof v === "boolean") return ta(locale, v ? "a.yes" : "a.no");
  if (a.type === "photo") return ta(locale, "a.photo.attached");
  if ((a.type === "single" || a.type === "multi") && (typeof v === "string" || Array.isArray(v)))
    return [v].flat().map((id) => pick(a.options.find((o) => o.id === id)?.label, locale) || id).join(", ");
  if (a.type === "body-area" && Array.isArray(v)) return v.map((id) => ta(locale, `a.body.${id}` as never)).join(", ");
  if (a.type === "duration" && typeof v === "number") {
    const { amount, unit } = formatMinutes(v);
    return `${amount} ${ta(locale, `a.${unit}`)}`;
  }
  if (a.type === "scale") return `${v} / ${a.max}`;
  if (a.type === "number") return `${v} ${a.unit}`;
  return String(v);
}
