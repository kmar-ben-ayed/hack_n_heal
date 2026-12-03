import { z } from "zod";
import { LocalText, Measure, Nutrient, SaltSource, type FoodOption, type MealItem } from "../contracts.js";

const value = z.number().min(0).nullable();
const Per100 = z.object({ kcal: value, carbs: value, protein: value, fat: value, fibre: value, sugars: value, salt: value });
const Measures = z.record(Measure, z.number().positive());

/** data/clinical/nutrition/foods.yaml: `measures` in grams. */
export const FoodFile = z.object({
  foods: z.array(
    z.object({ id: z.string(), name: LocalText, group: z.string(), per100: Per100, measures: Measures, saltSource: SaltSource.optional(), simple: z.boolean().optional() }),
  ),
});
export type FoodFile = z.infer<typeof FoodFile>;

/** data/clinical/nutrition/dishes.yaml: `measures` in portions of the recipe. */
export const DishFile = z.object({
  uncertainty_pct: z.object({ food: z.number().min(0).max(90), dish: z.number().min(0).max(90), shared_plate: z.number().min(0).max(50).optional() }),
  dishes: z.array(
    z.object({
      id: z.string(),
      name: LocalText,
      measures: Measures,
      simple: z.boolean().optional(),
      ingredients: z.array(z.object({ food: z.string(), grams: z.number().positive() })).min(1),
    }),
  ),
});
export type DishFile = z.infer<typeof DishFile>;

type Nutrients = Record<Nutrient, number | null>;

/** What one measure contains. A null nutrient is not known, never zero. */
export interface Amount {
  nutrients: Nutrients;
  saltSources: Partial<Record<SaltSource, number>>;
}
export interface Food {
  id: string;
  name: LocalText;
  simple: boolean;
  /** A prepared dish, listed first. */
  dish: boolean;
  /** Heading it is listed under: the food file group, or "dish" for home dishes. */
  group: string;
  /** Share by which a portion may be off, e.g. 0.2. */
  uncertainty: number;
  /** Added to `uncertainty` when the meal came from the family plate. */
  sharedPlate: number;
  measures: Partial<Record<Measure, Amount>>;
}
export type FoodTable = ReadonlyMap<string, Food>;

const mapNutrients = (f: (n: Nutrient) => number | null) => Object.fromEntries(Nutrient.options.map((n) => [n, f(n)])) as Nutrients;
const times = (v: number | null, k: number) => (v === null ? null : v * k);

/** Builds the table; throws when a dish names an unknown food or an id is used twice. */
export function buildFoodTable(foodFile: FoodFile, dishFile: DishFile): FoodTable {
  const rows = new Map(foodFile.foods.map((f) => [f.id, f]));
  const table = new Map<string, Food>();
  const add = (f: Omit<Food, "measures">, measures: Partial<Record<Measure, number>>, amount: (size: number) => Amount) => {
    if (table.has(f.id)) throw new Error(`duplicate food id: ${f.id}`);
    table.set(f.id, { ...f, measures: Object.fromEntries(Object.entries(measures).map(([m, size]) => [m, amount(size)])) });
  };

  const sharedPlate = (dishFile.uncertainty_pct.shared_plate ?? 0) / 100;
  for (const f of foodFile.foods) {
    // Ready-made dishes in the table vary from kitchen to kitchen as much as our own recipes.
    const dish = f.group === "dish";
    const uncertainty = dishFile.uncertainty_pct[dish ? "dish" : "food"] / 100;
    add({ id: f.id, name: f.name, simple: !!f.simple, dish, group: f.group, uncertainty, sharedPlate }, f.measures, (grams) => ({
      nutrients: mapNutrients((n) => times(f.per100[n], grams / 100)),
      saltSources: f.saltSource ? { [f.saltSource]: 1 } : {},
    }));
  }

  for (const d of dishFile.dishes) {
    const saltSources: Amount["saltSources"] = {};
    const parts = d.ingredients.map(({ food, grams }) => {
      const row = rows.get(food);
      if (!row) throw new Error(`dish ${d.id}: unknown food ${food}`);
      if (row.saltSource) saltSources[row.saltSource] = (saltSources[row.saltSource] ?? 0) + 1;
      return { row, grams };
    });
    const nutrients = mapNutrients((n) =>
      parts.reduce<number | null>((sum, { row, grams }) => {
        const v = times(row.per100[n], grams / 100);
        return sum === null || v === null ? null : sum + v;
      }, 0),
    );
    add({ id: d.id, name: d.name, simple: !!d.simple, dish: true, group: "dish", uncertainty: dishFile.uncertainty_pct.dish / 100, sharedPlate }, d.measures, (portions) => ({
      nutrients: mapNutrients((n) => times(nutrients[n], portions)),
      saltSources,
    }));
  }
  return table;
}

export const foodOptions = (t: FoodTable): FoodOption[] =>
  [...t.values()].sort((a, b) => Number(b.dish) - Number(a.dish)).map((f) => ({ id: f.id, name: f.name, simple: f.simple, group: f.group, measures: Object.keys(f.measures) as Measure[] }));

/** False when the food, or that measure of it, is not in the table. Free text is always accepted. */
export const isKnownItem = (t: FoodTable, i: MealItem) => "freeText" in i || !!t.get(i.foodId)?.measures[i.measure];
