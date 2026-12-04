import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { AlertCandidate, CoreAlert, EntryId, PatientAlertSummary, PatientId, ThresholdRule } from "@hk/contracts";
import { doctors } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import { makeEntry } from "@hk/journal";
import { coreAuthRoutes, createSession, createZoneServices, type ZoneApiRouter } from "../src/index.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

// Fixture rows from createTestDb({ withFixtures: true }).
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const otherDoctorId = "d0c70000-0000-4000-8000-000000000099";

/** A doctor-set rule for a made-up metric of a fake zone: 2 missed gives level 2, 3 gives level 3. */
const rule: ThresholdRule = {
  id: "test-missed",
  metric: "missed-doses",
  bands: [
    { above: 1, level: 2 },
    { above: 2, level: 3 },
  ],
  levelIfMissing: 2,
  setBy: "doctor",
};
const candidate = (value: number | null, sourceEntryIds: string[] = []): AlertCandidate => ({
  zone: "zone-b",
  patientId,
  ruleId: rule.id,
  observation: { metric: rule.metric, value },
  sourceEntryIds: sourceEntryIds as EntryId[],
});

/** A fake zone that raises an alert through the shared services, mounted like apps/api does. */
const fakeZone: ZoneApiRouter = (s) => async (app) => {
  app.post("/report", { preHandler: s.requirePatient }, async (req) => {
    const p = (await s.currentPatient(req))!;
    const { value, key } = req.body as { value: number | null; key?: string };
    const entry = await s.journal.append(makeEntry({ patientId: p.patient.id, zone: "zone-b", type: "b.test", payload: { value } }));
    const r = await s.raiseAlert(candidate(value, [entry.id]), rule, { excerpt: `Observation : ${value ?? "absente"}`, dedupeKey: key });
    return r.decision;
  });
};

async function setup() {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await t.db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" });
  const app = Fastify();
  await app.register(coreAuthRoutes(t.db), { prefix: "/core" });
  await app.register(fakeZone(createZoneServices(t.db)), { prefix: "/zone-b" });
  const token = async (role: "patient" | "doctor", id: string) => ({ authorization: `Bearer ${(await createSession(t.db, role, id)).token}` });
  const h = { patient: await token("patient", patientId), doctor: await token("doctor", doctorId), other: await token("doctor", otherDoctorId) };
  const report = (value: number | null, key?: string) => app.inject({ method: "POST", url: "/zone-b/report", headers: h.patient, payload: { value, key } });
  return { app, h, report, services: createZoneServices(t.db) };
}

