import { fileURLToPath } from "node:url";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.js";

export { schema };
export * from "./schema.js";

/** Any Drizzle Postgres database with the core schema: real Postgres in dev, PGlite in tests. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

/** Connects to the Postgres from docker-compose (or DATABASE_URL) and applies core migrations. */
export async function connect(url = process.env.DATABASE_URL): Promise<{ db: Db; close: () => Promise<void> }> {
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  const { default: postgres } = await import("postgres");
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  const client = postgres(url, { max: 5 });
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db: db as unknown as Db, close: () => client.end() };
}
