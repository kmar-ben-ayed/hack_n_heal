import cors from "@fastify/cors";
import Fastify from "fastify";
import { coreAppointmentRoutes, coreAuthRoutes, corePhoneRoutes, doctorSignupRoutes, corePrivacyRoutes, coreSummaryRoutes, createZoneServices, type ZoneApiRouter } from "@hk/auth";
import type { Db } from "@hk/db";
import { buildSummary } from "@hk/summary";
import { summaryText, zones } from "./zones.js";

/** Builds the API without listening, so tests can call it with app.inject(). */
/**
 * demoSignup: the doctor signup with its SIMULATED SMS and self-service verification. Off unless asked for
 * (DEMO_SIGNUP=on): with it on, anyone can open a doctor account.
 */
export async function buildApp(db: Db, opts: { logger?: boolean; corsOrigin?: string | string[] | boolean; demoSignup?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false });
  await app.register(cors, { origin: opts.corsOrigin ?? true });
  // Health data: never cached by a browser or a proxy, never sniffed as another type, never framed.
  app.addHook("onRequest", async (_req, reply) => {
    reply.header("cache-control", "no-store");
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-frame-options", "DENY");
    reply.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  });
  app.get("/health", async () => ({ ok: true, zones: zones.map((z) => z.id) }));
  await app.register(coreAuthRoutes(db), { prefix: "/core" });
  await app.register(corePrivacyRoutes(db), { prefix: "/core" });
  // Doctor signup (SMS and the Ordre / scans check simulated) and appointment requests (simulated agenda).
  if (opts.demoSignup) await app.register(doctorSignupRoutes(db), { prefix: "/core" });
  await app.register(coreAppointmentRoutes(db), { prefix: "/core" });
  // Before-consultation page: every enabled zone's summary lines, each linked to its journal entries.
  await app.register(coreSummaryRoutes(db, { build: (patientId, period) => buildSummary(zones, patientId, period), text: summaryText }), { prefix: "/core" });
  // The patient's phone: reminders that ring and cards pinned to the lock screen, from every zone that offers them.
  const empty = { reminders: [], pinned: [] };
  await app.register(
    corePhoneRoutes(db, {
      build: (patient, from, until) =>
        Promise.all(zones.filter((z) => z.getPhoneItems).map((z) => z.getPhoneItems!(patient, from, until).catch((err: unknown) => (app.log.error(err), empty)))),
    }),
    { prefix: "/core" },
  );
  // Each zone router gets the database, the journal and the login checks (see ZoneServices in @hk/auth).
  // Zones refuse the patient's data (and every external AI call) until the current consent is accepted.
  const services = createZoneServices(db, { requireConsent: true });
  for (const z of zones) {
    if (z.apiRouter) await app.register((z.apiRouter as ZoneApiRouter)(services), { prefix: `/${z.id}` });
  }
  return app;
}
