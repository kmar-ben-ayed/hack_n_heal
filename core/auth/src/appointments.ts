import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { ZodError } from "zod";
import { DecideAppointment, RequestAppointment, type Appointment, type DoctorAppointment, type PatientAppointments, type PhoneReminder, type Locale } from "@hk/contracts";
import { appointments, patients, type Db } from "@hk/db";
import { t } from "@hk/i18n";
import { doctorOpensPatient } from "./access.js";
import { requireRole } from "./zone.js";

/**
 * Appointment requests (rendez-vous), mounted at /core. The agenda is a SIMULATED fixed week (not the doctor's real
 * calendar): Monday to Friday, 9:00-12:00 and 14:00-17:00 Tunis time, every 30 minutes, for the next 10 working days.
 * The patient asks for a free slot of their own doctor; the doctor confirms or declines; a confirmed appointment
 * rings on the patient's phone two hours before.
 */
const OFFSET_MS = 60 * 60_000; // Tunis is UTC+1 all year
const DAY_MS = 86_400_000;
const OPEN = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30"];
const WORKING_DAYS = 10;
const MAX_OPEN_REQUESTS = 3;
const ACTIVE = ["requested", "confirmed"] as const;

/** The simulated agenda's slots from tomorrow on, as UTC instants. */
export function agendaSlots(now: Date): string[] {
  const out: string[] = [];
  const local = new Date(now.getTime() + OFFSET_MS);
  for (let d = 1; out.length < WORKING_DAYS * OPEN.length && d < 30; d++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + d));
    const wd = day.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const ymd = day.toISOString().slice(0, 10);
    for (const time of OPEN) out.push(new Date(Date.parse(`${ymd}T${time}:00Z`) - OFFSET_MS).toISOString());
  }
  return out;
}

const toAppointment = (r: typeof appointments.$inferSelect): Appointment => ({
  id: r.id,
  startsAt: r.startsAt.toISOString(),
  status: r.status as Appointment["status"],
  reason: r.reason,
  createdAt: r.createdAt.toISOString(),
});

/** Confirmed appointments ring on the patient's phone two hours before (GET /core/me/phone). */
export async function appointmentReminders(db: Db, patientId: string, locale: Locale, from: Date, until: Date): Promise<PhoneReminder[]> {
  const rows = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.patientId, patientId), eq(appointments.status, "confirmed"), gte(appointments.startsAt, from)));
  return rows.flatMap((r) => {
    const at = new Date(r.startsAt.getTime() - 2 * 3600_000);
    if (at <= from || at > until) return [];
    const time = new Date(r.startsAt.getTime() + OFFSET_MS).toISOString().slice(11, 16);
    return [{ id: `core|rdv|${r.id}`, zone: "core" as const, at: at.toISOString(), title: t(locale, "rdv.reminder.title"), body: t(locale, "rdv.reminder.body", { time }) }];
  });
}

export function coreAppointmentRoutes(db: Db, opts: { now?: () => Date } = {}) {
  const now = opts.now ?? (() => new Date());

  async function taken(doctorId: string): Promise<Set<string>> {
    const rows = await db
      .select({ startsAt: appointments.startsAt })
      .from(appointments)
      .where(and(eq(appointments.doctorId, doctorId), inArray(appointments.status, [...ACTIVE]), gte(appointments.startsAt, now())));
    return new Set(rows.map((r) => r.startsAt.toISOString()));
  }

  async function patientView(patientId: string, doctorId: string): Promise<PatientAppointments> {
    const busy = await taken(doctorId);
    const mine = await db.select().from(appointments).where(eq(appointments.patientId, patientId)).orderBy(asc(appointments.startsAt));
    return {
      slots: agendaSlots(now()).filter((s) => !busy.has(s)),
      mine: mine.filter((m) => m.startsAt.getTime() > now().getTime() - 7 * DAY_MS).map(toAppointment),
      simulated: true,
    };
  }

  return async function (app: FastifyInstance) {
    const patientOnly = { preHandler: requireRole(db, "patient") };
    const doctorOnly = { preHandler: requireRole(db, "doctor") };
    const me = async (id: string) => (await db.select({ id: patients.id, doctorId: patients.doctorId }).from(patients).where(eq(patients.id, id)))[0];

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    app.get("/me/appointments", patientOnly, async (req, reply) => {
      const p = await me(req.session!.subjectId);
      return p ? patientView(p.id, p.doctorId) : reply.code(404).send({ error: "not-found" });
    });

    app.post("/me/appointments", patientOnly, async (req, reply) => {
      const p = await me(req.session!.subjectId);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const body = RequestAppointment.parse(req.body);
      const startsAt = new Date(body.startsAt).toISOString();
      if (!agendaSlots(now()).includes(startsAt)) return reply.code(400).send({ error: "not-a-slot" });
      const open = await db.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.patientId, p.id), inArray(appointments.status, [...ACTIVE]), gte(appointments.startsAt, now())));
      if (open.length >= MAX_OPEN_REQUESTS) return reply.code(409).send({ error: "too-many-requests" });
      if ((await taken(p.doctorId)).has(startsAt)) return reply.code(409).send({ error: "slot-taken" });
      await db.insert(appointments).values({ id: randomUUID(), patientId: p.id, doctorId: p.doctorId, startsAt: new Date(startsAt), status: "requested", reason: body.reason || null, createdAt: now() });
      return reply.code(201).send(await patientView(p.id, p.doctorId));
    });

    app.post<{ Params: { id: string } }>("/me/appointments/:id/cancel", patientOnly, async (req, reply) => {
      const p = await me(req.session!.subjectId);
      if (!p || !/^[0-9a-f-]{36}$/i.test(req.params.id)) return reply.code(404).send({ error: "not-found" });
      const rows = await db
        .update(appointments)
        .set({ status: "cancelled", decidedAt: now() })
        .where(and(eq(appointments.id, req.params.id), eq(appointments.patientId, p.id), inArray(appointments.status, [...ACTIVE])))
        .returning({ id: appointments.id });
      return rows.length ? patientView(p.id, p.doctorId) : reply.code(404).send({ error: "not-found" });
    });

    /** The doctor's upcoming requests and appointments, all patients, soonest first. */
    app.get("/appointments", doctorOnly, async (req) => {
      const rows = await db
        .select({ a: appointments, name: patients.displayName })
        .from(appointments)
        .innerJoin(patients, eq(patients.id, appointments.patientId))
        .where(and(eq(appointments.doctorId, req.session!.subjectId), gte(appointments.startsAt, new Date(now().getTime() - DAY_MS))))
        .orderBy(asc(appointments.startsAt));
      return rows.map((r): DoctorAppointment => ({ ...toAppointment(r.a), patientId: r.a.patientId, patientName: r.name }));
    });

    app.post<{ Params: { id: string } }>("/appointments/:id", doctorOnly, async (req, reply) => {
      const { decision } = DecideAppointment.parse(req.body);
      if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return reply.code(404).send({ error: "not-found" });
      const [row] = await db.select().from(appointments).where(and(eq(appointments.id, req.params.id), eq(appointments.doctorId, req.session!.subjectId)));
      if (!row) return reply.code(404).send({ error: "not-found" });
      if (row.status !== "requested") return reply.code(409).send({ error: "already-decided" });
      // Logged like any doctor read of the patient's record.
      await doctorOpensPatient(db, req, row.patientId);
      await db.update(appointments).set({ status: decision, decidedAt: now() }).where(eq(appointments.id, row.id));
      return reply.send({ ...toAppointment({ ...row, status: decision }), patientId: row.patientId });
    });
  };
}
