import { ThresholdRule, type AlertCandidate, type PatientId } from "@hk/contracts";
import type { QuestionnaireResponse } from "../contracts.js";
import list from "./crisis-phrases.json";

/**
 * Safety net for crisis wording (suicidal ideation, self-harm) in anything the patient writes.
 * Deterministic on purpose: no AI decides this. A match is escalated to level 3 by core/safety:
 * the patient is shown 190 at once and the doctor gets an urgent flag.
 */

/** Lower case, no accents or Arabic diacritics/tatweel, unified alef/ya/ta marbuta, single spaces. */
export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // Latin accents
    .replace(/[ً-ٰٟـ]/g, "") // Arabic diacritics and tatweel
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[’`´]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim();
}

const PHRASES: string[] = [...new Set(Object.values(list.phrases).flat().map(normalizeForMatch).filter(Boolean))];

/** The crisis phrase found in `text`, or null. Matches whole words only ("suicide" not inside another word). */
export function findCrisisPhrase(text: string, phrases: readonly string[] = PHRASES): string | null {
  const t = ` ${normalizeForMatch(text)} `;
  return phrases.find((p) => t.includes(` ${p} `)) ?? null;
}

export interface CrisisMatch {
  questionId: string;
  text: string;
  phrase: string;
}

/** Every free-text answer of a submission that contains a crisis phrase. */
export function crisisInResponse(response: QuestionnaireResponse, phrases?: readonly string[]): CrisisMatch[] {
  return response.items.flatMap((i) => {
    if (typeof i.value !== "string") return [];
    const phrase = findCrisisPhrase(i.value, phrases);
    return phrase ? [{ questionId: i.question.id, text: i.value, phrase }] : [];
  });
}

/** Crisis phrases in any list of texts (e.g. a question for the doctor). */
export function crisisInTexts(texts: readonly string[], phrases?: readonly string[]): CrisisMatch[] {
  return texts.flatMap((text) => {
    const phrase = findCrisisPhrase(text, phrases);
    return phrase ? [{ questionId: "", text, phrase }] : [];
  });
}

/** Reviewed-default rule for core/safety: any crisis wording is level 3 (emergency, 190, caregiver). */
export const CRISIS_RULE = ThresholdRule.parse({
  id: "a.crisis-wording",
  metric: "a.crisis-wording",
  bands: [{ above: 0, level: 3 }],
  levelIfMissing: 3,
  setBy: "reviewed-default",
});

export function crisisCandidate(patientId: PatientId, entryId: string): AlertCandidate {
  return {
    zone: "zone-a",
    patientId,
    ruleId: CRISIS_RULE.id,
    observation: { metric: CRISIS_RULE.metric, value: 1 },
    sourceEntryIds: [entryId as AlertCandidate["sourceEntryIds"][number]],
  };
}
