import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { JournalEntry, SummaryItem, type PatientId } from "@hk/contracts";
import { makeEntry } from "@hk/journal";
import { Goal, GoalsSet, Nutrient, type MealInput } from "../contracts.js";
import { dayOf, daysIn } from "../domain/day.js";
import { buildFoodTable, foodOptions } from "../domain/foods.js";
import { reviewLines, summarize, summaryTextFr } from "../domain/summary.js";
import { formatRange, totalsOf } from "../domain/totals.js";
import { goalAmount } from "../domain/units.js";
import { numbersVisible } from "../domain/visibility.js";
import { weatherCard } from "../domain/weather.js";
import strings from "../i18n/strings.json";
import { loadNutritionContent } from "../server/content.js";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;

const per100 = { kcal: 100, carbs: 50, protein: 10, fat: 1, fibre: 2, sugars: null, salt: 1 };
const table = buildFoodTable(
  {
    foods: [
      { id: "bread", name: { fr: "Pain" }, group: "bread", per100, measures: { piece: 50 }, saltSource: "bread" },
      { id: "oil", name: { fr: "Huile" }, group: "fat", per100: { ...per100, carbs: 0 }, measures: { tablespoon: 10 } },
    ],
  },
  {
    uncertainty_pct: { food: 20, dish: 40 },
    dishes: [{ id: "soup", name: { fr: "Soupe" }, measures: { bowl: 1 }, ingredients: [{ food: "bread", grams: 100 }, { food: "oil", grams: 10 }] }],
  },
);
const meal = (over: Partial<MealInput> = {}): MealInput => ({
  eatenAt: "2026-12-01T12:00:00.000Z",
  slot: "lunch",
  items: [{ foodId: "bread", measure: "piece", count: 2 }],
  sharedPlate: false,
  saltAddedAtTable: false,
  ...over,
});

describe("units", () => {
  it("turns a sodium limit into salt, in grams, whatever the unit", () => {
    const g = (over: object) => Goal.parse({ id: id(1), kind: "max", text: "x", nutrient: "sodium", amount: 2, unit: "g", ...over });
    expect(goalAmount(g({}))).toEqual({ nutrient: "salt", amount: 5 });
    expect(goalAmount(g({ amount: 2000, unit: "mg" }))).toEqual({ nutrient: "salt", amount: 5 });
    expect(goalAmount(g({ nutrient: "salt", amount: 5 }))).toEqual({ nutrient: "salt", amount: 5 });
  });
  it("uses Tunisian days", () => {
    expect(dayOf("2026-12-01T23:30:00.000Z")).toBe("2026-12-02");
    expect(daysIn("2026-11-25T23:00:00.000Z", "2026-12-02T22:59:59.000Z")).toBe(7);
  });
});

describe("goals", () => {
  const ok = (g: object) => Goal.safeParse({ id: id(1), text: "x", ...g }).success;
  it("a limit always has a nutrient, an amount and a unit", () => {
    expect(ok({ kind: "max", nutrient: "salt", amount: 5, unit: "g" })).toBe(true);
    expect(ok({ kind: "max", nutrient: "salt", amount: 5 })).toBe(false);
    expect(ok({ kind: "max", nutrient: "kcal", amount: 1800, unit: "g" })).toBe(false);
    expect(ok({ kind: "min", nutrient: "protein", amount: 60, unit: "kcal" })).toBe(false);
  });
  it("advice in words needs no number", () => {
    expect(ok({ kind: "avoid" })).toBe(true);
    expect(ok({ kind: "timing", amount: 3, unit: "g" })).toBe(false);
  });
  it("ids are unique", () => {
    const g = { id: id(1), kind: "avoid", text: "x" };
    expect(GoalsSet.safeParse({ goals: [g, g] }).success).toBe(false);
  });
});

