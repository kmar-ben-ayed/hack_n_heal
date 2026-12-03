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

/**
 * A threshold rule configured by the doctor in the clinic app (or a med-reviewed default
 * in core/safety/rules). Zones reference it by `ruleId` in an AlertCandidate; only
 * core/safety evaluates it. The app never invents thresholds.
 */
export const ThresholdBand = z
  .object({ above: z.number().optional(), below: z.number().optional(), level: EscalationLevel })
  .refine((b) => b.above !== undefined || b.below !== undefined, "a band needs above or below");
export const ThresholdRule = z.object({
  id: z.string().min(1),
  patientId: PatientId.optional(), // absent = default rule
  metric: z.string().min(1),
  /** Every matching band is checked; the highest level wins. */
  bands: z.array(ThresholdBand).min(1),
  /** Level used when the value is missing. Missing information escalates (PDF), so never 0. */
  levelIfMissing: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  setBy: z.enum(["doctor", "reviewed-default"]),
});
export type ThresholdRule = z.infer<typeof ThresholdRule>;

/**
 * An alert stored by core (task K1), raised by any zone through `ZoneServices.raiseAlert`.
 * Level 0 is never stored. The doctor marks it as seen; a higher level for the same event opens it again.
 */
export const CoreAlert = z.object({
  id: z.string().uuid(),
  patientId: PatientId,
  zone: ZoneId,
  ruleId: z.string(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  messageKey: z.string(),
  /** Short factual text from the zone, in the doctor's language (what was observed, never a diagnosis). */
  excerpt: z.string().nullable(),
  sourceEntryIds: z.array(EntryId),
  createdAt: z.string().datetime(),
  seenAt: z.string().datetime().nullable(),
});
export type CoreAlert = z.infer<typeof CoreAlert>;

/** One row per patient for the clinic's patient list: alerts the doctor has not marked as seen yet. */
export const PatientAlertSummary = z.object({
  patientId: PatientId,
  openCount: z.number().int().min(0),
  /** Highest level among the open alerts, null when there are none. */
  highestOpenLevel: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable(),
  latestOpenAt: z.string().datetime().nullable(),
});
export type PatientAlertSummary = z.infer<typeof PatientAlertSummary>;
