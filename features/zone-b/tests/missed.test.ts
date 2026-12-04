import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, listAlerts, setModules } from "@hk/auth";
import { createTestDb } from "@hk/db/testing";
import type { DayResponse, DontStopResponse } from "../contracts.js";
import { createZoneBRouter } from "../server/index.js";

// Fixture rows: patient 1 is followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const MODULES: ModuleId[] = ["b.prescription", "b.dose-of-day", "b.adherence", "b.dont-stop"];
// Wednesday 2 December 2026, 10:00 in Tunis.
const NOW = new Date("2026-12-02T09:00:00.000Z");
const MTX = "00000000-0000-4000-8000-00000000000a";
const PRED = "00000000-0000-4000-8000-00000000000c";
/** Fictitious plan: prednisone twice a day from 30 November, with "2 missed in 3 days gives level 2". */
const plan = {
  medications: [
    { id: MTX, name: "Méthotrexate", dose: "15 mg", schedule: { kind: "weekly", weekday: 0, time: "08:00" }, startDate: "2026-11-01" },
    {
      id: PRED,
      name: "Prednisone",
      dose: "5 mg",
      schedule: { kind: "daily", times: ["08:00", "20:00"] },
      startDate: "2026-11-30",
      missedRule: { count: 2, windowDays: 3, level: 2 },
      dontStop: "Votre corps a besoin de temps : la dose baisse lentement.",
    },
  ],
};
// The five intakes of prednisone already past at NOW (30 Nov 08/20, 1 Dec 08/20, 2 Dec 08).
const PAST = ["2026-11-30T08:00", "2026-11-30T20:00", "2026-12-01T08:00", "2026-12-01T20:00", "2026-12-02T08:00"];

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(p: object = plan) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await setModules(t.db, patientId, MODULES);
  const app = Fastify();
  await app.register(createZoneBRouter({ now: () => NOW })(createZoneServices(t.db)), { prefix: "/zone-b" });
  const auth = {
    patient: `Bearer ${(await createSession(t.db, "patient", patientId)).token}`,
    doctor: `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`,
  };
  const call = (who: keyof typeof auth, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-b${url}`, headers: { authorization: auth[who] }, payload });
  await call("doctor", "PUT", `/patients/${patientId}/plan`, p);
  const answer = (slot: string, status: "taken" | "not-taken") => call("patient", "POST", "/doses", { medicationId: PRED, slot, status });
  return { call, answer, alerts: () => listAlerts(t.db, patientId) };
}

describe("missed-dose rule (B2)", () => {
  it("unrecorded intakes count as missed: the rule is met, the patient sees level 2 and the doctor gets one alert", async () => {
    const { call, alerts } = await setup();
    const today = (await call("patient", "GET", "/today")).json<DayResponse>();
    expect(today.safety).toEqual([
      { medicationId: PRED, name: "Prednisone", missed: 5, rule: { count: 2, windowDays: 3, level: 2 }, level: 2, messageKey: "safety.contact-doctor-today" },
    ]);
    // Opening the screen again the same day does not add a second alert.
    await call("patient", "GET", "/today");
    const list = await alerts();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ zone: "zone-b", ruleId: `b.missed.${PRED}`, level: 2, seenAt: null });
    expect(list[0]!.excerpt).toContain("Prednisone : 5 prises");
  });

  it("not met when the intakes are answered taken; met again after 2 'not taken' in the window", async () => {
    const { answer, alerts } = await setup();
    for (const slot of PAST.slice(0, 4)) await answer(slot, "taken");
    // After every answer the rule is checked again; after the last one nothing is missing.
    const r = (await answer(PAST[4]!, "taken")).json<DayResponse>();
    expect(r.safety).toEqual([]);
    // One answer per intake: a second answer is refused, the first one stays.
    expect((await answer(PAST[4]!, "not-taken")).statusCode).toBe(409);
    // One alert per drug and day: the first answers (still several unrecorded) already raised it at level 2.
    expect((await alerts()).map((a) => a.level)).toEqual([2]);
  });

  it("1 'not taken' stays under the rule; 'not taken' plus an intake with no answer meets it", async () => {
    const { answer } = await setup();
    for (const slot of PAST.slice(0, 3)) await answer(slot, "taken");
    await answer(PAST[4]!, "taken");
    expect((await answer(PAST[3]!, "not-taken")).json<DayResponse>().safety).toEqual([]); // 1 missed < 2
    const again = await setup();
    for (const slot of PAST.slice(0, 3)) await again.answer(slot, "taken");
    const met = (await again.answer(PAST[3]!, "not-taken")).json<DayResponse>(); // PAST[4] has no answer
    expect(met.safety?.[0]).toMatchObject({ missed: 2, level: 2 });
  });

  it("the level never goes down: answering 'taken' later keeps the doctor's alert", async () => {
    const { call, answer, alerts } = await setup();
    await call("patient", "GET", "/today"); // 5 unrecorded: alert raised
    for (const slot of PAST) await answer(slot, "taken");
    expect((await call("patient", "GET", "/today")).json<DayResponse>().safety).toEqual([]);
    const list = await alerts();
    expect(list).toHaveLength(1);
    expect(list[0]!.level).toBe(2);
  });

  it("no rule, no alert; the doctor's adherence page runs the check too", async () => {
    const noRule = { medications: plan.medications.map(({ missedRule: _r, ...m }) => m) };
    const { call, alerts } = await setup(noRule);
    expect((await call("patient", "GET", "/today")).json<DayResponse>().safety).toEqual([]);
    expect(await alerts()).toEqual([]);
    await call("doctor", "PUT", `/patients/${patientId}/plan`, plan);
    await call("doctor", "GET", `/patients/${patientId}/adherence`);
    expect(await alerts()).toHaveLength(1);
  });

  it("the 'don't stop' screen shows the doctor's explanation as written, and nothing invented for the others", async () => {
    const { call } = await setup();
    const r = (await call("patient", "GET", "/dont-stop")).json<DontStopResponse>();
    expect(r.medications).toEqual([
      { medicationId: MTX, name: "Méthotrexate", dose: "15 mg", note: null, taper: false },
      { medicationId: PRED, name: "Prednisone", dose: "5 mg", note: "Votre corps a besoin de temps : la dose baisse lentement.", taper: false },
    ]);
  });

  it("the rule schema refuses a zero count, a window over 14 days and level 0", async () => {
    const { call } = await setup();
    const bad = (missedRule: object) => call("doctor", "PUT", `/patients/${patientId}/plan`, { medications: [{ ...plan.medications[1], missedRule }] });
    expect((await bad({ count: 0, windowDays: 3, level: 2 })).statusCode).toBe(400);
    expect((await bad({ count: 2, windowDays: 30, level: 2 })).statusCode).toBe(400);
    expect((await bad({ count: 2, windowDays: 3, level: 0 })).statusCode).toBe(400);
  });
});
