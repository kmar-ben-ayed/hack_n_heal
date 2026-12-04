import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { doctors } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import type { AdherenceResponse, DayResponse, PlanResponse, TaperResponse, UpcomingResponse } from "../contracts.js";
import { adherenceSummary, createZoneBRouter } from "../server/index.js";

// Fixture rows: patient 1 is followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const otherDoctorId = "d0c70000-0000-4000-8000-000000000099";
const ALL: ModuleId[] = ["b.prescription", "b.dose-of-day", "b.reminders", "b.adherence"];
// Wednesday 2 December 2026, 10:00 in Tunis.
const NOW = new Date("2026-12-02T09:00:00.000Z");
const MTX = "00000000-0000-4000-8000-00000000000a";
const PRED = "00000000-0000-4000-8000-00000000000c";
const plan = {
  medications: [
    { id: MTX, name: "Méthotrexate", dose: "15 mg", schedule: { kind: "weekly", weekday: 0, time: "08:00" }, shape: "round", color: "yellow", note: "Le dimanche matin", startDate: "2026-11-01" },
    { id: PRED, name: "Prednisone", dose: "5 mg", schedule: { kind: "daily", times: ["08:00", "20:00"] }, startDate: "2026-11-30" },
  ],
};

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
  await app.register(createZoneBRouter({ now: () => NOW })(services), { prefix: "/zone-b" });
  const token = async (role: "patient" | "doctor", id: string) => `Bearer ${(await createSession(t.db, role, id)).token}`;
  const auth = { patient: await token("patient", patientId), doctor: await token("doctor", doctorId), other: await token("doctor", otherDoctorId) };
  const call = (who: keyof typeof auth, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-b${url}`, headers: { authorization: auth[who] }, payload });
  return { call, journal: services.journal };
}

describe("zone B API: plan, doses of the day, reminders, adherence", () => {
  it("the doctor writes the plan, the patient sees it and answers for each intake, the doctor sees the answers", async () => {
    const { call, journal } = await setup();
    expect((await call("patient", "GET", "/plan")).json()).toEqual({ medications: [], updatedAt: null });
    expect((await call("doctor", "PUT", `/patients/${patientId}/plan`, plan)).statusCode).toBe(200);
    expect((await call("patient", "GET", "/plan")).json<PlanResponse>().medications).toEqual(plan.medications);

    const today = (await call("patient", "GET", "/today")).json<DayResponse>();
    expect(today.day).toBe("2026-12-02");
    expect(today.doses.map((d) => `${d.slot} ${d.name} ${d.status}`)).toEqual(["2026-12-02T08:00 Prednisone unrecorded", "2026-12-02T20:00 Prednisone unrecorded"]);

    const r = await call("patient", "POST", "/doses", { medicationId: PRED, slot: "2026-12-02T08:00", status: "taken" });
    expect(r.statusCode).toBe(201);
    expect(r.json<DayResponse>().doses[0]!.status).toBe("taken");
    // Late answers for the two days before. One answer per intake: a second one is refused.
    expect((await call("patient", "POST", "/doses", { medicationId: PRED, slot: "2026-11-30T20:00", status: "not-taken" })).statusCode).toBe(201);
    expect((await call("patient", "POST", "/doses", { medicationId: PRED, slot: "2026-11-30T20:00", status: "taken" })).statusCode).toBe(409);
    expect((await call("patient", "GET", "/today?day=2026-11-30")).json<DayResponse>().doses.map((d) => d.status)).toEqual(["unrecorded", "not-taken"]);
    expect((await call("patient", "POST", "/doses", { medicationId: MTX, slot: "2026-11-29T08:00", status: "taken" })).statusCode).toBe(400); // 3 days back

    const a = (await call("doctor", "GET", `/patients/${patientId}/adherence?days=7`)).json<AdherenceResponse>();
    expect(a.from).toBe("2026-11-26");
    expect(a.lines.find((l) => l.medicationId === MTX)).toMatchObject({ planned: 1, taken: 0, notTaken: 0, unrecorded: 1 });
    // 30th: 2 intakes, 1st: 2, 2nd: 08:00 (20:00 still to come).
    expect(a.lines.find((l) => l.medicationId === PRED)).toMatchObject({ planned: 5, taken: 1, notTaken: 1, unsure: 0, unrecorded: 3 });

    const items = await adherenceSummary(journal, patientId, { from: "2026-11-26T00:00:00.000Z", to: NOW.toISOString() });
    const pred = items.find((i) => i.params.name === "Prednisone")!;
    expect(pred).toMatchObject({ zone: "zone-b", kind: "adherence", messageKey: "b.summary.adherence", priority: 1, params: { planned: 5, taken: 1, notTaken: 1, unrecorded: 3 } });
    expect(pred.sourceEntryIds).toHaveLength(3); // the plan + two answers

    // "Not sure" is its own answer, never counted as taken.
    expect((await call("patient", "POST", "/doses", { medicationId: PRED, slot: "2026-12-01T08:00", status: "unsure" })).statusCode).toBe(201);
    const b = (await call("doctor", "GET", `/patients/${patientId}/adherence?days=7`)).json<AdherenceResponse>();
    expect(b.lines.find((l) => l.medicationId === PRED)).toMatchObject({ planned: 5, taken: 1, notTaken: 1, unsure: 1, unrecorded: 2 });
  });

  it("the next seven days, today first", async () => {
    const { call } = await setup();
    await call("doctor", "PUT", `/patients/${patientId}/plan`, plan);
    const up = (await call("patient", "GET", "/upcoming")).json<UpcomingResponse>();
    expect(up.days.map((d) => d.day)).toEqual(["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"]);
    expect(up.days[4]!.doses.map((d) => d.name)).toEqual(["Méthotrexate", "Prednisone", "Prednisone"]);
    expect(up.days[4]!.doses[0]).toMatchObject({ slot: "2026-12-06T08:00", at: "2026-12-06T07:00:00.000Z", shape: "round", color: "yellow", note: "Le dimanche matin" });
  });

  it("refuses an intake that is not in the plan, a future day and an invalid plan", async () => {
    const { call } = await setup();
    await call("doctor", "PUT", `/patients/${patientId}/plan`, plan);
    expect((await call("patient", "POST", "/doses", { medicationId: MTX, slot: "2026-12-02T08:00", status: "taken" })).statusCode).toBe(400); // MTX is on Sundays
    expect((await call("patient", "POST", "/doses", { medicationId: PRED, slot: "2026-12-03T08:00", status: "taken" })).statusCode).toBe(400);
    expect((await call("patient", "GET", "/today?day=2026-12-03")).statusCode).toBe(400);
    expect((await call("doctor", "PUT", `/patients/${patientId}/plan`, { medications: [{ ...plan.medications[1], schedule: { kind: "daily", times: ["8h"] } }] })).statusCode).toBe(400);
  });

  it("needs the modules, the patient's own doctor, and the right role", async () => {
    const { call } = await setup(["b.prescription"]);
    expect((await call("patient", "GET", "/plan")).statusCode).toBe(200);
    expect((await call("patient", "GET", "/today")).statusCode).toBe(403);
    expect((await call("patient", "GET", "/upcoming")).statusCode).toBe(403);
    expect((await call("patient", "GET", "/history")).statusCode).toBe(403);
    expect((await call("other", "PUT", `/patients/${patientId}/plan`, plan)).statusCode).toBe(404);
    expect((await call("other", "GET", `/patients/${patientId}/adherence`)).statusCode).toBe(404);
    expect((await call("patient", "PUT", `/patients/${patientId}/plan`, plan)).statusCode).toBe(401);
  });

  it("taper: the doctor writes the steps, the patient sees today's step dose on the calendar and on the dose of the day", async () => {
    const { call } = await setup([...ALL, "b.taper-calendar"]);
    // Started 28 November: 20 mg for 3 days, then 15 mg for 4 days, then 10 mg for 2 days (fictitious).
    const taperPlan = {
      medications: [
        plan.medications[0],
        { id: PRED, name: "Prednisone", dose: "20 mg", schedule: { kind: "daily", times: ["08:00"] }, startDate: "2026-11-28", taper: { steps: [{ dose: "20 mg", days: 3 }, { dose: "15 mg", days: 4 }, { dose: "10 mg", days: 2 }] } },
      ],
    };
    expect((await call("doctor", "PUT", `/patients/${patientId}/plan`, taperPlan)).statusCode).toBe(200);
    const t = (await call("patient", "GET", "/taper")).json<TaperResponse>();
    expect(t.day).toBe("2026-12-02");
    expect(t.tapers).toHaveLength(1);
    expect(t.tapers[0]).toMatchObject({ name: "Prednisone", startDate: "2026-11-28", endDate: "2026-12-06", today: { kind: "step", dose: "15 mg", step: 2, steps: 3, dayInStep: 2, stepDays: 4 } });
    expect(t.tapers[0]!.next.slice(4, 6)).toEqual([{ day: "2026-12-06", dose: "10 mg" }, { day: "2026-12-07", dose: null }]);
    expect((await call("doctor", "GET", `/patients/${patientId}/taper`)).json<TaperResponse>().tapers[0]!.today).toMatchObject({ dose: "15 mg" });

    const today = (await call("patient", "GET", "/today")).json<DayResponse>();
    expect(today.doses.map((d) => `${d.name} ${d.dose}`)).toEqual(["Prednisone 15 mg"]);
    expect(today.doses[0]!.taper).toEqual({ step: 2, steps: 3 });
    // After the last step, the app gives no dose (the patient asks the doctor).
    expect((await call("patient", "GET", "/upcoming")).json<UpcomingResponse>().days[5]!.doses.map((d) => d.name)).toEqual([]);
    // An end date next to a taper is refused: the last step ends it.
    expect((await call("doctor", "PUT", `/patients/${patientId}/plan`, { medications: [{ ...taperPlan.medications[1], endDate: "2026-12-20" }] })).statusCode).toBe(400);
  });

  it("taper calendar needs its module", async () => {
    const { call } = await setup();
    expect((await call("patient", "GET", "/taper")).statusCode).toBe(403);
    expect((await call("other", "GET", `/patients/${patientId}/taper`)).statusCode).toBe(404);
  });
});
