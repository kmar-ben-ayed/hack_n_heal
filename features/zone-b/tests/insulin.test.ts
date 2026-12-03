import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, listAlerts, setModules } from "@hk/auth";
import { createTestDb } from "@hk/db/testing";
import { createPostgresJournal, makeEntry } from "@hk/journal";
import type { InsulinDoseResponse, InsulinView } from "../contracts.js";
import { createZoneBRouter } from "../server/index.js";

// Fixture rows: patient 1 is followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-02T12:00:00.000Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
/** A fictitious rule written by the doctor. */
const RULE = { insulin: "Insuline rapide (fictive)", carbRatioG: 10, correctionFactorMgDl: 50, targetMgDl: 120, maxUnits: 10, floorMgDl: 70 };

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(modules: ModuleId[] = ["b.insulin"]) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await setModules(t.db, patientId, modules);
  const app = Fastify();
  await app.register(createZoneBRouter({ now: () => NOW })(createZoneServices(t.db)), { prefix: "/zone-b" });
  const auth = {
    patient: `Bearer ${(await createSession(t.db, "patient", patientId)).token}`,
    doctor: `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`,
  };
  const call = (who: keyof typeof auth, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-b${url}`, headers: { authorization: auth[who] }, payload });
  const journal = createPostgresJournal(t.db);
  // Zone A's glucose reading and zone C's meal, as those zones write them.
  const glucose = (valueMgDl: number, minAgo: number) =>
    journal.append(makeEntry({ patientId, zone: "zone-a", type: "a.glucose-reading", payload: { valueMgDl, measuredAt: ago(minAgo), context: "before-meal" }, submittedAt: ago(minAgo) }));
  const meal = (minAgo: number) =>
    journal.append(makeEntry({ patientId, zone: "zone-c", type: "c.meal", payload: { eatenAt: ago(minAgo), slot: "lunch", items: [], sharedPlate: false, saltAddedAtTable: false, photoRef: null, verification: "unverified" }, submittedAt: ago(minAgo) }));
  const dose = (payload: object) => call("patient", "POST", "/insulin", payload);
  return { call, glucose, meal, dose, alerts: () => listAlerts(t.db, patientId) };
}

/** Every number anywhere in a JSON value. */
const numbers = (v: unknown): number[] =>
  typeof v === "number" ? [v] : Array.isArray(v) ? v.flatMap(numbers) : v && typeof v === "object" ? Object.values(v).flatMap(numbers) : [];

describe("insulin rule display (B3)", () => {
  it("shows the doctor's rule beside the last glucose and meal, and no number that the app computed", async () => {
    const { call, glucose, meal, dose } = await setup();
    expect((await call("doctor", "PUT", `/patients/${patientId}/insulin`, RULE)).statusCode).toBe(200);
    await glucose(185, 30);
    await meal(20);
    await dose({ units: 7, carbsG: 60 });
    const v = (await call("patient", "GET", "/insulin")).json<InsulinView>();
    expect(v.rule).toMatchObject(RULE);
    expect(v.lastGlucose).toEqual({ valueMgDl: 185, at: ago(30) });
    expect(v.lastMeal).toEqual({ at: ago(20), slot: "lunch" });
    expect(v.doses).toEqual([{ at: expect.any(String), units: 7, glucoseMgDl: null, carbsG: 60 }]);
    // Only the doctor's numbers and the patient's own numbers: nothing derived (no 6, 1.3, 7.3 ... dose).
    const allowed = new Set([...Object.values(RULE).filter((x) => typeof x === "number"), 185, 7, 60]);
    expect(numbers(v).filter((n) => !allowed.has(n))).toEqual([]);
    expect(JSON.stringify(v)).not.toMatch(/suggest|recommend|computed|calculated/i);
  });

  it("over the doctor's maximum or under the floor: contact the doctor and a level-2 alert; within both: nothing", async () => {
    const { call, glucose, dose, alerts } = await setup();
    await call("doctor", "PUT", `/patients/${patientId}/insulin`, RULE);
    await glucose(150, 15);
    expect((await dose({ units: 6 })).json<InsulinDoseResponse>().safety).toEqual({ level: 0, messageKey: "safety.recorded", reasons: [] });
    expect(await alerts()).toEqual([]);

    const over = (await dose({ units: 12 })).json<InsulinDoseResponse>().safety;
    expect(over).toMatchObject({ level: 2, messageKey: "safety.contact-doctor-today", reasons: ["over-max"] });
    const under = (await dose({ units: 2, glucoseMgDl: 60 })).json<InsulinDoseResponse>().safety;
    expect(under).toMatchObject({ level: 2, reasons: ["under-floor"] });
    const list = await alerts();
    expect(list.map((a) => [a.ruleId, a.level]).sort()).toEqual([["b.insulin.floor", 2], ["b.insulin.max", 2]]);
    expect(list.find((a) => a.ruleId === "b.insulin.max")!.excerpt).toContain("12 unités");
  });

  it("no glucose at all raises the level (noted for the doctor); no rule, no dose screen", async () => {
    const { call, dose, alerts } = await setup();
    expect((await dose({ units: 4 })).statusCode).toBe(409);
    await call("doctor", "PUT", `/patients/${patientId}/insulin`, RULE);
    const r = (await dose({ units: 4 })).json<InsulinDoseResponse>().safety;
    expect(r).toMatchObject({ level: 1, reasons: ["no-glucose"] });
    expect((await alerts()).map((a) => a.level)).toEqual([1]);
  });

  it("needs the module and refuses an invalid rule", async () => {
    const { call } = await setup(["b.dose-of-day"]);
    expect((await call("patient", "GET", "/insulin")).statusCode).toBe(403);
    expect((await call("doctor", "PUT", `/patients/${patientId}/insulin`, { ...RULE, floorMgDl: 0 })).statusCode).toBe(400);
    expect((await call("doctor", "PUT", `/patients/${patientId}/insulin`, { ...RULE, maxUnits: -1 })).statusCode).toBe(400);
  });
});
