import { z } from "zod";

/**
 * Zone B payload schemas for its journal entry types ("b.*") and API.
 * The doctor writes the plan; the patient records each dose as taken or not taken. The app computes
 * the schedule from the plan with fixed rules and never changes, suggests or interprets a dose.
 */

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM");
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

/** When a drug is taken: every day at fixed times, or one day a week (methotrexate, folic acid...). */
export const Schedule = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daily"), times: z.array(Time).min(1).max(6) }),
  /** weekday: 0 = Sunday ... 6 = Saturday. */
  z.object({ kind: z.literal("weekly"), weekday: z.number().int().min(0).max(6), time: Time }),
]);
export type Schedule = z.infer<typeof Schedule>;

export const PILL_SHAPES = ["round", "oval", "capsule", "injection", "sachet", "drops"] as const;
export const PILL_COLORS = ["white", "yellow", "orange", "pink", "red", "blue", "green", "brown"] as const;

/** One drug of the plan, as the doctor wrote it. `dose` is the doctor's own words ("15 mg", "1 comprimé"). */
export const Medication = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(80),
    dose: z.string().trim().min(1).max(60),
    schedule: Schedule,
    shape: z.enum(PILL_SHAPES).optional(),
    color: z.enum(PILL_COLORS).optional(),
    /** The doctor's instruction, shown as written (e.g. "pendant le repas"). */
    note: z.string().trim().max(200).optional(),
    startDate: Day,
    endDate: Day.optional(),
  })
  .refine((m) => !m.endDate || m.endDate >= m.startDate, "endDate is before startDate");
export type Medication = z.infer<typeof Medication>;

export const PrescriptionSet = z
  .object({ medications: z.array(Medication).max(20) })
  .refine((p) => new Set(p.medications.map((m) => m.id)).size === p.medications.length, "medication ids must be unique");
export type PrescriptionSet = z.infer<typeof PrescriptionSet>;

/** One planned intake: drug + Tunisian day + time, e.g. "2026-12-06T08:00". */
export const SlotKey = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/);

/**
 * The patient's answer for one planned intake, given once: "taken", "not taken", or "not sure" (the patient
 * does not remember). "Not sure" is never counted as taken.
 */
export const DoseRecord = z.object({
  medicationId: z.string().uuid(),
  slot: SlotKey,
  status: z.enum(["taken", "not-taken", "unsure"]),
});
export type DoseRecord = z.infer<typeof DoseRecord>;

export const EntryTypes = {
  "b.prescription-set": PrescriptionSet,
  "b.dose": DoseRecord,
} satisfies Record<`b.${string}`, z.ZodTypeAny>;

// ---------------------------------------------------------------- API responses

export type DoseStatus = "taken" | "not-taken" | "unsure" | "unrecorded";

export interface Dose {
  medicationId: string;
  name: string;
  dose: string;
  shape?: Medication["shape"];
  color?: Medication["color"];
  note?: string;
  slot: string;
  /** The intake time as an instant (Tunisia, UTC+1). */
  at: string;
  status: DoseStatus;
  /** When the patient answered, if they did. */
  recordedAt?: string;
}

export interface PlanResponse {
  medications: Medication[];
  /** When the doctor last saved the plan. */
  updatedAt: string | null;
}

export interface DayResponse {
  day: string;
  doses: Dose[];
}

export interface UpcomingResponse {
  days: DayResponse[];
}

export interface AdherenceLine {
  medicationId: string;
  name: string;
  dose: string;
  planned: number;
  taken: number;
  notTaken: number;
  /** Answered "not sure": never counted as taken. */
  unsure: number;
  unrecorded: number;
}

export interface AdherenceResponse {
  from: string;
  to: string;
  /** Only intakes whose time has passed are counted. */
  lines: AdherenceLine[];
  /** Every past intake of the period, newest first. */
  doses: Dose[];
}