describe("totals", () => {
  it("are ranges, wider for dishes than for single foods", () => {
    expect(totalsOf([meal()], table).nutrients.carbs).toEqual({ low: 40, high: 60 });
    const soup = totalsOf([meal({ items: [{ foodId: "soup", measure: "bowl", count: 1 }] })], table).nutrients.carbs;
    expect(soup).toEqual({ low: 30, high: 70 });
  });
  it("never count an unknown food or a missing value as zero", () => {
    expect(totalsOf([meal()], table).incomplete).toEqual(["sugars"]);
    const t = totalsOf([meal({ items: [{ freeText: "plat de tante" }] })], table);
    expect(t.unknownItems).toBe(1);
    expect(t.incomplete).toEqual(Nutrient.options);
  });
  it("count salt sources, not grams of cooking salt", () => {
    const t = totalsOf([meal({ saltAddedAtTable: true })], table);
    expect(t.saltSources).toEqual({ bread: 2 });
    expect(t.saltAddedAtTable).toBe(1);
  });
  it("read well", () => {
    expect(formatRange({ low: 45.4, high: 79.6 })).toBe("45–80");
    expect(formatRange({ low: 0.5, high: 0.75 })).toBe("0,5–0,8");
  });
  it("refuse a dish made of an unknown food", () => {
    expect(() => buildFoodTable({ foods: [] }, { uncertainty_pct: { food: 1, dish: 1 }, dishes: [{ id: "d", name: { fr: "d" }, measures: {}, ingredients: [{ food: "?", grams: 1 }] }] })).toThrow("unknown food");
  });
});

describe("children and teens", () => {
  it("see no numbers unless the doctor allows it", () => {
    const off = { governorate: null, showNumbersToMinor: false };
    expect(["child", "teen", "adult", "senior"].map((a) => numbersVisible(a as "child", off))).toEqual([false, false, true, true]);
    expect(numbersVisible("teen", { ...off, showNumbersToMinor: true })).toBe(true);
  });
});

describe("weather card", () => {
  const content = { thresholds: { uv_index_max: 6, temperature_max_c: 35 }, cards: { uv: [{ fr: "uv" }], heat: [{ fr: "heat" }] } };
  const hot = { uv: 9, tempMax: 40 };
  it("is one card, only for the modules the doctor switched on", () => {
    expect(weatherCard(hot, ["c.uv-reminder"], ["lupus"], content).kinds).toEqual(["uv"]);
    expect(weatherCard(hot, ["c.uv-reminder", "c.weather"], ["lupus", "diabetes-t2"], content)).toMatchObject({ status: "card", kinds: ["uv", "heat"] });
    expect(weatherCard(hot, [], ["lupus"], content).status).toBe("not-configured");
    expect(weatherCard(hot, ["c.weather"], ["lupus"], content).status).toBe("not-configured");
    expect(weatherCard({ uv: 2, tempMax: 20 }, ["c.uv-reminder"], ["lupus"], content).status).toBe("none");
  });
  it("shows nothing while the med team has not set a threshold", () => {
    const unset = { ...content, thresholds: { uv_index_max: null, temperature_max_c: null } };
    expect(weatherCard(hot, ["c.uv-reminder", "c.weather"], ["lupus", "diabetes-t1"], unset).status).toBe("not-configured");
  });
  it("uses this patient's thresholds when the doctor set them, else the med team's", () => {
    const unset = { ...content, thresholds: { uv_index_max: null, temperature_max_c: null } };
    expect(weatherCard({ uv: 7, tempMax: 30 }, ["c.uv-reminder"], ["lupus"], unset, { uvIndexMax: 7, heatMaxC: null })).toMatchObject({ status: "card", kinds: ["uv"] });
    expect(weatherCard({ uv: 6, tempMax: 30 }, ["c.uv-reminder"], ["lupus"], unset, { uvIndexMax: 7, heatMaxC: null }).status).toBe("none");
    // The doctor's value wins over the med team's, both ways.
    expect(weatherCard({ uv: 7, tempMax: 30 }, ["c.uv-reminder"], ["lupus"], content, { uvIndexMax: 8, heatMaxC: null }).status).toBe("none");
    expect(weatherCard({ uv: 3, tempMax: 30 }, ["c.uv-reminder"], ["lupus"], content, { uvIndexMax: 3, heatMaxC: null }).status).toBe("card");
    // A heat threshold does nothing for a patient without diabetes.
    expect(weatherCard(hot, ["c.weather"], ["lupus"], unset, { uvIndexMax: null, heatMaxC: 30 }).status).toBe("not-configured");
  });
});

