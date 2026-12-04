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

/** One step of a taper: the doctor's dose in their own words ("15 mg") for a number of days. */
export const TaperStep = z.object({
  dose: z.string().trim().min(1).max(60),
  days: z.number().int().min(1).max(366),
});
export type TaperStep = z.infer<typeof TaperStep>;

/**
 * A corticosteroid taper written by the doctor (task B1): steps in order, the first one starting on the
 * drug's start date. The app only shows these doses on their days; it never fills a gap, extends the last
 * step or works out a step of its own. After the last step there is no dose: "ask your doctor".
 */
export const Taper = z.object({ steps: z.array(TaperStep).min(1).max(30) });
export type Taper = z.infer<typeof Taper>;

/**
 * The doctor's missed-dose rule for one drug (task B2), e.g. "2 missed in 3 days gives level 2".
 * An intake answered "not taken" or left without an answer counts as missed (missing data never lowers
 * the level). core/safety turns the count into the level; without a rule there is no alert.
 */
export const MissedRule = z.object({
  count: z.number().int().min(1).max(50),
  windowDays: z.number().int().min(1).max(14),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});
export type MissedRule = z.infer<typeof MissedRule>;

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
    /** Doses that change by step (taper). With a taper, the dose of each day comes from its step. */
    taper: Taper.optional(),
    missedRule: MissedRule.optional(),
    /** "Don't stop on your own": the doctor's own explanation, shown as written (task B2). */
    dontStop: z.string().trim().min(1).max(500).optional(),
    /** Shown on the patient's corticosteroid emergency card (task B6). Set by the doctor. */
    steroidCard: z.boolean().optional(),
    /** Side effects the doctor asks the patient to report for this drug, in the doctor's words (task B4). */
    watchEffects: z.array(z.string().trim().min(1).max(60)).max(8).optional(),
  })
  .refine((m) => !m.endDate || m.endDate >= m.startDate, "endDate is before startDate")
  .refine((m) => !(m.taper && m.endDate), "a taper ends with its last step: no endDate");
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
  /** For a taper: which step this day is in (1-based), out of how many. */
  taper?: { step: number; steps: number };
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
  /** Today's view and every answer: the doctor's missed-dose rules that are met now. The patient sees the fixed message of the level. */
  safety?: MissedStatus[];
}

/** A missed-dose rule that is met: the doctor got an alert. */
export interface MissedStatus {
  medicationId: string;
  name: string;
  /** Intakes "not taken" or without an answer in the window. */
  missed: number;
  rule: MissedRule;
  level: 1 | 2 | 3;
  messageKey: string;
}

