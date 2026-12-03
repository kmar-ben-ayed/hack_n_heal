import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ModuleId, PatientId } from "@hk/contracts";
import type { ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import { INJECTION_AREAS, InjectionSiteInput, type InjectionArea, type InjectionSitesResponse } from "../contracts.js";
import type { RouteHelpers } from "./helpers.js";

/**
 * Task B9: where the patient injected. The app keeps the area and date; after 3 injections in a row on the
 * same area it asks to use another area, and the screen reminds the patient to feel for lumps and show any to
 * a nurse or their doctor. The body map is 2D (the spec's 3D model is not built).
 */
export const INJECTION_MODULE: ModuleId = "b.injection-sites";
const Payload = z.object({ area: z.enum(INJECTION_AREAS) });

export async function injectionSites(s: Pick<ZoneServices, "journal">, patientId: PatientId): Promise<InjectionSitesResponse> {
  const recent = (await s.journal.list({ patientId, types: ["b.injection-site"] }))
    .flatMap((e) => {
      const p = Payload.safeParse(e.payload);
      return p.success ? [{ area: p.data.area as InjectionArea, at: e.submittedAt }] : [];
    })
    .reverse() // the journal lists in submission order: newest first
    .slice(0, 10);
  const last3 = recent.slice(0, 3);
  const sameAreaStreak = last3.length === 3 && last3.every((r) => r.area === last3[0]!.area) ? last3[0]!.area : null;
  return { recent, sameAreaStreak, otherAreas: INJECTION_AREAS.filter((a) => !last3.some((r) => r.area === a)) };
}

export function injectionRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers) {
  const patientOnly = { preHandler: s.requirePatient };
  app.get("/injection-sites", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, INJECTION_MODULE);
    return ctx && injectionSites(s, ctx.patient.id);
  });
  app.post("/injection-sites", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, INJECTION_MODULE);
    if (!ctx) return;
    const input = InjectionSiteInput.parse(req.body);
    await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.injection-site", payload: input, source: "patient" }, h.now));
    return reply.code(201).send(await injectionSites(s, ctx.patient.id));
  });
  app.get("/patients/:id/injection-sites", { preHandler: s.requireDoctor }, async (req, reply) => {
    const ctx = await h.followed(req, reply);
    return ctx && injectionSites(s, ctx.patient.id);
  });
}
