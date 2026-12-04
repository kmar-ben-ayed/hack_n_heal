import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ModuleId, PatientId, PinnedCard } from "@hk/contracts";
import type { ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import type { EmergencyCardResponse } from "../contracts.js";
import { dayOf, doseOn, planFor, taperDay } from "../domain/schedule.js";
import { tb } from "../i18n/index.js";
import type { RouteHelpers } from "./helpers.js";
import { planVersions } from "./routes.js";

/**
 * Task B6: the corticosteroid emergency card. It lists the drugs the doctor put on the card with the
 * doctor's dose for today (the taper step's dose when there is a taper), so it follows the taper down.
 * On a phone, the patient can pin it to the notification area so it can be read on the lock screen
 * (the app refreshes it each time it opens; the card says which day its dose is for).
 */
export const CARD_MODULE: ModuleId = "b.emergency-card";
const LockScreen = z.object({ on: z.boolean() });

async function lockScreenOn(s: Pick<ZoneServices, "journal">, patientId: PatientId): Promise<boolean> {
  const last = (await s.journal.list({ patientId, types: ["b.card-lock-screen"] }))
    .filter((e) => e.source === "patient" && LockScreen.safeParse(e.payload).success)
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
    .pop();
  return last ? LockScreen.parse(last.payload).on : false;
}

export async function emergencyCard(s: Pick<ZoneServices, "journal">, patientId: PatientId, day: string): Promise<EmergencyCardResponse> {
  const plan = planFor(await planVersions(s.journal, patientId), day);
  return {
    day,
    lockScreen: await lockScreenOn(s, patientId),
    medications: (plan?.medications ?? [])
      .filter((m) => m.steroidCard)
      .map((m) => {
        const t = taperDay(m, day);
        return { medicationId: m.id, name: m.name, dose: doseOn(m, day), taper: t?.kind === "step" ? { step: t.step, steps: t.steps } : null };
      }),
  };
}

const shortDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/**
 * The card pinned on the phone, in French and Arabic like the screen, when the patient switched it on and the
 * doctor put at least one drug on it. Core adds the doctor's numbers under it.
 */
export async function pinnedCard(s: Pick<ZoneServices, "journal">, patientId: PatientId, now: Date): Promise<PinnedCard | null> {
  const card = await emergencyCard(s, patientId, dayOf(now.toISOString()));
  if (!card.lockScreen || card.medications.length === 0) return null;
  const date = shortDate(card.day);
  const lines = (l: "fr" | "ar") =>
    card.medications.map((m) => (m.dose ? tb(l, "b.card.dose-on", { name: m.name, dose: m.dose, date }) : tb(l, "b.card.no-dose", { name: m.name })));
  return {
    id: "b.steroid-card",
    zone: "zone-b",
    title: `${tb("fr", "b.card.heading")} · ${tb("ar", "b.card.heading")}`,
    body: [tb("fr", "b.card.dont-stop"), ...lines("fr"), tb("ar", "b.card.dont-stop"), ...lines("ar")].join("\n"),
    careTeam: true,
  };
}

export function cardRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers) {
  app.get("/emergency-card", { preHandler: s.requirePatient }, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, CARD_MODULE);
    return ctx && emergencyCard(s, ctx.patient.id, dayOf(h.now().toISOString()));
  });

  /** The patient pins the card to the phone's lock screen, or takes it off. */
  app.post("/emergency-card/lock-screen", { preHandler: s.requirePatient }, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, CARD_MODULE);
    if (!ctx) return;
    const body = LockScreen.parse(req.body);
    await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.card-lock-screen", payload: body, source: "patient" }, h.now));
    return emergencyCard(s, ctx.patient.id, dayOf(h.now().toISOString()));
  });
}
