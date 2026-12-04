import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ModuleId, PatientId } from "@hk/contracts";
import { RateLimit, type ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import { ConfirmProposal, PHOTO_MAX_BYTES, PhotoRead, ProposalDecision, ScannedLine, type Medication, type PhotoReading, type Proposal } from "../contracts.js";
import { readPrescription } from "../domain/prescriptionText.js";
import { dayOf, planFor } from "../domain/schedule.js";
import type { RouteHelpers } from "./helpers.js";
import { planVersions } from "./routes.js";

/**
 * Task B8: the patient photographs a paper prescription and gets the drug lines read from it.
 * - The photo is read on OUR server (tesseract.js, French), never sent elsewhere and never stored; only the
 *   drug lines are kept (see domain/prescriptionText.ts: no name, phone or address line is kept).
 * - Without a photo, the "demo photo" button gives the fixed example below, labelled simulated.
 * Nothing reaches the plan without the doctor: lines already in the plan are flagged and not sent, the others
 * go to the doctor as a proposal after the patient checked them, and only the doctor adds a line to the plan.
 * Unclear fields stay empty and the patient is told to ask their pharmacist.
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
type OcrWorker = { recognize(image: Buffer): Promise<{ data: { text: string } }> };
let ocrWorker: Promise<OcrWorker> | null = null;
/** OCR in French on our server. One worker, created on first use. */
export async function photoText(buf: Uint8Array): Promise<string> {
  if (!ocrWorker) {
    const require = createRequire(import.meta.url);
    const fra = require("@tesseract.js-data/fra") as { langPath: string; gzip: boolean };
    ocrWorker = import("tesseract.js").then(({ createWorker }) => createWorker("fra", 1, { langPath: fra.langPath, gzip: fra.gzip, cacheMethod: "none" }) as Promise<OcrWorker>);
    ocrWorker.catch(() => (ocrWorker = null));
  }
  const { data } = await (await ocrWorker).recognize(Buffer.from(buf));
  return data.text;
}

/** The file really is the image type it claims (magic bytes). */
function isImage(buf: Buffer, mime: string) {
  if (mime === "image/jpeg") return buf[0] === 0xff && buf[1] === 0xd8;
  if (mime === "image/png") return buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  return buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP";
}

/** Photos read per patient per hour: the OCR is heavy on our server's CPU. */
export const PHOTO_READS_PER_HOUR = 20;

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

export function photoRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers, ocr: (buf: Uint8Array) => Promise<string> = photoText) {
  const patientOnly = { preHandler: s.requirePatient };
  const doctorOnly = { preHandler: s.requireDoctor };
  const readLimit = new RateLimit(PHOTO_READS_PER_HOUR);
  const currentMeds = async (patientId: PatientId): Promise<Medication[]> =>
    planFor(await planVersions(s.journal, patientId), dayOf(h.now().toISOString()))?.medications ?? [];

  /** Reads the photo (or the demo example) and flags each line against the doctor's plan. Nothing is saved. */
  app.post("/prescription-photo/read", { ...patientOnly, bodyLimit: Math.ceil(PHOTO_MAX_BYTES * 1.4) + 1024 }, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, PHOTO_MODULE);
    if (!ctx) return;
    const { image } = PhotoRead.parse(req.body ?? {});
    let lines: ScannedLine[] = DEMO_READING;
    if (image) {
      const buf = Buffer.from(image.data, "base64");
      if (buf.length > PHOTO_MAX_BYTES || !isImage(buf, image.mime)) return reply.code(400).send({ error: "invalid-request", detail: "not a readable image" });
      if (!readLimit.take(ctx.patient.id)) return reply.code(429).send({ error: "too-many-photos" });
      lines = readPrescription(await ocr(buf)).map((l, i) => ({ ...l, id: `o${i + 1}` }));
    }
    const meds = await currentMeds(ctx.patient.id);
    const res: PhotoReading = {
      simulated: !image,
      unreadable: lines.length === 0,
      lines: lines.map((l) => ({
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
    const body = ConfirmProposal.parse(req.body);
    const meds = await currentMeds(ctx.patient.id);
    const chosen = "lineIds" in body ? DEMO_READING.filter((l) => body.lineIds.includes(l.id)) : body.lines;
    const lines = chosen.filter((l) => !(l.name && meds.some((m) => sameDrug(m.name, l.name!))));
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
