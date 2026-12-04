import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import type { AlertCandidate, PatientId, PatientWithModules, ThresholdRule } from "@hk/contracts";
import { CONSENT_VERSION } from "@hk/contracts";
import { consents, type Db } from "@hk/db";
import { and, eq } from "drizzle-orm";
import { createPostgresJournal, type JournalStore } from "@hk/journal";
import { raiseAlert, type RaisedAlert, type RaiseAlertOptions } from "./alerts.js";
import { actionOf, logAccess } from "./access.js";
import { getPatientForDoctor, getPatientWithModules } from "./patients.js";
import { resolveSession, type Role, type Session } from "./sessions.js";

declare module "fastify" {
  interface FastifyRequest {
    session?: Session;
  }
}

const bearer = (req: FastifyRequest) => req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];

/** Fastify preHandler: 401 unless the request carries a live session with this role. Sets `req.session`. */
export function requireRole(db: Db, role: Role) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const token = bearer(req);
    const session = token ? await resolveSession(db, token) : null;
    if (!session || session.role !== role) return reply.code(401).send({ error: "unauthorized" });
    req.session = session;
  };
}

/**
 * Fastify preHandler: like requireRole(db, "patient"), then 403 "consent-required" until the patient has accepted
 * the current consent text. No zone stores the patient's data, or sends it to the external AI, before consent.
 */
export function requireConsentingPatient(db: Db) {
  const patient = requireRole(db, "patient");
  return async (req: FastifyRequest, reply: FastifyReply) => {
    await patient(req, reply);
    if (reply.sent || !req.session) return reply; // already answered 401
    const [row] = await db
      .select({ at: consents.acceptedAt })
      .from(consents)
      .where(and(eq(consents.patientId, req.session.subjectId), eq(consents.version, CONSENT_VERSION)));
    if (!row) return reply.code(403).send({ error: "consent-required", version: CONSENT_VERSION });
  };
}

/**
 * What the API gives each zone's router: the database, the journal, and the same login checks
 * as the core routes. A zone never reads sessions or core tables itself.
 */
export interface ZoneServices {
  db: Db;
  journal: JournalStore;
  /** preHandler for routes the logged-in patient calls. */
  requirePatient: ReturnType<typeof requireRole>;
  /** preHandler for routes the logged-in doctor calls. */
  requireDoctor: ReturnType<typeof requireRole>;
  /** After requirePatient: the calling patient, with the modules their doctor switched on. */
  currentPatient(req: FastifyRequest): Promise<PatientWithModules | null>;
  /** After requireDoctor: the patient if the calling doctor follows them, otherwise null. Adds an access-log row. */
  patientForCurrentDoctor(req: FastifyRequest, patientId: string): Promise<PatientWithModules | null>;
  /**
   * Raises an alert the doctor sees in the clinic (core.alerts). The zone gives the observation and the
   * doctor's rule; core/safety decides the level (missing value = higher level, level 0 = nothing stored).
   * Returns the decision so the zone can show the patient the fixed message of that level.
   */
  raiseAlert(candidate: AlertCandidate, rule: ThresholdRule, opts?: RaiseAlertOptions): Promise<RaisedAlert>;
  /** False once the session this request came with has ended (logout, reset, expiry): long streams close then. */
  sessionActive(req: FastifyRequest): Promise<boolean>;
}

/** A zone's `apiRouter`: given the services, returns the Fastify plugin mounted at /<zone-id>. */
export type ZoneApiRouter = (services: ZoneServices) => FastifyPluginAsync;

/**
 * requireConsent: patient routes answer 403 until the current consent is accepted. The API always turns it on
 * (apps/api buildApp); zone unit tests may leave it off.
 */
export function createZoneServices(db: Db, opts: { requireConsent?: boolean } = {}): ZoneServices {
  return {
    db,
    journal: createPostgresJournal(db),
    requirePatient: opts.requireConsent ? requireConsentingPatient(db) : requireRole(db, "patient"),
    requireDoctor: requireRole(db, "doctor"),
    async currentPatient(req) {
      if (req.session?.role !== "patient") return null;
      return getPatientWithModules(db, req.session.subjectId as PatientId);
    },
    async patientForCurrentDoctor(req, patientId) {
      if (req.session?.role !== "doctor") return null;
      if (!/^[0-9a-f-]{36}$/i.test(patientId)) return null;
      const p = await getPatientForDoctor(db, req.session.subjectId, patientId);
      // Every doctor read of a patient's record is logged; the patient sees it (task K6).
      if (p) await logAccess(db, req.session.subjectId, p.patient.id, actionOf(req));
      return p;
    },
    raiseAlert: (candidate, rule, opts) => raiseAlert(db, candidate, rule, opts),
    async sessionActive(req) {
      const token = bearer(req);
      return !!token && !!(await resolveSession(db, token));
    },
  };
}