export interface DontStopResponse {
  medications: { medicationId: string; name: string; dose: string; note: string | null; taper: boolean }[];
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

/** Where a day falls in a taper. */
export type TaperDay =
  | { kind: "before"; startDate: string }
  | { kind: "step"; dose: string; step: number; steps: number; dayInStep: number; stepDays: number }
  /** After the last step: no dose from the app, the patient asks their doctor. */
  | { kind: "ended"; lastDay: string };

export interface TaperStepView {
  dose: string;
  days: number;
  from: string;
  to: string;
}

export interface TaperView {
  medicationId: string;
  name: string;
  shape?: Medication["shape"];
  color?: Medication["color"];
  note?: string;
  schedule: Schedule;
  startDate: string;
  /** Last day of the last step. */
  endDate: string;
  steps: TaperStepView[];
  today: TaperDay;
  /** The coming days (today first), each with its dose, or null when the taper has not started or has ended. */
  next: { day: string; dose: string | null }[];
}

export interface TaperResponse {
  day: string;
  tapers: TaperView[];
}

/**
 * The doctor's insulin rule (task B3), entered in the clinic. The app writes it out next to the patient's
 * last glucose and last meal; it NEVER computes a dose from it. The patient types the dose they decided.
 */
export const InsulinRule = z.object({
  /** Name of the insulin, as the doctor writes it. */
  insulin: z.string().trim().min(1).max(80),
  /** Grams of carbohydrates covered by 1 unit. */
  carbRatioG: z.number().positive().max(100),
  /** mg/dL lowered by 1 unit, above the target. */
  correctionFactorMgDl: z.number().positive().max(400),
  targetMgDl: z.number().int().min(60).max(250),
  /** Highest dose for one injection. Above it, the app says "contact your doctor" and alerts the doctor. */
  maxUnits: z.number().positive().max(100),
  /** Under this glucose, the app says "contact your doctor" and alerts the doctor. */
  floorMgDl: z.number().int().min(40).max(150),
});
export type InsulinRule = z.infer<typeof InsulinRule>;

/** What the patient records: the dose they decided and injected, with what they based it on (optional). */
export const InsulinDoseInput = z.object({
  units: z.number().positive().max(200),
  /** The glucose they used, if they typed one; otherwise the last reading in the journal is checked. */
  glucoseMgDl: z.number().int().min(20).max(600).nullable().default(null),
  /** The carbs they counted for the meal, if any. */
  carbsG: z.number().min(0).max(500).nullable().default(null),
});
export type InsulinDoseInput = z.input<typeof InsulinDoseInput>;

export interface InsulinView {
  rule: (InsulinRule & { setAt: string }) | null;
  /** Last glucose reading the patient logged (zone A's a.glucose-reading entry), within 12 hours. */
  lastGlucose: { valueMgDl: number; at: string } | null;
  /** Last meal the patient logged (zone C's c.meal entry), within 12 hours. Carbs are counted in zone C. */
  lastMeal: { at: string; slot: string } | null;
  /** The patient's last recorded doses, newest first. */
  doses: { at: string; units: number; glucoseMgDl: number | null; carbsG: number | null }[];
}

export interface InsulinDoseResponse {
  view: InsulinView;
  /** Highest level from the doctor's max and floor (0 when within both). Level 2+ = contact the doctor. */
  safety: { level: 0 | 1 | 2 | 3; messageKey: string; reasons: ("over-max" | "under-floor" | "no-glucose")[] };
}

// ---------------------------------------------------------------- B8: prescription photo

/**
 * One line read from a paper prescription: from the photo (OCR on our server) or, for the demo button, a fixed
 * example. Every field the reading could not make out is null and the patient is told to ask their pharmacist.
 */
export const ScannedLine = z.object({
  id: z.string().min(1).max(40),
  name: z.string().max(80).nullable(),
  dose: z.string().max(40).nullable(),
  /** As written on the paper, e.g. "1 cp le matin". */
  scheduleText: z.string().max(160).nullable(),
  /** Read times, or null when unclear. */
  schedule: Schedule.nullable(),
});
export type ScannedLine = z.infer<typeof ScannedLine>;

/** The largest photo the server reads (the app compresses before sending). */
export const PHOTO_MAX_BYTES = 6 * 1024 * 1024;

/** A photo of the prescription, as base64. Without it, the server uses the fixed demo example. */
export const PhotoRead = z.object({
  image: z
    .object({ mime: z.enum(["image/jpeg", "image/png", "image/webp"]), data: z.string().min(100).max(Math.ceil(PHOTO_MAX_BYTES * 1.37)) })
    .optional(),
});

export interface PhotoReading {
  /** true: the fixed demo example, not a real reading. */
  simulated: boolean;
  /** No drug line could be read from the photo: take it again, flat and in good light. */
  unreadable: boolean;
  /** "in-plan": the doctor already has this drug in the plan (nothing to send). "unclear": a field is missing. */
  lines: (ScannedLine & { status: "in-plan" | "new" | "unclear" })[];
}

/** The lines the patient checked: ids of the demo example, or the lines read from their photo. */
export const ConfirmProposal = z.union([
  z.object({ lineIds: z.array(z.string().min(1).max(40)).min(1).max(20) }),
  z.object({ lines: z.array(ScannedLine).min(1).max(15) }),
]);

export interface Proposal {
  entryId: string;
  at: string;
  lines: (ScannedLine & { decision: "pending" | "added" | "dismissed" })[];
}

export const ProposalDecision = z.object({ decision: z.enum(["added", "dismissed"]) });

// ---------------------------------------------------------------- B6: corticosteroid emergency card

export interface EmergencyCardResponse {
  day: string;
  /** The patient pinned the card to the phone's lock screen (phone app only). */
  lockScreen: boolean;
  /** The drugs the doctor put on the card, with the doctor's dose for today (null: no dose today, ask the doctor). */
  medications: { medicationId: string; name: string; dose: string | null; taper: { step: number; steps: number } | null }[];
}

// ---------------------------------------------------------------- B7: sick-day plan

export const SickDayPlan = z.object({ text: z.string().trim().min(1).max(1500) });
export type SickDayPlan = z.infer<typeof SickDayPlan>;
export const SICK_DAY_SIGNS = ["fever", "vomiting", "diarrhoea", "cannot-eat"] as const;
export const SickDayReport = z.object({ sign: z.enum(SICK_DAY_SIGNS) });
export interface SickDayResponse {
  /** The doctor's text as written, or null when the doctor wrote none. */
  plan: { text: string; setAt: string } | null;
}
export interface SickDayReportResponse extends SickDayResponse {
  level: 0 | 1 | 2 | 3;
  messageKey: string;
}

// ---------------------------------------------------------------- B4: side effects per drug

export const SideEffectReport = z.object({ medicationId: z.string().uuid(), effect: z.string().trim().min(1).max(60) });
export interface SideEffectsResponse {
  medications: { medicationId: string; name: string; effects: { effect: string; reportsLast7Days: number }[] }[];
}

// ---------------------------------------------------------------- B9: injection sites

export const INJECTION_AREAS = ["abdomen-left", "abdomen-right", "thigh-left", "thigh-right", "arm-left", "arm-right", "buttock-left", "buttock-right"] as const;
export type InjectionArea = (typeof INJECTION_AREAS)[number];
export const InjectionSiteInput = z.object({ area: z.enum(INJECTION_AREAS) });

/**
 * The patient's avatar on the injection map. Height, weight and skin tone are entered by the patient and used
 * only to draw the body: the app shows no weight figure, index or advice from them.
 */
export const AVATAR_SKINS = ["light", "medium", "tan", "dark"] as const;
export type AvatarSkin = (typeof AVATAR_SKINS)[number];
export const AvatarInput = z.object({
  heightCm: z.number().int().min(90).max(220),
  weightKg: z.number().int().min(15).max(250),
  /** Only used when the doctor has not filled in the patient's sex. */
  sex: z.enum(["female", "male"]).optional(),
  skin: z.enum(AVATAR_SKINS),
});
export type AvatarInput = z.infer<typeof AvatarInput>;
export interface AvatarView {
  heightCm: number;
  weightKg: number;
  skin: AvatarSkin;
  /** The sex on the patient's record if the doctor filled it in, else the one chosen for the avatar. */
  sex: "female" | "male" | null;
}

export interface InjectionSitesResponse {
  /** The patient's own avatar, or null until they make one (and always null on the doctor's side). */
  avatar: AvatarView | null;
  /** The sex on the patient's record, if the doctor filled it in: the avatar form then does not ask. */
  recordSex: "female" | "male" | null;
  /** Newest first. */
  recent: { area: InjectionArea; at: string }[];
  /** The area used for the last 3 injections in a row, if any: the screen then asks to change area. */
  sameAreaStreak: InjectionArea | null;
  /** Areas not used in the last 3 injections, in body order. */
  otherAreas: InjectionArea[];
}
