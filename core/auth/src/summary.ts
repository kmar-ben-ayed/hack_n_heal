import type { FastifyInstance } from "fastify";
import { z, ZodError } from "zod";
import { CAREGIVER_SCOPE_ZONE, CaregiverViewRequest, SummaryItem, type CaregiverView, type JournalEntry, type PatientId, type PatientSummaryResponse, type SummaryLine, type SummaryPeriod } from "@hk/contracts";
import type { Db } from "@hk/db";
import { createPostgresJournal } from "@hk/journal";
import { doctorOpensPatient } from "./access.js";
import { listAlerts } from "./alerts.js";
import { getPatientWithModules } from "./patients.js";
import { caregiverByCode } from "./privacy.js";
import { requireRole } from "./zone.js";

export interface SummaryRoutesOptions {
  /** Every enabled zone's lines for the period (apps/api passes core/summary's buildSummary over its zones). */
  build(patientId: PatientId, period: SummaryPeriod): Promise<SummaryItem[]>;
  /** The line in French for the doctor; each zone owns its wording. */
  text(item: SummaryItem): string;
  now?: () => Date;
}

const DAY_MS = 86_400_000;
const Uuid = z.string().uuid();
const PeriodQuery = z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional() });
const IdsQuery = z.object({ ids: z.string().min(1).max(4000) });

/**
 * The before-consultation page (task K2), mounted at /core next to the core routes:
 * - GET /patients/:id/summary?from&to: every zone's summary lines (default: the last 28 days). Each line must
 *   point to at least one journal entry of this patient; a line that doesn't is left out, never shown unsourced.
 * - GET /patients/:id/entries?ids=a,b: the dated entries behind a line, only this patient's.
 */
export function coreSummaryRoutes(db: Db, opts: SummaryRoutesOptions) {
  const now = opts.now ?? (() => new Date());
  const journal = createPostgresJournal(db);

  /** This patient's own entries among `ids` (one read of the patient's journal). */
  async function ownEntries(patientId: PatientId, ids: readonly string[]): Promise<JournalEntry[]> {
    const wanted = new Set(ids.filter((id) => Uuid.safeParse(id).success));
    if (!wanted.size) return [];
    return (await journal.list({ patientId })).filter((e) => wanted.has(e.id));
  }


  /** Every zone's lines for the period, each kept only if it points to this patient's own entries. */
  async function sourcedLines(app: FastifyInstance, patientId: PatientId, period: SummaryPeriod): Promise<SummaryLine[]> {
    const items = await opts.build(patientId, period);
    const own = new Set((await ownEntries(patientId, items.flatMap((i) => (Array.isArray(i?.sourceEntryIds) ? i.sourceEntryIds : [])))).map((e) => e.id as string));
    const lines: SummaryLine[] = [];
    for (const raw of items) {
      const parsed = SummaryItem.safeParse(raw);
      if (!parsed.success) {
        app.log.warn({ zone: (raw as { zone?: string }).zone, messageKey: (raw as { messageKey?: string }).messageKey }, "summary line refused: invalid");
        continue;
      }
      const sourceEntryIds = parsed.data.sourceEntryIds.filter((id) => own.has(id));
      if (!sourceEntryIds.length) {
        app.log.warn({ zone: parsed.data.zone, messageKey: parsed.data.messageKey }, "summary line refused: no source entry of this patient");
        continue;
      }
      const item = { ...parsed.data, sourceEntryIds };
      lines.push({ ...item, text: opts.text(item) });
    }
    return lines;
  }

  return async function (app: FastifyInstance) {
    const doctorOnly = { preHandler: requireRole(db, "doctor") };

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    app.get<{ Params: { id: string } }>("/patients/:id/summary", doctorOnly, async (req, reply) => {
      const p = await doctorOpensPatient(db, req, req.params.id);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const q = PeriodQuery.parse(req.query);
      const to = q.to ?? now().toISOString();
      const from = q.from ?? new Date(Date.parse(to) - 28 * DAY_MS).toISOString();
      if (from > to) return reply.code(400).send({ error: "invalid-request", detail: "from is after to" });

      const lines = await sourcedLines(app, p.patient.id, { from, to });
      lines.sort((a, b) => b.priority - a.priority);
      return { from, to, lines } satisfies PatientSummaryResponse;
    });

    app.get<{ Params: { id: string } }>("/patients/:id/entries", doctorOnly, async (req, reply) => {
      const p = await doctorOpensPatient(db, req, req.params.id);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const ids = IdsQuery.parse(req.query).ids.split(",").slice(0, 200);
      const entries = await ownEntries(p.patient.id, ids);
      return entries.sort((a, b) => (b.occurredAt ?? b.submittedAt).localeCompare(a.occurredAt ?? a.submittedAt));
    });
    // The relative's view (task K6): with the code the patient gave them, only the parts the patient switched on,
    // for the last 7 days. No doctor's notes, no entries, no clinical detail of alerts. Wrong codes are slowed down.
    const failures = new Map<string, { count: number; until: number }>();
    app.post("/caregiver/view", async (req, reply) => {
      const f = failures.get(req.ip);
      if (f && f.count >= 10 && f.until > Date.now()) return reply.code(429).send({ error: "too-many-attempts" });
      const access = await caregiverByCode(db, CaregiverViewRequest.parse(req.body).code);
      const p = access && (await getPatientWithModules(db, access.patientId));
      if (!access || !p) {
        const count = f && f.until > Date.now() ? f.count + 1 : 1;
        failures.set(req.ip, { count, until: Date.now() + 15 * 60_000 });
        return reply.code(404).send({ error: "unknown" });
      }
      failures.delete(req.ip);
      const to = now().toISOString();
      const from = new Date(Date.parse(to) - 7 * DAY_MS).toISOString();
      const zones = new Set(access.scopes.flatMap((s) => (s === "alerts" ? [] : [CAREGIVER_SCOPE_ZONE[s]])));
      const lines = zones.size ? (await sourcedLines(app, p.patient.id, { from, to })).filter((l) => zones.has(l.zone as "zone-a")) : [];
      lines.sort((a, b) => b.priority - a.priority);
      const alerts = access.scopes.includes("alerts")
        ? (await listAlerts(db, p.patient.id)).filter((a) => a.seenAt === null).map((a) => ({ level: a.level, messageKey: a.messageKey, createdAt: a.createdAt }))
        : [];
      const firstName = p.patient.displayName.split(" ")[0] ?? p.patient.displayName;
      return { patientName: firstName, scopes: access.scopes, from, to, lines, alerts } satisfies CaregiverView;
    });
  };
}
