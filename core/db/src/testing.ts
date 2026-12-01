import { DEV_TEST_DOCTOR, DEV_TEST_PATIENTS } from "./fixtures.js";
import { MIGRATIONS_DIR, schema, type Db } from "./index.js";

/**
 * A fresh in-process Postgres (PGlite) with all core migrations applied.
 * Used by tests so nobody needs Docker to run `pnpm test`.
 */
export async function createTestDb(opts: { withFixtures?: boolean } = {}): Promise<{ db: Db; close: () => Promise<void> }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  if (opts.withFixtures) {
    await db.insert(schema.doctors).values(DEV_TEST_DOCTOR);
    await db.insert(schema.patients).values(DEV_TEST_PATIENTS);
  }
  return { db: db as unknown as Db, close: () => client.close() };
}
