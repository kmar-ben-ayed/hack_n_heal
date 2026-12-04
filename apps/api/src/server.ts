import { ensureDemoDoctor } from "@hk/auth";
import { connect } from "@hk/db";
import { buildApp } from "./app.js";

const { db } = await connect();
/** CLINIC_ORIGIN: comma-separated web origins allowed to call the API (clinic and patient web app). Unset: any origin (local dev). */
const origins = (process.env.CLINIC_ORIGIN ?? "").split(",").map((o) => o.trim()).filter(Boolean);
/** DEMO_SIGNUP=on: doctor signup with the SMS and the verification simulated (demo only). */
const demoSignup = process.env.DEMO_SIGNUP === "on";
const app = await buildApp(db, { logger: true, corsOrigin: origins.length ? origins : true, demoSignup });
if (demoSignup) app.log.warn("DEMO_SIGNUP=on: anyone can open a doctor account (SMS and verification simulated)");

const { DEMO_DOCTOR_EMAIL, DEMO_DOCTOR_PASSWORD } = process.env;
if (DEMO_DOCTOR_EMAIL && DEMO_DOCTOR_PASSWORD) {
  await ensureDemoDoctor(db, { email: DEMO_DOCTOR_EMAIL, password: DEMO_DOCTOR_PASSWORD });
  app.log.info(`Demo doctor ready: ${DEMO_DOCTOR_EMAIL}`);
} else {
  app.log.warn("DEMO_DOCTOR_EMAIL / DEMO_DOCTOR_PASSWORD not set: no doctor can log in");
}

await app.listen({ port: Number(process.env.API_PORT ?? 4000), host: "0.0.0.0" });