describe("summary", () => {
  const period = { from: "2026-11-30T23:00:00.000Z", to: "2026-12-01T22:59:59.000Z" };
  const entry = (type: string, payload: object) => makeEntry({ patientId, zone: "zone-c", type, payload: payload as Record<string, unknown> }, () => new Date("2026-12-01T13:00:00.000Z"));
  const mealEntry = (over: Partial<MealInput> = {}) => entry("c.meal", { ...meal(over), photoRef: null, verification: "unverified" });
  const goal: Goal = { id: id(1), kind: "avoid", text: "Éviter les boissons sucrées" };

  it("says how much was logged, counting a slot once a day", () => {
    const items = summarize([mealEntry(), mealEntry(), mealEntry({ slot: "snack" })], [], period, table);
    expect(items.find((i) => i.messageKey === "c.summary.meals")?.params).toEqual({ logged: 1, expected: 3 });
  });
  it("gives no intake line without its coverage line", () => {
    const keys = summarize([mealEntry()], [], period, table).map((i) => i.messageKey);
    expect(keys).toContain("c.summary.carbs");
    expect(keys).toContain("c.summary.meals");
    expect(summarize([], [goal], period, table)).toEqual([]);
  });
  it("leaves out meals without a carb value and says so", () => {
    const line = summarize([mealEntry(), mealEntry({ items: [{ freeText: "gâteau" }] })], [], period, table).find((i) => i.messageKey === "c.summary.carbs")!;
    expect(summaryTextFr(line)).toContain("1 chiffrés sur 2 notés");
  });
  it("keeps the last tick of the day", () => {
    const tick = (done: boolean) => entry("c.checklist-tick", { goalId: goal.id, day: "2026-12-01", done });
    const line = summarize([tick(true), tick(false)], [goal], period, table)[0]!;
    expect(line.params).toMatchObject({ done: 0, answered: 1, days: 1 });
  });
  it("every line cites its entries and fits the shared contract", () => {
    const entries: JournalEntry[] = [mealEntry({ saltAddedAtTable: true }), entry("c.activity", { doneAt: "2026-12-01T10:00:00.000Z", kind: "walk", minutes: 20 }), entry("c.checklist-tick", { goalId: goal.id, day: "2026-12-01", done: true })];
    const items = summarize(entries, [goal], period, table);
    expect(items).toHaveLength(5);
    items.forEach((i) => SummaryItem.parse(i));
    for (const line of reviewLines(items, entries)) for (const src of line.sources) expect(src.at).not.toBe("");
  });
});

describe("content and strings", () => {
  it("the nutrition files load", () => {
    expect(loadNutritionContent().foods.size).toBe(61);
    expect(foodOptions(loadNutritionContent().foods)[0]!.id).toBe("brik-egg");
  });
  it("Arabic has every French string", () => {
    expect(Object.keys(strings.ar).sort()).toEqual(Object.keys(strings.fr).sort());
  });
  it("contain no banned phrase", () => {
    const file = new URL("../../../core/safety/rules/banned-phrases.yaml", import.meta.url);
    const banned = Object.values((parse(readFileSync(file, "utf8")) as { phrases: Record<string, string[]> }).phrases).flat();
    const texts = JSON.stringify(strings).toLowerCase();
    expect(banned.filter((b) => texts.includes(b.toLowerCase()))).toEqual([]);
  });
});
