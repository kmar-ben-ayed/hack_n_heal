import { afterEach, describe, expect, it } from "vitest";
import { createTestDb } from "@hk/db/testing";
import { mealPhotos, migrateZoneC, photoStore, UNUSED_PHOTO_DAYS } from "../server/photos.js";

// Fixture patients from createTestDb({ withFixtures: true }).
const patientId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const day = 86_400_000;
const now = new Date("2026-12-04T09:00:00Z");

let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

describe("meal photos (zone_c.meal_photos)", () => {
  it("are deletable: photos no meal names are purged after a while, the others stay", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await migrateZoneC(t.db);
    expect(await migrateZoneC(t.db)).toEqual([]); // applied once
    const photos = photoStore(t.db);
    const img = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    const old = new Date(now.getTime() - (UNUSED_PHOTO_DAYS + 1) * day);
    const used = await photos.add(patientId, "image/jpeg", img, old);
    const unused = await photos.add(patientId, "image/jpeg", img, old);
    const recent = await photos.add(patientId, "image/jpeg", img, now);
    const others = await photos.add(otherId, "image/jpeg", img, old);

    expect(await photos.purgeUnused(patientId, new Set([used]), now)).toBe(1);
    const left = (await t.db.select({ id: mealPhotos.id }).from(mealPhotos)).map((r) => r.id).sort();
    expect(left).toEqual([used, recent, others].sort());
    expect(await photos.get(patientId, unused)).toBeNull();
    // A patient never gets another patient's photo.
    expect(await photos.get(patientId, others)).toBeNull();
    expect(await photos.get(otherId, others)).toMatchObject({ mime: "image/jpeg" });
  });
});
