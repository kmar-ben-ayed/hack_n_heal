import { z } from "zod";

/**
 * Glucose readings (module a.glucose-postprandial), journal entry "a.glucose-reading".
 * Stored in mg/dL; the patient may type g/L (common in Tunisia: 1,20 g/L = 120 mg/dL).
 * The app records and shows readings; it never says whether a value is good or bad. Alert levels
 * come only from the doctor's thresholds through core/safety.
 */

export const GLUCOSE_ENTRY_TYPE = "a.glucose-reading";
export const GLUCOSE_MODULE = "a.glucose-postprandial";

/** Physically plausible meter range; outside it the reading is refused as a typing mistake. */
export const GLUCOSE_MIN_MGDL = 20;
export const GLUCOSE_MAX_MGDL = 600;

export const GlucoseContext = z.enum(["after-meal", "fasting", "before-meal", "bedtime", "night", "other"]);
export type GlucoseContext = z.infer<typeof GlucoseContext>;

export const Meal = z.enum(["breakfast", "lunch", "dinner", "snack"]);
export type Meal = z.infer<typeof Meal>;

export const GlucoseReadingInput = z
  .object({
    valueMgDl: z.number().int().min(GLUCOSE_MIN_MGDL).max(GLUCOSE_MAX_MGDL),
    /** When the patient measured (may be earlier than when they sent it). */
    measuredAt: z.string().datetime(),
    context: GlucoseContext,
    /** After a meal: how long after (minutes). */
    minutesAfterMeal: z.number().int().min(0).max(360).optional(),
    meal: Meal.optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((r) => r.context !== "after-meal" || r.minutesAfterMeal !== undefined, { message: "after a meal, say how long after", path: ["minutesAfterMeal"] });
export type GlucoseReadingInput = z.infer<typeof GlucoseReadingInput>;

export interface GlucoseReading extends GlucoseReadingInput {
  entryId: string;
  submittedAt: string;
}

/** mg/dL from what the patient typed. g/L uses a comma or dot: "1,2" -> 120. Null when not a number. */
export function toMgDl(raw: string, unit: "mg/dL" | "g/L"): number | null {
  const n = Number(raw.replace(",", ".").trim());
  if (!raw.trim() || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(unit === "g/L" ? n * 100 : n);
}

export const formatGL = (mgdl: number) => (mgdl / 100).toFixed(2).replace(".", ",");

export const CONTEXT_FR: Record<GlucoseContext, string> = {
  "after-meal": "après repas",
  fasting: "à jeun",
  "before-meal": "avant repas",
  bedtime: "au coucher",
  night: "la nuit",
  other: "autre moment",
};
export const MEAL_FR: Record<Meal, string> = { breakfast: "petit-déjeuner", lunch: "déjeuner", dinner: "dîner", snack: "collation" };

/** How a reading reads for the doctor: value, context, meal, delay. Facts only. */
export function describeReadingFr(r: GlucoseReadingInput): string {
  const parts = [`${r.valueMgDl} mg/dL (${formatGL(r.valueMgDl)} g/L)`, CONTEXT_FR[r.context]];
  if (r.context === "after-meal" && r.minutesAfterMeal !== undefined) parts.push(`${r.minutesAfterMeal} min après ${r.meal ? `le ${MEAL_FR[r.meal]}` : "le repas"}`);
  else if (r.meal) parts.push(MEAL_FR[r.meal]);
  return parts.join(" · ");
}
