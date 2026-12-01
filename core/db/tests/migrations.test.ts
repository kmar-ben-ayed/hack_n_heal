import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { journalEntries } from "../src/index.js";
import { createTestDb } from "../src/testing.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

describe("core migrations", () => {
  it("create the core tables", async () => {
    const t = await createTestDb();
    close = t.close;
    const rows = await t.db.execute(sql`select table_name from information_schema.tables where table_schema = 'core' order by 1`);
    const names = (rows as unknown as { rows: { table_name: string }[] }).rows.map((r) => r.table_name);
    expect(names).toEqual(expect.arrayContaining(["doctors", "journal_entries", "patient_modules", "patients"]));
  });

  it("refuse to edit or delete a journal entry", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    const now = new Date();
    await t.db.insert(journalEntries).values({
      id: "33333333-3333-4333-8333-333333333333", patientId: "11111111-1111-4111-8111-111111111111",
      zone: "zone-a", type: "a.daily-checkin", payload: { fatigue: 7 }, submittedAt: now, recordedAt: now,
      source: "patient", inputMode: "form",
    });
    await expect(t.db.update(journalEntries).set({ type: "a.edited" })).rejects.toThrow(/append-only/);
    await expect(t.db.delete(journalEntries)).rejects.toThrow(/append-only/);
  });
});
