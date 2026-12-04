import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { doctors } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import { makeEntry } from "@hk/journal";
import type { PatientId } from "@hk/contracts";
import { CONSENT_VERSION } from "@hk/contracts";
import { acceptConsent, createSession, createZoneServices, type ZoneApiRouter } from "../src/index.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

// Fixture rows from createTestDb({ withFixtures: true }).
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";

/** A tiny zone router using the services, mounted like apps/api does. */
const testRouter: ZoneApiRouter = (s) => async (app) => {
  app.get("/mine", { preHandler: s.requirePatient }, async (req) => (await s.currentPatient(req))!.patient.id);
  app.get("/patients/:id", { preHandler: s.requireDoctor }, async (req, reply) => {
    const p = await s.patientForCurrentDoctor(req, (req.params as { id: string }).id);
    return p ? p.patient.id : reply.code(404).send({ error: "not-found" });
  });
  app.post("/note", { preHandler: s.requirePatient }, async (req) => {
    const p = (await s.currentPatient(req))!;
    return s.journal.append(makeEntry({ patientId: p.patient.id, zone: "zone-a", type: "a.test", payload: {} }));
  });
};

async function setup(requireConsent = false) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  const app = Fastify();
  await app.register(testRouter(createZoneServices(t.db, { requireConsent })), { prefix: "/zone-a" });
  const patient = (await createSession(t.db, "patient", patientId)).token;
  const doctor = (await createSession(t.db, "doctor", doctorId)).token;
  const otherDoctorId = "d0c70000-0000-4000-8000-000000000099";
  await t.db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" });
  const otherDoctor = (await createSession(t.db, "doctor", otherDoctorId)).token;
  return { app, patient, doctor, otherDoctor, db: t.db };
}
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

describe("zone services", () => {
  it("patient routes need a patient session and know who is calling", async () => {
    const { app, patient, doctor } = await setup();
    expect((await app.inject({ url: "/zone-a/mine" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/zone-a/mine", headers: auth(doctor) })).statusCode).toBe(401);
    const r = await app.inject({ url: "/zone-a/mine", headers: auth(patient) });
    expect(r.statusCode).toBe(200);
    expect(r.body).toBe(patientId);
  });

  it("doctors only reach their own patients", async () => {
    const { app, doctor, otherDoctor, patient } = await setup();
    expect((await app.inject({ url: `/zone-a/patients/${patientId}`, headers: auth(doctor) })).body).toBe(patientId);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}`, headers: auth(otherDoctor) })).statusCode).toBe(404);
    expect((await app.inject({ url: "/zone-a/patients/not-a-uuid", headers: auth(doctor) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}`, headers: auth(patient) })).statusCode).toBe(401);
  });

  it("writes to the shared journal", async () => {
    const { app, patient, db } = await setup();
    expect((await app.inject({ method: "POST", url: "/zone-a/note", headers: auth(patient) })).statusCode).toBe(200);
    const entries = await createZoneServices(db).journal.list({ patientId, types: ["a.test"] });
    expect(entries).toHaveLength(1);
  });

  it("with requireConsent, refuses the patient's data until the current consent is accepted", async () => {
    const { app, patient, db } = await setup(true);
    const r = await app.inject({ method: "POST", url: "/zone-a/note", headers: auth(patient) });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ error: "consent-required", version: CONSENT_VERSION });
    expect(await createZoneServices(db).journal.list({ patientId, types: ["a.test"] })).toHaveLength(0);
    expect((await app.inject({ url: "/zone-a/mine" })).statusCode).toBe(401);
    await acceptConsent(db, patientId, CONSENT_VERSION);
    expect((await app.inject({ method: "POST", url: "/zone-a/note", headers: auth(patient) })).statusCode).toBe(200);
  });
});
