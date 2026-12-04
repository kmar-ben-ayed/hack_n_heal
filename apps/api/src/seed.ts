import { connect } from "@hk/db";
import { seedDemo } from "./demoSeed.js";

// `pnpm db:seed`: adds the fictitious demo patient (data/synthetic/demo-lupus-prednisone.yaml) for the demo doctor.
const { db } = await connect();
const r = await seedDemo(db, {
  doctorEmail: process.env.DEMO_DOCTOR_EMAIL ?? "demo@hacknheal.test",
  doctorPassword: process.env.DEMO_DOCTOR_PASSWORD ?? "change-me",
});
if (r.created) {
  console.log(`Demo patient created (${r.entries} entries). Patient app login: ${r.email} / ${r.password}. Activation code: ${r.activationCode}`);
} else {
  console.log(`Demo patient already there (${r.email} / ${r.password}). To reseed, start from an empty database: the journal is append-only.`);
}
process.exit(0);
