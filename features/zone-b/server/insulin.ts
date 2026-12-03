import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ThresholdRule, type EntryId, type ModuleId, type PatientId } from "@hk/contracts";
import type { ZoneServices } from "@hk/auth";
import { makeEntry } from "@hk/journal";
import type { RouteHelpers } from "./helpers.js";
import { InsulinDoseInput, InsulinRule, type InsulinDoseResponse, type InsulinView } from "../contracts.js";

/**
 * Task B3: the doctor's insulin rule written out beside the patient's last glucose and last meal.
 * The app NEVER computes a dose: it shows the doctor's numbers and the patient's own numbers, nothing derived.
 * When the dose the patient typed is over the doctor's maximum, or the glucose is under the doctor's floor,
 * the patient sees "contact your doctor" and the doctor gets a level-2 alert. No glucose at all raises the level.
 */

export const INSULIN_MODULE: ModuleId = "b.insulin";
const RECENT_MS = 12 * 3_600_000;
const GlucosePayload = z.object({ valueMgDl: z.number(), measuredAt: z.string().datetime() });
const MealPayload = z.object({ eatenAt: z.string().datetime(), slot: z.string() });
const DosePayload = z.object({ units: z.number(), glucoseMgDl: z.number().nullable(), carbsG: z.number().nullable() });

/** The doctor's maximum as a core/safety rule: more units than the maximum gives level 2. */
export const maxRule = (r: InsulinRule): ThresholdRule =>
  ThresholdRule.parse({ id: "b.insulin.max", metric: "insulin-units", bands: [{ above: r.maxUnits, level: 2 }], levelIfMissing: 2, setBy: "doctor" });
/** The doctor's floor: glucose under it gives level 2; no glucose reading gives level 1 (noted for the doctor). */
export const floorRule = (r: InsulinRule): ThresholdRule =>
  ThresholdRule.parse({ id: "b.insulin.floor", metric: "glucose-mg-dl", bands: [{ below: r.floorMgDl, level: 2 }], levelIfMissing: 1, setBy: "doctor" });

export async function insulinRuleOf(s: Pick<ZoneServices, "journal">, patientId: PatientId) {
  const entries = await s.journal.list({ patientId, types: ["b.insulin-rule"] });
  const last = entries.filter((e) => e.source === "doctor" && InsulinRule.safeParse(e.payload).success).sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)).pop();
  return last ? { entryId: last.id, rule: InsulinRule.parse(last.payload), setAt: last.submittedAt } : null;
}

export async function insulinView(s: Pick<ZoneServices, "journal">, patientId: PatientId, now: Date): Promise<InsulinView> {
  const since = now.getTime() - RECENT_MS;
  const [rule, readings, meals, doses] = await Promise.all([
    insulinRuleOf(s, patientId),
    s.journal.list({ patientId, types: ["a.glucose-reading"] }),
    s.journal.list({ patientId, types: ["c.meal"] }),
    s.journal.list({ patientId, types: ["b.insulin-dose"] }),
  ]);
  const lastGlucose = readings
    .map((e) => GlucosePayload.safeParse(e.payload))
    .flatMap((p) => (p.success ? [{ valueMgDl: p.data.valueMgDl, at: p.data.measuredAt }] : []))
    .filter((g) => Date.parse(g.at) >= since && Date.parse(g.at) <= now.getTime())
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const lastMeal = meals
    .map((e) => MealPayload.safeParse(e.payload))
    .flatMap((p) => (p.success ? [{ at: p.data.eatenAt, slot: p.data.slot }] : []))
    .filter((m) => Date.parse(m.at) >= since && Date.parse(m.at) <= now.getTime())
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  return {
    rule: rule ? { ...rule.rule, setAt: rule.setAt } : null,
    lastGlucose: lastGlucose ?? null,
    lastMeal: lastMeal ?? null,
    doses: doses
      .flatMap((e) => {
        const p = DosePayload.safeParse(e.payload);
        return p.success ? [{ at: e.submittedAt, ...p.data }] : [];
      })
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 5),
  };
}

export function insulinRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers) {
  const patientOnly = { preHandler: s.requirePatient };
  const doctorOnly = { preHandler: s.requireDoctor };

  app.get("/insulin", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, INSULIN_MODULE);
    return ctx && insulinView(s, ctx.patient.id, h.now());
  });

  /** The dose the patient decided. Checked against the doctor's maximum and floor only; never corrected. */
  app.post("/insulin", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, INSULIN_MODULE);
    if (!ctx) return;
    const pid = ctx.patient.id;
    const input = InsulinDoseInput.parse(req.body);
    const rule = await insulinRuleOf(s, pid);
    if (!rule) return reply.code(409).send({ error: "no-rule" });
    const before = await insulinView(s, pid, h.now());
    const glucose = input.glucoseMgDl ?? before.lastGlucose?.valueMgDl ?? null;
    const entry = await s.journal.append(makeEntry({ patientId: pid, zone: "zone-b", type: "b.insulin-dose", payload: input, source: "patient" }, h.now));
    const ids = [rule.entryId, entry.id] as EntryId[];
    const units = await s.raiseAlert(
      { zone: "zone-b", patientId: pid, ruleId: "b.insulin.max", observation: { metric: "insulin-units", value: input.units }, sourceEntryIds: ids },
      maxRule(rule.rule),
      { excerpt: `Insuline : ${input.units} unités notées (maximum fixé : ${rule.rule.maxUnits})`, dedupeKey: `max|${entry.id}` },
    );
    const floor = await s.raiseAlert(
      { zone: "zone-b", patientId: pid, ruleId: "b.insulin.floor", observation: { metric: "glucose-mg-dl", value: glucose }, sourceEntryIds: ids },
      floorRule(rule.rule),
      { excerpt: glucose === null ? "Insuline notée sans glycémie récente" : `Glycémie ${glucose} mg/dL avant insuline (seuil bas fixé : ${rule.rule.floorMgDl})`, dedupeKey: `floor|${entry.id}` },
    );
    const reasons: InsulinDoseResponse["safety"]["reasons"] = [];
    if (units.decision.level >= 2) reasons.push("over-max");
    if (glucose === null) reasons.push("no-glucose");
    else if (floor.decision.level >= 2) reasons.push("under-floor");
    const top = units.decision.level >= floor.decision.level ? units.decision : floor.decision;
    const res: InsulinDoseResponse = { view: await insulinView(s, pid, h.now()), safety: { level: top.level, messageKey: top.messageKey, reasons } };
    return reply.code(201).send(res);
  });

  app.get("/patients/:id/insulin", doctorOnly, async (req, reply) => {
    const ctx = await h.followed(req, reply);
    return ctx && insulinView(s, ctx.patient.id, h.now());
  });

  app.put("/patients/:id/insulin", doctorOnly, async (req, reply) => {
    const ctx = await h.followed(req, reply);
    if (!ctx) return;
    const rule = InsulinRule.parse(req.body);
    await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.insulin-rule", payload: rule, source: "doctor" }, h.now));
    return insulinView(s, ctx.patient.id, h.now());
  });
}
