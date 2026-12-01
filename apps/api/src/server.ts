import { ensureDemoDoctor } from "@hk/auth";
import { connect } from "@hk/db";
import { buildApp } from "./app.js";

const { db } = await connect();
const app = await buildApp(db, { logger: true, corsOrigin: process.env.CLINIC_ORIGIN ?? true });

const { DEMO_DOCTOR_EMAIL, DEMO_DOCTOR_PASSWORD } = process.env;
if (DEMO_DOCTOR_EMAIL && DEMO_DOCTOR_PASSWORD) {
  await ensureDemoDoctor(db, { email: DEMO_DOCTOR_EMAIL, password: DEMO_DOCTOR_PASSWORD });
  app.log.info(`Demo doctor ready: ${DEMO_DOCTOR_EMAIL}`);
} else {
  app.log.warn("DEMO_DOCTOR_EMAIL / DEMO_DOCTOR_PASSWORD not set: no doctor can log in");
}

await app.listen({ port: Number(process.env.API_PORT ?? 4000), host: "0.0.0.0" });
