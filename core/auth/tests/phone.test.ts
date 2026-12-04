import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { PhoneItems, PhonePatient, PhoneResponse } from "@hk/contracts";
import { doctors } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import { eq } from "drizzle-orm";
import { corePhoneRoutes, createSession, setModules } from "../src/index.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

// Fixture rows: patient 1 (fr) is followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111";
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-04T09:00:00.000Z");

describe("phone reminders and pinned cards (GET /core/me/phone)", () => {
  it("keeps only valid items inside the window, once each, and adds the doctor's numbers to a card that asks", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId as PhonePatient["id"], ["b.reminders"]);
    await t.db.update(doctors).set({ phone: "+216 71 000 000", secretaryPhone: "+216 71 000 001" }).where(eq(doctors.id, doctorId));
    let seen: PhonePatient | null = null;
    const reminder = (id: string, at: string) => ({ id, zone: "zone-b" as const, at, title: "Médicament de 20:00", body: "Hydroxychloroquine · 200 mg" });
    const app = Fastify();
    await app.register(
      corePhoneRoutes(t.db, {
        now: () => NOW,
        build: async (p): Promise<PhoneItems[]> => {
          seen = p;
          return [
            {
              reminders: [
                reminder("b|x|2026-12-04T20:00", "2026-12-04T19:00:00.000Z"),
                reminder("b|x|2026-12-04T20:00", "2026-12-04T19:00:00.000Z"), // same id twice
                reminder("b|x|past", "2026-12-04T07:00:00.000Z"), // before now
                reminder("b|x|far", "2026-12-20T07:00:00.000Z"), // after the window
                { ...reminder("bad", "2026-12-05T07:00:00.000Z"), title: "" }, // breaks the contract
              ],
              pinned: [{ id: "b.steroid-card", zone: "zone-b", title: "Je prends des corticoïdes", body: "Prednisone : 10 mg le 04/12", careTeam: true }],
            },
            { reminders: [reminder("c|alarm", "2026-12-04T11:00:00.000Z")], pinned: [] },
          ];
        },
      }),
      { prefix: "/core" },
    );
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const res = await app.inject({ url: "/core/me/phone", headers: { authorization: patient } });
    expect(res.statusCode).toBe(200);
    const body = res.json<PhoneResponse>();
    expect(seen).toMatchObject({ id: patientId, locale: "fr", modules: ["b.reminders"] });
    expect(body.reminders.map((r) => r.id)).toEqual(["c|alarm", "b|x|2026-12-04T20:00"]);
    expect(body.pinned).toHaveLength(1);
    expect(body.pinned[0]!.body).toBe("Prednisone : 10 mg le 04/12\n☎ Dr Fictif · +216 71 000 000 · +216 71 000 001");

    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    expect((await app.inject({ url: "/core/me/phone", headers: { authorization: doctor } })).statusCode).toBe(401);
  });

  it("a failing zone gives an empty answer, not an error", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    const app = Fastify();
    await app.register(corePhoneRoutes(t.db, { now: () => NOW, build: async () => Promise.reject(new Error("zone down")) }), { prefix: "/core" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const body = (await app.inject({ url: "/core/me/phone", headers: { authorization: patient } })).json<PhoneResponse>();
    expect(body).toMatchObject({ reminders: [], pinned: [] });
  });
});
