import type { FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq, inArray, isNull, lt, ne } from "drizzle-orm";
import { ZodError, z } from "zod";
import type { DiseaseProfile, ModuleId, PatientWithModules } from "@hk/contracts";
import { listAlerts, markAlertSeen, type ZoneApiRouter, type ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import { evaluate } from "@hk/safety";
import { ThresholdRule, type AlertCandidate } from "@hk/contracts";
import {
  AnswerQuestionInput,
  DoctorQuestion,
  PatientQuestionInput,
  type PatientQuestion,
  DoctorQuestionInput,
  FromCatalogInput,
  LastVisitInput,
  NextVisitInput,
  SUMMARY_FORMAT,
  NextQuestionRequest,
  type DoctorSummary,
  type Overview,
  type SubmitSafety,
  type ZoneAlert,
  QuestionnaireResponse,
  TemplateId,
  StaticTemplateId,
  isWeeklyTemplate,
  type QuestionnaireTemplate,
  type ResponseItem,
} from "../contracts.js";
import { createNemotronSummarizer, summarizeEntries, type Summarizer, type SummaryPatient } from "./aiSummary.js";
import { cachedGenerator, cachedTranslator, hashKey, TtlCache } from "./cache.js";
import { loadClinicalContent, type ClinicalContent } from "./content.js";
import { nextQuestion, type QuestionGenerator } from "./engine.js";
import { LiveBus, streamEvents } from "./live.js";
import { migrateZoneA } from "./migrate.js";
import { createNemotronGenerator } from "./nemotron.js";
import { nvidiaClientFromEnv } from "./nvidia.js";
import { CRISIS_RULE, crisisCandidate, crisisInTexts } from "../safety/crisis.js";
import { GLUCOSE_ENTRY_TYPE, GLUCOSE_MODULE, GlucoseReadingInput, type GlucoseReading } from "../glucose.js";
import { glucoseFacts } from "./glucoseSummary.js";
import { computeProgress, progressReport, renderProgress, type ProgressReport } from "./progress.js";
import { analysisGuide, analyze, buildFacts, type AnalysisReport } from "./analysis.js";
import { weeklyQuestionnaires } from "./weekly.js";
import { computeScore, detectWeekly, WEEKLY_RED_FLAG_RULE, weeklyRedFlagValue } from "./weeklyRules.js";
import { looksLike, PhotoInput, PhotoParams, PHOTO_MAX_BYTES, PHOTO_UNSENT_DAYS } from "../photos.js";
import { AI_CALLS_PER_PATIENT_PER_HOUR, aiEnabled, HourlyLimit, signingKey, signQuestion, verifyQuestion } from "./privacy.js";
import { flareCard, flareExcerpt, jointEntries, RA_FLARE_RULE, RA_RED_FLAG_RULE, RED_FLAG_LABELS, redFlagLevel, redFlagsYes } from "./raRules.js";
import { describeReadingFr } from "../glucose.js";
import { describeRuleFr, ThresholdInput, ThresholdMetric, THRESHOLD_METRICS, type MetricInfo } from "../thresholds.js";
import { alertCandidates } from "./summary.js";
import { accessLog, alerts, doctorQuestions, nextVisits, patientVisits, photos, questionAnswers, raSetup, responseSummaries, thresholdRules } from "./schema.js";
import { LAB_ENTRY_TYPE, LAB_MODULE, LabResultInput, RaSetup, type LabResult } from "../ra.js";
import { scanLabReport, ScanInput, SCAN_MAX_BYTES } from "./labScan.js";

export const LAB_SCANS_PER_PATIENT_PER_HOUR = 20;
import { summarize, summaryTextFr } from "./summary.js";
import { TEMPLATES } from "./templates.js";
import { createNemotronTranslator, type Translator } from "./translate.js";
import { loadBannedPhrases } from "./wording.js";

export const RESPONSE_ENTRY_TYPE = "a.questionnaire-response";
export const QUESTION_ENTRY_TYPE = "a.doctor-question";
/** Module the doctor switches on for "Question pour mon médecin". */
export const QUESTION_MODULE: ModuleId = "a.doctor-question";
/** Module that switches the doctor's catalogue side-effect questions on or off for a patient. */
export const SIDE_EFFECTS_MODULE: ModuleId = "a.side-effect-questions";

/** Which module the doctor must switch on for each questionnaire. */
export const TEMPLATE_MODULE: Record<StaticTemplateId, ModuleId> = {
  "daily-checkin": "a.daily-checkin",
  "symptom-report": "a.symptom-form",
  // From the med student's RA guide; offered with the daily check-in, to RA patients only.
  "ra-weekly": "a.daily-checkin",
  "ra-haq": "a.daily-checkin",
  "ra-flare": "a.daily-checkin",
};

/** Questionnaires reserved to some diseases (declared by the doctor). */
export const TEMPLATE_PROFILE: Partial<Record<StaticTemplateId, DiseaseProfile>> = { "ra-weekly": "rheumatoid-arthritis", "ra-haq": "rheumatoid-arthritis", "ra-flare": "rheumatoid-arthritis" };

/** Photos: raw bytes after the phone's compression; the base64 body stays under the API's 1 MB limit. */
export const PHOTOS_PER_PATIENT_PER_HOUR = 30;

export interface ZoneARouterOptions {
  content?: ClinicalContent;
  banned?: string[];
  /** Defaults to Nemotron when NVIDIA_API_KEY is set; pass `null` to run without AI. */
  generator?: QuestionGenerator | null;
  translator?: Translator | null;
  /** Writes the doctor's summaries. Defaults to Nemotron when NVIDIA_API_KEY is set; `null` = factual only. */
  summarizer?: Summarizer | null;
  now?: () => Date;
  /** Live updates bus; tests pass their own to watch events. */
  live?: LiveBus;
}

/** History line shown to the patient and the doctor. */
export interface HistoryItem {
  entryId: string;
  submittedAt: string;
  response: QuestionnaireResponse;
  /** Doctor side only: the summary of this submission, or null while it is being written. */
  summary?: DoctorSummary | null;
}

/** Without a last appointment date, the overview covers this many days. */
export const DEFAULT_OVERVIEW_DAYS = 30;

const toDoctorQuestion = (r: typeof doctorQuestions.$inferSelect): DoctorQuestion =>
  DoctorQuestion.parse({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() });

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Keeps only the French of every text, so a machine translation added for the patient does not count as a change. */
const frOnly = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(frOnly);
  if (!v || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  if (typeof o.fr === "string" && Object.values(o).every((x) => typeof x === "string")) return o.fr;
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, frOnly(x)]));
};
const sameAnswer = (a: unknown, b: unknown) => same(frOnly(a), frOnly(b));

