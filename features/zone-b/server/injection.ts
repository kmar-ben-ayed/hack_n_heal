import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ModuleId, PatientId, Sex } from "@hk/contracts";
import type { ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import { AvatarInput, INJECTION_AREAS, InjectionSiteInput, type AvatarView, type InjectionArea, type InjectionSitesResponse } from "../contracts.js";
import type { RouteHelpers } from "./helpers.js";

/**
 * Task B9: where the patient injected. The app keeps the area and date; after 3 injections in a row on the
 * same area it asks to use another area, and the screen reminds the patient to feel for lumps and show any to
 * a nurse or their doctor. The body map is the patient's own avatar, drawn from the height, weight and skin tone
 * they enter (journal "b.avatar") and the sex on their record, with a front and a back view that turn. Those
 * values only shape the drawing: no weight figure, index or advice is shown, and the doctor's view leaves them out.
 */
export const INJECTION_MODULE: ModuleId = "b.injection-sites";
const Payload = z.object({ area: z.enum(INJECTION_AREAS) });

/** The patient's latest avatar, with the sex on their record winning over the one chosen in the form. */
export async function latestAvatar(s: Pick<ZoneServices, "journal">, patientId: PatientId, recordSex: Sex | null): Promise<AvatarView | null> {
  const entries = await s.journal.list({ patientId, types: ["b.avatar"] });
  for (let i = entries.length - 1; i >= 0; i--) {
    const p = AvatarInput.safeParse(entries[i]!.payload);
    if (p.success) return { heightCm: p.data.heightCm, weightKg: p.data.weightKg, skin: p.data.skin, sex: recordSex ?? p.data.sex ?? null };
  }
  return null;
}

export async function injectionSites(
  s: Pick<ZoneServices, "journal">,
  patientId: PatientId,
  /** Only on the patient's own screen. */
  own?: { recordSex: Sex | null },
): Promise<InjectionSitesResponse> {
  const recent = (await s.journal.list({ patientId, types: ["b.injection-site"] }))
    .flatMap((e) => {
      const p = Payload.safeParse(e.payload);
      return p.success ? [{ area: p.data.area as InjectionArea, at: e.submittedAt }] : [];
    })
    .reverse() // the journal lists in submission order: newest first
    .slice(0, 10);
  const last3 = recent.slice(0, 3);
  const sameAreaStreak = last3.length === 3 && last3.every((r) => r.area === last3[0]!.area) ? last3[0]!.area : null;
  return {
    avatar: own ? await latestAvatar(s, patientId, own.recordSex) : null,
    recordSex: own?.recordSex ?? null,
    recent,
    sameAreaStreak,
    otherAreas: INJECTION_AREAS.filter((a) => !last3.some((r) => r.area === a)),
  };
}

export function injectionRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers) {
  const patientOnly = { preHandler: s.requirePatient };
  app.get("/injection-sites", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, INJECTION_MODULE);
    return ctx && injectionSites(s, ctx.patient.id, { recordSex: ctx.patient.sex ?? null });
  });
  app.post("/injection-sites", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, INJECTION_MODULE);
    if (!ctx) return;
    const input = InjectionSiteInput.parse(req.body);
    await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.injection-site", payload: input, source: "patient" }, h.now));
    return reply.code(201).send(await injectionSites(s, ctx.patient.id, { recordSex: ctx.patient.sex ?? null }));
  });
  app.post("/avatar", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, INJECTION_MODULE);
    if (!ctx) return;
    const input = AvatarInput.parse(req.body);
    // The sex on the record is the doctor's: the form's choice is only kept when the record has none.
    const { sex: _formSex, ...withoutSex } = input;
    const payload = ctx.patient.sex ? withoutSex : input;
    await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.avatar", payload, source: "patient" }, h.now));
    return reply.code(201).send(await injectionSites(s, ctx.patient.id, { recordSex: ctx.patient.sex ?? null }));
  });
  app.get("/patients/:id/injection-sites", { preHandler: s.requireDoctor }, async (req, reply) => {
    const ctx = await h.followed(req, reply);
    return ctx && injectionSites(s, ctx.patient.id);
  });
}
