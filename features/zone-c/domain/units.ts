import type { Goal, Nutrient } from "../contracts.js";

export const SALT_PER_SODIUM = 2.5;
export const sodiumToSalt = (sodium: number) => sodium * SALT_PER_SODIUM;
/**
 * Grams of salt in a level teaspoon (cuillère à café). WHO: "less than 5 g of salt (just under a
 * teaspoon) per day". Draft value, to validate with the med team.
 */
export const SALT_G_PER_TEASPOON = 5;

/**
 * A doctor's limit in the units totals use: grams (salt for sodium, teaspoons of salt as grams) or kcal.
 * Null when it is not a limit, or when meals do not count it (water).
 */
export function goalAmount(g: Goal): { nutrient: Nutrient; amount: number } | null {
  if (!g.nutrient || g.amount === undefined || !g.unit || g.nutrient === "water") return null;
  const amount = g.unit === "mg" ? g.amount / 1000 : g.unit === "tsp" ? g.amount * SALT_G_PER_TEASPOON : g.amount;
  return g.nutrient === "sodium" ? { nutrient: "salt", amount: sodiumToSalt(amount) } : { nutrient: g.nutrient, amount };
}
