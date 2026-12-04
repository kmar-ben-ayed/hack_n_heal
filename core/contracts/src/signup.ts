import { z } from "zod";

/**
 * Doctor signup (identity, Ordre des médecins, practice, scans). For the demo the SMS and the check of the Ordre
 * registry and of the scans are SIMULATED: the SMS code is shown on screen and a button validates the
 * application. Scans are not stored, only their name, type and size.
 */
export const DOCTOR_DOCUMENTS = ["cin", "ordre-card", "md-diploma", "specialty-diploma"] as const;
export type DoctorDocument = (typeof DOCTOR_DOCUMENTS)[number];

const Phone = z.string().trim().regex(/^\+?[\d ]{8,16}$/);

export const SmsCodeRequest = z.object({ phone: Phone });
export interface SmsCodeResponse {
  /** SIMULATED SMS: the code is returned so the screen can show it. A real SMS gateway is not wired. */
  simulated: true;
  demoCode: string;
}

export const DoctorSignupRequest = z.object({
  identity: z.object({
    firstNameLatin: z.string().trim().min(1).max(60),
    lastNameLatin: z.string().trim().min(1).max(60),
    fullNameArabic: z.string().trim().min(1).max(120),
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    sex: z.enum(["female", "male"]),
    cin: z.string().trim().regex(/^\d{8}$/),
    phone: Phone,
    email: z.string().trim().toLowerCase().email().max(200),
  }),
  smsCode: z.string().trim().regex(/^\d{6}$/),
  password: z.string().min(8).max(200),
  ordre: z.object({
    registrationNumber: z.string().trim().min(3).max(20),
    crom: z.string().trim().min(2).max(60),
    specialty: z.string().trim().min(2).max(80),
  }),
  practice: z.object({
    type: z.enum(["private", "public", "clinic"]),
    address: z.string().trim().min(5).max(200),
    governorate: z.string().trim().min(2).max(40),
    hours: z.string().trim().min(2).max(200),
    languages: z.array(z.enum(["ar", "fr", "ar-TN", "en"])).min(1),
  }),
  documents: z
    .array(z.object({ kind: z.enum(DOCTOR_DOCUMENTS), fileName: z.string().trim().min(1).max(160), size: z.number().int().min(1).max(20_000_000) }))
    .min(3)
    .max(6),
  /** INPDP consent to process the doctor's own data (law 2004-63). */
  inpdpConsent: z.literal(true),
  /** "I certify on my honour that the information is accurate." */
  swornStatement: z.literal(true),
});
export type DoctorSignupRequest = z.infer<typeof DoctorSignupRequest>;

export interface DoctorApplicationStatus {
  id: string;
  status: "pending" | "verified";
  displayName: string;
  documents: { kind: DoctorDocument; fileName: string }[];
  /** The registry and scan check is simulated for the demo. */
  simulated: true;
}
