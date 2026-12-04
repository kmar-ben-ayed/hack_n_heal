import type { FastifyInstance } from "fastify";
import { ThresholdRule, type EntryId, type ModuleId, type PatientId } from "@hk/contracts";
import type { ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import { SickDayPlan, SickDayReport, type SickDayReportResponse, type SickDayResponse } from "../contracts.js";
import { dayOf } from "../domain/schedule.js";
import type { RouteHelpers } from "./helpers.js";

/**
 * Task B7: the sick-day plan. The doctor writes it ahead of time. When the patient taps a sign (fever,
 * vomiting...), the app shows only the doctor's text, as written, and the doctor gets a level-2 alert.
 * The app never doubles, skips or changes a dose. With no plan written, the patient sees "contact your doctor"
 * and the alert still goes out.
 */
export const SICK_DAY_MODULE: ModuleId = "b.sick-day-plan";
const SIGN_FR = { fever: "fièvre", vomiting: "vomissements", diarrhoea: "diarrhée", "cannot-eat": "ne peut pas manger" } as const;
export const sickDayRule = ThresholdRule.parse({ id: "b.sick-day", metric: "sick-day-sign", bands: [{ above: 0, level: 2 }], levelIfMissing: 2, setBy: "doctor" });

async function planOf(s: Pick<ZoneServices, "journal">, patientId: PatientId) {
  const last = (await s.journal.list({ patientId, types: ["b.sick-day-plan"] }))
    .filter((e) => e.source === "doctor" && SickDayPlan.safeParse(e.payload).success)
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
    .pop();
  return last ? { entryId: last.id, text: SickDayPlan.parse(last.payload).text, setAt: last.submittedAt } : null;
}

export function sickDayRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers) {
  const patientOnly = { preHandler: s.requirePatient };
  const doctorOnly = { preHandler: s.requireDoctor };
  const view = async (pid: PatientId): Promise<SickDayResponse> => {
    const p = await planOf(s, pid);
    return { plan: p && { text: p.text, setAt: p.setAt } };
  };

  app.get("/sick-day", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, SICK_DAY_MODULE);
    return ctx && view(ctx.patient.id);
  });

  app.post("/sick-day", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, SICK_DAY_MODULE);
    if (!ctx) return;
    const { sign } = SickDayReport.parse(req.body);
    const pid = ctx.patient.id;
    const plan = await planOf(s, pid);
    const entry = await s.journal.append(makeEntry({ patientId: pid, zone: "zone-b", type: "b.sick-day-report", payload: { sign }, source: "patient" }, h.now));
    const r = await s.raiseAlert(
      { zone: "zone-b", patientId: pid, ruleId: sickDayRule.id, observation: { metric: sickDayRule.metric, value: 1 }, sourceEntryIds: [entry.id, ...(plan ? [plan.entryId] : [])] as EntryId[] },
      sickDayRule,
      { excerpt: `Jour de maladie signalé : ${SIGN_FR[sign]}${plan ? "" : " (aucun plan écrit)"}`, dedupeKey: `${sign}|${dayOf(entry.submittedAt)}` },
    );
    const res: SickDayReportResponse = { plan: plan && { text: plan.text, setAt: plan.setAt }, level: r.decision.level, messageKey: r.decision.messageKey };
    return reply.code(201).send(res);
  });

  app.get("/patients/:id/sick-day-plan", doctorOnly, async (req, reply) => {
    const ctx = await h.followed(req, reply);
    return ctx && view(ctx.patient.id);
  });

  app.put("/patients/:id/sick-day-plan", doctorOnly, async (req, reply) => {
    const ctx = await h.followed(req, reply);
    if (!ctx) return;
    const input = SickDayPlan.parse(req.body);
    await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.sick-day-plan", payload: input, source: "doctor" }, h.now));
    return view(ctx.patient.id);
  });
}
