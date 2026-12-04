import type { FastifyReply, FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { SummaryItem, ThresholdRule, type EntryId, type ModuleId, type PatientId, type PatientWithModules, type SummaryPeriod } from "@hk/contracts";
import type { ZoneApiRouter, ZoneServices } from "@hk/auth";
import { makeEntry, type JournalStore } from "@hk/journal";
import { DoseRecord, PrescriptionSet, type AdherenceResponse, type DayResponse, type DontStopResponse, type Medication, type MissedStatus, type PlanResponse, type TaperResponse, type UpcomingResponse } from "../contracts.js";
import { cardRoutes } from "./card.js";
import { injectionRoutes } from "./injection.js";
import { insulinRoutes } from "./insulin.js";
import { photoRoutes } from "./photo.js";
import { sickDayRoutes } from "./sickday.js";
import { sideEffectRoutes } from "./sideEffects.js";
import { addDays, adherence, dayOf, dosesOn, isPlanned, latestRecords, missedCount, planFor, taperView, type PlanVersion, type RecordEntry } from "../domain/schedule.js";

export interface ZoneBRouterOptions {
  now?: () => Date;
  /** Reads the text of a prescription photo (tests pass a stub; default: tesseract.js on this server). */
  ocr?: (image: Uint8Array) => Promise<string>;
}

/** How far back the patient may still answer for a dose (late recording). */
export const RECORD_DAYS_BACK = 2;
const UPCOMING_DAYS = 7;
const PATIENT_HISTORY_DAYS = 14;

/** Every plan the doctor saved, oldest first. Only the doctor's entries count. */
export async function planVersions(journal: JournalStore, patientId: PatientId): Promise<PlanVersion[]> {
  const out: PlanVersion[] = [];
  for (const e of await journal.list({ patientId, types: ["b.prescription-set"] })) {
    const p = PrescriptionSet.safeParse(e.payload);
    if (p.success && e.source === "doctor") out.push({ entryId: e.id, at: e.submittedAt, medications: p.data.medications });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** The patient's (or caregiver's) answers. */
export async function recordEntries(journal: JournalStore, patientId: PatientId): Promise<RecordEntry[]> {
  const out: RecordEntry[] = [];
  for (const e of await journal.list({ patientId, types: ["b.dose"] })) {
    const p = DoseRecord.safeParse(e.payload);
    if (p.success && e.source !== "doctor") out.push({ entryId: e.id, at: e.submittedAt, record: p.data });
  }
  return out;
}

/** Adherence lines of the period for the doctor's summary; each cites the plan and the patient's answers behind it. */
export async function adherenceSummary(journal: JournalStore, patientId: PatientId, period: SummaryPeriod): Promise<SummaryItem[]> {
  const versions = await planVersions(journal, patientId);
  if (!versions.length) return [];
  const records = await recordEntries(journal, patientId);
  const { lines, doses } = adherence(versions, latestRecords(records), dayOf(period.from), new Date(period.to));
  return lines.map((l) => {
    const slots = new Set(doses.filter((d) => d.medicationId === l.medicationId).map((d) => d.slot));
    const ids = records.filter((r) => r.record.medicationId === l.medicationId && slots.has(r.record.slot)).map((r) => r.entryId);
    return SummaryItem.parse({
      zone: "zone-b",
      kind: "adherence",
      messageKey: "b.summary.adherence",
      params: { name: l.name, planned: l.planned, taken: l.taken, notTaken: l.notTaken, unsure: l.unsure, unrecorded: l.unrecorded },
      sourceEntryIds: [versions[versions.length - 1]!.entryId, ...ids],
      // Missing answers are not good news: they raise the line like a missed dose does.
      priority: l.notTaken + l.unsure + l.unrecorded > 0 ? 1 : 0,
    });
  });
}

/** The doctor's missed-dose rule as a core/safety threshold: `count` or more missed gives the doctor's level. */
export function missedThreshold(m: Medication): ThresholdRule | null {
  if (!m.missedRule) return null;
  const { count, level } = m.missedRule;
  return ThresholdRule.parse({ id: `b.missed.${m.id}`, metric: "missed-doses", bands: [{ above: count - 1, level }], levelIfMissing: level, setBy: "doctor" });
}

/**
 * Checks every missed-dose rule of the current plan (task B2) and raises an alert through core for each rule
 * that is met (one per drug and day; a later check that day can only raise it). No rule, no alert.
 * Runs after each answer, when the patient opens today's doses and when the doctor opens the adherence page.
 */
export async function checkMissedDoses(s: Pick<ZoneServices, "journal" | "raiseAlert">, patientId: PatientId, now: Date): Promise<MissedStatus[]> {
  const versions = await planVersions(s.journal, patientId);
  const today = dayOf(now.toISOString());
  const plan = planFor(versions, today);
  if (!plan) return [];
  const records = latestRecords(await recordEntries(s.journal, patientId));
  const out: MissedStatus[] = [];
  for (const m of plan.medications) {
    const rule = missedThreshold(m);
    if (!rule || !m.missedRule) continue;
    const { missed, notTakenEntryIds } = missedCount(versions, records, m.id, m.missedRule, now);
    const { decision } = await s.raiseAlert(
      { zone: "zone-b", patientId, ruleId: rule.id, observation: { metric: rule.metric, value: missed }, sourceEntryIds: [plan.entryId, ...notTakenEntryIds] as EntryId[] },
      rule,
      {
        dedupeKey: `${m.id}|${today}`,
        excerpt: `${m.name} : ${missed} prise${missed > 1 ? "s" : ""} non prise${missed > 1 ? "s" : ""} ou sans réponse sur ${m.missedRule.windowDays} jour${m.missedRule.windowDays > 1 ? "s" : ""} (votre règle : ${m.missedRule.count})`,
        at: now,
      },
    );
    if (decision.level > 0) out.push({ medicationId: m.id, name: m.name, missed, rule: m.missedRule, level: decision.level as 1 | 2 | 3, messageKey: decision.messageKey });
  }
  return out;
}

/** Zone B's summary lines in French, for the clinic's before-consultation page. */
export function summaryTextFr(item: SummaryItem): string {
  const p = item.params;
  switch (item.messageKey) {
    case "b.summary.side-effect":
      return `${p.name} : « ${p.effect} » signalé ${p.count} fois en 7 jours.`;
    case "b.summary.adherence":
      return `${p.name} : ${p.taken} prise(s) notée(s) prise(s), ${p.notTaken} pas prise(s), ${p.unsure ?? 0} pas sûr(e), ${p.unrecorded} sans réponse, sur ${p.planned} prévue(s) dans la période.`;
    default:
      return item.messageKey;
  }
}

const DaysQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(28) });

