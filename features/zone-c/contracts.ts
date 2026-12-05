import { z } from "zod";

/** Zone C payload schemas for its journal entry types ("c.*") and the shapes its API returns. */

export const LocalText = z.object({ fr: z.string().min(1), ar: z.string().min(1).optional(), "ar-TN": z.string().min(1).optional() });
export type LocalText = z.infer<typeof LocalText>;

export const Nutrient = z.enum(["kcal", "carbs", "protein", "fat", "fibre", "sugars", "salt"]);
export type Nutrient = z.infer<typeof Nutrient>;
export const SaltSource = z.enum(["bread", "harissa", "olives", "cheese", "canned", "cured", "processed"]);
export type SaltSource = z.infer<typeof SaltSource>;
export const Measure = z.enum(["piece", "half-loaf", "plate", "ladle", "tablespoon", "teaspoon", "bowl", "glass", "pot", "portion", "can"]);
export type Measure = z.infer<typeof Measure>;
export const MealSlot = z.enum(["breakfast", "lunch", "dinner", "suhoor", "iftar", "snack"]);
export type MealSlot = z.infer<typeof MealSlot>;
/** Which meals the patient is offered. The doctor sets it: it names meals and says nothing about fasting. */
export const MealRhythm = z.enum(["usual", "ramadan"]);
export type MealRhythm = z.infer<typeof MealRhythm>;
export const SLOTS: Record<MealRhythm, MealSlot[]> = { usual: ["breakfast", "lunch", "dinner", "snack"], ramadan: ["iftar", "suhoor", "snack"] };

// ---------------------------------------------------------------- doctor's side

/**
 * What a doctor's limit can be on. Water is a goal only: meals do not count it. Fibre, sugars and sodium
 * are no longer offered on the doctor's screen but stay readable in older plans (salt = sodium x 2.5).
 */
export const GoalNutrient = z.enum(["kcal", "carbs", "protein", "fat", "fibre", "sugars", "salt", "sodium", "water"]);
export type GoalNutrient = z.infer<typeof GoalNutrient>;
/** "tsp": a level teaspoon (cuillère à café). "glass": a glass of water. */
export const GoalUnit = z.enum(["g", "mg", "kcal", "tsp", "L", "glass"]);
export type GoalUnit = z.infer<typeof GoalUnit>;
/** The units each limit may use. */
export const UNITS: Record<GoalNutrient, GoalUnit[]> = {
  kcal: ["kcal"], carbs: ["g"], protein: ["g"], fat: ["g"], fibre: ["g"], sugars: ["g"], salt: ["g", "tsp", "mg"], sodium: ["mg", "g"], water: ["L", "glass"],
};
/** A clock time, "07:30". */
export const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** One instruction from the doctor, shown as written. Amounts are per day and always carry their unit. */
export const Goal = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(["max", "min", "avoid", "prefer", "timing"]),
    text: z.string().trim().min(1).max(200),
    nutrient: GoalNutrient.optional(),
    amount: z.number().positive().max(10_000).optional(),
    unit: GoalUnit.optional(),
  })
  .superRefine((g, c) => {
    const fail = (message: string) => c.addIssue({ code: "custom", message });
    const limit = g.kind === "max" || g.kind === "min";
    if (limit && !(g.nutrient && g.amount !== undefined && g.unit)) fail("a limit needs a nutrient, an amount and a unit");
    if (!limit && (g.amount !== undefined || g.unit)) fail("only a limit has an amount");
    if (limit && g.nutrient && g.unit && !UNITS[g.nutrient].includes(g.unit)) fail("this unit does not go with this nutrient");
  });
export type Goal = z.infer<typeof Goal>;

/** A meal time set by the doctor, shown to the patient as written. */
export const MealTime = z.object({ slot: MealSlot, time: ClockTime });
export type MealTime = z.infer<typeof MealTime>;

/**
 * The doctor's whole plan: limits per day, general remarks in the doctor's own words, meal times.
 * A new one replaces the previous one; older ones stay in the journal.
 */
