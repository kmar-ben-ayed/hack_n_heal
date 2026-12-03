import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SummaryItem, type JournalEntry, type ModuleId, type PatientId, type SummaryPeriod } from "@hk/contracts";
import type { ZoneServices } from "@hk/auth";
import { makeEntry, type JournalStore } from "@hk/journal";
import { SideEffectReport, type SideEffectsResponse } from "../contracts.js";
import { dayOf, planFor } from "../domain/schedule.js";
import type { RouteHelpers } from "./helpers.js";
import { planVersions } from "./routes.js";

/**
 * Task B4: side effects to watch, per drug. The doctor lists them in the plan (`watchEffects`, the doctor's
 * words); the patient taps one to report it. Reports are never interpreted: 3 reports of the same effect
 * within 7 days give one summary line for the doctor, linked to those reports.
 */
export const SIDE_EFFECTS_MODULE: ModuleId = "b.side-effects";
const WEEK_MS = 7 * 86_400_000;
const Payload = z.object({ medicationId: z.string(), effect: z.string() });

/** The densest run of reports within 7 days (at least 3), or null. */
export function weekCluster(entries: readonly JournalEntry[]): JournalEntry[] | null {
  const sorted = [...entries].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  let best: JournalEntry[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = Date.parse(sorted[i]!.submittedAt);
    const run = sorted.filter((e, j) => j >= i && Date.parse(e.submittedAt) - start <= WEEK_MS);
    if (run.length > best.length) best = run;
  }
  return best.length >= 3 ? best : null;
}

export async function sideEffectSummary(journal: JournalStore, patientId: PatientId, period: SummaryPeriod): Promise<SummaryItem[]> {
  const reports = (await journal.list({ patientId, types: ["b.side-effect"], from: period.from, to: period.to })).filter((e) => Payload.safeParse(e.payload).success);
  const versions = await planVersions(journal, patientId);
  const names = new Map(versions.flatMap((v) => v.medications.map((m) => [m.id, m.name] as const)));
  const groups = new Map<string, JournalEntry[]>();
  for (const e of reports) {
    const p = Payload.parse(e.payload);
    const k = `${p.medicationId}|${p.effect}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const out: SummaryItem[] = [];
  for (const [k, entries] of groups) {
    const cluster = weekCluster(entries);
    if (!cluster) continue;
    const [medId, effect] = k.split("|") as [string, string];
    out.push(
      SummaryItem.parse({
        zone: "zone-b",
        kind: "side-effect",
        messageKey: "b.summary.side-effect",
        params: { name: names.get(medId) ?? "?", effect, count: cluster.length },
        sourceEntryIds: cluster.map((e) => e.id),
        priority: 1,
      }),
    );
  }
  return out;
}

export function sideEffectRoutes(app: FastifyInstance, s: ZoneServices, h: RouteHelpers) {
  const patientOnly = { preHandler: s.requirePatient };
  const view = async (pid: PatientId): Promise<SideEffectsResponse> => {
    const plan = planFor(await planVersions(s.journal, pid), dayOf(h.now().toISOString()));
    const since = new Date(h.now().getTime() - WEEK_MS).toISOString();
    const recent = (await s.journal.list({ patientId: pid, types: ["b.side-effect"], from: since })).flatMap((e) => {
      const p = Payload.safeParse(e.payload);
      return p.success ? [p.data] : [];
    });
    return {
      medications: (plan?.medications ?? [])
        .filter((m) => m.watchEffects?.length)
        .map((m) => ({
          medicationId: m.id,
          name: m.name,
          effects: m.watchEffects!.map((effect) => ({ effect, reportsLast7Days: recent.filter((r) => r.medicationId === m.id && r.effect === effect).length })),
        })),
    };
  };

  app.get("/side-effects", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, SIDE_EFFECTS_MODULE);
    return ctx && view(ctx.patient.id);
  });

  /** Only an effect the doctor listed for that drug can be reported. */
  app.post("/side-effects", patientOnly, async (req, reply) => {
    const ctx = await h.patientWith(req, reply, SIDE_EFFECTS_MODULE);
    if (!ctx) return;
    const input = SideEffectReport.parse(req.body);
    const current = await view(ctx.patient.id);
    if (!current.medications.some((m) => m.medicationId === input.medicationId && m.effects.some((e) => e.effect === input.effect)))
      return reply.code(400).send({ error: "invalid-request", detail: "not an effect your doctor listed for this drug" });
    await s.journal.append(makeEntry({ patientId: ctx.patient.id, zone: "zone-b", type: "b.side-effect", payload: input, source: "patient" }, h.now));
    return reply.code(201).send(await view(ctx.patient.id));
  });
}