export function createZoneBRouter(opts: ZoneBRouterOptions = {}): ZoneApiRouter {
  const now = opts.now ?? (() => new Date());

  return (s) => async (app) => {
    const patientOnly = { preHandler: s.requirePatient };
    const doctorOnly = { preHandler: s.requireDoctor };
    const { journal } = s;

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      const status = (err as { statusCode?: number }).statusCode;
      if (status && status < 500) return reply.code(status).send({ error: "invalid-request" });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    /** The calling patient if the doctor switched on one of these modules; otherwise answers 403. */
    async function patientWith(req: FastifyRequest, reply: FastifyReply, ...modules: ModuleId[]): Promise<PatientWithModules | null> {
      const ctx = await s.currentPatient(req);
      if (!ctx) {
        reply.code(404).send({ error: "not-found" });
        return null;
      }
      if (!modules.some((m) => ctx.enabledModules.includes(m))) {
        reply.code(403).send({ error: "module-disabled" });
        return null;
      }
      return ctx;
    }
    async function followed(req: FastifyRequest, reply: FastifyReply): Promise<PatientWithModules | null> {
      const ctx = await s.patientForCurrentDoctor(req, (req.params as { id: string }).id);
      if (!ctx) reply.code(404).send({ error: "not-found" });
      return ctx;
    }
    async function plan(patientId: PatientId): Promise<PlanResponse> {
      const versions = await planVersions(journal, patientId);
      const last = versions[versions.length - 1];
      return { medications: last?.medications ?? [], updatedAt: last?.at ?? null };
    }
    async function day(patientId: PatientId, d: string): Promise<DayResponse> {
      const [versions, records] = await Promise.all([planVersions(journal, patientId), recordEntries(journal, patientId)]);
      return { day: d, doses: dosesOn(versions, latestRecords(records), d) };
    }
    /** Every taper in the plan that applies today, with its steps and the coming days. */
    async function tapers(patientId: PatientId): Promise<TaperResponse> {
      const today = dayOf(now().toISOString());
      const p = planFor(await planVersions(journal, patientId), today);
      return { day: today, tapers: (p?.medications ?? []).filter((m) => m.taper).map((m) => taperView(m, today)) };
    }
    async function history(patientId: PatientId, days: number): Promise<AdherenceResponse> {
      const today = dayOf(now().toISOString());
      const from = addDays(today, -(days - 1));
      const [versions, records] = await Promise.all([planVersions(journal, patientId), recordEntries(journal, patientId)]);
      const r = adherence(versions, latestRecords(records), from, now());
      return { from, to: today, ...r };
    }

    // ------------------------------------------------------------ patient

    app.get("/plan", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "b.prescription", "b.dose-of-day");
      return ctx && plan(ctx.patient.id);
    });

    /** Today's intakes, or (?day=) one of the two days before, which can still be answered. */
    app.get("/today", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "b.dose-of-day");
      if (!ctx) return;
      const today = dayOf(now().toISOString());
      const d = z.object({ day: z.string().optional() }).parse(req.query).day ?? today;
      if (d > today || d < addDays(today, -RECORD_DAYS_BACK)) return reply.code(400).send({ error: "invalid-request", detail: "outside the days that can be recorded" });
      const res = await day(ctx.patient.id, d);
      return d === today ? { ...res, safety: await checkMissedDoses(s, ctx.patient.id, now()) } : res;
    });

    /** "Taken", "not taken" or "not sure" for a planned intake of today or the last two days. Answered once: a second answer is refused. */
    app.post("/doses", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "b.dose-of-day");
      if (!ctx) return;
      const input = DoseRecord.parse(req.body);
      const today = dayOf(now().toISOString());
      const d = input.slot.slice(0, 10);
      if (d > today || d < addDays(today, -RECORD_DAYS_BACK)) return reply.code(400).send({ error: "invalid-request", detail: "outside the days that can be recorded" });
      if (!isPlanned(await planVersions(journal, ctx.patient.id), input)) return reply.code(400).send({ error: "invalid-request", detail: "not a planned intake" });
      const answered = (await recordEntries(journal, ctx.patient.id)).some((r) => r.record.medicationId === input.medicationId && r.record.slot === input.slot);
      if (answered) return reply.code(409).send({ error: "already-recorded" });
      await journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.dose", payload: input, source: "patient" }, now));
      const safety = await checkMissedDoses(s, ctx.patient.id, now());
      return reply.code(201).send({ ...(await day(ctx.patient.id, d)), safety });
    });

    /** The next seven days, today first: in-app reminders (no phone notification). */
    app.get("/upcoming", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "b.reminders");
      if (!ctx) return;
      const today = dayOf(now().toISOString());
      // One read of the plan and the answers for the seven days (not one per day).
      const [versions, records] = await Promise.all([planVersions(journal, ctx.patient.id), recordEntries(journal, ctx.patient.id)]);
      const latest = latestRecords(records);
      const days: UpcomingResponse["days"] = Array.from({ length: UPCOMING_DAYS }, (_, i) => {
        const d = addDays(today, i);
        return { day: d, doses: dosesOn(versions, latest, d) };
      });
      return { days } satisfies UpcomingResponse;
    });

    /** The taper calendar: the doctor's steps and the dose of each coming day (task B1). */
    app.get("/taper", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "b.taper-calendar");
      return ctx && tapers(ctx.patient.id);
    });

    /** "Don't stop on your own": each drug of the plan with the doctor's explanation, if written (task B2). */
    app.get("/dont-stop", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "b.dont-stop");
      if (!ctx) return;
      const { medications } = await plan(ctx.patient.id);
      return {
        medications: medications.map((m) => ({ medicationId: m.id, name: m.name, dose: m.dose, note: m.dontStop ?? null, taper: !!m.taper })),
      } satisfies DontStopResponse;
    });

    app.get("/history", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "b.adherence");
      return ctx && history(ctx.patient.id, PATIENT_HISTORY_DAYS);
    });

    // ------------------------------------------------------------ doctor

    app.get("/patients/:id/plan", doctorOnly, async (req, reply) => {
      const ctx = await followed(req, reply);
      return ctx && plan(ctx.patient.id);
    });

    app.put("/patients/:id/plan", doctorOnly, async (req, reply) => {
      const ctx = await followed(req, reply);
      if (!ctx) return;
      const input = PrescriptionSet.parse(req.body);
      await journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.prescription-set", payload: input, source: "doctor" }, now));
      return plan(ctx.patient.id);
    });

    app.get("/patients/:id/taper", doctorOnly, async (req, reply) => {
      const ctx = await followed(req, reply);
      return ctx && tapers(ctx.patient.id);
    });

    app.get("/patients/:id/adherence", doctorOnly, async (req, reply) => {
      const ctx = await followed(req, reply);
      if (!ctx) return;
      await checkMissedDoses(s, ctx.patient.id, now());
      return history(ctx.patient.id, DaysQuery.parse(req.query).days);
    });

    // Task B3: the doctor's insulin rule beside glucose and meals; never a computed dose.
    const helpers = { now, patientWith, followed };
    insulinRoutes(app, s, helpers);
    // Tasks B4, B6, B7, B8 (simulated reading), B9.
    sideEffectRoutes(app, s, helpers);
    cardRoutes(app, s, helpers);
    sickDayRoutes(app, s, helpers);
    photoRoutes(app, s, helpers, opts.ocr);
    injectionRoutes(app, s, helpers);
  };
}
