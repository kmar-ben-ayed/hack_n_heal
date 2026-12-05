import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { eq } from "drizzle-orm";
import { parse } from "yaml";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { patients } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import type { FoodList, Goal, MealInput, Nutrient, ReviewData } from "../contracts.js";
import { foodLists, LIST_SIZE } from "../domain/lists.js";
import { totalsOf } from "../domain/totals.js";
import { createZoneCRouter, loadNutritionContent } from "../server/index.js";

// What docs/annex-a promises zone C, checked: diet advice as Tunisian foods, dated activity, a worked case.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const ALL: ModuleId[] = ["c.doctor-goals", "c.meal-log", "c.activity", "c.meal-tips"];
const NOW = new Date("2026-12-02T12:00:00.000Z");
const content = loadNutritionContent();
const saltGoal: Goal = { id: "00000000-0000-4000-8000-000000000001", kind: "max", text: "Pas plus de 5 g de sel par jour", nutrient: "salt", amount: 5, unit: "g" };

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup() {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await setModules(t.db, patientId, ALL);
  const app = Fastify();
  await app.register(createZoneCRouter({ content, now: () => NOW })(createZoneServices(t.db)), { prefix: "/zone-c" });
  const auth = {
    patient: `Bearer ${(await createSession(t.db, "patient", patientId)).token}`,
    doctor: `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`,
  };
  const call = (who: keyof typeof auth, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-c${url}`, headers: { authorization: auth[who] }, payload });
  return { call, db: t.db };
}

describe("the doctor's diet advice as Tunisian foods", () => {
  it("lists the foods holding the most of each nutrient a goal names, per usual portion", () => {
    const sodium: Goal = { id: "00000000-0000-4000-8000-000000000002", kind: "max", text: "Sodium", nutrient: "sodium", amount: 2000, unit: "mg" };
    const [salt, ...rest] = foodLists([saltGoal, sodium], content.foods);
    expect(rest).toEqual([]);
    expect(salt!.nutrient).toBe("salt");
    expect(salt!.foods).toHaveLength(LIST_SIZE);
    const highs = salt!.foods.map((f) => f.amount!.high);
    expect(highs).toEqual([...highs].sort((a, b) => b - a));
    expect(salt!.foods.every((f) => f.amount!.low > 0 && f.amount!.low < f.amount!.high)).toBe(true);
  });
  it("makes no list for calories or for a goal with no nutrient", () => {
    const kcal: Goal = { ...saltGoal, nutrient: "kcal", amount: 1800, unit: "kcal" };
    const walk: Goal = { id: "00000000-0000-4000-8000-000000000003", kind: "timing", text: "Marcher après le dîner" };
    expect(foodLists([kcal, walk], content.foods)).toEqual([]);
  });
  it("sends the lists to the patient, without amounts for a child", async () => {
    const { call, db } = await setup();
    expect((await call("patient", "GET", "/food-lists")).json()).toEqual([]);
    await call("doctor", "PUT", `/patients/${patientId}/goals`, { goals: [saltGoal] });
    const adult = (await call("patient", "GET", "/food-lists")).json<FoodList[]>();
    expect(adult[0]!.foods[0]!.amount).not.toBeNull();
    await db.update(patients).set({ ageBand: "child" }).where(eq(patients.id, patientId));
    const child = (await call("patient", "GET", "/food-lists")).json<FoodList[]>();
    expect(child[0]!.foods.map((f) => f.id)).toEqual(adult[0]!.foods.map((f) => f.id));
    expect(child[0]!.foods.every((f) => f.amount === null)).toBe(true);
  });
});

describe("dated activity and meals", () => {
  it("takes an activity and a meal from today only", async () => {
    const { call } = await setup();
    const activity = (doneAt: string) => call("patient", "POST", "/activity", { doneAt, kind: "walk", minutes: 20 });
    expect((await activity("2026-12-02T08:00:00.000Z")).statusCode).toBe(201);
    expect((await activity("2026-12-01T17:00:00.000Z")).statusCode).toBe(400);
    const meal = (eatenAt: string) => call("patient", "POST", "/meals", { eatenAt, slot: "dinner", items: [{ freeText: "soupe" }], sharedPlate: false, saltAddedAtTable: false });
    // Today starts at midnight, Tunisian time (23:00 UTC the day before).
    expect((await meal("2026-12-01T23:30:00.000Z")).statusCode).toBe(201);
    expect((await meal("2026-12-01T22:30:00.000Z")).statusCode).toBe(400);
  });
  it("keeps the activity in the patient's own words", async () => {
    const { call } = await setup();
    await call("patient", "POST", "/activity", { doneAt: "2026-12-02T08:00:00.000Z", kind: "other", name: "Jardinage", minutes: 45 });
    expect((await call("patient", "GET", "/activity")).json()[0]).toMatchObject({ kind: "other", name: "Jardinage", minutes: 45 });
    expect((await call("patient", "POST", "/activity", { doneAt: "2026-12-02T09:00:00.000Z", kind: "other", name: "x".repeat(41), minutes: 10 })).statusCode).toBe(400);
  });
});

describe("worked case data/test-cases/zone-c-meal-day.yaml", () => {
  const file = new URL("../../../data/test-cases/zone-c-meal-day.yaml", import.meta.url);
  const kase = parse(readFileSync(file, "utf8")) as {
    meals: MealInput[];
    expected: { mealsLogged: number; unknownItems: number; incomplete: Nutrient[]; carbs: { low: number; high: number }; salt: { low: number; high: number }; saltSources: Record<string, number>; saltAddedAtTable: number };
  };
  it("gives the ranges written in the case", () => {
    const t = totalsOf(kase.meals, content.foods);
    const e = kase.expected;
    expect(t).toMatchObject({ mealsLogged: e.mealsLogged, unknownItems: e.unknownItems, saltSources: e.saltSources, saltAddedAtTable: e.saltAddedAtTable });
    expect([...t.incomplete].sort()).toEqual([...e.incomplete].sort());
    for (const n of ["carbs", "salt"] as const) {
      expect(t.nutrients[n].low).toBeCloseTo(e[n].low, 1);
      expect(t.nutrients[n].high).toBeCloseTo(e[n].high, 1);
    }
  });
});

describe("a meal as a photo", () => {
  // The smallest JPEG header the server accepts, padded: enough for the byte check.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(40).fill(0)]).toString("base64");
  const meal = (over: object) => ({ eatenAt: "2026-12-02T11:00:00.000Z", slot: "lunch", items: [], sharedPlate: false, saltAddedAtTable: false, ...over });

  it("takes a photo, then a meal that names it, and shows it to the doctor", async () => {
    const { call } = await setup();
    const sent = await call("patient", "POST", "/meal-photos", { mime: "image/jpeg", dataBase64: jpeg });
    expect(sent.statusCode).toBe(201);
    const { photoId } = sent.json<{ photoId: string }>();
    expect((await call("patient", "POST", "/meals", meal({ photoRef: photoId }))).statusCode).toBe(201);
    const r = (await call("doctor", "GET", `/patients/${patientId}/review?from=2026-12-01T23:00:00.000Z&to=2026-12-02T22:59:59.000Z`)).json<ReviewData>();
    expect(r.meals[0]).toMatchObject({ photoId, foods: [], carbsComplete: false, aiAssisted: false });
    expect((await call("doctor", "GET", `/patients/${patientId}/meal-photos/${photoId}`)).json()).toEqual({ mime: "image/jpeg", dataBase64: jpeg });
  });

  it("tells the doctor when the photo AI wrote the text first", async () => {
    const { call } = await setup();
    const { photoId } = (await call("patient", "POST", "/meal-photos", { mime: "image/jpeg", dataBase64: jpeg })).json<{ photoId: string }>();
    expect((await call("patient", "POST", "/meals", meal({ photoRef: photoId, items: [{ freeText: "couscous au poulet" }], aiAssisted: true }))).statusCode).toBe(201);
    const r = (await call("doctor", "GET", `/patients/${patientId}/review?from=2026-12-01T23:00:00.000Z&to=2026-12-02T22:59:59.000Z`)).json<ReviewData>();
    expect(r.meals[0]).toMatchObject({ foods: ["« couscous au poulet »"], aiAssisted: true });
  });

  it("refuses an empty meal, a photo that is not one, and a photo id that is not the patient's", async () => {
    const { call } = await setup();
    expect((await call("patient", "POST", "/meals", meal({}))).statusCode).toBe(400);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, ...Array(40).fill(0)]).toString("base64");
    expect((await call("patient", "POST", "/meal-photos", { mime: "image/jpeg", dataBase64: png })).statusCode).toBe(400);
    expect((await call("patient", "POST", "/meals", meal({ photoRef: "00000000-0000-4000-8000-0000000000aa" }))).statusCode).toBe(400);
  });
});
