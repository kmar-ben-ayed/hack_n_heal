import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { DoctorAppointment, PatientAppointments, PhoneResponse } from "@hk/contracts";
import { createTestDb } from "@hk/db/testing";
import { agendaSlots, coreAppointmentRoutes, corePhoneRoutes, createSession } from "../src/index.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const patient1 = "11111111-1111-4111-8111-111111111111";
const patient2 = "22222222-2222-4222-8222-222222222222";
const doctorId = "d0c70000-0000-4000-8000-000000000001";

describe("appointment requests (simulated agenda)", () => {
  it("the agenda is Monday to Friday, 9-12 and 14-17 Tunis time, from tomorrow", () => {
    const slots = agendaSlots(new Date("2026-12-04T09:00:00Z")); // a Friday
    expect(slots[0]).toBe("2026-12-07T08:00:00.000Z"); // Monday 9:00 in Tunis
    expect(slots).toHaveLength(120);
    expect(slots.some((s) => s.startsWith("2026-12-05") || s.startsWith("2026-12-06"))).toBe(false);
  });

  it("the patient asks, the slot is no longer free, the doctor confirms, and the phone rings 2 hours before", async () => {
    let now = new Date("2026-12-04T09:00:00Z");
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    const app = Fastify();
    await app.register(coreAppointmentRoutes(t.db, { now: () => now }), { prefix: "/core" });
    await app.register(corePhoneRoutes(t.db, { now: () => now, build: async () => [] }), { prefix: "/core" });
    const auth = async (role: "patient" | "doctor", id: string) => `Bearer ${(await createSession(t.db, role, id)).token}`;
    const [p1, p2, doc] = [await auth("patient", patient1), await auth("patient", patient2), await auth("doctor", doctorId)];
    const call = (who: string, method: "GET" | "POST", url: string, payload?: object) => app.inject({ method, url: `/core${url}`, headers: { authorization: who }, payload });

    const view = (await call(p1, "GET", "/me/appointments")).json<PatientAppointments>();
    expect(view.simulated).toBe(true);
    const slot = view.slots[0]!;
    expect((await call(p1, "POST", "/me/appointments", { startsAt: "2026-12-05T08:00:00.000Z" })).json()).toEqual({ error: "not-a-slot" }); // Saturday
    const asked = await call(p1, "POST", "/me/appointments", { startsAt: slot, reason: "Contrôle" });
    expect(asked.statusCode).toBe(201);
    expect(asked.json<PatientAppointments>().mine).toEqual([expect.objectContaining({ startsAt: slot, status: "requested", reason: "Contrôle" })]);
    // Another patient of the same doctor no longer sees that slot and cannot take it.
    expect((await call(p2, "GET", "/me/appointments")).json<PatientAppointments>().slots).not.toContain(slot);
    expect((await call(p2, "POST", "/me/appointments", { startsAt: slot })).json()).toEqual({ error: "slot-taken" });

    const list = (await call(doc, "GET", "/appointments")).json<DoctorAppointment[]>();
    expect(list).toEqual([expect.objectContaining({ patientId: patient1, patientName: "Patient test 1", status: "requested" })]);
    expect((await call(doc, "POST", `/appointments/${list[0]!.id}`, { decision: "confirmed" })).statusCode).toBe(200);
    expect((await call(doc, "POST", `/appointments/${list[0]!.id}`, { decision: "declined" })).statusCode).toBe(409);

    now = new Date(Date.parse(slot) - 24 * 3600_000); // the day before
    const phone = (await call(p1, "GET", "/me/phone")).json<PhoneResponse>();
    expect(phone.reminders).toEqual([
      expect.objectContaining({ zone: "core", at: new Date(Date.parse(slot) - 2 * 3600_000).toISOString(), title: "Rendez-vous médical", body: "Rendez-vous chez votre médecin à 09:00." }),
    ]);
    // The patient cancels: no more reminder.
    expect((await call(p1, "POST", `/me/appointments/${list[0]!.id}/cancel`)).statusCode).toBe(200);
    expect((await call(p1, "GET", "/me/phone")).json<PhoneResponse>().reminders).toEqual([]);
  });
});
