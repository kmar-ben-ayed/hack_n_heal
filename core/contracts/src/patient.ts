import { z } from "zod";
import { AgeBand, DiseaseProfile, Locale, PatientId, Sex } from "./ids.js";

export const DoctorId = z.string().uuid().brand<"DoctorId">();
export type DoctorId = z.infer<typeof DoctorId>;

/**
 * One id per module card in the ideation PDF. The doctor switches modules on or off
 * per patient (PDF part 0); the apps show only enabled modules.
 * Prefix = owning zone. Adding a module id is an additive change; renaming one is not.
 */
export const ModuleId = z.enum([
  // Zone A: clinical follow-up and symptom load (PDF p.4)
  "a.symptom-form",
  "a.daily-checkin",
  "a.side-effect-questions",
  "a.glucose-postprandial",
  "a.lab-scan",
  "a.doctor-question",
  "a.nocturnal-hypo", // optional
  // Zone B: care and treatment management (PDF p.5)
  "b.prescription",
  "b.dose-of-day",
  "b.taper-calendar",
  "b.reminders",
  "b.adherence",
  "b.side-effects",
  "b.injection-sites",
  "b.dont-stop",
  "b.emergency-card", // optional
  "b.sick-day-plan", // optional
  "b.prescription-photo", // fallback
  "b.insulin", // the doctor's insulin rule shown beside carbs and glucose (task B3); never a computed dose
  // Zone C: lifestyle and nutrition (PDF p.6)
  "c.doctor-goals",
  "c.nutrition-checklist",
  "c.meal-log",
  "c.calories-needs",
  "c.activity",
  "c.uv-reminder",
  "c.alarms",
  "c.meal-tips",
  "c.fatigue-tips", // optional
  "c.weather", // heat advice, switched on by the doctor
  "c.hygiene",
]);
export type ModuleId = z.infer<typeof ModuleId>;

/** A patient as configured by their doctor. The disease is declared by the doctor, never inferred. */
export const Patient = z.object({
  id: PatientId,
  /** Display name only. Demo data is fictitious. */
  displayName: z.string().min(1),
  ageBand: AgeBand,
  /** Declared by the doctor; absent when not filled in. */
  sex: Sex.optional(),
  locale: Locale,
  /** Several profiles allowed, e.g. lupus + corticotherapy. */
  profiles: z.array(DiseaseProfile).min(1),
  doctorId: DoctorId,
  /** True for every demo and seeded patient. */
  simulated: z.boolean(),
});
export type Patient = z.infer<typeof Patient>;

/** The doctor's on/off switch for each module, for one patient. */
export const PatientModules = z.object({
  patientId: PatientId,
  enabled: z.array(ModuleId),
});
export type PatientModules = z.infer<typeof PatientModules>;

/** A phone number as typed by the doctor: digits, spaces, an optional leading +. */
export const PhoneNumber = z.string().trim().regex(/^\+?[0-9][0-9 ]{5,19}$/, "phone number");

/** The doctor's practice numbers (task K7), shown on the patient's emergency sheet after SAMU 190. */
export const DoctorProfile = z.object({
  displayName: z.string(),
  phone: PhoneNumber.nullable(),
  secretaryPhone: PhoneNumber.nullable(),
});
export type DoctorProfile = z.infer<typeof DoctorProfile>;

export const UpdateDoctorProfileRequest = z.object({ phone: PhoneNumber.nullable(), secretaryPhone: PhoneNumber.nullable() });
export type UpdateDoctorProfileRequest = z.infer<typeof UpdateDoctorProfileRequest>;

/** What the patient's emergency sheet shows after SAMU 190: their doctor's numbers, null when not filled in. */
export const CareTeam = z.object({ doctorName: z.string(), doctorPhone: z.string().nullable(), secretaryPhone: z.string().nullable() });
export type CareTeam = z.infer<typeof CareTeam>;
