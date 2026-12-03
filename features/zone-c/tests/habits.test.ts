import { readdirSync, readFileSync } from "node:fs";
import Fastify from "fastify";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { doctors, patients } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import { makeEntry } from "@hk/journal";
import { RemindersSet, Settings, type AlarmsResponse, type EnergyResponse, type ReviewData, type WeekDay } from "../contracts.js";
import { daysBetween } from "../domain/day.js";
import { createZoneCRouter, loadNutritionContent } from "../server/index.js";

// Reminders and limits, energy and sleep, the week, the Ramadan meal names, removing a meal, the day-by-day view.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const otherDoctorId = "d0c70000-0000-4000-8000-000000000099";
const ALL: ModuleId[] = ["c.doctor-goals", "c.nutrition-checklist", "c.meal-log", "c.calories-needs", "c.activity", "c.alarms", "c.fatigue-tips"];
const NOW = new Date("2026-12-02T12:00:00.000Z");
const DAY = "2026-12-02";
const period = "from=2026-11-26T00:00:00.000Z&to=2026-12-02T22:00:00.000Z";
const saltGoal = { id: "00000000-0000-4000-8000-000000000001", kind: "max", text: "Limiter le sel", nutrient: "salt", amount: 5, unit: "g" };
const avoidGoal = { id: "00000000-0000-4000-8000-000000000002", kind: "avoid", text: "Éviter les boissons sucrées" };
const reminder = (n: number, time: string) => ({ id: `00000000-0000-4000-8000-00000000001${n}`, time, text: `Rappel ${n}` });

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(modules: ModuleId[] = ALL) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await t.db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" });
  await setModules(t.db, patientId, modules);
  const services = createZoneServices(t.db);
  const app = Fastify();
  let now = NOW;
  await app.register(createZoneCRouter({ content: loadNutritionContent(), now: () => now })(services), { prefix: "/zone-c" });
  const token = async (role: "patient" | "doctor", id: string) => `Bearer ${(await createSession(t.db, role, id)).token}`;
  const auth = { patient: await token("patient", patientId), doctor: await token("doctor", doctorId), other: await token("doctor", otherDoctorId) };
  const call = (who: keyof typeof auth, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-c${url}`, headers: { authorization: auth[who] }, payload });
  const at = (iso: string) => (now = new Date(iso));
  const review = async () => (await call("doctor", "GET", `/patients/${patientId}/review?${period}`)).json<ReviewData>();
  const meal = async (over: object = {}) =>
    (await call("patient", "POST", "/meals", { eatenAt: "2026-12-02T11:30:00.000Z", slot: "lunch", items: [{ foodId: "bread-baguette", measure: "piece", count: 2 }], sharedPlate: false, saltAddedAtTable: false, ...over })).json<{ entryId: string }>().entryId;
  return { db: t.db, journal: services.journal, call, at, review, meal };
}

describe("reminders and limits", () => {
  it("shows the doctor's reminders in time order and keeps the patient's tick", async () => {
    const { call, review } = await setup();
    const url = `/patients/${patientId}/reminders`;
    expect((await call("doctor", "PUT", url, { reminders: [reminder(1, "20:00"), reminder(2, "07:30")] })).statusCode).toBe(200);
    expect((await call("doctor", "GET", url)).json().reminders).toHaveLength(2);
    const alarms = async () => (await call("patient", "GET", "/alarms")).json<AlarmsResponse>();
    expect((await alarms()).reminders.map((r) => [r.reminder.time, r.done])).toEqual([["07:30", false], ["20:00", false]]);
    expect((await call("patient", "POST", "/alarms", { reminderId: reminder(2, "").id, day: DAY, done: true })).statusCode).toBe(201);
    expect((await alarms()).reminders[0]!.done).toBe(true);
    expect((await review()).lines.map((l) => l.text)).toContain("Rappels : 1 cochés sur 1 renseignés.");
  });
  it("shows only limits, beside what was logged, without comparing them", async () => {
    const { call, meal } = await setup();
    await call("doctor", "PUT", `/patients/${patientId}/goals`, { goals: [saltGoal, avoidGoal] });
    await meal();
    const a = (await call("patient", "GET", "/alarms")).json<AlarmsResponse>();
    expect(a.limits).toEqual([saltGoal]);
    expect(a.totals!.nutrients.salt.high).toBeGreaterThan(0);
    expect(Object.keys(a).sort()).toEqual(["day", "limits", "reminders", "totals"]);
  });
  it("gives a child no amount", async () => {
    const { call, db, meal } = await setup();
    await db.update(patients).set({ ageBand: "child" }).where(eq(patients.id, patientId));
    await call("doctor", "PUT", `/patients/${patientId}/goals`, { goals: [saltGoal] });
    await meal();
    const a = (await call("patient", "GET", "/alarms")).json<AlarmsResponse>();
    expect(a.totals).toBeNull();
    expect(a.limits[0]).not.toHaveProperty("amount");
  });
  it("refuses bad reminders, unknown ticks, future days and other doctors", async () => {
    const { call } = await setup();
    const url = `/patients/${patientId}/reminders`;
    expect(RemindersSet.safeParse({ reminders: [reminder(1, "24:00")] }).success).toBe(false);
    expect(RemindersSet.safeParse({ reminders: [reminder(1, "08:00"), reminder(1, "09:00")] }).success).toBe(false);
    expect((await call("other", "PUT", url, { reminders: [] })).statusCode).toBe(404);
    expect((await call("patient", "PUT", url, { reminders: [] })).statusCode).toBe(401);
    expect((await call("patient", "POST", "/alarms", { reminderId: reminder(1, "").id, day: DAY, done: true })).statusCode).toBe(400);
    await call("doctor", "PUT", url, { reminders: [reminder(1, "08:00")] });
    expect((await call("patient", "POST", "/alarms", { reminderId: reminder(1, "").id, day: "2026-12-03", done: true })).statusCode).toBe(400);
  });
});

describe("energy and sleep", () => {
  it("keeps the day's last answer and tells the doctor", async () => {
    const { call, review } = await setup();
    const post = (energy: string, sleep: string, day = DAY) => call("patient", "POST", "/energy", { day, energy, sleep });
    await post("high", "well");
    expect((await post("low", "poor")).statusCode).toBe(201);
    await post("medium", "well", "2026-12-01");
    const r = (await call("patient", "GET", "/energy")).json<EnergyResponse>();
    expect(r.recent).toEqual([{ day: DAY, energy: "low", sleep: "poor" }, { day: "2026-12-01", energy: "medium", sleep: "well" }]);
    expect((await review()).lines.map((l) => l.text).join()).toContain("peu 1 j, moyenne 1 j, beaucoup 0 j ; mal dormi 1 j (2 jour(s) renseigné(s) sur 7)");
    expect((await post("low", "poor", "2026-12-03")).statusCode).toBe(400);
    expect((await post("tired", "poor")).statusCode).toBe(400);
  });
  it("gives the same tips whatever the answer, by declared profile", async () => {
    const { call, db } = await setup();
    const tips = async () => (await call("patient", "GET", "/energy")).json<EnergyResponse>().tips.length;
    const before = await tips();
    await call("patient", "POST", "/energy", { day: DAY, energy: "low", sleep: "poor" });
    expect(await tips()).toBe(before);
    await db.update(patients).set({ profiles: ["lupus"] }).where(eq(patients.id, patientId));
    expect(await tips()).toBe(before + 1);
  });
});

describe("removing a meal", () => {
  it("stops counting it, keeps it in the journal and says so to the doctor", async () => {
    const { call, journal, review, meal } = await setup();
    const id = await meal();
    await meal({ slot: "dinner" });
    expect((await call("patient", "POST", "/meals/cancel", { entryId: id })).statusCode).toBe(201);
    expect((await call("patient", "GET", "/meals")).json()).toHaveLength(1);
    expect((await call("patient", "GET", "/today")).json().mealsLogged).toBe(1);
    expect((await call("patient", "GET", "/week")).json<WeekDay[]>()[0]!.meals).toBe(1);
    expect(await journal.list({ patientId, types: ["c.meal"] })).toHaveLength(2);
    const r = await review();
    expect(r.mealsLogged).toBe(1);
    expect(r.lines.map((l) => l.text).join()).toContain("Repas retirés par le patient (notés par erreur) : 1.");
  });
  it("only works once, on the patient's own meals", async () => {
    const { call, meal, journal } = await setup();
    const id = await meal();
    await call("patient", "POST", "/meals/cancel", { entryId: id });
    expect((await call("patient", "POST", "/meals/cancel", { entryId: id })).statusCode).toBe(400);
    const other = await journal.append(makeEntry({ patientId: "22222222-2222-4222-8222-222222222222" as PatientId, zone: "zone-c", type: "c.meal", payload: { eatenAt: NOW.toISOString(), slot: "lunch", items: [{ freeText: "x" }], sharedPlate: false, saltAddedAtTable: false, photoRef: null, verification: "unverified" } }));
    expect((await call("patient", "POST", "/meals/cancel", { entryId: other.id })).statusCode).toBe(400);
  });
});

describe("meal rhythm", () => {
  it("is usual for settings saved before it existed", () => {
    expect(Settings.parse({ governorate: null, showNumbersToMinor: false }).mealRhythm).toBe("usual");
  });
  it("changes the meals offered and the number expected, from the day the doctor sets it", async () => {
    const { call, at, meal, review } = await setup();
    const slots = async () => (await call("patient", "GET", "/meal-slots")).json().slots;
    expect(await slots()).toEqual(["breakfast", "lunch", "dinner", "snack"]);
    at("2026-12-01T09:00:00.000Z");
    await call("doctor", "PUT", `/patients/${patientId}/settings`, { governorate: null, showNumbersToMinor: false, mealRhythm: "ramadan" });
    // Each meal is noted on its own day: the app takes today's meals only.
    at("2026-12-01T18:00:00.000Z");
    await meal({ slot: "iftar", eatenAt: "2026-12-01T17:00:00.000Z" });
    at(NOW.toISOString());
    expect(await slots()).toEqual(["iftar", "suhoor", "snack"]);
    await meal({ slot: "suhoor", eatenAt: "2026-12-02T04:00:00.000Z" });
    // 5 usual days of 3 meals and 2 days of 2.
    expect((await review()).lines[0]!.text).toBe("Repas notés : 2 sur 19 attendus (2 par jour pendant 2 jour(s) de rythme Ramadan, 3 sinon). Les repas non notés sont inconnus.");
  });
});

describe("the week and the doctor's day-by-day view", () => {
  it("lists seven days, newest first, with no nutrient", async () => {
    const { call, meal } = await setup();
    await meal();
    await call("patient", "POST", "/activity", { doneAt: "2026-12-01T10:00:00.000Z", kind: "walk", minutes: 20 });
    const week = (await call("patient", "GET", "/week")).json<WeekDay[]>();
    expect(week).toHaveLength(7);
    expect(week[0]).toEqual({ day: DAY, meals: 1, activityMinutes: 0, goalsDone: 0 });
    expect(week[1]).toEqual({ day: "2026-12-01", meals: 0, activityMinutes: 20, goalsDone: 0 });
    expect(daysBetween("2026-11-30T23:30:00.000Z", "2026-12-02T01:00:00.000Z")).toEqual(["2026-12-01", "2026-12-02"]);
  });
  it("puts meals, glucose, activity, energy and symptoms of a day side by side", async () => {
    const { call, journal, meal, review } = await setup();
    await meal();
    await call("patient", "POST", "/activity", { doneAt: "2026-12-02T09:00:00.000Z", kind: "walk", minutes: 20 });
    await call("patient", "POST", "/energy", { day: DAY, energy: "low", sleep: "fair" });
    await journal.append(makeEntry({ patientId, zone: "zone-a", type: "a.glucose-reading", payload: { valueMgDl: 160, measuredAt: "2026-12-02T11:50:00.000Z", context: "after-meal", minutesAfterMeal: 90 } }));
    const item = (type: string, value: unknown) => ({ question: { id: "fatigue", origin: "static", text: { fr: "Fatigue ?" }, answer: { type, min: 0, max: 10 } }, value, answeredAt: "2026-12-02T10:00:00.000Z" });
    await journal.append(makeEntry({ patientId, zone: "zone-a", type: "a.questionnaire-response", payload: { completedAt: "2026-12-02T10:00:00.000Z", items: [item("scale", 6), item("scale", null), item("number", 3)] } }));
    const { days } = await review();
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({
      day: DAY,
      activityMinutes: 20,
      energy: { energy: "low", sleep: "fair" },
      symptoms: [{ text: "Fatigue ?", value: 6, max: 10 }],
    });
    expect(days[0]!.meals).toHaveLength(1);
    expect(days[0]!.glucose).toHaveLength(1);
  });
});

describe("modules and content", () => {
  it("refuses the new screens when the doctor switched them off", async () => {
    const { call } = await setup(["c.doctor-goals"]);
    for (const url of ["/alarms", "/energy", "/week", "/meal-slots"]) expect((await call("patient", "GET", url)).statusCode, url).toBe(403);
    expect((await call("patient", "POST", "/meals/cancel", { entryId: saltGoal.id })).statusCode).toBe(403);
  });
  it("the content files contain no banned phrase", () => {
    const root = new URL("../../../", import.meta.url);
    const banned = Object.values((parse(readFileSync(new URL("core/safety/rules/banned-phrases.yaml", root), "utf8")) as { phrases: Record<string, string[]> }).phrases).flat();
    const files = [...readdirSync(new URL("data/clinical/nutrition/", root)).filter((f) => f.endsWith(".yaml")).map((f) => `data/clinical/nutrition/${f}`), "data/clinical/tips/fatigue.yaml"];
    const texts = files.map((f) => readFileSync(new URL(f, root), "utf8").toLowerCase()).join("\n");
    expect(banned.filter((b) => texts.includes(b.toLowerCase()))).toEqual([]);
  });
});
