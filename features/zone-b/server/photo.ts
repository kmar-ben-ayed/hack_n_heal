import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ModuleId, PatientId } from "@hk/contracts";
import type { ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import { ConfirmProposal, ProposalDecision, ScannedLine, type Medication, type PhotoReading, type Proposal } from "../contracts.js";
import { dayOf, planFor } from "../domain/schedule.js";
import type { RouteHelpers } from "./helpers.js";
import { planVersions } from "./routes.js";

/**
 * Task B8, SIMULATED: the patient "photographs" a paper prescription and gets the lines read from it.
 * There is no real OCR: the demo photo always gives the canned reading below (a fictitious prescription).
 * Nothing reaches the plan without the doctor: lines already in the plan are flagged and not sent, the others
 * go to the doctor as a proposal, and only the doctor adds a line to the plan. Unclear fields stay empty and
 * the patient is told to ask their pharmacist.
 */

export const PHOTO_MODULE: ModuleId = "b.prescription-photo";

/** The canned reading of the demo photo. Fictitious drugs and doses, not medical guidance. */
export const DEMO_READING: ScannedLine[] = [
  { id: "l1", name: "Prednisone", dose: "10 mg", scheduleText: "1 cp le matin à 8 h", schedule: { kind: "daily", times: ["08:00"] } },
  { id: "l2", name: "Hydroxychloroquine", dose: "200 mg", scheduleText: "1 cp le soir à 20 h", schedule: { kind: "daily", times: ["20:00"] } },
  { id: "l3", name: "Calcium + vitamine D3", dose: "1 sachet", scheduleText: "1 sachet à midi", schedule: { kind: "daily", times: ["12:00"] } },
  { id: "l4", name: "Ésoméprazole", dose: null, scheduleText: "1 gélule le matin", schedule: null },
];

/** Same drug name, ignoring case, accents and anything after the first word ("Prednisone 5 mg" = "prednisone"). */
export const sameDrug = (a: string, b: string) => {
  const key = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().split(/[\s+]+/)[0];
  return key(a) === key(b);
};
const complete = (l: ScannedLine) => l.name !== null && l.dose !== null && l.schedule !== null;

const ProposalPayload = z.object({ lines: z.array(ScannedLine) });
const DecisionPayload = z.object({ proposalId: z.string().uuid(), lineId: z.string(), decision: z.enum(["added", "dismissed"]) });

async function proposals(s: Pick<ZoneServices, "journal">, patientId: PatientId): Promise<Proposal[]> {
  const [props, decisions] = await Promise.all([
    s.journal.list({ patientId, types: ["b.prescription-proposal"] }),
    s.journal.list({ patientId, types: ["b.prescription-proposal-decision"] }),
  ]);
  const decided = new Map<string, "added" | "dismissed">();
  for (const d of decisions) {
    const p = DecisionPayload.safeParse(d.payload);
    if (p.success && d.source === "doctor") decided.set(`${p.data.proposalId}|${p.data.lineId}`, p.data.decision);
  }
  return props
    .flatMap((e) => {
      const p = ProposalPayload.safeParse(e.payload);
      return p.success ? [{ entryId: e.id, at: e.submittedAt, lines: p.data.lines.map((l) => ({ ...l, decision: decided.get(`${e.id}|${l.id}`) ?? ("pending" as const) })) }] : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

export function photoRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers) {
  const patientOnly = { preHandler: s.requirePatient };
  const doctorOnly = { preHandler: s.requireDoctor };
  const currentMeds = async (patientId: PatientId): Promise<Medication[]> =>
    planFor(await planVersions(s.journal, patientId), dayOf(h.now().toISOString()))?.medications ?? [];

  /** Reads the demo photo (simulated) and flags each line against the doctor's plan. Nothing is saved. */
  app.post("/prescription-photo/read", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, PHOTO_MODULE);
    if (!ctx) return;
    const meds = await currentMeds(ctx.patient.id);
    const res: PhotoReading = {
      simulated: true,
      lines: DEMO_READING.map((l) => ({
        ...l,
        status: l.name && meds.some((m) => sameDrug(m.name, l.name!)) ? "in-plan" : complete(l) ? "new" : "unclear",
      })),
    };
    return res;
  });

  /** The patient sends the lines they checked to the doctor. Lines already in the plan are never sent. */
  app.post("/prescription-photo/confirm", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, PHOTO_MODULE);
    if (!ctx) return;
    const { lineIds } = ConfirmProposal.parse(req.body);
    const meds = await currentMeds(ctx.patient.id);
    const lines = DEMO_READING.filter((l) => lineIds.includes(l.id) && !(l.name && meds.some((m) => sameDrug(m.name, l.name!))));
    if (!lines.length) return reply.code(400).send({ error: "invalid-request", detail: "nothing new to send" });
    await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.prescription-proposal", payload: { lines }, source: "patient" }, h.now));
    return reply.code(201).send(await proposals(s, ctx.patient.id));
  });

  app.get("/prescription-photo", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, PHOTO_MODULE);
    return ctx && proposals(s, ctx.patient.id);
  });

  app.get("/patients/:id/proposals", doctorOnly, async (req, reply) => {
    const ctx = await h.followed(req, reply);
    return ctx && proposals(s, ctx.patient.id);
  });

  /** The doctor adds a line to the plan (from today) or dismisses it. Only a complete line can be added. */
  app.post<{ Params: { id: string; entryId: string; lineId: string } }>("/patients/:id/proposals/:entryId/lines/:lineId", doctorOnly, async (req, reply) => {
    const ctx = await h.followed(req, reply);
    if (!ctx) return;
    const { decision } = ProposalDecision.parse(req.body);
    const pid = ctx.patient.id;
    const proposal = (await proposals(s, pid)).find((p) => p.entryId === req.params.entryId);
    const line = proposal?.lines.find((l) => l.id === req.params.lineId);
    if (!proposal || !line) return reply.code(404).send({ error: "not-found" });
    if (line.decision !== "pending") return reply.code(409).send({ error: "already-decided" });
    if (decision === "added") {
      if (!complete(line)) return reply.code(400).send({ error: "incomplete", detail: "complete this drug in the plan editor instead" });
      const versions = await planVersions(s.journal, pid);
      const meds = versions[versions.length - 1]?.medications ?? [];
      if (meds.some((m) => sameDrug(m.name, line.name!))) return reply.code(409).send({ error: "already-in-plan" });
      const med: Medication = {
        id: randomUUID(),
        name: line.name!,
        dose: line.dose!,
        schedule: line.schedule!,
        startDate: dayOf(h.now().toISOString()),
        note: "Ajouté depuis la photo d'ordonnance",
      };
      await s.journal.append(makeEntry({ patientId: pid, zone: "zone-b", type: "b.prescription-set", payload: { medications: [...meds, med] }, source: "doctor" }, h.now));
    }
    await s.journal.append(
      makeEntry({ patientId: pid, zone: "zone-b", type: "b.prescription-proposal-decision", payload: { proposalId: proposal.entryId, lineId: line.id, decision }, source: "doctor" }, h.now),
    );
    return proposals(s, pid);
  });
}
