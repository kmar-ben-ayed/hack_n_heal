import Fastify from "fastify";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { doctors, patients } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import { makeEntry } from "@hk/journal";
import type { AdviceTip, HygieneResponse, MealInput, ReviewData, TodayResponse } from "../contracts.js";
import { createZoneCRouter, loadNutritionContent } from "../server/index.js";
import { createWeatherClient, demoWeatherFromEnv } from "../server/weatherClient.js";

// Fixture rows: patient 1 is an adult with type 2 diabetes, followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const otherDoctorId = "d0c70000-0000-4000-8000-000000000099";
const ALL: ModuleId[] = ["c.doctor-goals", "c.nutrition-checklist", "c.meal-log", "c.calories-needs", "c.activity", "c.weather", "c.hygiene", "c.meal-tips"];
const NOW = new Date("2026-12-02T12:00:00.000Z");
const period = "from=2026-11-26T00:00:00.000Z&to=2026-12-02T22:00:00.000Z";
const saltGoal = { id: "00000000-0000-4000-8000-000000000001", kind: "max", text: "Pas plus de 5 g de sel par jour", nutrient: "salt", amount: 5, unit: "g" };

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(modules: ModuleId[] = ALL, opts: { heat?: number; forecast?: () => Promise<{ uv: number; tempMax: number }> } = {}) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await t.db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" });
  await setModules(t.db, patientId, modules);
  const services = createZoneServices(t.db);
  const content = loadNutritionContent();
  if (opts.heat) content.weather.thresholds.temperature_max_c = opts.heat;
  const weather = vi.fn(opts.forecast ?? (async () => ({ uv: 1, tempMax: 15 })));
  const app = Fastify();
  await app.register(createZoneCRouter({ content, weather, now: () => NOW })(services), { prefix: "/zone-c" });
  const token = async (role: "patient" | "doctor", id: string) => `Bearer ${(await createSession(t.db, role, id)).token}`;
  const auth = { patient: await token("patient", patientId), doctor: await token("doctor", doctorId), other: await token("doctor", otherDoctorId) };
  const call = (who: keyof typeof auth, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-c${url}`, headers: { authorization: auth[who] }, payload });
  return { app, db: t.db, journal: services.journal, call, weather };
}
const meal = (over: Partial<MealInput> = {}): MealInput => ({
  eatenAt: "2026-12-02T11:30:00.000Z",
  slot: "lunch",
  items: [{ foodId: "bread-baguette", measure: "piece", count: 2 }],
  sharedPlate: true,
  saltAddedAtTable: false,
  ...over,
});

describe("zone C API: the main flow", () => {
  it("doctor sets goals, patient logs a meal, doctor reviews and answers, patient sees the answer", async () => {
    const { call, journal } = await setup();
    expect((await call("doctor", "PUT", `/patients/${patientId}/goals`, { goals: [saltGoal] })).statusCode).toBe(200);
    expect((await call("patient", "GET", "/goals")).json().goals).toEqual([saltGoal]);
    expect((await call("patient", "GET", "/checklist")).json().items).toEqual([{ goal: saltGoal, done: false }]);
    expect((await call("patient", "POST", "/checklist", { goalId: saltGoal.id, day: "2026-12-02", done: true })).statusCode).toBe(201);
    expect((await call("patient", "GET", "/checklist")).json().items[0].done).toBe(true);

    expect((await call("patient", "POST", "/meals", meal())).statusCode).toBe(201);
    const today = (await call("patient", "GET", "/today")).json<TodayResponse>();
    expect(today).toMatchObject({ day: "2026-12-02", numbersVisible: true, mealsLogged: 1 });
    expect(today.totals!.saltSources).toEqual({ bread: 2 });

    await journal.append(makeEntry({ patientId, zone: "zone-a", type: "a.glucose-reading", payload: { valueMgDl: 160, measuredAt: "2026-12-02T11:50:00.000Z", context: "after-meal", minutesAfterMeal: 90 } }));
    const review = (await call("doctor", "GET", `/patients/${patientId}/review?${period}`)).json<ReviewData>();
    expect(review.mealsLogged).toBe(1);
    expect(review.lines[0]!.text).toContain("Repas notés : 1 sur 21");
    expect(review.lines.every((l) => l.sources.length > 0)).toBe(true);
    expect(review.glucose.map((g) => g.valueMgDl)).toEqual([160]);
    expect(review.meals[0]).toMatchObject({ sharedPlate: true, carbsComplete: true });

    const answer = { from: review.from, to: review.to, answer: "message", message: "Merci, continuez à noter." };
    expect((await call("doctor", "POST", `/patients/${patientId}/review-response`, answer)).statusCode).toBe(201);
    expect((await call("patient", "GET", "/today")).json().lastReview).toMatchObject({ answer: "message", message: "Merci, continuez à noter." });
  });

  it("records a meal as unverified, with no photo", async () => {
    const { call, journal } = await setup();
    await call("patient", "POST", "/meals", meal());
    const [e] = await journal.list({ patientId, types: ["c.meal"] });
    expect(e).toMatchObject({ source: "patient", payload: { photoRef: null, verification: "unverified" } });
  });

  it("a new goal list replaces the old one and keeps it in the journal", async () => {
    const { call, journal } = await setup();
    const url = `/patients/${patientId}/goals`;
    await call("doctor", "PUT", url, { goals: [saltGoal] });
    await call("doctor", "PUT", url, { goals: [] });
    expect((await call("patient", "GET", "/goals")).json().goals).toEqual([]);
    expect(await journal.list({ patientId, types: ["c.goals-set"] })).toHaveLength(2);
  });
});

describe("zone C API: who may do what", () => {
  it("needs the right login", async () => {
    const { app, call } = await setup();
    expect((await app.inject({ url: "/zone-c/today" })).statusCode).toBe(401);
    expect((await call("doctor", "GET", "/today")).statusCode).toBe(401);
    expect((await call("patient", "PUT", `/patients/${patientId}/goals`, { goals: [] })).statusCode).toBe(401);
  });
  it("hides a patient from other doctors", async () => {
    const { call } = await setup();
    expect((await call("other", "GET", `/patients/${patientId}/review?${period}`)).statusCode).toBe(404);
    expect((await call("other", "PUT", `/patients/${patientId}/goals`, { goals: [saltGoal] })).statusCode).toBe(404);
    expect((await call("other", "PUT", `/patients/${patientId}/settings`, { governorate: "tunis", showNumbersToMinor: true })).statusCode).toBe(404);
  });
  it("refuses a module the doctor switched off", async () => {
    const { call } = await setup(["c.doctor-goals"]);
    for (const [method, url, body] of [["POST", "/meals", meal()], ["GET", "/foods"], ["GET", "/today"], ["GET", "/checklist"], ["GET", "/hygiene"], ["GET", "/weather"], ["GET", "/tips"], ["GET", "/activity"]] as const)
      expect((await call("patient", method, url, body)).statusCode, url).toBe(403);
  });
  it("refuses bad input", async () => {
    const { call } = await setup();
    const bad = async (url: string, body: object) => expect((await call("patient", "POST", url, body)).statusCode).toBe(400);
    await bad("/meals", meal({ eatenAt: "2026-12-03T12:00:00.000Z" }));
    await bad("/meals", meal({ items: [{ foodId: "nope", measure: "piece", count: 1 }] }));
    await bad("/meals", meal({ items: [{ foodId: "bread-baguette", measure: "bowl", count: 1 }] }));
    await bad("/meals", meal({ items: [] }));
    await bad("/checklist", { goalId: saltGoal.id, day: "2026-12-02", done: true }); // not one of the doctor's goals
    await bad("/hygiene", { itemId: "nope", day: "2026-12-02", done: true });
    await bad("/activity", { doneAt: "2026-12-02T10:00:00.000Z", kind: "walk", minutes: 0 });
  });
});

describe("zone C API: children, weather, tips, hygiene", () => {
  it("sends no numbers to a child until the doctor allows it", async () => {
    const { call, db } = await setup();
    await db.update(patients).set({ ageBand: "child" }).where(eq(patients.id, patientId));
    await call("patient", "POST", "/meals", meal());
    expect((await call("patient", "GET", "/today")).json()).toMatchObject({ numbersVisible: false, totals: null, mealsLogged: 1 });
    await call("doctor", "PUT", `/patients/${patientId}/goals`, { goals: [saltGoal] });
    const { amount: _a, unit: _u, ...plain } = saltGoal;
    expect((await call("patient", "GET", "/goals")).json().goals).toEqual([plain]);
    expect((await call("patient", "GET", "/checklist")).json().items[0].goal).toEqual(plain);
    await call("doctor", "PUT", `/patients/${patientId}/settings`, { governorate: null, showNumbersToMinor: true });
    expect((await call("patient", "GET", "/today")).json().totals).not.toBeNull();
    expect((await call("patient", "GET", "/goals")).json().goals).toEqual([saltGoal]);
  });

  it("asks for the weather only once a place and a threshold are set", async () => {
    const off = await setup();
    expect((await off.call("patient", "GET", "/weather")).json().status).toBe("no-location");
    await off.call("doctor", "PUT", `/patients/${patientId}/settings`, { governorate: "tunis", showNumbersToMinor: false });
    expect((await off.call("patient", "GET", "/weather")).json().status).toBe("not-configured");
    expect(off.weather).not.toHaveBeenCalled();
    await close?.();

    const on = await setup(ALL, { heat: 35, forecast: async () => ({ uv: 9, tempMax: 41 }) });
    await on.call("doctor", "PUT", `/patients/${patientId}/settings`, { governorate: "tozeur", showNumbersToMinor: false });
    expect((await on.call("patient", "GET", "/weather")).json()).toMatchObject({ status: "card", kinds: ["heat"] });
    expect(on.weather).toHaveBeenCalledWith("tozeur", "2026-12-02");
  });

  it("uses the doctor's own threshold for this patient, and says when the forecast is the demo one", async () => {
    const { call } = await setup(ALL, { forecast: async () => ({ uv: 9, tempMax: 37, simulated: true }) as never });
    await call("doctor", "PUT", `/patients/${patientId}/settings`, { governorate: "sfax", showNumbersToMinor: false });
    expect((await call("patient", "GET", "/weather")).json().status).toBe("not-configured");
    const set = await call("doctor", "PUT", `/patients/${patientId}/settings`, { governorate: "sfax", showNumbersToMinor: false, heatMaxC: 36 });
    expect(set.json()).toMatchObject({ heatMaxC: 36, uvIndexMax: null });
    expect((await call("patient", "GET", "/weather")).json()).toMatchObject({ status: "card", kinds: ["heat"], simulated: true });
    expect((await call("doctor", "PUT", `/patients/${patientId}/settings`, { governorate: "sfax", showNumbersToMinor: false, heatMaxC: 99 })).statusCode).toBe(400);
  });

  it("reads the demo forecast from ZONE_C_DEMO_WEATHER only when it is set", async () => {
    expect(demoWeatherFromEnv({})).toBeUndefined();
    expect(await demoWeatherFromEnv({ ZONE_C_DEMO_WEATHER: "uv=8, temp=36.5" })!("tunis", "2026-12-02")).toEqual({ uv: 8, tempMax: 36.5, simulated: true });
  });

  it("survives a weather failure", async () => {
    const { call } = await setup(ALL, { heat: 35, forecast: async () => { throw new Error("down"); } });
    await call("doctor", "PUT", `/patients/${patientId}/settings`, { governorate: "sfax", showNumbersToMinor: false });
    expect((await call("patient", "GET", "/weather")).json().status).toBe("unavailable");
  });

  it("fetches once per governorate and day, and retries after a failure", async () => {
    const reply = { daily: { uv_index_max: [3.2], temperature_2m_max: [16.1] } };
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("network")).mockImplementation(async () => new Response(JSON.stringify(reply)));
    const client = createWeatherClient(fetchMock as unknown as typeof fetch);
    await expect(client("tunis", "2026-12-02")).rejects.toThrow("network");
    expect(await client("tunis", "2026-12-02")).toEqual({ uv: 3.2, tempMax: 16.1 });
    await client("tunis", "2026-12-02");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await client("tunis", "2026-12-03");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[1]![0])).not.toContain(patientId);
  });

  it("shows only tips about the doctor's goals", async () => {
    const { call } = await setup();
    expect((await call("patient", "GET", "/tips")).json()).toEqual([]);
    await call("doctor", "PUT", `/patients/${patientId}/goals`, { goals: [saltGoal] });
    expect((await call("patient", "GET", "/tips")).json()).toHaveLength(2);
  });

  it("gives the tips that fit the patient, each saying why", async () => {
    const { call } = await setup();
    const advice = async () => (await call("patient", "GET", "/advice")).json() as AdviceTip[];
    const first = await advice();
    expect(first.find((t) => t.id === "diabetes-feet")?.because).toMatchObject({ profile: expect.stringMatching(/^diabetes-t[12]$/) });
    expect(first.some((t) => t.id === "lupus-sun")).toBe(false);
    expect(first.some((t) => t.id === "bread-salt")).toBe(false);
    await call("doctor", "PUT", `/patients/${patientId}/goals`, { goals: [saltGoal] });
    await call("patient", "POST", "/activity", { doneAt: "2026-12-02T08:00:00.000Z", kind: "walk", minutes: 40 });
    const then = await advice();
    expect(then.find((t) => t.id === "bread-salt")?.because).toEqual({ goal: "salt" });
    expect(then.some((t) => "weekMinutes" in t.because)).toBe(false);
  });

  it("offers the foot check to a diabetic patient and records it", async () => {
    const { call } = await setup();
    const ids = async () => (await call("patient", "GET", "/hygiene")).json().items as { id: string; done: boolean }[];
    expect((await ids()).map((i) => i.id)).toContain("feet");
    expect((await call("patient", "POST", "/hygiene", { itemId: "feet", day: "2026-12-02", done: true })).statusCode).toBe(201);
    expect((await ids()).find((i) => i.id === "feet")!.done).toBe(true);
  });

  it("sends the days of the week on which each item is ticked, the last tick of a day winning", async () => {
    const { call } = await setup();
    for (const [day, done] of [["2026-11-20", true], ["2026-11-30", true], ["2026-12-01", true], ["2026-12-01", false], ["2026-12-02", true]] as const)
      await call("patient", "POST", "/hygiene", { itemId: "feet", day, done });
    const { items } = (await call("patient", "GET", "/hygiene")).json() as HygieneResponse;
    expect(items.find((i) => i.id === "feet")!.week).toEqual(["2026-11-30", "2026-12-02"]);
    expect(items.find((i) => i.id === "water")!.week).toEqual([]);
  });
});
