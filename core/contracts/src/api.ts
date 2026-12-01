import { z } from "zod";
import { AgeBand, DiseaseProfile, Locale } from "./ids.js";
import { ModuleId, Patient } from "./patient.js";

/** Request and response bodies of the core API (/core/*), shared by the API and both apps. */

export const DoctorLoginRequest = z.object({ email: z.string().email(), password: z.string().min(1) });
export type DoctorLoginRequest = z.infer<typeof DoctorLoginRequest>;
export const SessionResponse = z.object({ token: z.string(), expiresAt: z.string().datetime() });
export type SessionResponse = z.infer<typeof SessionResponse>;

export const CreatePatientRequest = z.object({
  displayName: z.string().trim().min(1).max(80),
  ageBand: AgeBand,
  locale: Locale,
  profiles: z.array(DiseaseProfile).min(1),
  /** Omit to start from the profile defaults; the doctor can change them later. */
  modules: z.array(ModuleId).optional(),
});
export type CreatePatientRequest = z.infer<typeof CreatePatientRequest>;

export const ActivationCodeResponse = z.object({ code: z.string(), expiresAt: z.string().datetime() });
export type ActivationCodeResponse = z.infer<typeof ActivationCodeResponse>;

export const PatientWithModules = z.object({ patient: Patient, enabledModules: z.array(ModuleId) });
export type PatientWithModules = z.infer<typeof PatientWithModules>;

export const CreatePatientResponse = PatientWithModules.extend({ activation: ActivationCodeResponse });
export type CreatePatientResponse = z.infer<typeof CreatePatientResponse>;

export const SetModulesRequest = z.object({ enabledModules: z.array(ModuleId) });
export type SetModulesRequest = z.infer<typeof SetModulesRequest>;

export const ActivateRequest = z.object({ code: z.string().min(1).max(20) });
export type ActivateRequest = z.infer<typeof ActivateRequest>;
export const ActivateResponse = SessionResponse.extend({ context: PatientWithModules });
export type ActivateResponse = z.infer<typeof ActivateResponse>;

export const ApiError = z.object({ error: z.string(), detail: z.unknown().optional() });
export type ApiError = z.infer<typeof ApiError>;
