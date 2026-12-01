import { describe, expect, it } from "vitest";
import { PatientId } from "@hk/contracts";
import { makeEntry, type JournalStore } from "../src/index.js";

/** Behaviour every JournalStore must have. Patients p1 and p2 must exist in the store's database. */
export const p1 = PatientId.parse("11111111-1111-4111-8111-111111111111");
export const p2 = PatientId.parse("22222222-2222-4222-8222-222222222222");
const at = (day: number) => new Date(Date.UTC(2026, 0, day, 20)).toISOString();

export function journalStoreSuite(name: string, create: () => Promise<JournalStore>) {
  describe(`${name} journal`, () => {
    it("stores and returns an entry unchanged", async () => {
      const j = await create();
      const e = await j.append(
        makeEntry({ patientId: p1, zone: "zone-a", type: "a.daily-checkin", payload: { fatigue: 7, note: "fatiguée" }, occurredAt: at(4) }),
      );
      expect(await j.get(e.id)).toEqual(e);
    });

    it("filters by patient, type and date range, in submission order", async () => {
      const j = await create();
      await j.append(makeEntry({ patientId: p1, zone: "zone-a", type: "a.glucose-reading", payload: { mgDl: 140 }, submittedAt: at(3) }));
      await j.append(makeEntry({ patientId: p1, zone: "zone-a", type: "a.glucose-reading", payload: { mgDl: 250 }, submittedAt: at(1) }));
      await j.append(makeEntry({ patientId: p1, zone: "zone-c", type: "c.meal", payload: {}, submittedAt: at(2) }));
      await j.append(makeEntry({ patientId: p2, zone: "zone-a", type: "a.glucose-reading", payload: { mgDl: 90 }, submittedAt: at(2) }));

      const glucose = await j.list({ patientId: p1, types: ["a.glucose-reading"] });
      expect(glucose.map((e) => e.payload.mgDl)).toEqual([250, 140]);
      expect(await j.list({ patientId: p1, from: at(2), to: at(2) })).toHaveLength(1);
      expect(await j.list({ patientId: p2 })).toHaveLength(1);
    });

    it("rejects entries that break the contract", async () => {
      const j = await create();
      const bad = { ...makeEntry({ patientId: p1, zone: "zone-a", type: "a.x", payload: {} }), type: "no-prefix" };
      await expect(j.append(bad)).rejects.toThrow();
    });

    it("is append-only: duplicate ids are refused and returned copies can't change the store", async () => {
      const j = await create();
      const e = await j.append(makeEntry({ patientId: p1, zone: "zone-b", type: "b.dose-taken", payload: { taken: true } }));
      await expect(j.append(e)).rejects.toThrow(/already exists/);
      e.payload.taken = false;
      expect((await j.get(e.id))?.payload.taken).toBe(true);
    });
  });
}
