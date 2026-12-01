import { z } from "zod";
import { EntryId, PatientId, ZoneId } from "./ids.js";

/**
 * Escalation ladder from the PDF ("+" section):
 * 0 normal (recorded) · 1 note (added to summary) · 2 care team today · 3 emergency (call 190).
 * Levels come from doctor rules or guidelines, never from AI. Missing info -> higher level.
 */
export const EscalationLevel = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
export type EscalationLevel = z.infer<typeof EscalationLevel>;

/**
 * A zone reports an observation. It does NOT choose the level:
 * core/safety evaluates it against the doctor's configured rule.
 */
export const AlertCandidate = z.object({
  zone: ZoneId,
  patientId: PatientId,
  /** Id of the doctor-configured rule (threshold) this observation is checked against. */
  ruleId: z.string(),
  observation: z.object({
    metric: z.string(), // e.g. "glucose-postprandial-mg-dl", "missed-doses-consecutive"
    value: z.number().nullable(), // null = missing, which escalates
  }),
  sourceEntryIds: z.array(EntryId),
});
export type AlertCandidate = z.infer<typeof AlertCandidate>;

export const AlertDecision = z.object({
  level: EscalationLevel,
  /** Fixed, med-reviewed wording key, e.g. "safety.contact-doctor-today". Never "all is fine". */
  messageKey: z.string(),
  notifyDoctor: z.boolean(),
  notifyCaregiver: z.boolean(),
});
export type AlertDecision = z.infer<typeof AlertDecision>;
