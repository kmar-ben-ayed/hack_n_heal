import type { FoodList, Goal, Measure, Nutrient } from "../contracts.js";
import type { FoodTable } from "./foods.js";
import { totalsOf } from "./totals.js";

/** How many foods one list shows. */
export const LIST_SIZE = 8;

/** The nutrients a doctor's goal names, in the units of the food table (sodium is counted as salt). */
export function goalNutrients(goals: readonly Goal[]): Nutrient[] {
  const out = new Set<Nutrient>();
  for (const g of goals) {
    // Water is not in the food table: it gets no list.
    if (!g.nutrient || g.nutrient === "water") continue;
    out.add(g.nutrient === "sodium" ? "salt" : g.nutrient);
  }
  return [...out];
}

/**
 * The doctor's diet advice turned into Tunisian foods: for each nutrient a goal names, the foods of the
 * table that hold the most of it in one usual portion (their first measure), as the same ranges as the
 * meal totals. Facts from the food table only: no food is called good or bad, nothing is compared to
 * the patient's meals. A food with no value for the nutrient is left out, never counted as zero.
 * Calories get no list: they are never shown alone.
 */
export function foodLists(goals: readonly Goal[], table: FoodTable, size = LIST_SIZE): FoodList[] {
  return goalNutrients(goals)
    .filter((n) => n !== "kcal")
    .map((nutrient) => {
      const rows = [...table.values()].flatMap((f) => {
        const measure = Object.keys(f.measures)[0] as Measure | undefined;
        if (!measure) return [];
        const t = totalsOf([{ eatenAt: "1970-01-01T00:00:00.000Z", slot: "lunch", items: [{ foodId: f.id, measure, count: 1 }], sharedPlate: false, saltAddedAtTable: false }], table);
        if (t.incomplete.includes(nutrient)) return [];
        const amount = t.nutrients[nutrient];
        return amount.high > 0 ? [{ id: f.id, name: f.name, measure, amount }] : [];
      });
      rows.sort((a, b) => b.amount.high - a.amount.high || a.id.localeCompare(b.id));
      return { nutrient, foods: rows.slice(0, size) };
    })
    .filter((l) => l.foods.length > 0);
}
