import type { Goal, Nutrient } from "../contracts.js";

export const SALT_PER_SODIUM = 2.5;
export const sodiumToSalt = (sodium: number) => sodium * SALT_PER_SODIUM;

/** A doctor's limit in the units totals use: grams (salt for sodium) or kcal. Null when it is not a limit. */
export function goalAmount(g: Goal): { nutrient: Nutrient; amount: number } | null {
  if (!g.nutrient || g.amount === undefined || !g.unit) return null;
  const amount = g.unit === "mg" ? g.amount / 1000 : g.amount;
  return g.nutrient === "sodium" ? { nutrient: "salt", amount: sodiumToSalt(amount) } : { nutrient: g.nutrient, amount };
}
