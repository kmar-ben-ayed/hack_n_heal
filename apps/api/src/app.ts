import cors from "@fastify/cors";
import Fastify from "fastify";
import { coreAuthRoutes, createZoneServices, type ZoneApiRouter } from "@hk/auth";
import type { Db } from "@hk/db";
import { zones } from "./zones.js";

/** Builds the API without listening, so tests can call it with app.inject(). */
export async function buildApp(db: Db, opts: { logger?: boolean; corsOrigin?: string | string[] | boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false });
  await app.register(cors, { origin: opts.corsOrigin ?? true });
  app.get("/health", async () => ({ ok: true, zones: zones.map((z) => z.id) }));
  await app.register(coreAuthRoutes(db), { prefix: "/core" });
  // Each zone router gets the database, the journal and the login checks (see ZoneServices in @hk/auth).
  const services = createZoneServices(db);
  for (const z of zones) {
    if (z.apiRouter) await app.register((z.apiRouter as ZoneApiRouter)(services), { prefix: `/${z.id}` });
  }
  return app;
}
