import type { FastifyInstance } from "fastify";
import { PHONE_DAYS, PhoneReminder, PinnedCard, type PhoneItems, type PhonePatient, type PhoneResponse } from "@hk/contracts";
import { doctors, patients, type Db } from "@hk/db";
import { eq } from "drizzle-orm";
import { appointmentReminders } from "./appointments.js";
import { getPatientWithModules } from "./patients.js";
import { requireRole } from "./zone.js";

export interface PhoneRoutesOptions {
  /** Every enabled zone's items (apps/api passes the zones' getPhoneItems). */
  build(patient: PhonePatient, from: Date, until: Date): Promise<PhoneItems[]>;
  now?: () => Date;
}

/**
 * GET /core/me/phone: the reminders and pinned cards the patient's phone schedules (the app replaces all of
 * them each time it asks). Items that break the contract or fall outside the window are left out; a zone that
 * fails does not stop the others.
 */
export function corePhoneRoutes(db: Db, opts: PhoneRoutesOptions) {
  const now = opts.now ?? (() => new Date());
  /** "☎ Dr X · 71 000 000 · 71 000 001": numbers only, so it reads the same in every language. */
  async function careTeamLine(patientId: string): Promise<string | null> {
    const [row] = await db
      .select({ name: doctors.displayName, phone: doctors.phone, secretary: doctors.secretaryPhone })
      .from(patients)
      .innerJoin(doctors, eq(doctors.id, patients.doctorId))
      .where(eq(patients.id, patientId));
    const numbers = [row?.phone, row?.secretary].filter(Boolean);
    return row && numbers.length ? `☎ ${row.name} · ${numbers.join(" · ")}` : null;
  }
  return async function (app: FastifyInstance) {
    app.get("/me/phone", { preHandler: requireRole(db, "patient") }, async (req, reply) => {
      const p = await getPatientWithModules(db, req.session!.subjectId as PhonePatient["id"]);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const from = now();
      const until = new Date(from.getTime() + PHONE_DAYS * 86_400_000);
      let parts: PhoneItems[] = [];
      try {
        parts = await opts.build({ id: p.patient.id, locale: p.patient.locale, modules: p.enabledModules }, from, until);
      } catch (err) {
        app.log.error(err, "phone items failed");
      }
      // Core's own: confirmed appointments ring two hours before.
      parts.push({ reminders: await appointmentReminders(db, p.patient.id, p.patient.locale, from, until), pinned: [] });
      const seen = new Set<string>();
      const reminders = parts
        .flatMap((x) => x.reminders)
        .filter((r) => PhoneReminder.safeParse(r).success && r.at > from.toISOString() && r.at <= until.toISOString())
        .filter((r) => !seen.has(r.id) && seen.add(r.id))
        .sort((a, b) => a.at.localeCompare(b.at))
        .slice(0, 60);
      const cards = parts.flatMap((x) => x.pinned).flatMap((c) => {
        const r = PinnedCard.safeParse(c);
        return r.success ? [r.data] : [];
      });
      const team = cards.some((c) => c.careTeam) ? await careTeamLine(p.patient.id) : null;
      const pinned = cards.map(({ careTeam, ...c }) => ({ ...c, careTeam, body: careTeam && team ? `${c.body}\n${team}` : c.body }));
      return { from: from.toISOString(), until: until.toISOString(), reminders, pinned } satisfies PhoneResponse;
    });
  };
}
