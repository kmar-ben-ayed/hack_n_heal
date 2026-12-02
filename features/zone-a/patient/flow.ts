import type { PatientId } from "@hk/contracts";
import {
  DRAFT_TTL_HOURS,
  QuestionnaireDraft,
  type AnswerValue,
  type Question,
  type QuestionnaireResponse,
  type TemplateId,
} from "../contracts.js";

/** Pure helpers behind the questionnaire screen, kept apart so they are tested without React Native. */

export const DURATION_UNITS = { minutes: 1, hours: 60, days: 1440 } as const;
export type DurationUnit = keyof typeof DURATION_UNITS;

export const toMinutes = (amount: number, unit: DurationUnit) => Math.round(amount * DURATION_UNITS[unit]);

export function newDraft(patientId: PatientId, templateId: TemplateId, templateVersion: number, now: Date, newId: () => string): QuestionnaireDraft {
  const t = now.toISOString();
  return { patientId, templateId, templateVersion, sessionId: newId(), startedAt: t, updatedAt: t, items: [] };
}

/** A stored draft to resume, or null if it is missing, invalid, someone else's, for another version, or too old. */
export function resumable(raw: unknown, patientId: PatientId, templateId: TemplateId, templateVersion: number, now: Date): QuestionnaireDraft | null {
  const parsed = QuestionnaireDraft.safeParse(raw);
  if (!parsed.success) return null;
  const d = parsed.data;
  if (d.patientId !== patientId || d.templateId !== templateId || d.templateVersion !== templateVersion) return null;
  const ageHours = (now.getTime() - Date.parse(d.updatedAt)) / 3_600_000;
  return ageHours <= DRAFT_TTL_HOURS ? d : null;
}

/** Records an answer to the pending question. */
export function answer(draft: QuestionnaireDraft, question: Question, value: AnswerValue, now: Date): QuestionnaireDraft {
  const t = now.toISOString();
  return { ...draft, items: [...draft.items, { question, value, answeredAt: t }], pending: undefined, updatedAt: t };
}

export function withPending(draft: QuestionnaireDraft, question: Question, now: Date): QuestionnaireDraft {
  return { ...draft, pending: question, updatedAt: now.toISOString() };
}

/** The completed questionnaire to send. */
export function toResponse(draft: QuestionnaireDraft, now: Date): QuestionnaireResponse {
  return {
    templateId: draft.templateId,
    templateVersion: draft.templateVersion,
    sessionId: draft.sessionId,
    startedAt: draft.startedAt,
    completedAt: now.toISOString(),
    items: draft.items,
  };
}

/** How an answer reads in the history. Option and body-area ids are turned into labels by the caller. */
export function formatMinutes(min: number): { amount: number; unit: DurationUnit } {
  if (min >= 1440 && min % 1440 === 0) return { amount: min / 1440, unit: "days" };
  if (min >= 60 && min % 60 === 0) return { amount: min / 60, unit: "hours" };
  return { amount: min, unit: "minutes" };
}
