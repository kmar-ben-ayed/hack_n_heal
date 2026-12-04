import { Nutrient, type MealInput, type Range, type SaltSource, type Totals } from "../contracts.js";
import type { FoodTable } from "./foods.js";

/**
 * Adds up meals as ranges. An unknown food or a missing value is reported, never counted as zero.
 * Salt covers only the foods themselves: salt used in cooking or at the table has no amount.
 */
export function totalsOf(meals: readonly MealInput[], table: FoodTable): Totals {
  const nutrients = Object.fromEntries(Nutrient.options.map((n) => [n, { low: 0, high: 0 }])) as Record<Nutrient, Range>;
  const incomplete = new Set<Nutrient>();
  const saltSources: Totals["saltSources"] = {};
  let unknownItems = 0;

  // A meal with only a photo: what it holds is not known.
  const photoOnly = meals.filter((m) => m.items.length === 0).length;
  if (photoOnly > 0) {
    unknownItems += photoOnly;
    Nutrient.options.forEach((n) => incomplete.add(n));
  }
  for (const { item, shared } of meals.flatMap((m) => m.items.map((item) => ({ item, shared: m.sharedPlate })))) {
    const food = "freeText" in item ? undefined : table.get(item.foodId);
    const amount = "freeText" in item ? undefined : food?.measures[item.measure];
    if ("freeText" in item || !food || !amount) {
      unknownItems++;
      Nutrient.options.forEach((n) => incomplete.add(n));
      continue;
    }
    for (const n of Nutrient.options) {
      const v = amount.nutrients[n];
      if (v === null) {
        incomplete.add(n);
        continue;
      }
      // The patient's own share of a family plate is less certain than a plate of their own.
      const u = Math.min(0.9, food.uncertainty + (shared ? food.sharedPlate : 0));
      nutrients[n].low += v * item.count * (1 - u);
      nutrients[n].high += v * item.count * (1 + u);
    }
    for (const [source, k] of Object.entries(amount.saltSources) as [SaltSource, number][])
      saltSources[source] = (saltSources[source] ?? 0) + k * item.count;
  }

  return {
    mealsLogged: meals.length,
    unknownItems,
    nutrients,
    incomplete: [...incomplete],
    saltSources,
    saltAddedAtTable: meals.filter((m) => m.saltAddedAtTable).length,
  };
}

/** "45–80". One decimal under 10, so that small salt amounts stay readable. */
export function formatRange({ low, high }: Range): string {
  const f = (n: number) => (high < 10 ? n.toFixed(1).replace(".", ",") : String(Math.round(n)));
  return f(low) === f(high) ? f(low) : `${f(low)}–${f(high)}`;
}
