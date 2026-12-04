import { afterEach, describe, expect, it } from "vitest";
import type { JournalEntry, ModuleId, PatientId, PatientSummaryResponse } from "@hk/contracts";
import { acceptConsent, createSession, setModules } from "@hk/auth";
import { CONSENT_VERSION } from "@hk/contracts";
import { doctors } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import { buildApp } from "../src/app.js";

// Fixture rows: patient 1 is followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const otherDoctorId = "d0c70000-0000-4000-8000-000000000099";
const MODULES: ModuleId[] = ["b.prescription", "b.dose-of-day", "c.activity"];

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const day = (offset: number) => new Date(Date.now() + 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

describe("before-consultation page (K2)", () => {
  it("gathers lines from several zones, each linked to this patient's dated entries", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await t.db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" });
    await setModules(t.db, patientId, MODULES);
    await acceptConsent(t.db, patientId, CONSENT_VERSION);
    const app = await buildApp(t.db);
    const h = (token: string) => ({ authorization: `Bearer ${token}` });
    const patient = h((await createSession(t.db, "patient", patientId)).token);
    const doctor = h((await createSession(t.db, "doctor", doctorId)).token);
    const other = h((await createSession(t.db, "doctor", otherDoctorId)).token);

    // Zone B: a plan since 3 days ago, one intake answered. Zone C: one activity.
    const PRED = "00000000-0000-4000-8000-00000000000c";
    const plan = { medications: [{ id: PRED, name: "Prednisone", dose: "5 mg", schedule: { kind: "daily", times: ["00:00"] }, startDate: day(-3) }] };
    expect((await app.inject({ method: "PUT", url: `/zone-b/patients/${patientId}/plan`, headers: doctor, payload: plan })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/zone-b/doses", headers: patient, payload: { medicationId: PRED, slot: `${day(-1)}T00:00`, status: "taken" } })).statusCode).toBe(201);
    // Activities are noted the same Tunisian day: "now" is always today, at any hour.
    const doneAt = new Date().toISOString();
    expect((await app.inject({ method: "POST", url: "/zone-c/activity", headers: patient, payload: { doneAt, kind: "walk", minutes: 30 } })).statusCode).toBe(201);

    const r = await app.inject({ url: `/core/patients/${patientId}/summary`, headers: doctor });
    expect(r.statusCode).toBe(200);
    const s = r.json<PatientSummaryResponse>();
    expect(new Set(s.lines.map((l) => l.zone))).toEqual(new Set(["zone-b", "zone-c"]));
    const b = s.lines.find((l) => l.zone === "zone-b")!;
    expect(b.text).toContain("Prednisone");
    expect(b.sourceEntryIds.length).toBeGreaterThanOrEqual(2); // the plan + the answer
    const c = s.lines.find((l) => l.messageKey === "c.summary.activity")!;
    expect(c.text).toContain("30 min");

    // Clicking a line: its dated entries, this patient's only.
    const entries = (await app.inject({ url: `/core/patients/${patientId}/entries?ids=${b.sourceEntryIds.join(",")},00000000-0000-4000-8000-000000000000`, headers: doctor })).json<JournalEntry[]>();
    expect(entries.map((e) => e.id).sort()).toEqual([...b.sourceEntryIds].sort());
    expect(entries.every((e) => e.patientId === patientId && e.submittedAt)).toBe(true);

    expect((await app.inject({ url: `/core/patients/${patientId}/summary`, headers: other })).statusCode).toBe(404);
    expect((await app.inject({ url: `/core/patients/${patientId}/entries?ids=${b.sourceEntryIds[0]}`, headers: other })).statusCode).toBe(404);
    expect((await app.inject({ url: `/core/patients/${patientId}/summary`, headers: patient })).statusCode).toBe(401);
    expect((await app.inject({ url: `/core/patients/${patientId}/summary?from=2026-12-10T00:00:00.000Z&to=2026-12-01T00:00:00.000Z`, headers: doctor })).statusCode).toBe(400);
  });
});
