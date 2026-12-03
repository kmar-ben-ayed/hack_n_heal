import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { AccessLogDay, Caregiver, CaregiverView, ConsentStatus, CreateCaregiverResponse, PatientId, SummaryItem, ThresholdRule } from "@hk/contracts";
import { CONSENT_VERSION } from "@hk/contracts";
import { doctors } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import { createPostgresJournal, makeEntry } from "@hk/journal";
import { coreAuthRoutes, corePrivacyRoutes, coreSummaryRoutes, createSession, createZoneServices, raiseAlert, type ZoneApiRouter } from "../src/index.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

// Fixture rows from createTestDb({ withFixtures: true }): patient 1 is followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const otherDoctorId = "d0c70000-0000-4000-8000-000000000099";

/** A zone route the doctor reads, mounted like apps/api does. */
const fakeZone: ZoneApiRouter = (s) => async (app) => {
  app.get<{ Params: { patientId: string } }>("/patients/:patientId/thing", { preHandler: s.requireDoctor }, async (req, reply) => {
    const p = await s.patientForCurrentDoctor(req, req.params.patientId);
    return p ? { ok: true } : reply.code(404).send({ error: "not-found" });
  });
};

async function setup() {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await t.db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" });
  const journal = createPostgresJournal(t.db);
  const a = await journal.append(makeEntry({ patientId, zone: "zone-a", type: "a.test", payload: {} }));
  const b = await journal.append(makeEntry({ patientId, zone: "zone-b", type: "b.test", payload: {} }));
  const line = (zone: "zone-a" | "zone-b", id: string): SummaryItem => ({ zone, kind: "highlight", messageKey: `${zone}.line`, params: {}, sourceEntryIds: [id as SummaryItem["sourceEntryIds"][number]], priority: 0 });

  const app = Fastify();
  await app.register(coreAuthRoutes(t.db), { prefix: "/core" });
  await app.register(corePrivacyRoutes(t.db), { prefix: "/core" });
  await app.register(coreSummaryRoutes(t.db, { build: async () => [line("zone-a", a.id), line("zone-b", b.id)], text: (i) => `texte ${i.zone}` }), { prefix: "/core" });
  await app.register(fakeZone(createZoneServices(t.db)), { prefix: "/zone-b" });
  const token = async (role: "patient" | "doctor", id: string) => ({ authorization: `Bearer ${(await createSession(t.db, role, id)).token}` });
  const h = { patient: await token("patient", patientId), doctor: await token("doctor", doctorId), other: await token("doctor", otherDoctorId) };
  return { t, app, h };
}

describe("consent (K6)", () => {
  it("a new patient has not consented; accepting the current text is recorded once", async () => {
    const { app, h } = await setup();
    const get = async () => (await app.inject({ url: "/core/me/consent", headers: h.patient })).json<ConsentStatus>();
    expect(await get()).toEqual({ version: CONSENT_VERSION, acceptedAt: null });
    expect((await app.inject({ method: "POST", url: "/core/me/consent", headers: h.patient, payload: { version: "old" } })).statusCode).toBe(409);
    const ok = await app.inject({ method: "POST", url: "/core/me/consent", headers: h.patient, payload: { version: CONSENT_VERSION } });
    expect(ok.json<ConsentStatus>().acceptedAt).not.toBeNull();
    await app.inject({ method: "POST", url: "/core/me/consent", headers: h.patient, payload: { version: CONSENT_VERSION } });
    expect((await get()).acceptedAt).toBe(ok.json<ConsentStatus>().acceptedAt);
    expect((await app.inject({ url: "/core/me/consent", headers: h.doctor })).statusCode).toBe(401);
  });
});

describe("access log (K6)", () => {
  it("each doctor read of the record adds a row; the patient sees them by doctor and day; failed reads add nothing", async () => {
    const { app, h } = await setup();
    await app.inject({ url: `/core/patients/${patientId}`, headers: h.doctor });
    await app.inject({ url: `/core/patients/${patientId}/summary`, headers: h.doctor });
    await app.inject({ url: `/zone-b/patients/${patientId}/thing`, headers: h.doctor });
    expect((await app.inject({ url: `/core/patients/${patientId}`, headers: h.other })).statusCode).toBe(404);
    expect((await app.inject({ url: `/zone-b/patients/${patientId}/thing`, headers: h.other })).statusCode).toBe(404);

    const log = (await app.inject({ url: "/core/me/access-log", headers: h.patient })).json<AccessLogDay[]>();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ count: 3, day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(log[0]!.doctorName).not.toBe("Autre");
  });
});

describe("caregiver access (K6)", () => {
  it("the relative sees only what the patient switched on; switching off hides it; removing ends the code", async () => {
    const { t, app, h } = await setup();
    const add = await app.inject({ method: "POST", url: "/core/me/caregivers", headers: h.patient, payload: { name: "Sonia", relation: "fille", scopes: ["treatment", "alerts"] } });
    expect(add.statusCode).toBe(201);
    const { caregiver, code } = add.json<CreateCaregiverResponse>();
    expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect((await app.inject({ url: "/core/me/caregivers", headers: h.patient })).json<Caregiver[]>()).toEqual([caregiver]);

    const rule: ThresholdRule = { id: "r", metric: "m", bands: [{ above: 0, level: 2 }], levelIfMissing: 2, setBy: "doctor" };
    await raiseAlert(t.db, { zone: "zone-b", patientId, ruleId: "r", observation: { metric: "m", value: 1 }, sourceEntryIds: [] }, rule, { excerpt: "détail clinique" });

    const view = (c = code) => app.inject({ method: "POST", url: "/core/caregiver/view", payload: { code: c.toLowerCase() } });
    let v = (await view()).json<CaregiverView>();
    expect(v.lines.map((l) => l.zone)).toEqual(["zone-b"]);
    expect(v.alerts).toEqual([{ level: 2, messageKey: "safety.contact-doctor-today", createdAt: expect.any(String) }]);
    expect(JSON.stringify(v)).not.toContain("détail clinique");

    // Switch "treatment" and "alerts" off, "symptoms" on.
    const put = await app.inject({ method: "PUT", url: `/core/me/caregivers/${caregiver.id}`, headers: h.patient, payload: { scopes: ["symptoms"] } });
    expect(put.json<Caregiver>().scopes).toEqual(["symptoms"]);
    v = (await view()).json<CaregiverView>();
    expect(v.lines.map((l) => l.zone)).toEqual(["zone-a"]);
    expect(v.alerts).toEqual([]);

    // Another patient's session can't touch it; removing it ends the code.
    expect((await app.inject({ method: "DELETE", url: `/core/me/caregivers/${caregiver.id}`, headers: h.doctor })).statusCode).toBe(401);
    expect((await app.inject({ method: "DELETE", url: `/core/me/caregivers/${caregiver.id}`, headers: h.patient })).statusCode).toBe(204);
    expect((await view()).statusCode).toBe(404);
    expect((await app.inject({ url: "/core/me/caregivers", headers: h.patient })).json()).toEqual([]);
    expect((await view("ZZZZ-ZZZZ")).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/core/me/caregivers", headers: h.patient, payload: { name: "", scopes: [] } })).statusCode).toBe(400);
  });
});
