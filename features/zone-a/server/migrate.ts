import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import type { Db } from "@hk/db";
import { migrations } from "./schema.js";

export const ZONE_A_MIGRATIONS_DIR = fileURLToPath(new URL("./migrations/", import.meta.url));

/**
 * Applies zone A's SQL migrations (a_NNNN_*.sql, in order) once each. Creates schema zone_a if
 * needed, since only the docker-compose database creates it at init. Safe to call at every start.
 */
export async function migrateZoneA(db: Db, dir = ZONE_A_MIGRATIONS_DIR): Promise<string[]> {
  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS zone_a`);
  await db.execute(
    sql`CREATE TABLE IF NOT EXISTS zone_a._migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
  );
  const done = new Set((await db.select({ name: migrations.name }).from(migrations)).map((r) => r.name));
  const files = readdirSync(dir).filter((f) => /^a_\d{4}_.+\.sql$/.test(f)).sort();
  const applied: string[] = [];
  for (const file of files) {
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
