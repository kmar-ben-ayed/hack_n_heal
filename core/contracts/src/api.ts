import { z } from "zod";
import { AgeBand, DiseaseProfile, Locale, Sex } from "./ids.js";
import { ModuleId, Patient } from "./patient.js";

/** Request and response bodies of the core API (/core/*), shared by the API and both apps. */

export const DoctorLoginRequest = z.object({ email: z.string().email(), password: z.string().min(1) });
export type DoctorLoginRequest = z.infer<typeof DoctorLoginRequest>;
export const SessionResponse = z.object({ token: z.string(), expiresAt: z.string().datetime() });
export type SessionResponse = z.infer<typeof SessionResponse>;

export const CreatePatientRequest = z.object({
  displayName: z.string().trim().min(1).max(80),
  ageBand: AgeBand,
  sex: Sex.optional(),
  locale: Locale,
  profiles: z.array(DiseaseProfile).min(1),
  /** Omit to start from the profile defaults; the doctor can change them later. */
  modules: z.array(ModuleId).optional(),
});
export type CreatePatientRequest = z.infer<typeof CreatePatientRequest>;

export const ActivationCodeResponse = z.object({ code: z.string(), expiresAt: z.string().datetime() });
export type ActivationCodeResponse = z.infer<typeof ActivationCodeResponse>;

export const PatientWithModules = z.object({
  patient: Patient,
  enabledModules: z.array(ModuleId),
  /** True once the patient has set their own email and password. Shown to the doctor; never the password. */
  hasAccount: z.boolean().optional(),
});
export type PatientWithModules = z.infer<typeof PatientWithModules>;

export const CreatePatientResponse = PatientWithModules.extend({ activation: ActivationCodeResponse });
export type CreatePatientResponse = z.infer<typeof CreatePatientResponse>;

export const SetModulesRequest = z.object({ enabledModules: z.array(ModuleId) });
export type SetModulesRequest = z.infer<typeof SetModulesRequest>;

export const ActivateRequest = z.object({ code: z.string().min(1).max(20) });
export type ActivateRequest = z.infer<typeof ActivateRequest>;
/**
 * The token here is a short "setup" session: it can only call PUT /core/patient/credentials.
 * The patient must set their email and password before using the app. A code issued again by
 * the doctor works the same way, so it doubles as a password reset.
 */
export const ActivateResponse = SessionResponse.extend({
  context: PatientWithModules,
  /** The email already on the account, if any (reset case), to prefill the form. */
  accountEmail: z.string().nullable(),
});
export type ActivateResponse = z.infer<typeof ActivateResponse>;

export const PATIENT_PASSWORD_MIN = 8;
const PatientEmail = z.string().trim().toLowerCase().email().max(254);

export const PatientCredentialsRequest = z.object({
  email: PatientEmail,
  password: z.string().min(PATIENT_PASSWORD_MIN).max(200),
});
export type PatientCredentialsRequest = z.infer<typeof PatientCredentialsRequest>;

export const PatientLoginRequest = z.object({ email: PatientEmail, password: z.string().min(1).max(200) });
export type PatientLoginRequest = z.infer<typeof PatientLoginRequest>;

/** A full patient session, from login or after setting credentials. */
export const PatientSessionResponse = SessionResponse.extend({ context: PatientWithModules });
export type PatientSessionResponse = z.infer<typeof PatientSessionResponse>;

export const ApiError = z.object({ error: z.string(), detail: z.unknown().optional() });
export type ApiError = z.infer<typeof ApiError>;

/**
 * What the patient sent recently, across every zone: entry types and times only, never the content.
 * The patient home draws its week chart and its "today" list from it.
 */
export const ActivityItem = z.object({ type: z.string(), submittedAt: z.string().datetime() });
export type ActivityItem = z.infer<typeof ActivityItem>;
export const ACTIVITY_DAYS = 14;
