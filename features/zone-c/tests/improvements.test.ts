import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { createTestDb } from "@hk/db/testing";
import { makeEntry } from "@hk/journal";
import type { ReviewData, ReviewMeal } from "../contracts.js";
import { atTunisianHour, dayBefore, periodStart } from "../domain/day.js";
import { buildFoodTable, foodOptions } from "../domain/foods.js";
import { pairWithMeal } from "../domain/timeline.js";
import { totalsOf } from "../domain/totals.js";
import strings from "../i18n/strings.json";
import { createZoneCRouter, loadNutritionContent } from "../server/index.js";

const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const ALL: ModuleId[] = ["c.doctor-goals", "c.meal-log", "c.calories-needs", "c.hygiene", "c.alarms", "c.fatigue-tips"];
const NOW = new Date("2026-12-02T12:00:00.000Z");
const period = "from=2026-11-25T23:00:00.000Z&to=2026-12-02T22:59:59.000Z";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup() {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await setModules(t.db, patientId, ALL);
  const services = createZoneServices(t.db);
  const app = Fastify();
  await app.register(createZoneCRouter({ content: loadNutritionContent(), now: () => NOW })(services), { prefix: "/zone-c" });
  const auth = {
    patient: `Bearer ${(await createSession(t.db, "patient", patientId)).token}`,
    doctor: `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`,
  };
  const call = (who: keyof typeof auth, method: "GET" | "POST", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-c${url}`, headers: { authorization: auth[who] }, payload });
  const review = async () => (await call("doctor", "GET", `/patients/${patientId}/review?${period}`)).json<ReviewData>();
  return { call, journal: services.journal, review };
}

describe("Tunisian days", () => {
  it("dates a clock time and a whole-day period in Tunisia (UTC+1)", () => {
    expect(atTunisianHour("2026-12-02", 20)).toBe("2026-12-02T19:00:00.000Z");
    expect(atTunisianHour("2026-12-02", 0)).toBe("2026-12-01T23:00:00.000Z");
    expect(dayBefore("2026-12-01")).toBe("2026-11-30");
    // 7 days ending on Wednesday 2 December start on Thursday 26 November at midnight, Tunisian time.
    expect(periodStart(NOW, 7)).toBe("2026-11-25T23:00:00.000Z");
    expect(periodStart(new Date("2026-12-02T23:30:00.000Z"), 1)).toBe("2026-12-02T23:00:00.000Z");
  });
});

describe("family plate", () => {
  it("widens the range of a meal eaten from the shared plate", () => {
    const per100 = { kcal: 100, carbs: 50, protein: 10, fat: 1, fibre: 2, sugars: 1, salt: 1 };
    const table = buildFoodTable(
      { foods: [{ id: "bread", name: { fr: "Pain" }, group: "bread", per100, measures: { piece: 100 } }] },
      { uncertainty_pct: { food: 20, dish: 35, shared_plate: 15 }, dishes: [] },
    );
    const meal = (sharedPlate: boolean) => ({ eatenAt: NOW.toISOString(), slot: "lunch" as const, items: [{ foodId: "bread", measure: "piece" as const, count: 1 }], sharedPlate, saltAddedAtTable: false });
    expect(totalsOf([meal(false)], table).nutrients.carbs).toEqual({ low: 40, high: 60 });
    expect(totalsOf([meal(true)], table).nutrients.carbs).toEqual({ low: 32.5, high: 67.5 });
  });
});

describe("glucose next to its meal", () => {
  const lunch: ReviewMeal = { entryId: "m1", at: "2026-12-02T11:30:00.000Z", slot: "lunch", sharedPlate: false, foods: [], photoId: null, aiAssisted: false, carbs: { low: 40, high: 60 }, carbsComplete: true };
  it("finds the logged meal eaten at the time the patient gave, within 45 min", () => {
    expect(pairWithMeal({ at: "2026-12-02T13:00:00.000Z", minutesAfterMeal: 90 }, [lunch])).toMatchObject({ entryId: "m1", slot: "lunch" });
    expect(pairWithMeal({ at: "2026-12-02T13:00:00.000Z", minutesAfterMeal: 30 }, [lunch])).toBeNull();
    expect(pairWithMeal({ at: "2026-12-02T13:00:00.000Z", minutesAfterMeal: null }, [lunch])).toBeNull();
  });
  it("shows it in the doctor's review", async () => {
    const { call, journal, review } = await setup();
    await call("patient", "POST", "/meals", { eatenAt: "2026-12-02T11:30:00.000Z", slot: "lunch", items: [{ foodId: "bread-baguette", measure: "piece", count: 2 }], sharedPlate: false, saltAddedAtTable: false });
    await journal.append(makeEntry({ patientId, zone: "zone-a", type: "a.glucose-reading", payload: { valueMgDl: 150, measuredAt: "2026-12-02T13:00:00.000Z", context: "after-meal", minutesAfterMeal: 90 } }));
    const g = (await review()).glucose[0]!;
    expect(g).toMatchObject({ valueMgDl: 150, minutesAfterMeal: 90, meal: { slot: "lunch", carbsComplete: true } });
  });
});

describe("hygiene and reminders reach the doctor", () => {
  it("as a summary line and in the day-by-day view", async () => {
    const { call, review } = await setup();
    for (const [day, done] of [["2026-12-01", true], ["2026-12-02", true], ["2026-12-02", false]] as const) await call("patient", "POST", "/hygiene", { itemId: "feet", day, done });
    await call("patient", "POST", "/hygiene", { itemId: "water", day: "2026-12-02", done: true });
    const r = await review();
    expect(r.lines.map((l) => l.text)).toContain("Hygiène cochée : « J'ai regardé mes pieds » 1 j, « J'ai bu de l'eau » 1 j (sur 7 jour(s)).");
    expect(r.days.map((d) => [d.day, d.hygieneDone])).toEqual([["2026-12-02", 1], ["2026-12-01", 1]]);
  });
});

describe("answering for yesterday", () => {
  it("takes energy for today or yesterday, not before", async () => {
    const { call } = await setup();
    expect((await call("patient", "GET", "/energy")).json()).toMatchObject({ day: "2026-12-02", yesterday: "2026-12-01" });
    expect((await call("patient", "POST", "/energy", { day: "2026-12-01", energy: "low", sleep: "poor" })).statusCode).toBe(201);
    expect((await call("patient", "POST", "/energy", { day: "2026-11-30", energy: "low", sleep: "poor" })).statusCode).toBe(400);
  });
  it("counts yesterday's dinner in yesterday's coverage", async () => {
    const { journal, review } = await setup();
    // Noted on the evening itself (the app takes today's meals only); the review is read the next day.
    const eatenAt = atTunisianHour("2026-12-01", 20);
    const payload = { eatenAt, slot: "dinner", items: [{ freeText: "soupe" }], sharedPlate: false, saltAddedAtTable: false, photoRef: null, verification: "unverified" };
    await journal.append(makeEntry({ patientId, zone: "zone-c", type: "c.meal", payload, occurredAt: eatenAt }));
    const r = await review();
    expect(r.days[0]).toMatchObject({ day: "2026-12-01" });
    expect(r.lines[0]!.text).toContain("Repas notés : 1 sur 21");
  });
});

describe("food shelves", () => {
  it("names every group of the food list in French and Arabic, home dishes included", () => {
    const groups = new Set(foodOptions(loadNutritionContent().foods).map((f) => f.group));
    expect(groups).toContain("dish");
    for (const g of groups) {
      expect((strings.fr as Record<string, string>)[`c.meal.group.${g}`]).toBeTruthy();
      expect((strings.ar as Record<string, string>)[`c.meal.group.${g}`]).toBeTruthy();
    }
  });
});
