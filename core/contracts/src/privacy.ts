import { z } from "zod";
import { EscalationLevel } from "./alerts.js";
import { SummaryLine } from "./summary.js";

/**
 * Consent, caregiver access and the access log (task K6, Tunisian law 2004-63).
 * The patient controls who sees what: their doctor sees the record they follow, a relative sees only
 * what the patient switched on, and the patient can see every time their doctor opened their record.
 */

/** Text version of the consent screen. Bump it when the text changes: every patient is asked again. */
export const CONSENT_VERSION = "2026-12-v1";

export const ConsentStatus = z.object({
  /** The version the app must show. */
  version: z.string(),
  /** When the patient accepted that version; null = not yet (the app shows the consent screen first). */
  acceptedAt: z.string().datetime().nullable(),
});
export type ConsentStatus = z.infer<typeof ConsentStatus>;

export const AcceptConsentRequest = z.object({ version: z.string().min(1).max(40) });
export type AcceptConsentRequest = z.infer<typeof AcceptConsentRequest>;

/** What a relative may see, one switch each. Treatment = zone B, symptoms = zone A, lifestyle = zone C. */
export const CaregiverScope = z.enum(["treatment", "symptoms", "lifestyle", "alerts"]);
export type CaregiverScope = z.infer<typeof CaregiverScope>;
export const CAREGIVER_SCOPE_ZONE: Record<Exclude<CaregiverScope, "alerts">, "zone-a" | "zone-b" | "zone-c"> = {
  symptoms: "zone-a",
  treatment: "zone-b",
  lifestyle: "zone-c",
};

export const Caregiver = z.object({
  id: z.string().uuid(),
  name: z.string(),
  relation: z.string().nullable(),
  scopes: z.array(CaregiverScope),
  createdAt: z.string().datetime(),
});
export type Caregiver = z.infer<typeof Caregiver>;

const Scopes = z.array(CaregiverScope).max(4).transform((s) => [...new Set(s)]);
export const CreateCaregiverRequest = z.object({
  name: z.string().trim().min(1).max(80),
  relation: z.string().trim().max(40).nullable().default(null),
  scopes: Scopes,
});
export type CreateCaregiverRequest = z.input<typeof CreateCaregiverRequest>;

/** The code is shown once to the patient, who gives it to the relative. Only its hash is stored. */
export const CreateCaregiverResponse = z.object({ caregiver: Caregiver, code: z.string() });
export type CreateCaregiverResponse = z.infer<typeof CreateCaregiverResponse>;

export const UpdateCaregiverRequest = z.object({ scopes: Scopes });
export type UpdateCaregiverRequest = z.input<typeof UpdateCaregiverRequest>;

/** One line of the patient's access log: a doctor opened their record that many times that day. */
export const AccessLogDay = z.object({
  doctorName: z.string(),
  /** Tunisian calendar day, YYYY-MM-DD. */
  day: z.string(),
  count: z.number().int().positive(),
  lastAt: z.string().datetime(),
});
export type AccessLogDay = z.infer<typeof AccessLogDay>;

export const CaregiverViewRequest = z.object({ code: z.string().min(1).max(20) });
export type CaregiverViewRequest = z.infer<typeof CaregiverViewRequest>;

/** What a relative sees with their code: only the parts the patient switched on, for the last 7 days. */
export const CaregiverView = z.object({
  patientName: z.string(),
  scopes: z.array(CaregiverScope),
  from: z.string().datetime(),
  to: z.string().datetime(),
  lines: z.array(SummaryLine),
  /** Open alerts, only with the "alerts" switch: level and the fixed message key, no clinical detail. */
  alerts: z.array(z.object({ level: EscalationLevel, messageKey: z.string(), createdAt: z.string().datetime() })),
});
export type CaregiverView = z.infer<typeof CaregiverView>;
