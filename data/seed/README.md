Seed scripts load data/ into the local Postgres. Run: pnpm db:up && pnpm db:seed

`pnpm db:seed` runs apps/api/src/seed.ts. It creates the demo doctor (DEMO_DOCTOR_EMAIL / DEMO_DOCTOR_PASSWORD,
default demo@hacknheal.test / change-me) and the fictitious demo patient described in
data/synthetic/demo-lupus-prednisone.yaml, with four weeks of entries in zones A, B and C.
Running it twice adds nothing. To reseed, start from an empty database.