export const GoalsSet = z
  .object({
    goals: z.array(Goal).max(20),
    remarks: z.string().trim().max(1000).optional(),
    mealTimes: z.array(MealTime).max(6).optional(),
  })
  .refine((s) => new Set(s.goals.map((g) => g.id)).size === s.goals.length, "goal ids must be unique")
  .refine((s) => new Set(s.mealTimes?.map((m) => m.slot)).size === (s.mealTimes?.length ?? 0), "one time per meal");
export type GoalsSet = z.infer<typeof GoalsSet>;

export const Governorate = z.enum([
  "ariana", "beja", "ben-arous", "bizerte", "gabes", "gafsa", "jendouba", "kairouan", "kasserine", "kebili", "le-kef", "mahdia",
  "manouba", "medenine", "monastir", "nabeul", "sfax", "sidi-bouzid", "siliana", "sousse", "tataouine", "tozeur", "tunis", "zaghouan",
]);
export type Governorate = z.infer<typeof Governorate>;

/**
 * Doctor's settings for zone C. Weather cards are switched on with their module, not here. The doctor may set this
 * patient's own sun and heat thresholds; left empty, the med team's thresholds in weather.yaml apply (none yet).
 */
export const Settings = z.object({
  governorate: Governorate.nullable(),
  showNumbersToMinor: z.boolean(),
  mealRhythm: MealRhythm.default("usual"),
  uvIndexMax: z.number().int().min(1).max(15).nullable().default(null),
  heatMaxC: z.number().int().min(25).max(50).nullable().default(null),
});
export type Settings = z.infer<typeof Settings>;
export const DEFAULT_SETTINGS: Settings = { governorate: null, showNumbersToMinor: false, mealRhythm: "usual", uvIndexMax: null, heatMaxC: null };

/** A moment of the day chosen by the doctor, shown as written. Never a dose. */
export const Reminder = z.object({ id: z.string().uuid(), time: ClockTime, text: z.string().trim().min(1).max(120) });
export type Reminder = z.infer<typeof Reminder>;
export const RemindersSet = z
  .object({ reminders: z.array(Reminder).max(12) })
  .refine((s) => new Set(s.reminders.map((r) => r.id)).size === s.reminders.length, "reminder ids must be unique");
export type RemindersSet = z.infer<typeof RemindersSet>;

export const ReviewAnswer = z.enum(["no-change", "plan-updated", "consult-requested", "message"]);
export type ReviewAnswer = z.infer<typeof ReviewAnswer>;
export const ReviewResponse = z
  .object({
    from: z.string().datetime(),
    to: z.string().datetime(),
    answer: ReviewAnswer,
    message: z.string().trim().min(1).max(500).optional(),
  })
  .refine((r) => r.answer !== "message" || !!r.message, "a message needs a text");
export type ReviewResponse = z.infer<typeof ReviewResponse>;

// ---------------------------------------------------------------- patient's side

export const MealItem = z.union([
  z.object({ foodId: z.string().min(1).max(60), measure: Measure, count: z.number().min(0.25).max(20) }).strict(),
  /** A food missing from the list: recorded as written, its nutrients stay unknown. */
  z.object({ freeText: z.string().trim().min(1).max(80) }).strict(),
]);
export type MealItem = z.infer<typeof MealItem>;