describe("core alert store (K1)", () => {
  it("a zone raises a level-2 alert and the doctor sees it on the patient list", async () => {
    const { app, h, report } = await setup();
    const r = await report(2);
    expect(r.json()).toMatchObject({ level: 2, messageKey: "safety.contact-doctor-today", notifyDoctor: true });

    const list = (await app.inject({ url: "/core/alerts", headers: h.doctor })).json<PatientAlertSummary[]>();
    expect(list).toEqual([{ patientId, openCount: 1, highestOpenLevel: 2, latestOpenAt: expect.any(String) }]);

    const alerts = (await app.inject({ url: `/core/patients/${patientId}/alerts`, headers: h.doctor })).json<CoreAlert[]>();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ zone: "zone-b", ruleId: "test-missed", level: 2, excerpt: "Observation : 2", seenAt: null });
    expect(alerts[0]!.sourceEntryIds).toHaveLength(1);
  });

  it("level 0 stores nothing; a missing value raises the level", async () => {
    const { app, h, report } = await setup();
    expect((await report(0)).json().level).toBe(0);
    expect((await app.inject({ url: "/core/alerts", headers: h.doctor })).json()).toEqual([]);
    expect((await report(null)).json().level).toBe(2);
    expect((await app.inject({ url: `/core/patients/${patientId}/alerts`, headers: h.doctor })).json<CoreAlert[]>()[0]!.level).toBe(2);
  });

  it("the same event raised again never lowers the level, and a higher level opens a seen alert again", async () => {
    const { app, h, report } = await setup();
    await report(3, "day-1");
    expect((await report(2, "day-1")).json().level).toBe(3);
    let alerts = (await app.inject({ url: `/core/patients/${patientId}/alerts`, headers: h.doctor })).json<CoreAlert[]>();
    expect(alerts.map((a) => a.level)).toEqual([3]);

    await report(2, "day-2");
    const seen = await app.inject({ method: "PUT", url: `/core/patients/${patientId}/alerts/${alerts[0]!.id}/seen`, headers: h.doctor });
    expect(seen.json<CoreAlert>().seenAt).not.toBeNull();
    expect((await app.inject({ url: "/core/alerts", headers: h.doctor })).json<PatientAlertSummary[]>()[0]).toMatchObject({ openCount: 1, highestOpenLevel: 2 });

    // day-2 seen, then the same event comes back higher: open again at level 3.
    alerts = (await app.inject({ url: `/core/patients/${patientId}/alerts`, headers: h.doctor })).json<CoreAlert[]>();
    const day2 = alerts.find((a) => a.level === 2)!;
    await app.inject({ method: "PUT", url: `/core/patients/${patientId}/alerts/${day2.id}/seen`, headers: h.doctor });
    expect((await app.inject({ url: "/core/alerts", headers: h.doctor })).json()).toEqual([]);
    await report(3, "day-2");
    expect((await app.inject({ url: "/core/alerts", headers: h.doctor })).json<PatientAlertSummary[]>()[0]).toMatchObject({ openCount: 1, highestOpenLevel: 3 });
  });

  it("only the patient's own doctor reads or marks the alerts", async () => {
    const { app, h, report } = await setup();
    await report(2);
    expect((await app.inject({ url: "/core/alerts", headers: h.other })).json()).toEqual([]);
    expect((await app.inject({ url: `/core/patients/${patientId}/alerts`, headers: h.other })).statusCode).toBe(404);
    expect((await app.inject({ url: `/core/patients/${patientId}/alerts`, headers: h.patient })).statusCode).toBe(401);
    const [a] = (await app.inject({ url: `/core/patients/${patientId}/alerts`, headers: h.doctor })).json<CoreAlert[]>();
    expect((await app.inject({ method: "PUT", url: `/core/patients/${patientId}/alerts/${a!.id}/seen`, headers: h.other })).statusCode).toBe(404);
    expect((await app.inject({ method: "PUT", url: `/core/patients/${patientId}/alerts/not-an-id/seen`, headers: h.doctor })).statusCode).toBe(404);
  });
});

describe("practice numbers for the emergency sheet (K7)", () => {
  it("the doctor saves the numbers and only their own patient reads them; unset numbers stay null", async () => {
    const { app, h } = await setup();
    const careTeam = () => app.inject({ url: "/core/me/care-team", headers: h.patient });
    expect((await careTeam()).json()).toMatchObject({ doctorPhone: null, secretaryPhone: null });
    const put = await app.inject({ method: "PUT", url: "/core/doctor/profile", headers: h.doctor, payload: { phone: "+216 71 000 000", secretaryPhone: null } });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({ phone: "+216 71 000 000", secretaryPhone: null });
    expect((await careTeam()).json()).toMatchObject({ doctorPhone: "+216 71 000 000", secretaryPhone: null });
    expect((await app.inject({ method: "PUT", url: "/core/doctor/profile", headers: h.doctor, payload: { phone: "appelez-moi", secretaryPhone: null } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/core/doctor/profile", headers: h.patient, payload: { phone: null, secretaryPhone: null } })).statusCode).toBe(401);
    expect((await app.inject({ url: "/core/me/care-team", headers: h.doctor })).statusCode).toBe(401);
  });
});
