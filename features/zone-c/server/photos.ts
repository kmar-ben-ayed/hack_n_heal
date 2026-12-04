import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { integer, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { Db } from "@hk/db";

/** Zone C tables, in schema zone_c. They reference core.* only (see migrations/). */
export const zoneC = pgSchema("zone_c");

export const migrations = zoneC.table("_migrations", {
  name: text("name").primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Meal photos. Not journal entries: the journal is append-only, and a photo must be deletable
 * (unused photos are purged; erasure on request). The meal entry names the photo by its id.
 */
export const mealPhotos = zoneC.table("meal_photos", {
  id: uuid("id").primaryKey(),
  patientId: uuid("patient_id").notNull(),
  mime: text("mime").notNull(),
  dataBase64: text("data_base64").notNull(),
  bytes: integer("bytes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
});

export const ZONE_C_MIGRATIONS_DIR = fileURLToPath(new URL("./migrations/", import.meta.url));

/** Applies zone C's SQL migrations (c_NNNN_*.sql, in order) once each. Safe to call at every start. */
export async function migrateZoneC(db: Db, dir = ZONE_C_MIGRATIONS_DIR): Promise<string[]> {
  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS zone_c`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS zone_c._migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await db.select({ name: migrations.name }).from(migrations)).map((r) => r.name));
  const applied: string[] = [];
  for (const file of readdirSync(dir).filter((f) => /^c_\d{4}_.+\.sql$/.test(f)).sort()) {
    if (done.has(file)) continue;
    const statements = readFileSync(join(dir, file), "utf8").split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
    await db.transaction(async (tx) => {
      for (const s of statements) await tx.execute(sql.raw(s));
      await tx.insert(migrations).values({ name: file });
    });
    applied.push(file);
  }
  return applied;
}

/** Days a photo no meal names is kept before it is deleted (the patient took it, then logged no meal). */
export const UNUSED_PHOTO_DAYS = 2;

export function photoStore(db: Db) {
  return {
    async add(patientId: string, mime: string, bytes: Buffer, at: Date): Promise<string> {
      const id = globalThis.crypto.randomUUID();
      await db.insert(mealPhotos).values({ id, patientId, mime, dataBase64: bytes.toString("base64"), bytes: bytes.length, createdAt: at });
      return id;
    },
    /** This patient's photo, or null (another patient's photo is never returned). */
    async get(patientId: string, id: string): Promise<{ mime: string; dataBase64: string } | null> {
      const [row] = await db
        .select({ mime: mealPhotos.mime, dataBase64: mealPhotos.dataBase64 })
        .from(mealPhotos)
        .where(and(eq(mealPhotos.id, id), eq(mealPhotos.patientId, patientId)));
      return row ?? null;
    },
    /** Deletes this patient's photos older than UNUSED_PHOTO_DAYS that no meal names. */
    async purgeUnused(patientId: string, used: ReadonlySet<string>, now: Date): Promise<number> {
      const before = new Date(now.getTime() - UNUSED_PHOTO_DAYS * 86_400_000);
      const old = await db.select({ id: mealPhotos.id }).from(mealPhotos).where(and(eq(mealPhotos.patientId, patientId), lt(mealPhotos.createdAt, before)));
      const unused = old.map((r) => r.id).filter((id) => !used.has(id));
      if (unused.length) await db.delete(mealPhotos).where(and(eq(mealPhotos.patientId, patientId), inArray(mealPhotos.id, unused)));
      return unused.length;
    },
  };
}
