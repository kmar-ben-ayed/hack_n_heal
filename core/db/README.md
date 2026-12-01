# @hk/db (owner: Kmar)

Drizzle tables for the `core` Postgres schema and the migrations that create them.

- `connect()` opens the docker-compose Postgres (`DATABASE_URL`) and applies migrations.
- `createTestDb()` from `@hk/db/testing` gives each test a fresh in-process Postgres (PGlite), so `pnpm test` needs no Docker.
- After changing `src/schema.ts`: `pnpm --filter @hk/db generate`, then commit the new file in `migrations/`.
- Zone tables live in their own schema (`zone_a`, `zone_b`, `zone_c`) inside each zone's `server/` folder and may reference `core.patients`, never another zone.
- `core.journal_entries` is append-only: a trigger refuses UPDATE and DELETE.
