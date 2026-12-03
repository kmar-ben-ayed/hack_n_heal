import type { FastifyInstance } from "fastify";
import type { ModuleId, PatientId } from "@hk/contracts";
import type { ZoneServices } from "@hk/auth";
import type { EmergencyCardResponse } from "../contracts.js";
import { dayOf, doseOn, planFor, taperDay } from "../domain/schedule.js";
import type { RouteHelpers } from "./helpers.js";
import { planVersions } from "./routes.js";

/**
 * Task B6: the corticosteroid emergency card. It lists the drugs the doctor put on the card with the
 * doctor's dose for today (the taper step's dose when there is a taper), so it follows the taper down.
 * A real lock-screen card is not built: the screen is labelled simulated.
 */
export const CARD_MODULE: ModuleId = "b.emergency-card";

export async function emergencyCard(s: Pick<ZoneServices, "journal">, patientId: PatientId, day: string): Promise<EmergencyCardResponse> {
  const plan = planFor(await planVersions(s.journal, patientId), day);
  return {
    day,
    simulated: true,
    medications: (plan?.medications ?? [])
      .filter((m) => m.steroidCard)
      .map((m) => {
        const t = taperDay(m, day);
        return { medicationId: m.id, name: m.name, dose: doseOn(m, day), taper: t?.kind === "step" ? { step: t.step, steps: t.steps } : null };
      }),
  };
}

export function cardRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers) {
  app.get("/emergency-card", { preHandler: s.requirePatient }, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, CARD_MODULE);
    return ctx && emergencyCard(s, ctx.patient.id, dayOf(h.now().toISOString()));
  });
}
