import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import type { PatientId, PatientWithModules } from "@hk/contracts";
import type { Db } from "@hk/db";
import { createPostgresJournal, type JournalStore } from "@hk/journal";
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
  /** After requireDoctor: the patient if the calling doctor follows them, otherwise null. */
  patientForCurrentDoctor(req: FastifyRequest, patientId: string): Promise<PatientWithModules | null>;
}

/** A zone's `apiRouter`: given the services, returns the Fastify plugin mounted at /<zone-id>. */
export type ZoneApiRouter = (services: ZoneServices) => FastifyPluginAsync;

export function createZoneServices(db: Db): ZoneServices {
  return {
    db,
    journal: createPostgresJournal(db),
    requirePatient: requireRole(db, "patient"),
    requireDoctor: requireRole(db, "doctor"),
    async currentPatient(req) {
      if (req.session?.role !== "patient") return null;
      return getPatientWithModules(db, req.session.subjectId as PatientId);
    },
    async patientForCurrentDoctor(req, patientId) {
      if (req.session?.role !== "doctor") return null;
      if (!/^[0-9a-f-]{36}$/i.test(patientId)) return null;
      return getPatientForDoctor(db, req.session.subjectId, patientId);
    },
  };
}
