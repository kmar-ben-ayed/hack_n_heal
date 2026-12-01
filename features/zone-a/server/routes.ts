import type { FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq } from "drizzle-orm";
import { ZodError, z } from "zod";
import type { ModuleId, PatientWithModules } from "@hk/contracts";
import type { ZoneApiRouter, ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import {
  DoctorQuestion,
  DoctorQuestionInput,
  NextQuestionRequest,
  QuestionnaireResponse,
  TemplateId,
  type ResponseItem,
} from "../contracts.js";
import { loadClinicalContent, type ClinicalContent } from "./content.js";
import { nextQuestion, type QuestionGenerator } from "./engine.js";
import { migrateZoneA } from "./migrate.js";
import { createNemotronGenerator } from "./nemotron.js";
import { nvidiaClientFromEnv } from "./nvidia.js";
import { doctorQuestions } from "./schema.js";
import { summarize, summaryTextFr } from "./summary.js";
import { TEMPLATES } from "./templates.js";
import { createNemotronTranslator, type Translator } from "./translate.js";
import { loadBannedPhrases } from "./wording.js";

export const RESPONSE_ENTRY_TYPE = "a.questionnaire-response";

/** Which module the doctor must switch on for each questionnaire. */
export const TEMPLATE_MODULE: Record<TemplateId, ModuleId> = {
  "daily-checkin": "a.daily-checkin",
  "symptom-report": "a.symptom-form",
};

export interface ZoneARouterOptions {
  content?: ClinicalContent;
  banned?: string[];
  /** Defaults to Nemotron when NVIDIA_API_KEY is set; pass `null` to run without AI. */
  generator?: QuestionGenerator | null;
  translator?: Translator | null;
  now?: () => Date;
}

/** History line shown to the patient and the doctor. */
export interface HistoryItem {
  entryId: string;
  submittedAt: string;
  response: QuestionnaireResponse;
}

const toDoctorQuestion = (r: typeof doctorQuestions.$inferSelect): DoctorQuestion =>
  DoctorQuestion.parse({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() });

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function createZoneARouter(opts: ZoneARouterOptions = {}): ZoneApiRouter {
  const content = opts.content ?? loadClinicalContent({ reviewedOnly: process.env.ZONE_A_REVIEWED_ONLY === "1" });
  const banned = opts.banned ?? loadBannedPhrases();
  const client = opts.generator === undefined || opts.translator === undefined ? nvidiaClientFromEnv() : undefined;
  const generator = opts.generator === undefined ? (client ? createNemotronGenerator(client) : undefined) : (opts.generator ?? undefined);
  const translator = opts.translator === undefined ? (client ? createNemotronTranslator(client) : undefined) : (opts.translator ?? undefined);
  const now = opts.now ?? (() => new Date());
  const passageIds = new Set(content.passages.map((p) => p.id));
  const exampleIds = new Set(content.examples.map((e) => e.id));

  return (s: ZoneServices) => async (app) => {
    await migrateZoneA(s.db);

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    const patientOnly = { preHandler: s.requirePatient };
    const doctorOnly = { preHandler: s.requireDoctor };

    const questionsOf = async (patientId: string) =>
      (await s.db.select().from(doctorQuestions).where(eq(doctorQuestions.patientId, patientId)).orderBy(asc(doctorQuestions.createdAt))).map(toDoctorQuestion);

    const history = async (patientId: string): Promise<HistoryItem[]> =>
      (await s.journal.list({ patientId: patientId as never, types: [RESPONSE_ENTRY_TYPE] }))
        .map((e) => ({ entryId: e.id, submittedAt: e.submittedAt, response: QuestionnaireResponse.parse(e.payload) }))
        .reverse();

    /** The calling patient, if this questionnaire is switched on for them. */
    async function patientFor(req: FastifyRequest, reply: FastifyReply, templateId: TemplateId): Promise<PatientWithModules | null> {
      const ctx = await s.currentPatient(req);
      if (!ctx) return (reply.code(404).send({ error: "not-found" }), null);
      if (!ctx.enabledModules.includes(TEMPLATE_MODULE[templateId])) return (reply.code(403).send({ error: "module-disabled" }), null);
      return ctx;
    }

    /** Checks that what the phone sends matches what the server would have shown. */
    function verify(items: readonly ResponseItem[], templateId: TemplateId, dqs: readonly DoctorQuestion[]): string | null {
      const t = TEMPLATES[templateId];
      const fixed = new Map([...t.staticQuestions, ...t.closingQuestions].map((q) => [q.id, q]));
      for (const { question: q } of items) {
        if (q.origin === "static") {
          const ref = fixed.get(q.id);
          if (!ref || !same(ref.text.fr, q.text.fr) || !same(ref.answer, q.answer)) return `unknown static question ${q.id}`;
        } else if (q.origin === "doctor") {
          const ref = dqs.find((d) => d.id === q.doctorQuestionId);
          if (!ref || !same(ref.question.text.fr, q.text.fr) || !same(ref.question.answer, q.answer)) return `unknown doctor question ${q.doctorQuestionId}`;
        } else if (!q.ai.passageIds.every((id) => passageIds.has(id)) || !q.ai.exampleIds.every((id) => exampleIds.has(id))) {
          return `AI question ${q.id} cites unknown content`;
        }
      }
      return null;
    }

    // ---------------------------------------------------------------- patient

    /** Questionnaires this patient can fill in. */
    app.get("/questionnaires", patientOnly, async (req) => {
      const ctx = (await s.currentPatient(req))!;
      return TemplateId.options
        .filter((id) => ctx.enabledModules.includes(TEMPLATE_MODULE[id]))
        .map((id) => ({ id, version: TEMPLATES[id].version }));
    });

    app.post("/questionnaires/:templateId/next", patientOnly, async (req, reply) => {
      const templateId = TemplateId.parse((req.params as { templateId: string }).templateId);
      const body = NextQuestionRequest.parse({ ...(req.body as object), templateId });
      const ctx = await patientFor(req, reply, templateId);
      if (!ctx) return;
      const { patient } = ctx;
      const result = await nextQuestion(
        { content, banned, generator, translator },
        {
          patient: { profiles: patient.profiles, ageBand: patient.ageBand, sex: patient.sex, locale: patient.locale },
          template: TEMPLATES[templateId],
          doctorQuestions: await questionsOf(patient.id),
          items: body.items,
        },
      );
      if (result.aiRejected) req.log.warn({ zone: "zone-a", aiRejected: result.aiRejected }, "AI question refused");
      return result.response;
    });

    app.post("/questionnaires/:templateId/responses", patientOnly, async (req, reply) => {
      const templateId = TemplateId.parse((req.params as { templateId: string }).templateId);
      const response = QuestionnaireResponse.parse({ ...(req.body as object), templateId });
      const ctx = await patientFor(req, reply, templateId);
      if (!ctx) return;
      if (response.templateVersion !== TEMPLATES[templateId].version) return reply.code(409).send({ error: "template-changed" });
      const dqs = await questionsOf(ctx.patient.id);
      const problem = verify(response.items, templateId, dqs);
      if (problem) return reply.code(400).send({ error: "invalid-response", detail: problem });

      const entry = await s.journal.append(
        makeEntry({ patientId: ctx.patient.id, zone: "zone-a", type: RESPONSE_ENTRY_TYPE, payload: response, submittedAt: response.completedAt }, now),
      );
      // One-off doctor questions are done once answered.
      const askedOnce = response.items.flatMap((i) => (i.question.origin === "doctor" ? [i.question.doctorQuestionId] : []));
      for (const id of askedOnce) {
        if (dqs.find((d) => d.id === id)?.once)
          await s.db.update(doctorQuestions).set({ active: false, updatedAt: now() }).where(eq(doctorQuestions.id, id));
      }
      return reply.code(201).send({ entryId: entry.id, submittedAt: entry.submittedAt });
    });

    app.get("/responses", patientOnly, async (req) => history((await s.currentPatient(req))!.patient.id));

    // ---------------------------------------------------------------- doctor

    const PatientParams = z.object({ patientId: z.string() });

    app.get("/patients/:patientId/responses", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? history(p.patient.id) : reply.code(404).send({ error: "not-found" });
    });

    /** The doctor's one-page summary lines from zone A, last 30 days by default. */
    app.get("/patients/:patientId/summary", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const q = z.object({ template: TemplateId.optional(), days: z.coerce.number().int().min(1).max(365).default(30) }).parse(req.query);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const to = now();
      const period = { from: new Date(to.getTime() - q.days * 86_400_000).toISOString(), to: to.toISOString() };
      const rs = (await history(p.patient.id)).filter((h) => !q.template || h.response.templateId === q.template);
      const items = summarize(rs, period);
      return { period, items, linesFr: items.map(summaryTextFr) };
    });

    app.get("/patients/:patientId/questions", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? questionsOf(p.patient.id) : reply.code(404).send({ error: "not-found" });
    });

    app.post("/patients/:patientId/questions", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const input = DoctorQuestionInput.parse(req.body);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const t = now();
      const [row] = await s.db
        .insert(doctorQuestions)
        .values({ id: globalThis.crypto.randomUUID(), patientId: p.patient.id, doctorId: req.session!.subjectId, ...input, createdAt: t, updatedAt: t })
        .returning();
      return reply.code(201).send(toDoctorQuestion(row!));
    });

    app.put("/patients/:patientId/questions/:questionId", doctorOnly, async (req, reply) => {
      const { patientId, questionId } = PatientParams.extend({ questionId: z.string().uuid() }).parse(req.params);
      const input = DoctorQuestionInput.parse(req.body);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const [row] = await s.db
        .update(doctorQuestions)
        .set({ ...input, updatedAt: now() })
        .where(and(eq(doctorQuestions.id, questionId), eq(doctorQuestions.patientId, p.patient.id)))
        .returning();
      return row ? toDoctorQuestion(row) : reply.code(404).send({ error: "not-found" });
    });
  };
}
