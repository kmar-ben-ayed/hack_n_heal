import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";
import { DiseaseProfile } from "@hk/contracts";
import { GoalNutrient, LocalText } from "../contracts.js";
import { buildFoodTable, DishFile, FoodFile, type FoodTable } from "../domain/foods.js";
import { WeatherFile } from "../domain/weather.js";

/** data/clinical/nutrition at the repository root. The fatigue tips are next to it, in data/clinical/tips. */
export const NUTRITION_ROOT = fileURLToPath(new URL("../../../data/clinical/nutrition/", import.meta.url));

const HygieneFile = z.object({ items: z.array(z.object({ id: z.string(), profiles: z.array(DiseaseProfile).optional(), name: LocalText })) });
const TipsFile = z.object({ tips: z.array(z.object({ id: z.string(), nutrients: z.array(GoalNutrient).min(1), text: LocalText })) });

const FatigueFile = z.object({ tips: z.array(z.object({ id: z.string(), profiles: z.array(DiseaseProfile).optional(), text: LocalText })) });

export interface NutritionContent {
  foods: FoodTable;
  weather: WeatherFile;
  hygiene: z.infer<typeof HygieneFile>["items"];
  tips: z.infer<typeof TipsFile>["tips"];
  fatigue: z.infer<typeof FatigueFile>["tips"];
}

/**
 * Reads and validates data/clinical/nutrition. With `reviewedOnly` (demo build), a file the med
 * student has not marked `reviewed` counts as empty.
 */
export function loadNutritionContent({ root = NUTRITION_ROOT, reviewedOnly = false } = {}): NutritionContent {
  const read = <T>(file: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, empty: T): T => {
    const doc: unknown = parse(readFileSync(join(root, file), "utf8"));
    const { status } = z.object({ status: z.enum(["draft", "reviewed"]) }).parse(doc);
    if (reviewedOnly && status !== "reviewed") return empty;
    const r = schema.safeParse(doc);
    if (!r.success) throw new Error(`${file}: ${r.error.message}`);
    return r.data;
  };
  const foodFile = read("foods.yaml", FoodFile, { foods: [] });
  const dishFile = read("dishes.yaml", DishFile, { uncertainty_pct: { food: 0, dish: 0 }, dishes: [] });
  // Uncertainty and recipes come from dishes.yaml: foods without it would look more precise than they are.
  const usable = !reviewedOnly || (foodFile.foods.length > 0 && dishFile.dishes.length > 0);
  return {
    foods: usable ? buildFoodTable(foodFile, dishFile) : new Map(),
    weather: read("weather.yaml", WeatherFile, { thresholds: { uv_index_max: null, temperature_max_c: null }, cards: { uv: [], heat: [] } }),
    hygiene: read("hygiene.yaml", HygieneFile, { items: [] }).items,
    tips: read("tips.yaml", TipsFile, { tips: [] }).tips,
    fatigue: read("../tips/fatigue.yaml", FatigueFile, { tips: [] }).tips,
  };
}
