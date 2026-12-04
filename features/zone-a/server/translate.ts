import type { Locale } from "@hk/contracts";
import type { Question } from "../contracts.js";
import { extractJson, type ChatClient } from "./nvidia.js";
import { findBannedPhrases } from "./wording.js";

type Target = Exclude<Locale, "fr">;

/** Translates French strings, keeping their order. */
export interface Translator {
  translate(texts: readonly string[], locale: Target): Promise<string[]>;
}

/**
 * The model sometimes emits U+FFFD (replacement character) in Arabic and cuts the sentence there: a patient
 * would read half a question. Such a translation is refused and the French original is shown instead.
 */
const garbled = (s: string) => s.includes("�");

const LANGUAGE ={ ar: "arabe standard moderne", "ar-TN": "dialecte tunisien (darija), écrit en lettres arabes" } as const;

export function createNemotronTranslator(client: ChatClient): Translator {
  return {
    async translate(texts, locale) {
      if (!texts.length) return [];
      const reply = await client.chat(
        [
          {
            role: "system",
            content:
              "Tu traduis des questions médicales destinées à un patient, du français vers la langue demandée. " +
              "Traduction fidèle et simple, sans rien ajouter, retirer ou interpréter. " +
              'Réponds UNIQUEMENT avec un objet JSON {"translations": ["...", ...]} dans le même ordre et avec le même nombre d\'éléments.',
          },
          { role: "user", content: `Langue cible : ${LANGUAGE[locale]}.\n${JSON.stringify({ texts })}` },
        ],
        { temperature: 0, maxTokens: 1200 },
      );
      const out = (extractJson(reply) as { translations?: unknown }).translations;
      if (!Array.isArray(out) || out.length !== texts.length || !out.every((s) => typeof s === "string" && s.trim()))
        throw new Error("translation: wrong shape");
      // Throwing keeps a garbled reply out of the cache.
      if (out.some(garbled)) throw new Error("translation: garbled characters");
      return out.map((s: string) => s.trim());
    },
  };
}

/** Every French string a question shows: text, then option or scale labels. */
function frenchStrings(q: Question): string[] {
  const a = q.answer;
  return [
    q.text.fr,
    ...(a.type === "single" || a.type === "multi" ? a.options.map((o) => o.label.fr) : []),
    ...(a.type === "scale" ? [a.minLabel?.fr, a.maxLabel?.fr].filter((s): s is string => !!s) : []),
  ];
}

/**
 * Language machine translation writes into. Machine Darija proved unreliable (tested on Nemotron 3.5),
 * so Darija readers get Modern Standard Arabic for machine-made text; real Darija comes only from
 * reviewed strings. Display falls back ar-TN -> ar -> fr (see i18n `pick`).
 */
export const machineTarget = (locale: Locale): Target | null => (locale === "fr" ? null : "ar");

/**
 * Adds a translation for the patient by machine translation, marked `machineTranslated`.
 * The French original is always kept. Returns the question unchanged when the patient reads French,
 * when a translation is already there, or when translation fails or contains a banned phrase.
 */
export async function localizeQuestion(q: Question, locale: Locale, translator: Translator | undefined, banned: readonly string[]): Promise<Question> {
  const target = machineTarget(locale);
  if (!target || !translator || q.text[locale] || q.text[target]) return q;
  const source = frenchStrings(q);
  let out: string[];
  try {
    out = await translator.translate(source, target);
  } catch {
    return q;
  }
  if (out.some((s) => garbled(s) || findBannedPhrases(s, banned).length)) return q;

  let i = 0;
  const next = () => out[i++]!;
  const add = <T extends { fr: string }>(t: T) => ({ ...t, [target]: next() });
  const text = add(q.text);
  const a = q.answer;
  const answer =
    a.type === "single" || a.type === "multi"
      ? { ...a, options: a.options.map((o) => ({ ...o, label: add(o.label) })) }
      : a.type === "scale"
        ? { ...a, ...(a.minLabel ? { minLabel: add(a.minLabel) } : {}), ...(a.maxLabel ? { maxLabel: add(a.maxLabel) } : {}) }
        : a;
  return { ...q, text, answer, machineTranslated: true } as Question;
}
