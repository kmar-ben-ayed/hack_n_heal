import { randomUUID } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { and, desc, eq, gte } from "drizzle-orm";
import type { AccessLogDay } from "@hk/contracts";
import { accessLog, doctors, type Db } from "@hk/db";
import { getPatientForDoctor } from "./patients.js";

/** Access log (task K6): every time a doctor opens something of a patient's record, one row. */

const DAY_MS = 86_400_000;
const OFFSET = 3_600_000; // Tunisia, UTC+1
const tunisDay = (d: Date) => new Date(d.getTime() + OFFSET).toISOString().slice(0, 10);

/** Writes one access-log row. Called by every doctor route that opens a patient's record. */
export async function logAccess(db: Db, doctorId: string, patientId: string, action: string, at = new Date()) {
  await db.insert(accessLog).values({ id: randomUUID(), patientId, doctorId, action: action.slice(0, 200), at });
}

/** The route as declared ("GET /patients/:id/summary"), so the log never stores ids from the URL. */
export const actionOf = (req: FastifyRequest) => `${req.method} ${req.routeOptions?.url ?? req.url.split("?")[0]}`;

/**
 * The patient, if the calling doctor follows them, and an access-log row for this read.
 * Use it instead of getPatientForDoctor in every doctor route that opens a patient's record.
 */
export async function doctorOpensPatient(db: Db, req: FastifyRequest, patientId: string) {
  if (req.session?.role !== "doctor" || !/^[0-9a-f-]{36}$/i.test(patientId)) return null;
  const p = await getPatientForDoctor(db, req.session.subjectId, patientId);
  if (p) await logAccess(db, req.session.subjectId, p.patient.id, actionOf(req));
  return p;
}

/** The patient's access log for the last `days` days, grouped by doctor and Tunisian day, newest first. */
export async function accessLogDays(db: Db, patientId: string, days = 30, now = new Date()): Promise<AccessLogDay[]> {
  const rows = await db
    .select({ doctorId: accessLog.doctorId, doctorName: doctors.displayName, at: accessLog.at })
    .from(accessLog)
    .innerJoin(doctors, eq(doctors.id, accessLog.doctorId))
    .where(and(eq(accessLog.patientId, patientId), gte(accessLog.at, new Date(now.getTime() - days * DAY_MS))))
    .orderBy(desc(accessLog.at));
  const out = new Map<string, AccessLogDay>();
  for (const r of rows) {
    const day = tunisDay(r.at);
    const key = `${r.doctorId}|${day}`;
    const g = out.get(key);
    if (g) g.count++;
    else out.set(key, { doctorName: r.doctorName, day, count: 1, lastAt: r.at.toISOString() });
  }
  return [...out.values()];
}