export function createZoneARouter(opts: ZoneARouterOptions = {}): ZoneApiRouter {
  const content = opts.content ?? loadClinicalContent();
  const banned = opts.banned ?? loadBannedPhrases();
  // ZONE_A_AI=off turns every external AI call off (questions, translation, summaries, analysis).
  const client = aiEnabled() && (opts.generator === undefined || opts.translator === undefined || opts.summarizer === undefined) ? nvidiaClientFromEnv() : undefined;
  const signing = signingKey();
  const aiLimit = new HourlyLimit(AI_CALLS_PER_PATIENT_PER_HOUR);
  /** Reading a lab report is heavy (OCR): at most 20 documents per patient per hour. */
  const scanLimit = new HourlyLimit(LAB_SCANS_PER_PATIENT_PER_HOUR);
  const rawGenerator = opts.generator === undefined ? (client ? createNemotronGenerator(client) : undefined) : (opts.generator ?? undefined);
  const rawTranslator = opts.translator === undefined ? (client ? createNemotronTranslator(client) : undefined) : (opts.translator ?? undefined);
  // Caches: same situation -> same AI question instantly; each string translated once.
  const ai = rawGenerator && cachedGenerator(rawGenerator);
  const tr = rawTranslator && cachedTranslator(rawTranslator);
  const generator = ai?.generator;
  const translator = tr?.translator;
  const summarizer = opts.summarizer === undefined ? (client ? createNemotronSummarizer(client) : undefined) : (opts.summarizer ?? undefined);
  /** Overview summaries by (submissions covered, start date, model): recomputed only when something changes. */
  const overviewCache = new TtlCache<DoctorSummary>(500, 24 * 3_600_000);
  const overviewInflight = new Map<string, Promise<DoctorSummary>>();
  /** Progress reports by (computed numbers, model): Nemotron reruns only when the numbers change. */
  const progressCache = new TtlCache<ProgressReport>(500, 24 * 3_600_000);
  const progressInflight = new Map<string, Promise<ProgressReport>>();
  /** Analysis reports by (facts, model). */
  const analysisCache = new TtlCache<AnalysisReport>(500, 24 * 3_600_000);
  const analysisInflight = new Map<string, Promise<AnalysisReport>>();
  const live = opts.live ?? new LiveBus();
  /** Each patient's submissions, newest first; dropped when a new one arrives. */
  const historyCache = new TtlCache<HistoryItem[]>(500, 10 * 60_000);
  const now = opts.now ?? (() => new Date());
  const passageIds = new Set(content.passages.map((p) => p.id));
  // Weekly questionnaires from data/clinical/scales (a `weekly` block): no code per disease.
  const weekly = weeklyQuestionnaires(content);
  const weeklyById = new Map(weekly.map((w) => [w.id as string, w]));
  const templateOf = (id: TemplateId): QuestionnaireTemplate | undefined => (isWeeklyTemplate(id) ? weeklyById.get(id)?.template : TEMPLATES[id]);
  const moduleOf = (id: TemplateId): ModuleId | undefined => (isWeeklyTemplate(id) ? weeklyById.get(id)?.module : TEMPLATE_MODULE[id]);
  const profileOf = (id: TemplateId): DiseaseProfile | undefined => (isWeeklyTemplate(id) ? weeklyById.get(id)?.profile : TEMPLATE_PROFILE[id]);
  const allTemplateIds = (): TemplateId[] => [...StaticTemplateId.options, ...weekly.map((w) => w.id)];
  const offered = (ctx: PatientWithModules, id: TemplateId) => {
    const module = moduleOf(id);
    const profile = profileOf(id);
    return !!templateOf(id) && !!module && ctx.enabledModules.includes(module) && (!profile || ctx.patient.profiles.includes(profile));
  };
  const photoLimit = new HourlyLimit(PHOTOS_PER_PATIENT_PER_HOUR);
  /** Any metric a threshold can be set on: the code list, plus the weekly questionnaires' scales from data. */
  const weeklyMetrics = new Map(weekly.flatMap((w) => w.metrics.map((m) => [m.id, m] as const)));
  const metricInfo = (id: string): Omit<MetricInfo, "id"> | undefined => (ThresholdMetric.safeParse(id).success ? THRESHOLD_METRICS[id as ThresholdMetric] : weeklyMetrics.get(id));
  const exampleIds = new Set(content.examples.map((e) => e.id));

  return (s: ZoneServices) => async (app) => {
    await migrateZoneA(s.db);
    if (!signing.fromEnv) app.log.warn({ zone: "zone-a" }, "ZONE_A_SECRET not set: AI questions are signed with a key derived from DATABASE_URL (set ZONE_A_SECRET in production)");
    if (!aiEnabled()) app.log.info({ zone: "zone-a" }, "ZONE_A_AI=off: no external AI call");

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    // Access log: each doctor read of a patient's data is recorded (grouped per 10 minutes, as live
    // screens refetch often). Only successful reads by the patient's own doctor reach this hook.
    const ACCESS_WHAT: Record<string, string> = {
      responses: "réponses aux questionnaires",
      overview: "résumé depuis le rendez-vous",
      progress: "évolution",
      analysis: "aide à l'analyse",
      glucose: "glycémies",
      "patient-questions": "questions au médecin",
      labs: "bilans biologiques",
      "ra-setup": "dossier polyarthrite",
      alerts: "alertes",
    };
    const lastLogged = new Map<string, number>();
    app.addHook("onResponse", async (req, reply) => {
      const m = req.method === "GET" && reply.statusCode === 200 ? req.url.match(/\/patients\/([0-9a-f-]{36})\/([a-z-]+)(?:\?|$)/) : null;
      if (!m || req.session?.role !== "doctor" || !ACCESS_WHAT[m[2]!]) return;
      const key = `${req.session.subjectId}|${m[1]}|${m[2]}`;
      const t = now().getTime();
      if (t - (lastLogged.get(key) ?? 0) < 10 * 60_000) return;
      lastLogged.set(key, t);
      await s.db
        .insert(accessLog)
        .values({ id: globalThis.crypto.randomUUID(), patientId: m[1]!, doctorId: req.session.subjectId, what: ACCESS_WHAT[m[2]!]!, at: now() })
        .catch((e) => app.log.error(e));
    });
    /** One entry per visit: reads by the same doctor less than 10 minutes apart are grouped. Newest first. */
    async function accessOf(patientId: string) {
      const rows = (await s.db.select().from(accessLog).where(eq(accessLog.patientId, patientId))).sort((a, b) => a.at.getTime() - b.at.getTime());
      const visits: { at: string; doctorId: string; what: string[]; last: number }[] = [];
      for (const r of rows) {
        const v = visits.at(-1);
        if (v && v.doctorId === r.doctorId && r.at.getTime() - v.last < 10 * 60_000) {
          if (!v.what.includes(r.what)) v.what.push(r.what);
          v.last = r.at.getTime();
        } else visits.push({ at: r.at.toISOString(), doctorId: r.doctorId, what: [r.what], last: r.at.getTime() });
      }
      return visits.reverse().slice(0, 100).map((v) => ({ at: v.at, what: v.what.join(", "), byOwnDoctor: true }));
    }

    const patientOnly = { preHandler: s.requirePatient };
    const doctorOnly = { preHandler: s.requireDoctor };

    const questionsOf = async (patientId: string) =>
      (await s.db.select().from(doctorQuestions).where(eq(doctorQuestions.patientId, patientId)).orderBy(asc(doctorQuestions.createdAt))).map(toDoctorQuestion);

    async function history(patientId: string): Promise<HistoryItem[]> {
      const hit = historyCache.get(patientId);
      if (hit) return hit;
      const items = (await s.journal.list({ patientId: patientId as never, types: [RESPONSE_ENTRY_TYPE] }))
        .map((e) => ({ entryId: e.id, submittedAt: e.submittedAt, response: QuestionnaireResponse.parse(e.payload) }))
        .reverse();
      historyCache.set(patientId, items);
      return items;
    }

    const forSummary = (p: PatientWithModules): SummaryPatient => ({ profiles: p.patient.profiles, ageBand: p.patient.ageBand, sex: p.patient.sex });
    const summaryDeps = { summarizer, banned, now, onRefused: (reason: string) => app.log.warn({ zone: "zone-a", reason }, "AI summary point refused") };

    async function storedSummaries(patientId: string): Promise<Map<string, DoctorSummary>> {
      const rows = await s.db.select().from(responseSummaries).where(eq(responseSummaries.patientId, patientId));
      // Summaries built the old way count as missing: they are written again in the background.
      return new Map(rows.filter((r) => r.summary.format === SUMMARY_FORMAT).map((r) => [r.entryId, r.summary]));
    }

    /** Writes a submission's summary in the background (once), then tells the doctor's screens. */
    const writing = new Set<string>();
    function writeSummary(p: PatientWithModules, item: HistoryItem) {
      if (writing.has(item.entryId)) return;
      writing.add(item.entryId);
      void (async () => {
        try {
          const summary = await summarizeEntries(summaryDeps, forSummary(p), [item]);
          await s.db
            .insert(responseSummaries)
            .values({ entryId: item.entryId, patientId: p.patient.id, summary, createdAt: now() })
            .onConflictDoUpdate({ target: responseSummaries.entryId, set: { summary, createdAt: now() } });
          live.publish(p.patient.id, { type: "summary", data: { templateId: item.response.templateId, entryId: item.entryId } });
        } catch (e) {
          app.log.error(e);
        } finally {
          writing.delete(item.entryId);
        }
      })();
    }

    /** History with each submission's summary; missing ones are written in the background. */
    async function historyForDoctor(p: PatientWithModules): Promise<HistoryItem[]> {
      const [items, summaries] = await Promise.all([history(p.patient.id), storedSummaries(p.patient.id)]);
      return items.map((h) => {
        const summary = summaries.get(h.entryId) ?? null;
        if (!summary) writeSummary(p, h);
        return { ...h, summary };
      });
    }

    const toAlert = (r: typeof alerts.$inferSelect): ZoneAlert => ({
      id: r.id,
      entryId: r.entryId,
      ruleId: r.ruleId,
      level: r.level,
      messageKey: r.messageKey,
      excerpt: r.excerpt,
      createdAt: r.createdAt.toISOString(),
      acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
      shownToPatient: r.shownToPatient,
    });

    /**
     * Crisis wording in a submission: core/safety decides the level (3), the alert is stored once per
     * submission and the doctor's screens are told at once. Returns what the patient must see.
     */
    const responseTexts = (r: QuestionnaireResponse) => r.items.flatMap((i) => (typeof i.value === "string" ? [i.value] : []));

    /**
     * Each zone A alert is also raised through core, so it shows where the doctor looks first: the badge in
     * the patient list and the alert card at the top of the patient page. Core/safety decides the level
     * again from the same observation and rule; the same entry is stored once (dedupe on the entry id).
     */
    async function toCore(candidate: AlertCandidate, rule: ThresholdRule, excerpt: string, entryId: string, submittedAt: string): Promise<void> {
      try {
        await s.raiseAlert(candidate, rule, { excerpt, dedupeKey: entryId, at: new Date(submittedAt) });
      } catch (err) {
        // The zone A alert is still stored and shown on the follow-up page.
        app.log.error({ err, zone: "zone-a", patientId: candidate.patientId, ruleId: rule.id }, "alert not raised in core");
      }
    }

    async function raiseCrisisAlerts(patientId: string, item: { entryId: string; submittedAt: string; texts: string[] }, shownToPatient = false): Promise<SubmitSafety | null> {
      const matches = crisisInTexts(item.texts);
      if (!matches.length) return null;
      const candidate = crisisCandidate(patientId as never, item.entryId);
      const decision = evaluate(candidate, CRISIS_RULE);
      const excerpt = matches.map((m) => m.text).join(" | ").slice(0, 500);
      await toCore(candidate, CRISIS_RULE, excerpt, item.entryId, item.submittedAt);
      const inserted = await s.db
        .insert(alerts)
        .values({
          id: globalThis.crypto.randomUUID(),
          entryId: item.entryId,
          patientId,
          ruleId: CRISIS_RULE.id,
          level: decision.level,
          messageKey: decision.messageKey,
          excerpt,
          createdAt: new Date(item.submittedAt),
          shownToPatient,
        })
        .onConflictDoNothing()
        .returning();
      if (inserted.length) {
        app.log.warn({ zone: "zone-a", patientId, entryId: item.entryId, level: decision.level }, "crisis wording: alert raised");
        live.publish(patientId, { type: "alert", data: { level: decision.level, entryId: item.entryId } });
      }
      return { level: decision.level, messageKey: decision.messageKey };
    }

    const maxSafety = (...all: (SubmitSafety | null)[]): SubmitSafety | null =>
      all.reduce<SubmitSafety | null>((best, s) => (s && (!best || s.level > best.level) ? s : best), null);

    async function rulesOf(patientId: string): Promise<ThresholdRule[]> {
      return (await s.db.select().from(thresholdRules).where(eq(thresholdRules.patientId, patientId))).map((r) => ThresholdRule.parse(r.rule));
    }

    /**
     * Checks observations against the doctor's thresholds with core/safety; stores and pushes an alert for
     * each level >= 1. Returns the highest level, which the patient's app turns into its fixed message.
     */
    async function raiseThresholdAlerts(
      patientId: string,
      entryId: string,
      submittedAt: string,
      found: { candidate: AlertCandidate; rule: ThresholdRule; excerpt: string }[],
      /** False when the patient is not shown a message for these alerts. */
      shown = true,
    ): Promise<SubmitSafety | null> {
      let best: SubmitSafety | null = null;
      for (const { candidate, rule, excerpt } of found) {
        const d = evaluate(candidate, rule);
        if (d.level === 0) continue;
        await toCore(candidate, rule, excerpt, entryId, submittedAt);
        const inserted = await s.db
          .insert(alerts)
          .values({ id: globalThis.crypto.randomUUID(), entryId, patientId, ruleId: rule.id, level: d.level, messageKey: d.messageKey, excerpt, createdAt: new Date(submittedAt), shownToPatient: shown && d.level >= 2 })
          .onConflictDoNothing()
          .returning();
        if (inserted.length) live.publish(patientId, { type: "alert", data: { level: d.level, entryId } });
        best = maxSafety(best, { level: d.level, messageKey: d.messageKey });
      }
      return best;
    }

    /** The patient's alerts, newest first. Older submissions are checked too (back-fill). */
    async function alertsFor(patientId: string): Promise<ZoneAlert[]> {
      for (const h of await history(patientId)) {
        const texts = responseTexts(h.response);
        if (crisisInTexts(texts).length) await raiseCrisisAlerts(patientId, { ...h, texts });
      }
      for (const g of await glucoseReadings(patientId))
        if (g.note && crisisInTexts([g.note]).length) await raiseCrisisAlerts(patientId, { entryId: g.entryId, submittedAt: g.submittedAt, texts: [g.note] });
      for (const q of await patientQuestions(patientId))
        if (crisisInTexts([q.text]).length) await raiseCrisisAlerts(patientId, { entryId: q.entryId, submittedAt: q.askedAt, texts: [q.text] });
      const rows = await s.db.select().from(alerts).where(eq(alerts.patientId, patientId));
      return rows.map(toAlert).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    // RA (med student's guide): the doctor's setup (section 1A) and the lab results (section 1B).
    const raRef = (content.references ?? []).find((r) => r.profile === "rheumatoid-arthritis") ?? null;
    async function raSetupOf(patientId: string): Promise<RaSetup | null> {
      const [row] = await s.db.select().from(raSetup).where(eq(raSetup.patientId, patientId));
      return row ? RaSetup.parse(row.setup) : null;
    }
    /**
     * Flare alert (DAS28 module PDF, step 4): when the newest weekly or flare report of an RA patient meets the
     * guide's flare criteria, a level 2 alert decided by core/safety, with the flare card as its text, for the
     * doctor only. Checked after each report and after each lab result (a CRP can make the DAS28 computable);
     * an open alert for the same report gets the newer card.
     */
    async function raiseFlareAlert(patientId: string): Promise<void> {
      if (!raRef) return;
      const all = await history(patientId);
      const joints = jointEntries(all);
      const latest = joints[0];
      if (!latest || now().getTime() - new Date(latest.submittedAt).getTime() > 14 * 86_400_000) return;
      const labs = await labResults(patientId);
      const lines = flareCard(latest, joints[1], all, { setup: await raSetupOf(patientId), labs, limits: raRef.lab_limits, now: now().toISOString() }, raRef);
      if (!lines) return;
      const excerpt = flareExcerpt(lines);
      const candidate = { zone: "zone-a", patientId, ruleId: RA_FLARE_RULE.id, observation: { metric: RA_FLARE_RULE.metric, value: 1 }, sourceEntryIds: [latest.entryId, ...labs.slice(0, 1).map((l) => l.entryId)] } as AlertCandidate;
      await raiseThresholdAlerts(patientId, latest.entryId, latest.submittedAt, [{ candidate, rule: RA_FLARE_RULE, excerpt }], false);
      const updated = await s.db
        .update(alerts)
        .set({ excerpt })
        .where(and(eq(alerts.entryId, latest.entryId), eq(alerts.ruleId, RA_FLARE_RULE.id), isNull(alerts.acknowledgedAt), ne(alerts.excerpt, excerpt)))
        .returning();
      if (updated.length) live.publish(patientId, { type: "alert", data: { level: 2, entryId: latest.entryId } });
    }

    /** Lab results typed by the patient, newest sample first. */
    async function labResults(patientId: string): Promise<LabResult[]> {
      const entries = await s.journal.list({ patientId: patientId as never, types: [LAB_ENTRY_TYPE] });
      return entries
        .map((e) => ({ ...LabResultInput.parse(e.payload), entryId: e.id, submittedAt: e.submittedAt }))
        .sort((a, b) => b.sampledOn.localeCompare(a.sampledOn) || b.submittedAt.localeCompare(a.submittedAt));
    }

    /** The patient's glucose readings, newest measurement first. */
    async function glucoseReadings(patientId: string): Promise<GlucoseReading[]> {
      const entries = await s.journal.list({ patientId: patientId as never, types: [GLUCOSE_ENTRY_TYPE] });
      return entries
        .map((e) => ({ ...GlucoseReadingInput.parse(e.payload), entryId: e.id, submittedAt: e.submittedAt }))
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
    }

    /** The patient's questions for the doctor with their answers, newest first. */
    async function patientQuestions(patientId: string): Promise<PatientQuestion[]> {
      const [entries, answers] = await Promise.all([
        s.journal.list({ patientId: patientId as never, types: [QUESTION_ENTRY_TYPE] }),
        s.db.select().from(questionAnswers).where(eq(questionAnswers.patientId, patientId)),
      ]);
      const byEntry = new Map(answers.map((a) => [a.entryId, a]));
      return entries
        .map((e) => {
          const a = byEntry.get(e.id);
          return { entryId: e.id, text: PatientQuestionInput.parse(e.payload).text, askedAt: e.submittedAt, answeredAt: a?.answeredAt.toISOString() ?? null, reply: a?.reply ?? null };
        })
        .reverse();
    }

    async function lastVisit(patientId: string): Promise<string | null> {
      const [row] = await s.db.select().from(patientVisits).where(eq(patientVisits.patientId, patientId));
      return row ? row.lastVisitAt.toISOString() : null;
    }

    async function nextVisit(patientId: string): Promise<string | null> {
      const [row] = await s.db.select().from(nextVisits).where(eq(nextVisits.patientId, patientId));
      return row ? row.nextVisitAt.toISOString() : null;
    }

    /** Everything since the last appointment (or the last 30 days), summarized once per set of submissions. */
    async function overview(p: PatientWithModules): Promise<Overview> {
      const lastVisitAt = await lastVisit(p.patient.id);
      const nextVisitAt = await nextVisit(p.patient.id);
      const since = lastVisitAt ?? new Date(now().getTime() - DEFAULT_OVERVIEW_DAYS * 86_400_000).toISOString();
      const entries = (await history(p.patient.id)).filter((h) => h.submittedAt >= since);
      const glucose = (await glucoseReadings(p.patient.id)).filter((g) => g.measuredAt >= since);
      const withGlucose = (sum: DoctorSummary): DoctorSummary => {
        const extra = glucoseFacts(glucose);
        return extra.length ? { ...sum, points: [...sum.points, ...extra], entryIds: [...sum.entryIds, ...glucose.map((g) => g.entryId)] } : sum;
      };
      if (!entries.length) {
        if (!glucose.length) return { lastVisitAt, nextVisitAt, since, count: 0, summary: null };
        return { lastVisitAt, nextVisitAt, since, count: glucose.length, summary: withGlucose({ kind: "facts", points: [], entryIds: [], generatedAt: now().toISOString(), dropped: 0 }) };
      }
      const key = hashKey({ ids: entries.map((e) => e.entryId), since, model: summarizer?.model ?? null });
      let summary = overviewCache.get(key);
      if (!summary) {
        let running = overviewInflight.get(key);
        if (!running) {
          running = summarizeEntries(summaryDeps, forSummary(p), entries).finally(() => overviewInflight.delete(key));
          overviewInflight.set(key, running);
        }
        summary = await running;
        overviewCache.set(key, summary);
      }
      return { lastVisitAt, nextVisitAt, since, count: entries.length + glucose.length, summary: withGlucose(summary) };
    }

    /** The calling patient, if this questionnaire is switched on for them. */
    async function patientFor(req: FastifyRequest, reply: FastifyReply, templateId: TemplateId): Promise<PatientWithModules | null> {
      const ctx = await s.currentPatient(req);
      if (!ctx || !templateOf(templateId)) return (reply.code(404).send({ error: "not-found" }), null);
      if (!offered(ctx, templateId)) return (reply.code(403).send({ error: "module-disabled" }), null);
      return ctx;
    }

    /** Checks that what the phone sends matches what the server would have shown. */
    function verify(items: readonly ResponseItem[], templateId: TemplateId, dqs: readonly DoctorQuestion[]): string | null {
      const t = templateOf(templateId)!;
      const fixed = new Map([...t.staticQuestions, ...t.closingQuestions].map((q) => [q.id, q]));
      for (const { question: q } of items) {
        if (q.origin === "static") {
          const ref = fixed.get(q.id);
          if (!ref || !same(ref.text.fr, q.text.fr) || !sameAnswer(ref.answer, q.answer)) return `unknown static question ${q.id}`;
        } else if (q.origin === "doctor") {
          const ref = dqs.find((d) => d.id === q.doctorQuestionId);
          if (!ref || !same(ref.question.text.fr, q.text.fr) || !sameAnswer(ref.question.answer, q.answer)) return `unknown doctor question ${q.doctorQuestionId}`;
        } else if (!verifyQuestion(signing.key, q)) {
          return `AI question ${q.id} was not issued by this server`;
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
      const ids = allTemplateIds().filter((id) => offered(ctx, id));
      const mine = ids.some(isWeeklyTemplate) ? await history(ctx.patient.id) : [];
      return ids.map((id) => {
        const w = isWeeklyTemplate(id) ? weeklyById.get(id) : undefined;
        if (!w) return { id, version: templateOf(id)!.version, module: moduleOf(id)! };
        // Due when never filled in, or the last one is older than the data file's interval.
        const last = mine.filter((h) => h.response.templateId === id).map((h) => h.submittedAt).sort().at(-1) ?? null;
        const due = !last || now().getTime() - Date.parse(last) > w.everyDays * 86_400_000;
        return { id, version: w.template.version, module: w.module, weekly: true, title: w.title, lastSubmittedAt: last, due };
      });
    });

    app.post("/questionnaires/:templateId/next", patientOnly, async (req, reply) => {
      const templateId = TemplateId.parse((req.params as { templateId: string }).templateId);
      const body = NextQuestionRequest.parse({ ...(req.body as object), templateId });
      const ctx = await patientFor(req, reply, templateId);
      if (!ctx) return;
      const { patient } = ctx;
      // Per-patient cap on AI calls: past it, the questionnaire goes on with static questions only.
      const allowAi = generator && aiLimit.take(patient.id);
      if (generator && !allowAi) req.log.warn({ zone: "zone-a" }, "AI call limit reached for a patient");
      const result = await nextQuestion(
        { content, banned, generator: allowAi ? generator : undefined, translator },
        {
          patient: { profiles: patient.profiles, ageBand: patient.ageBand, sex: patient.sex, locale: patient.locale },
          template: templateOf(templateId)!,
          // Catalogue side-effect questions are asked only while their module is on.
          doctorQuestions: (await questionsOf(patient.id)).filter((d) => !d.catalogId || ctx.enabledModules.includes(SIDE_EFFECTS_MODULE)),
          items: body.items,
        },
      );
      if (result.aiRejected) req.log.warn({ zone: "zone-a", aiRejected: result.aiRejected }, "AI question refused");
      if (!result.response.done && result.response.question.origin === "ai")
        return { done: false, question: { ...result.response.question, sig: signQuestion(signing.key, result.response.question) } };
      return result.response;
    });

    app.post("/questionnaires/:templateId/responses", patientOnly, async (req, reply) => {
      const templateId = TemplateId.parse((req.params as { templateId: string }).templateId);
      const response = QuestionnaireResponse.parse({ ...(req.body as object), templateId });
      const ctx = await patientFor(req, reply, templateId);
      if (!ctx) return;
      if (response.templateVersion !== templateOf(templateId)!.version) return reply.code(409).send({ error: "template-changed" });
      // Idempotent: a phone resending after a lost connection gets the stored entry back.
      const already = (await history(ctx.patient.id)).find((h) => h.response.sessionId === response.sessionId);
      if (already) return reply.code(200).send({ entryId: already.entryId, submittedAt: already.submittedAt, duplicate: true });
      const dqs = await questionsOf(ctx.patient.id);
      const problem = verify(response.items, templateId, dqs) ?? (await foreignPhoto(ctx.patient.id, response.items));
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
      historyCache.delete(ctx.patient.id);
      live.publish(ctx.patient.id, { type: "response", data: { templateId, entryId: entry.id } });
      writeSummary(ctx, { entryId: entry.id, submittedAt: entry.submittedAt, response });
      // The app shows 190 as soon as the patient types the words, and again with this answer.
      const crisisSafety = await raiseCrisisAlerts(ctx.patient.id, { entryId: entry.id, submittedAt: entry.submittedAt, texts: responseTexts(response) }, true);
      const rules = await rulesOf(ctx.patient.id);
      const stored = { entryId: entry.id, submittedAt: entry.submittedAt, response };
      const found = alertCandidates(ctx.patient.id, stored, rules).map((candidate) => {
        const rule = rules.find((r) => r.id === candidate.ruleId)!;
        const info = metricInfo(candidate.observation.metric) ?? { label: candidate.observation.metric, unit: "" };
        const value = candidate.observation.value === null ? "sans réponse" : `${candidate.observation.value}${info.unit}`;
        return { candidate, rule, excerpt: `${info.label} : ${value} (seuil fixé : ${describeRuleFr(info, rule.bands)})` };
      });
      // RA weekly: the red-flag checklist of the med student's guide, levelled by core/safety.
      if (templateId === "ra-weekly" || templateId === "ra-flare") {
        const level = redFlagLevel(stored);
        if (level > 0)
          found.push({
            rule: RA_RED_FLAG_RULE,
            candidate: { zone: "zone-a", patientId: ctx.patient.id, ruleId: RA_RED_FLAG_RULE.id, observation: { metric: RA_RED_FLAG_RULE.metric, value: level }, sourceEntryIds: [entry.id] } as AlertCandidate,
            excerpt: `${templateId === "ra-flare" ? "Douleurs augmentées (PR)" : "Questionnaire PR"}, signaux d'alerte : ${redFlagsYes(stored).map((id) => RED_FLAG_LABELS[id]).join(" ; ")}`,
          });
      }
      // Weekly questionnaires from data: the guide's weekly_rules, levelled by core/safety.
      const w = isWeeklyTemplate(templateId) ? weeklyById.get(templateId) : undefined;
      const wref = w && (content.references ?? []).find((r) => r.profile === w.profile);
      if (w && wref) {
        const labs = await labResults(ctx.patient.id);
        const scores = wref.scores.map((sc) => computeScore(sc, stored, labs));
        const red = weeklyRedFlagValue(wref, detectWeekly(wref, stored, scores, labs, stored.submittedAt));
        if (red.value > 0)
          found.push({
            rule: WEEKLY_RED_FLAG_RULE,
            candidate: { zone: "zone-a", patientId: ctx.patient.id, ruleId: WEEKLY_RED_FLAG_RULE.id, observation: { metric: WEEKLY_RED_FLAG_RULE.metric, value: red.value }, sourceEntryIds: [entry.id] } as AlertCandidate,
            excerpt: `${w.titleDoctorFr}, selon le cahier : ${red.situations.join(" ; ")}`,
          });
      }
      const safety = maxSafety(crisisSafety, await raiseThresholdAlerts(ctx.patient.id, entry.id, entry.submittedAt, found));
      if (templateId === "ra-weekly" || templateId === "ra-flare") await raiseFlareAlert(ctx.patient.id);
      if (askedOnce.length) live.publish(ctx.patient.id, { type: "questions", data: { templateId } });
      return reply.code(201).send({ entryId: entry.id, submittedAt: entry.submittedAt, ...(safety ? { safety } : {}) });
    });

    // ---------------------------------------------------------------- photos (answer type "photo")

    /** A photo answer must be one of this patient's own photos. */
    async function foreignPhoto(patientId: string, items: readonly ResponseItem[]): Promise<string | null> {
      const ids = items.flatMap((i) => (i.question.answer.type === "photo" && typeof i.value === "string" ? [i.value] : []));
      if (!ids.length) return null;
      const mine = await s.db.select({ id: photos.id }).from(photos).where(and(eq(photos.patientId, patientId), inArray(photos.id, ids)));
      return mine.length === new Set(ids).size ? null : "unknown photo";
    }

    /** Deletes this patient's photos that no sent questionnaire uses, once older than PHOTO_UNSENT_DAYS. */
    async function purgeUnsentPhotos(patientId: string): Promise<number> {
      const before = new Date(now().getTime() - PHOTO_UNSENT_DAYS * 86_400_000);
      const old = await s.db.select({ id: photos.id }).from(photos).where(and(eq(photos.patientId, patientId), lt(photos.createdAt, before)));
      if (!old.length) return 0;
      const used = new Set((await history(patientId)).flatMap((h) => h.response.items.flatMap((i) => (i.question.answer.type === "photo" && typeof i.value === "string" ? [i.value] : []))));
      const unused = old.map((r) => r.id).filter((id) => !used.has(id));
      if (unused.length) await s.db.delete(photos).where(and(eq(photos.patientId, patientId), inArray(photos.id, unused)));
      return unused.length;
    }

    /** The patient sends a photo (already compressed on the phone); the answer then holds its id. */
    app.post("/photos", patientOnly, async (req, reply) => {
      const ctx = await s.currentPatient(req);
      if (!ctx) return reply.code(404).send({ error: "not-found" });
      const input = PhotoInput.parse(req.body);
      const bytes = Buffer.from(input.dataBase64, "base64");
      if (!bytes.length || bytes.length > PHOTO_MAX_BYTES) return reply.code(413).send({ error: "too-large" });
      if (!looksLike(bytes, input.mime)) return reply.code(400).send({ error: "invalid-request", detail: "not an image of this type" });
      if (!photoLimit.take(ctx.patient.id)) return reply.code(429).send({ error: "too-many-photos" });
      await purgeUnsentPhotos(ctx.patient.id);
      const id = globalThis.crypto.randomUUID();
      await s.db.insert(photos).values({ id, patientId: ctx.patient.id, mime: input.mime, dataBase64: bytes.toString("base64"), bytes: bytes.length, createdAt: now() });
      return reply.code(201).send({ id });
    });

    /** The patient sees their own photo again (review before sending, history). */
    app.get("/photos/:photoId", patientOnly, async (req, reply) => {
      const ctx = await s.currentPatient(req);
      const { photoId } = PhotoParams.parse(req.params);
      const [row] = ctx ? await s.db.select().from(photos).where(and(eq(photos.id, photoId), eq(photos.patientId, ctx.patient.id))) : [];
      return row ? { mime: row.mime, dataBase64: row.dataBase64 } : reply.code(404).send({ error: "not-found" });
    });

    /** Live updates for the calling patient (server-sent events). */
    app.get("/events", patientOnly, async (req, reply) => {
      const ctx = await s.currentPatient(req);
      if (!ctx) return reply.code(404).send({ error: "not-found" });
      streamEvents(req, reply, live, ctx.patient.id, undefined, () => s.sessionActive(req));
    });

    app.get("/responses", patientOnly, async (req) => history((await s.currentPatient(req))!.patient.id));

    /** The next appointment the doctor planned, for the patient's home. */
    app.get("/next-visit", patientOnly, async (req) => ({ nextVisitAt: await nextVisit((await s.currentPatient(req))!.patient.id) }));

    // ---------------------------------------------------------------- "Question pour mon médecin"

    /** The patient asks their doctor something; crisis wording raises the usual level 3 alert. */
    app.post("/questions", patientOnly, async (req, reply) => {
      const { text } = PatientQuestionInput.parse(req.body);
      const ctx = await s.currentPatient(req);
      if (!ctx) return reply.code(404).send({ error: "not-found" });
      if (!ctx.enabledModules.includes(QUESTION_MODULE)) return reply.code(403).send({ error: "module-disabled" });
      const entry = await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-a", type: QUESTION_ENTRY_TYPE, payload: { text } }, now));
      live.publish(ctx.patient.id, { type: "patient-question", data: { entryId: entry.id } });
      const safety = await raiseCrisisAlerts(ctx.patient.id, { entryId: entry.id, submittedAt: entry.submittedAt, texts: [text] }, true);
      return reply.code(201).send({ entryId: entry.id, askedAt: entry.submittedAt, ...(safety ? { safety } : {}) });
    });

    app.get("/questions", patientOnly, async (req) => patientQuestions((await s.currentPatient(req))!.patient.id));

    /** The patient sees when their doctor looked at their data, and what. */
    app.get("/access-log", patientOnly, async (req) => accessOf((await s.currentPatient(req))!.patient.id));

    // ---------------------------------------------------------------- glucose readings

    app.post("/glucose", patientOnly, async (req, reply) => {
      const input = GlucoseReadingInput.parse(req.body);
      const ctx = await s.currentPatient(req);
      if (!ctx) return reply.code(404).send({ error: "not-found" });
      if (!ctx.enabledModules.includes(GLUCOSE_MODULE as never)) return reply.code(403).send({ error: "module-disabled" });
      if (new Date(input.measuredAt).getTime() > now().getTime() + 5 * 60_000) return reply.code(400).send({ error: "invalid-request", detail: "measuredAt is in the future" });
      const entry = await s.journal.append(
        makeEntry({ patientId: ctx.patient.id, zone: "zone-a", type: GLUCOSE_ENTRY_TYPE, payload: input, occurredAt: input.measuredAt }, now),
      );
      live.publish(ctx.patient.id, { type: "glucose", data: { entryId: entry.id } });
      const crisisSafety = input.note ? await raiseCrisisAlerts(ctx.patient.id, { entryId: entry.id, submittedAt: entry.submittedAt, texts: [input.note] }, true) : null;
      const metric = `a.glucose.${input.context}`;
      const found = (await rulesOf(ctx.patient.id))
        .filter((r) => r.metric === metric)
        .map((rule) => ({
          rule,
          candidate: { zone: "zone-a" as const, patientId: ctx.patient.id, ruleId: rule.id, observation: { metric, value: input.valueMgDl }, sourceEntryIds: [entry.id] } as AlertCandidate,
          excerpt: `Glycémie : ${describeReadingFr(input)} (seuil fixé : ${describeRuleFr(metric as ThresholdMetric, rule.bands)})`,
        }));
      const safety = maxSafety(crisisSafety, await raiseThresholdAlerts(ctx.patient.id, entry.id, entry.submittedAt, found));
      return reply.code(201).send({ entryId: entry.id, submittedAt: entry.submittedAt, ...(safety ? { safety } : {}) });
    });

    app.get("/glucose", patientOnly, async (req) => glucoseReadings((await s.currentPatient(req))!.patient.id));

    // ---------------------------------------------------------------- lab results (RA guide, section 1B)

    /** The patient types the values of their lab report. The app records them; it does not comment on them. */
    app.post("/labs", patientOnly, async (req, reply) => {
      const input = LabResultInput.parse(req.body);
      const ctx = await s.currentPatient(req);
      if (!ctx) return reply.code(404).send({ error: "not-found" });
      if (!ctx.enabledModules.includes(LAB_MODULE as never)) return reply.code(403).send({ error: "module-disabled" });
      if (input.sampledOn > now().toISOString().slice(0, 10)) return reply.code(400).send({ error: "invalid-request", detail: "sampledOn is in the future" });
      const entry = await s.journal.append(
        makeEntry({ patientId: ctx.patient.id, zone: "zone-a", type: LAB_ENTRY_TYPE, payload: input, occurredAt: `${input.sampledOn}T12:00:00.000Z` }, now),
      );
      live.publish(ctx.patient.id, { type: "labs", data: { entryId: entry.id } });
      if (ctx.patient.profiles.includes("rheumatoid-arthritis")) await raiseFlareAlert(ctx.patient.id);
      return reply.code(201).send({ entryId: entry.id, submittedAt: entry.submittedAt });
    });

    app.get("/labs", patientOnly, async (req) => labResults((await s.currentPatient(req))!.patient.id));

    /**
     * Reads a lab report the patient attaches (PDF or photo) and proposes the values; nothing is saved.
     * The file is read in memory and dropped: never stored, never sent out. Only the report lines naming
     * one of our tests may go to the AI (labScan.ts).
     */
    app.post("/labs/scan", { ...patientOnly, bodyLimit: Math.ceil(SCAN_MAX_BYTES * 1.4) + 1024 }, async (req, reply) => {
      const input = ScanInput.parse(req.body);
      const ctx = await s.currentPatient(req);
      if (!ctx) return reply.code(404).send({ error: "not-found" });
      if (!ctx.enabledModules.includes(LAB_MODULE as never)) return reply.code(403).send({ error: "module-disabled" });
      if (!scanLimit.take(ctx.patient.id)) return reply.code(429).send({ error: "too-many-scans" });
      const allowAi = summarizer && aiLimit.take(ctx.patient.id);
      return scanLabReport(
        { summarizer: allowAi ? summarizer : undefined, today: now().toISOString().slice(0, 10), onRefused: (r) => req.log.warn({ zone: "zone-a", reason: r }, "lab scan") },
        input,
      );
    });

    // ---------------------------------------------------------------- doctor

    const PatientParams = z.object({ patientId: z.string() });

    app.get("/patients/:patientId/responses", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? historyForDoctor(p) : reply.code(404).send({ error: "not-found" });
    });

    app.get("/patients/:patientId/glucose", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? glucoseReadings(p.patient.id) : reply.code(404).send({ error: "not-found" });
    });

    /** Lab results with the guide's limits (draft adult values), for the doctor. */
    app.get("/patients/:patientId/labs", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? { results: await labResults(p.patient.id), limits: raRef?.lab_limits ?? [] } : reply.code(404).send({ error: "not-found" });
    });

    /** The doctor's RA setup for this patient, with the guide's treatment table to pick from. */
    app.get("/patients/:patientId/ra-setup", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? { setup: await raSetupOf(p.patient.id), treatments: raRef?.treatments ?? [] } : reply.code(404).send({ error: "not-found" });
    });

    app.put("/patients/:patientId/ra-setup", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const setup = RaSetup.parse(req.body);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      if (!p.patient.profiles.includes("rheumatoid-arthritis")) return reply.code(409).send({ error: "not-ra-patient" });
      const known = new Set((raRef?.treatments ?? []).map((t) => t.id));
      const unknown = setup.treatments.find((t) => !known.has(t.id));
      if (unknown) return reply.code(400).send({ error: "invalid-request", detail: `unknown treatment ${unknown.id}` });
      const values = { patientId: p.patient.id, setup, setBy: req.session!.subjectId, updatedAt: now() };
      await s.db.insert(raSetup).values(values).onConflictDoUpdate({ target: raSetup.patientId, set: { setup, setBy: values.setBy, updatedAt: values.updatedAt } });
      live.publish(p.patient.id, { type: "ra-setup", data: {} });
      return { setup, updatedAt: values.updatedAt.toISOString() };
    });

    app.get("/patients/:patientId/patient-questions", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? patientQuestions(p.patient.id) : reply.code(404).send({ error: "not-found" });
    });

    /** The doctor answers in writing, or marks the question handled at the consultation (no reply). */
    app.put("/patients/:patientId/patient-questions/:entryId/answer", doctorOnly, async (req, reply) => {
      const { patientId, entryId } = PatientParams.extend({ entryId: z.string().uuid() }).parse(req.params);
      const body = AnswerQuestionInput.parse(req.body ?? {});
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      if (!(await patientQuestions(p.patient.id)).some((q) => q.entryId === entryId)) return reply.code(404).send({ error: "not-found" });
      const values = { entryId, patientId: p.patient.id, reply: body.reply || null, answeredAt: now(), answeredBy: req.session!.subjectId };
      await s.db.insert(questionAnswers).values(values).onConflictDoUpdate({ target: questionAnswers.entryId, set: { reply: values.reply, answeredAt: values.answeredAt, answeredBy: values.answeredBy } });
      live.publish(p.patient.id, { type: "patient-question", data: { entryId } });
      return (await patientQuestions(p.patient.id)).find((q) => q.entryId === entryId);
    });

    /** The doctor's alert thresholds for this patient. */
    app.get("/patients/:patientId/thresholds", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? rulesOf(p.patient.id) : reply.code(404).send({ error: "not-found" });
    });

    /** Sets (or removes, with no band) the threshold rule for one metric. */
    app.put("/patients/:patientId/thresholds/:metric", doctorOnly, async (req, reply) => {
      const { patientId, metric } = PatientParams.extend({ metric: z.string().max(120) }).parse(req.params);
      const input = ThresholdInput.parse(req.body);
      const range = metricInfo(metric);
      if (!range) return reply.code(400).send({ error: "invalid-request", detail: "unknown metric" });
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      for (const b of [input.above, input.below]) if (b && (b.value < range.min || b.value > range.max)) return reply.code(400).send({ error: "invalid-request", detail: `value out of ${range.min}-${range.max}` });
      const id = `${p.patient.id}:${metric}`;
      const bands = [
        ...(input.above ? [{ above: input.above.value, level: input.above.level }] : []),
        ...(input.below ? [{ below: input.below.value, level: input.below.level }] : []),
      ];
      if (!bands.length) {
        await s.db.delete(thresholdRules).where(eq(thresholdRules.id, id));
        return { removed: true };
      }
      const rule = ThresholdRule.parse({ id, patientId: p.patient.id, metric, bands, levelIfMissing: 1, setBy: "doctor" });
      await s.db
        .insert(thresholdRules)
        .values({ id, patientId: p.patient.id, metric, rule, setBy: req.session!.subjectId, updatedAt: now() })
        .onConflictDoUpdate({ target: thresholdRules.id, set: { rule, setBy: req.session!.subjectId, updatedAt: now() } });
      return rule;
    });

    /** The access log of a patient, for their doctor. */
    app.get("/patients/:patientId/access-log", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? accessOf(p.patient.id) : reply.code(404).send({ error: "not-found" });
    });

    /** The patient's alerts (crisis wording...), newest first. */
    app.get("/patients/:patientId/alerts", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? alertsFor(p.patient.id) : reply.code(404).send({ error: "not-found" });
    });

    /** The doctor confirms they have taken charge of an alert. */
    app.put("/patients/:patientId/alerts/:alertId/ack", doctorOnly, async (req, reply) => {
      const { patientId, alertId } = PatientParams.extend({ alertId: z.string().uuid() }).parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const [row] = await s.db
        .update(alerts)
        .set({ acknowledgedAt: now(), acknowledgedBy: req.session!.subjectId })
        .where(and(eq(alerts.id, alertId), eq(alerts.patientId, p.patient.id)))
        .returning();
      if (!row) return reply.code(404).send({ error: "not-found" });
      // The same alert in core (patient list, alert card) is seen too, so the doctor does not dismiss it twice.
      for (const c of await listAlerts(s.db, p.patient.id))
        if (c.zone === "zone-a" && c.ruleId === row.ruleId && !c.seenAt && c.sourceEntryIds.includes(row.entryId as never))
          await markAlertSeen(s.db, p.patient.id, c.id, req.session!.subjectId, now());
      live.publish(p.patient.id, { type: "alert", data: { level: row.level, entryId: row.entryId } });
      return toAlert(row);
    });

    /** Progress since the last appointment against the previous period of the same length, with checked AI highlights. */
    app.get("/patients/:patientId/progress", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const pid = p.patient.id;
      const until = now().toISOString();
      const since = (await lastVisit(pid)) ?? new Date(now().getTime() - DEFAULT_OVERVIEW_DAYS * 86_400_000).toISOString();
      const alertRows = await s.db.select().from(alerts).where(eq(alerts.patientId, pid));
      const input = {
        since,
        until,
        responses: await history(pid),
        glucose: await glucoseReadings(pid),
        questions: await patientQuestions(pid),
        alerts: alertRows.map((a) => ({ level: a.level, createdAt: a.createdAt.toISOString(), acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null })),
      };
      // Same numbers (to the day) -> same report, without calling the model again.
      // The patient's profiles, age band and sex shape the narrative: two patients with the same figures don't share one.
      const key = hashKey({ lines: [...renderProgress(computeProgress(input))], since, day: until.slice(0, 10), patient: forSummary(p), model: summarizer?.model ?? null });
      const withLines = (r: ProgressReport) => ({ ...r, lines: Object.fromEntries(renderProgress(r)) });
      const hit = progressCache.get(key);
      if (hit) return withLines({ ...hit, until });
      let running = progressInflight.get(key);
      if (!running) {
        running = progressReport({ ...summaryDeps }, forSummary(p), input).finally(() => progressInflight.delete(key));
        progressInflight.set(key, running);
      }
      const report = await running;
      progressCache.set(key, report);
      return withLines(report);
    });

    /**
     * Decision support for the doctor (never shown to the patient): situations of the med student's
     * monitoring guide that the data point to, hypotheses to check and the guide's suggestions.
     */
    app.get("/patients/:patientId/analysis", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const { guide } = z.object({ guide: z.string().max(40).optional() }).parse(req.query);
      const pid = p.patient.id;
      const until = now().toISOString();
      const since = (await lastVisit(pid)) ?? new Date(now().getTime() - DEFAULT_OVERVIEW_DAYS * 86_400_000).toISOString();
      const alertRows = await s.db.select().from(alerts).where(eq(alerts.patientId, pid));
      const input = {
        since,
        until,
        responses: await history(pid),
        glucose: await glucoseReadings(pid),
        questions: await patientQuestions(pid),
        alerts: alertRows.map((a) => ({ level: a.level, createdAt: a.createdAt.toISOString(), acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null })),
        ra: { setup: await raSetupOf(pid), labs: await labResults(pid), reference: raRef },
        ...((g) => (g?.weekly ? { weekly: g.weekly } : {}))(analysisGuide(p.patient.profiles, content.references ?? [], weekly, guide)),
      };
      const key = hashKey({ facts: [...buildFacts(input).facts], since, patient: forSummary(p), guide: guide ?? null, model: summarizer?.model ?? null });
      const hit = analysisCache.get(key);
      if (hit) return hit;
      let running = analysisInflight.get(key);
      if (!running) {
        running = analyze({ summarizer, banned, onRefused: (r) => app.log.warn({ zone: "zone-a", reason: r }, "AI analysis item refused") }, forSummary(p), content.references ?? [], input).finally(() =>
          analysisInflight.delete(key),
        );
        analysisInflight.set(key, running);
      }
      const report = await running;
      analysisCache.set(key, report);
      return report;
    });

    /** Summary of everything since the last appointment (AI, checked; factual when AI is off). */
    app.get("/patients/:patientId/overview", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      return p ? overview(p) : reply.code(404).send({ error: "not-found" });
    });

    /** The doctor records the last appointment; the overview then starts from it. */
    app.put("/patients/:patientId/last-visit", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const { at } = LastVisitInput.parse(req.body);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      if (new Date(at) > now()) return reply.code(400).send({ error: "invalid-request", detail: "the last appointment cannot be in the future" });
      const values = { patientId: p.patient.id, lastVisitAt: new Date(at), updatedAt: now() };
      await s.db.insert(patientVisits).values(values).onConflictDoUpdate({ target: patientVisits.patientId, set: { lastVisitAt: values.lastVisitAt, updatedAt: values.updatedAt } });
      live.publish(p.patient.id, { type: "visit", data: {} });
      return { lastVisitAt: values.lastVisitAt.toISOString() };
    });

    /** The doctor plans the next appointment (today or later), or clears it with null. */
    app.put("/patients/:patientId/next-visit", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const { at } = NextVisitInput.parse(req.body);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      if (at === null) {
        await s.db.delete(nextVisits).where(eq(nextVisits.patientId, p.patient.id));
      } else {
        // A day of margin: a date picked "today" at midnight in Tunis is still accepted.
        if (new Date(at).getTime() < now().getTime() - 86_400_000) return reply.code(400).send({ error: "invalid-request", detail: "the next appointment cannot be in the past" });
        const values = { patientId: p.patient.id, nextVisitAt: new Date(at), updatedAt: now() };
        await s.db.insert(nextVisits).values(values).onConflictDoUpdate({ target: nextVisits.patientId, set: { nextVisitAt: values.nextVisitAt, updatedAt: values.updatedAt } });
      }
      live.publish(p.patient.id, { type: "visit", data: {} });
      return { nextVisitAt: at };
    });

    /** The doctor views a photo the patient sent with a questionnaire. Each view is written to the access log. */
    app.get("/patients/:patientId/photos/:photoId", doctorOnly, async (req, reply) => {
      const { patientId, photoId } = PatientParams.extend({ photoId: PhotoParams.shape.photoId }).parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const [row] = await s.db.select().from(photos).where(and(eq(photos.id, photoId), eq(photos.patientId, p.patient.id)));
      if (!row) return reply.code(404).send({ error: "not-found" });
      await s.db.insert(accessLog).values({ id: globalThis.crypto.randomUUID(), patientId: p.patient.id, doctorId: req.session!.subjectId, what: "photos jointes", at: now() });
      return { mime: row.mime, dataBase64: row.dataBase64 };
    });

    /** The weekly questionnaires (from data) this patient is offered, for the doctor's pages. */
    app.get("/patients/:patientId/weekly", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      return weekly.filter((w) => offered(p, w.id)).map((w) => ({ id: w.id, title_fr: w.titleDoctorFr, profile: w.profile, metrics: w.metrics }));
    });

    /** Live updates for one of the doctor's patients (server-sent events). */
    app.get("/patients/:patientId/events", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      streamEvents(req, reply, live, p.patient.id, undefined, () => s.sessionActive(req));
    });

    /** Cache counters, for the doctor dashboard or a demo. */
    app.get("/cache-stats", doctorOnly, async () => ({
      ai: ai?.cache.stats() ?? null,
      translations: tr?.cache.stats() ?? null,
      overviews: overviewCache.stats(),
      history: historyCache.stats(),
    }));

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
      live.publish(p.patient.id, { type: "questions", data: { templateId: input.target } });
      return reply.code(201).send(toDoctorQuestion(row!));
    });

    /** The reviewed side-effect catalogue, per treatment. */
    app.get("/side-effect-catalog", doctorOnly, async () => content.sideEffects ?? []);

    /** Adds catalogue questions for this patient; the wording is taken from the catalogue, not from the request. */
    app.post("/patients/:patientId/questions/from-catalog", doctorOnly, async (req, reply) => {
      const { patientId } = PatientParams.parse(req.params);
      const input = FromCatalogInput.parse(req.body);
      const p = await s.patientForCurrentDoctor(req, patientId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const catalog = new Map((content.sideEffects ?? []).flatMap((set) => set.questions.map((q) => [q.id, q] as const)));
      const unknown = input.catalogIds.filter((id) => !catalog.has(id));
      if (unknown.length) return reply.code(400).send({ error: "invalid-request", detail: `unknown catalogue questions: ${unknown.join(", ")}` });
      const already = new Set((await questionsOf(p.patient.id)).filter((d) => d.target === input.target && d.active).map((d) => d.catalogId));
      const t = now();
      const rows = input.catalogIds
        .filter((id) => !already.has(id))
        .map((id) => {
          const q = catalog.get(id)!;
          return {
            id: globalThis.crypto.randomUUID(),
            patientId: p.patient.id,
            doctorId: req.session!.subjectId,
            target: input.target,
            once: input.once,
            question: { topic: q.topic, text: { fr: q.text_fr }, machineTranslated: false, answer: q.answer },
            active: true,
            catalogId: id,
            createdAt: t,
            updatedAt: t,
          };
        });
      const inserted = rows.length ? await s.db.insert(doctorQuestions).values(rows).returning() : [];
      if (inserted.length) live.publish(p.patient.id, { type: "questions", data: { templateId: input.target } });
      return reply.code(201).send(inserted.map(toDoctorQuestion));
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
      if (!row) return reply.code(404).send({ error: "not-found" });
      live.publish(p.patient.id, { type: "questions", data: { templateId: input.target } });
      return toDoctorQuestion(row);
    });
  };
}
