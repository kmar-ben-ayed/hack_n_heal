import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { AlertCandidate, AlertDecision, CoreAlert, EscalationLevel, PatientAlertSummary, ThresholdRule } from "@hk/contracts";
import { alerts, patients, type Db } from "@hk/db";
import { escalate, evaluate } from "@hk/safety";

export interface RaiseAlertOptions {
  /** Short factual text in the doctor's language, e.g. "2 prises manquées sur 3 jours". Never a diagnosis. */
  excerpt?: string;
  /** Same event raised again (back-fill, daily check) = same key, so it is stored once. */
  dedupeKey?: string;
  /** Defaults to now. */
  at?: Date;
}

export interface RaisedAlert {
  /** What core/safety decided: the zone shows the patient the fixed message of this level. */
  decision: AlertDecision;
  /** The stored alert, or null for level 0 (recorded, nothing to raise). */
  alert: CoreAlert | null;
}

const toAlert = (r: typeof alerts.$inferSelect): CoreAlert => ({
  id: r.id,
  patientId: r.patientId as CoreAlert["patientId"],
  zone: r.zone as CoreAlert["zone"],
  ruleId: r.ruleId,
  level: r.level as CoreAlert["level"],
  messageKey: r.messageKey,
  excerpt: r.excerpt,
  sourceEntryIds: r.sourceEntryIds as CoreAlert["sourceEntryIds"],
  createdAt: r.createdAt.toISOString(),
  seenAt: r.seenAt?.toISOString() ?? null,
});

/**
 * Raises an alert for any zone. The zone reports an observation and the doctor's rule; core/safety
 * decides the level (a missing value escalates). Level 0 stores nothing. When the same event is raised
 * again, the stored level only goes up, and a higher level opens a seen alert again.
 */
export async function raiseAlert(db: Db, candidate: AlertCandidate, rule: ThresholdRule, opts: RaiseAlertOptions = {}): Promise<RaisedAlert> {
  const decision = evaluate(candidate, rule);
  if (decision.level === 0) return { decision, alert: null };
  const id = globalThis.crypto.randomUUID();
  const [row] = await db
    .insert(alerts)
    .values({
      id,
      patientId: candidate.patientId,
      zone: candidate.zone,
      ruleId: candidate.ruleId,
      level: decision.level,
      messageKey: decision.messageKey,
      excerpt: opts.excerpt?.slice(0, 500) ?? null,
      sourceEntryIds: candidate.sourceEntryIds,
      dedupeKey: opts.dedupeKey ?? id,
      createdAt: opts.at ?? new Date(),
    })
    .onConflictDoUpdate({
      target: [alerts.patientId, alerts.zone, alerts.ruleId, alerts.dedupeKey],
      set: {
        // Levels never go down: keep the higher one, with its message.
        level: sql`greatest(${alerts.level}, excluded.level)`,
        messageKey: sql`case when excluded.level > ${alerts.level} then excluded.message_key else ${alerts.messageKey} end`,
        excerpt: sql`case when excluded.level > ${alerts.level} then excluded.excerpt else ${alerts.excerpt} end`,
        sourceEntryIds: sql`case when excluded.level > ${alerts.level} then excluded.source_entry_ids else ${alerts.sourceEntryIds} end`,
        seenAt: sql`case when excluded.level > ${alerts.level} then null else ${alerts.seenAt} end`,
        seenBy: sql`case when excluded.level > ${alerts.level} then null else ${alerts.seenBy} end`,
      },
    })
    .returning();
  const alert = toAlert(row!);
  return { decision: { ...decision, level: escalate(decision.level, alert.level as EscalationLevel) }, alert };
}

/** A patient's alerts, newest first. */
export async function listAlerts(db: Db, patientId: string): Promise<CoreAlert[]> {
  const rows = await db.select().from(alerts).where(eq(alerts.patientId, patientId)).orderBy(desc(alerts.createdAt));
  return rows.map(toAlert);
}

/** Open (not yet seen) alerts per patient of this doctor, for the patient list. Patients without alerts are left out. */
export async function alertSummaries(db: Db, doctorId: string): Promise<PatientAlertSummary[]> {
  const mine = db.select({ id: patients.id }).from(patients).where(eq(patients.doctorId, doctorId));
  const rows = await db
    .select({
      patientId: alerts.patientId,
      openCount: sql<number>`count(*)::int`,
      highest: sql<number>`max(${alerts.level})::int`,
      latest: sql<Date | string>`max(${alerts.createdAt})`,
    })
    .from(alerts)
    .where(and(inArray(alerts.patientId, mine), isNull(alerts.seenAt)))
    .groupBy(alerts.patientId);
  return rows.map((r) => ({
    patientId: r.patientId as PatientAlertSummary["patientId"],
    openCount: r.openCount,
    highestOpenLevel: r.highest as PatientAlertSummary["highestOpenLevel"],
    latestOpenAt: r.latest ? new Date(r.latest).toISOString() : null,
  }));
}

/** The doctor marks an alert as seen. Returns null if the alert is not this patient's. */
export async function markAlertSeen(db: Db, patientId: string, alertId: string, doctorId: string, at = new Date()): Promise<CoreAlert | null> {
  const [row] = await db
    .update(alerts)
    .set({ seenAt: at, seenBy: doctorId })
    .where(and(eq(alerts.id, alertId), eq(alerts.patientId, patientId)))
    .returning();
  return row ? toAlert(row) : null;
}
