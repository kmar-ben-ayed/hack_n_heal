import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { createTestDb } from "@hk/db/testing";
import { Goal, type DoctorNote, type GoalsResponse } from "../contracts.js";
import { foodLists } from "../domain/lists.js";
import { goalAmount } from "../domain/units.js";
import { createZoneCRouter, loadNutritionContent } from "../server/index.js";

// The doctor's plan as drawn by the team: fixed rows (carbs, protein, fat, salt, water, calories),
// salt in grams or teaspoons, water in litres or glasses, general remarks, meal times.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const ALL: ModuleId[] = ["c.doctor-goals", "c.nutrition-checklist"];
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const saltTsp = { id: id(1), kind: "max", text: "Sel : maximum par jour", nutrient: "salt", amount: 1, unit: "tsp" } as const;
const water = { id: id(2), kind: "min", text: "Eau : minimum par jour", nutrient: "water", amount: 1.5, unit: "L" } as const;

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
  await app.register(createZoneCRouter({ content: loadNutritionContent(), now: () => new Date("2026-12-02T12:00:00.000Z") })(createZoneServices(t.db)), { prefix: "/zone-c" });
  const auth = {
    patient: `Bearer ${(await createSession(t.db, "patient", patientId)).token}`,
    doctor: `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`,
  };
  return (who: keyof typeof auth, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-c${url}`, headers: { authorization: auth[who] }, payload });
}

describe("units of a limit", () => {
  const ok = (g: object) => Goal.safeParse({ id: id(1), text: "x", kind: "max", amount: 1, ...g }).success;
  it("fit their nutrient", () => {
    expect(ok({ nutrient: "salt", unit: "tsp" })).toBe(true);
    expect(ok({ nutrient: "salt", unit: "g" })).toBe(true);
    expect(ok({ nutrient: "water", unit: "L" })).toBe(true);
    expect(ok({ nutrient: "water", unit: "glass" })).toBe(true);
    expect(ok({ nutrient: "water", unit: "g" })).toBe(false);
    expect(ok({ nutrient: "carbs", unit: "tsp" })).toBe(false);
    expect(ok({ nutrient: "kcal", unit: "g" })).toBe(false);
  });
  it("count a teaspoon of salt as 5 g, and never count water against meals", () => {
    expect(goalAmount(saltTsp)).toEqual({ nutrient: "salt", amount: 5 });
    expect(goalAmount(water)).toBeNull();
    expect(foodLists([water], loadNutritionContent().foods)).toEqual([]);
  });
});

describe("the doctor's plan", () => {
  it("keeps limits, remarks in the doctor's words and meal times, and shows them to the patient", async () => {
    const call = await setup();
    const plan = { goals: [saltTsp, water], remarks: "Des légumes à chaque repas.\nPas de boissons sucrées.", mealTimes: [{ slot: "breakfast", time: "07:30" }, { slot: "lunch", time: "13:00" }, { slot: "dinner", time: "20:00" }] };
    expect((await call("doctor", "PUT", `/patients/${patientId}/goals`, plan)).statusCode).toBe(200);
    expect((await call("doctor", "GET", `/patients/${patientId}/goals`)).json()).toEqual(plan);
    const seen = (await call("patient", "GET", "/goals")).json<GoalsResponse>();
    expect(seen).toMatchObject({ goals: plan.goals, remarks: plan.remarks, mealTimes: plan.mealTimes });
    expect(seen.updatedAt).toBe("2026-12-02T12:00:00.000Z");
    expect((await call("patient", "GET", "/checklist")).json().items).toHaveLength(2);
  });
  it("refuses two times for one meal, and still reads a plan without remarks", async () => {
    const call = await setup();
    const twice = { goals: [], mealTimes: [{ slot: "lunch", time: "12:00" }, { slot: "lunch", time: "13:00" }] };
    expect((await call("doctor", "PUT", `/patients/${patientId}/goals`, twice)).statusCode).toBe(400);
    await call("doctor", "PUT", `/patients/${patientId}/goals`, { goals: [saltTsp] });
    expect((await call("patient", "GET", "/goals")).json()).toMatchObject({ remarks: null, mealTimes: [] });
  });
  it("does not show the patient a snack time from an older plan", async () => {
    const call = await setup();
    const older = { goals: [], mealTimes: [{ slot: "lunch", time: "13:00" }, { slot: "snack", time: "16:30" }] };
    await call("doctor", "PUT", `/patients/${patientId}/goals`, older);
    expect((await call("patient", "GET", "/goals")).json<GoalsResponse>().mealTimes).toEqual([{ slot: "lunch", time: "13:00" }]);
  });
  it("has no date before the doctor saves a plan", async () => {
    const call = await setup();
    expect((await call("patient", "GET", "/goals")).json()).toMatchObject({ goals: [], updatedAt: null });
  });
});

describe("meal clocks", () => {
  it("turn like a real clock: the hour follows the minute hand past 12, both ways, around midnight too", async () => {
    const { toMinutes, toTime, turn, partOfDay } = await import("../clinic/MealClock.js");
    expect(toTime(toMinutes("07:30"))).toBe("07:30");
    expect(turn(toMinutes("07:50"), 50, 52)).toBe("07:52");
    expect(turn(toMinutes("07:58"), 58, 2)).toBe("08:02");
    expect(turn(toMinutes("08:03"), 3, 55)).toBe("07:55");
    expect(turn(toMinutes("23:59"), 59, 1)).toBe("00:01");
    expect(turn(toMinutes("00:02"), 2, 58)).toBe("23:58");
    expect([partOfDay(toMinutes("04:00")), partOfDay(toMinutes("07:30")), partOfDay(toMinutes("13:00")), partOfDay(toMinutes("20:00"))]).toEqual(["nuit", "matin", "après-midi", "soir"]);
  });
});

describe("the doctor's messages about the diet", () => {
  it("keeps every plan and every answer, newest first, in the doctor's words", async () => {
    const call = await setup();
    const patient = `/patients/${patientId}`;
    expect((await call("patient", "GET", "/doctor-notes")).json()).toEqual([]);
    await call("doctor", "PUT", `${patient}/goals`, { goals: [saltTsp], remarks: "Moins de pain le soir." });
    const period = { from: "2026-11-25T23:00:00.000Z", to: "2026-12-02T22:59:59.000Z" };
    expect((await call("doctor", "POST", `${patient}/review-response`, { ...period, answer: "no-change" })).statusCode).toBe(201);
    await call("doctor", "POST", `${patient}/review-response`, { ...period, answer: "message", message: "Continuez ainsi." });
    const notes = (await call("patient", "GET", "/doctor-notes")).json<DoctorNote[]>();
    expect(notes.map((n) => [n.kind, n.message])).toEqual([["message", "Continuez ainsi."], ["no-change", undefined], ["plan", "Moins de pain le soir."]]);
  });
});
