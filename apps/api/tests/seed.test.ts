import { afterEach, describe, expect, it } from "vitest";
import type { PatientAlertSummary, PatientSummaryResponse } from "@hk/contracts";
import { createTestDb } from "@hk/db/testing";
import { buildApp } from "../src/app.js";
import { seedDemo } from "../src/demoSeed.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const DOCTOR = { doctorEmail: "demo@hacknheal.test", doctorPassword: "demo-doctor-pass" };

describe("demo seed (K3)", () => {
  it("fills the clinic and the patient app from the fictitious scenario, and a second run adds nothing", async () => {
    const t = await createTestDb();
    close = t.close;
    const r = await seedDemo(t.db, DOCTOR);
    expect(r.created).toBe(true);
    expect(r.entries).toBeGreaterThan(60);
    const app = await buildApp(t.db);

    const login = async (url: string, payload: object) => {
      const res = await app.inject({ method: "POST", url, payload });
      expect(res.statusCode).toBe(200);
      return { authorization: `Bearer ${res.json<{ token: string }>().token}` };
    };
    const doctor = await login("/core/doctor/login", { email: DOCTOR.doctorEmail, password: DOCTOR.doctorPassword });
    const patient = await login("/core/patient/login", { email: r.email, password: r.password });

    // The missed-dose rule is met on the last evenings: one open level-2 alert in the patient list.
    const alerts = (await app.inject({ url: "/core/alerts", headers: doctor })).json<PatientAlertSummary[]>();
    expect(alerts).toEqual([expect.objectContaining({ patientId: r.patientId, openCount: 1, highestOpenLevel: 2 })]);

    // The before-consultation card has lines from the three zones.
    const s = (await app.inject({ url: `/core/patients/${r.patientId}/summary`, headers: doctor })).json<PatientSummaryResponse>();
    expect(new Set(s.lines.map((l) => l.zone))).toEqual(new Set(["zone-a", "zone-b", "zone-c"]));

    // The patient sees today in the taper's third step, and the practice numbers on the emergency sheet.
    const taper = (await app.inject({ url: "/zone-b/taper", headers: patient })).json<{ tapers: { today: object }[] }>();
    expect(taper.tapers[0]?.today).toMatchObject({ kind: "step", step: 3, steps: 3, dose: "10 mg" });
    expect((await app.inject({ url: "/core/me/care-team", headers: patient })).json()).toMatchObject({ doctorPhone: "+216 71 000 000" });
    // The corticosteroid card follows the taper: today's step dose.
    expect((await app.inject({ url: "/zone-b/emergency-card", headers: patient })).json<{ medications: object[] }>().medications).toEqual([expect.objectContaining({ name: "Prednisone", dose: "10 mg" })]);

    const again = await seedDemo(t.db, DOCTOR);
    expect(again).toMatchObject({ created: false, patientId: r.patientId, entries: 0 });
  });
});
