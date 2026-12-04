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
/** data/clinical/tips/lifestyle.yaml: a tip for some profiles, some only when little activity was noted. */
const LifestyleFile = z.object({
  tips: z.array(z.object({ id: z.string(), profiles: z.array(DiseaseProfile).optional(), lowActivity: z.boolean().optional(), text: LocalText })),
});

export interface NutritionContent {
  foods: FoodTable;
  weather: WeatherFile;
  hygiene: z.infer<typeof HygieneFile>["items"];
  tips: z.infer<typeof TipsFile>["tips"];
  fatigue: z.infer<typeof FatigueFile>["tips"];
  lifestyle: z.infer<typeof LifestyleFile>["tips"];
}

/** Reads and validates data/clinical/nutrition. */
export function loadNutritionContent({ root = NUTRITION_ROOT } = {}): NutritionContent {
  const read = <T>(file: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, empty: T): T => {
    const doc: unknown = parse(readFileSync(join(root, file), "utf8"));
    const r = schema.safeParse(doc);
    if (!r.success) throw new Error(`${file}: ${r.error.message}`);
    return r.data;
  };
  const foodFile = read("foods.yaml", FoodFile, { foods: [] });
  const dishFile = read("dishes.yaml", DishFile, { uncertainty_pct: { food: 0, dish: 0 }, dishes: [] });
  return {
    foods: buildFoodTable(foodFile, dishFile),
    weather: read("weather.yaml", WeatherFile, { thresholds: { uv_index_max: null, temperature_max_c: null }, cards: { uv: [], heat: [] } }),
    hygiene: read("hygiene.yaml", HygieneFile, { items: [] }).items,
    tips: read("tips.yaml", TipsFile, { tips: [] }).tips,
    fatigue: read("../tips/fatigue.yaml", FatigueFile, { tips: [] }).tips,
    lifestyle: read("../tips/lifestyle.yaml", LifestyleFile, { tips: [] }).tips,
  };
}