/** A photo of a meal, compressed on the phone. Under the API's 1 MB request limit once in base64. */
export const PHOTO_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTO_MAX_BYTES = 600_000;
export const MealPhoto = z.object({
  mime: z.enum(PHOTO_MIME),
  dataBase64: z.string().min(16).max(Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export type MealPhoto = z.infer<typeof MealPhoto>;

const MealFields = z.object({
  eatenAt: z.string().datetime(),
  slot: MealSlot,
  items: z.array(MealItem).max(20),
  /** Eaten from the family plate: the portion is the patient's own estimate. */
  sharedPlate: z.boolean(),
  saltAddedAtTable: z.boolean(),
  /** The journal entry of the meal's photo (c.meal-photo), if the patient took one. */
  photoRef: z.string().uuid().nullable().optional(),
  /** The text was first written by the photo AI, then checked by the patient. */
  aiAssisted: z.boolean().optional(),
});
/** A meal is written, photographed, or both. */
const hasContent = (m: { items: unknown[]; photoRef?: string | null }) => m.items.length > 0 || !!m.photoRef;
export const MealInput = MealFields.refine(hasContent, "a meal needs a text or a photo");
export type MealInput = z.infer<typeof MealInput>;
/** No one reads the photo for the patient: the doctor looks at it. No AI. */
export const Meal = MealFields.extend({ photoRef: z.string().uuid().nullable(), verification: z.literal("unverified") }).refine(hasContent, "a meal needs a text or a photo");
export type Meal = z.infer<typeof Meal>;

/** The sports offered, then the kinds of activities noted before them (still read, no longer offered). */
export const SPORTS = ["walk", "run", "cycling", "swimming", "football", "gym", "yoga", "dance", "tennis"] as const;
export const ActivityKind = z.enum([...SPORTS, "housework", "sport", "other"]);
/** `name`: the activity in the patient's own words; `kind` files it (a known sport, else "other"). */
export const ActivityInput = z.object({ doneAt: z.string().datetime(), kind: ActivityKind, name: z.string().trim().min(1).max(40).optional(), minutes: z.number().int().min(1).max(600) });
export type ActivityInput = z.infer<typeof ActivityInput>;

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const ChecklistTick = z.object({ goalId: z.string().uuid(), day: Day, done: z.boolean() });
export type ChecklistTick = z.infer<typeof ChecklistTick>;
export const HygieneTick = z.object({ itemId: z.string().min(1).max(40), day: Day, done: z.boolean() });
export type HygieneTick = z.infer<typeof HygieneTick>;
export const ReminderTick = z.object({ reminderId: z.string().uuid(), day: Day, done: z.boolean() });
export type ReminderTick = z.infer<typeof ReminderTick>;

export const EnergyLevel = z.enum(["low", "medium", "high"]);
export const SleepLevel = z.enum(["poor", "fair", "well"]);
/** One per day: a later answer replaces the day's earlier one. */
export const EnergyInput = z.object({ day: Day, energy: EnergyLevel, sleep: SleepLevel });
export type EnergyInput = z.infer<typeof EnergyInput>;

/** A meal logged by mistake: it stays in the journal and stops being counted. */
export const MealCancel = z.object({ entryId: z.string().uuid() });
export type MealCancel = z.infer<typeof MealCancel>;

export const EntryTypes = {
  "c.meal": Meal,
  "c.meal-cancel": MealCancel,
  "c.meal-photo": MealPhoto,
  "c.activity": ActivityInput,
  "c.checklist-tick": ChecklistTick,
  "c.hygiene": HygieneTick,
  "c.energy": EnergyInput,
  "c.reminders-set": RemindersSet,
  "c.reminder-tick": ReminderTick,
  "c.goals-set": GoalsSet,
  "c.settings-set": Settings,
  "c.review-response": ReviewResponse,
} satisfies Record<`c.${string}`, z.ZodTypeAny>;

// ---------------------------------------------------------------- API responses

export interface Range {
  low: number;
  high: number;
}
export interface Totals {
  mealsLogged: number;
  /** Foods whose nutrients are unknown (free text): totals are incomplete when above 0. */
  unknownItems: number;
  nutrients: Record<Nutrient, Range>;
  /** Nutrients for which at least one food eaten has no value. */
  incomplete: Nutrient[];
  /** Portions per known salt source. Salt used while cooking is never known. */
  saltSources: Partial<Record<SaltSource, number>>;
  /** Meals with salt added at the table. */
  saltAddedAtTable: number;
}
export interface FoodOption {
  id: string;
  name: LocalText;
  measures: Measure[];
  /** Offered first, and alone on the children's version. */
  simple: boolean;
  /** Heading it is listed under (bread, fruit, dish...). */
  group: string;
}
export interface LastReview {
  at: string;
  answer: ReviewAnswer;
  message?: string;
}
/**
 * What the doctor said about the diet, newest first: each answer to a review, and each new plan
 * with its remarks. Shown to the patient as a log that stays.
 */
export interface DoctorNote {
  at: string;
  kind: ReviewAnswer | "plan";
  /** The doctor's own words: the review message, or the plan's remarks. */
  message?: string;
}
export interface GoalsResponse {
  goals: Goal[];
  /** The doctor's general remarks, as written. */
  remarks: string | null;
  mealTimes: MealTime[];
  /** When the doctor last saved the plan. */
  updatedAt: string | null;
  lastReview: LastReview | null;
}
export interface TodayResponse {
  day: string;
  numbersVisible: boolean;
  mealsLogged: number;
  totals: Totals | null;
  goals: Goal[];
  lastReview: LastReview | null;
}
export interface MealRecord extends Meal {
  entryId: string;
}
export interface ChecklistResponse {
  day: string;
  items: { goal: Goal; done: boolean }[];
}
export interface HygieneResponse {
  day: string;
  /** `week`: the days of the last seven, today included, on which the item is ticked. */
  items: { id: string; name: LocalText; done: boolean; week: string[] }[];
}
export interface AlarmsResponse {
  day: string;
  /** In time order. */
  reminders: { reminder: Reminder; done: boolean }[];
}
/** What the AI saw on a meal photo. "off": no AI on this server; "unavailable": it failed, the patient types. */
export interface MealRecognition {
  status: "ok" | "off" | "unavailable";
  items: string[];
}
/** Why a tip is shown: the patient's profile, their week's activity, or one of the doctor's goals. */
export type AdviceReason = { profile: string } | { weekMinutes: number } | { goal: GoalNutrient };
export interface AdviceTip {
  id: string;
  text: LocalText;
  because: AdviceReason;
}
export interface EnergyResponse {
  day: string;
  /** The day before: a forgotten answer can still be given. */
  yesterday: string;
  /** Latest days first, at most 7. */
  recent: EnergyInput[];
  tips: LocalText[];
}
/** Foods holding the most of a nutrient the doctor named, per usual portion. From the food table only. */
export interface FoodList {
  nutrient: Nutrient;
  /** Most first. `amount` is null when the patient's age band gets no numbers. */
  foods: { id: string; name: LocalText; measure: Measure; amount: Range | null }[];
}
export interface WeekDay {
  day: string;
  meals: number;
  activityMinutes: number;
  goalsDone: number;
}
export interface WeatherResponse {
  status: "card" | "none" | "no-location" | "not-configured" | "unavailable";
  kinds: ("uv" | "heat")[];
  advice: LocalText[];
  /** The forecast is a fixed demo value (ZONE_C_DEMO_WEATHER), said on screen. */
  simulated?: boolean;
}
export interface ReviewLine {
  text: string;
  sources: { id: string; at: string }[];
}
export interface ReviewMeal {
  entryId: string;
  at: string;
  slot: MealSlot;
  sharedPlate: boolean;
  foods: string[];
  /** The meal photo to show on request (c.meal-photo entry), or null. */
  photoId: string | null;
  /** The patient started from what the photo AI named, then checked it. */
  aiAssisted: boolean;
  carbs: Range;
  /** False when a food of the meal has no carb value: the range is then too low. */
  carbsComplete: boolean;
}
export interface GlucosePoint {
  entryId: string;
  at: string;
  valueMgDl: number;
  /** As the patient entered it in zone A. */
  minutesAfterMeal: number | null;
  /** The logged meal it follows, when one was eaten at that time (within 45 min). */
  meal: { entryId: string; slot: MealSlot; carbs: Range; carbsComplete: boolean } | null;
}
/** What was noted on one day, side by side. Nothing is compared or scored. */
export interface ReviewDay {
  day: string;
  meals: ReviewMeal[];
  glucose: GlucosePoint[];
  activityMinutes: number;
  energy: Pick<EnergyInput, "energy" | "sleep"> | null;
  symptoms: { at: string; text: string; value: number; max: number | null }[];
  goalsDone: number;
  goalsAnswered: number;
  remindersDone: number;
  hygieneDone: number;
}
export interface ReviewData {
  from: string;
  to: string;
  mealsLogged: number;
  lines: ReviewLine[];
  meals: ReviewMeal[];
  glucose: GlucosePoint[];
  days: ReviewDay[];
  lastReview: LastReview | null;
}
