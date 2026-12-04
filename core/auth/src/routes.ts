import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import {
  ActivateRequest,
  CreatePatientRequest,
  DoctorLoginRequest,
  PatientCredentialsRequest,
  PatientLoginRequest,
  SetModulesRequest,
  type ActivateResponse,
  type CreatePatientResponse,
  type DoctorId,
  type PatientId,
  type PatientSessionResponse,
  ACTIVITY_DAYS,
  type ActivityItem,
} from "@hk/contracts";
import { doctors, type Db } from "@hk/db";
import { createPostgresJournal } from "@hk/journal";
import { ActivationError, issueActivationCode, redeemActivationCode } from "./activation.js";
import { verifyPassword } from "./password.js";
import {
  createPatient,
  EmailTakenError,
  getPatientForDoctor,
  getPatientWithModules,
  listPatients,
  patientAccountEmail,
  setModules,
  setPatientCredentials,
  verifyPatientLogin,
} from "./patients.js";
import { createSession, deleteSession, deleteSessionsOf } from "./sessions.js";
import { requireRole as requireRoleFor } from "./zone.js";

const bearer = (req: FastifyRequest) => req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];

/**
 * Core API, mounted at /core: doctor login, patient creation with an activation code,
 * module switches, and the patient account.
 *
 * Patient account: the doctor creates the patient (form or scanned fiche) and gets a one-time code.
 * The code opens a short setup session in which the patient sets their own email and password;
 * after that they log in with those. If they forget the password, the doctor issues a new code,
 * which works the same way and ends every older session of that patient.
 */
export function coreAuthRoutes(db: Db) {
  return async function (app: FastifyInstance) {
    const requireRole = (role: Parameters<typeof requireRoleFor>[1]) => requireRoleFor(db, role);
    const doctorOnly = { preHandler: requireRole("doctor") };
    const patientOnly = { preHandler: requireRole("patient") };
    const setupOnly = { preHandler: requireRole("patient-setup") };
    const journal = createPostgresJournal(db);

    const patientSession = async (patientId: PatientId): Promise<PatientSessionResponse> => {
      const s = await createSession(db, "patient", patientId);
      return { token: s.token, expiresAt: s.expiresAt.toISOString(), context: (await getPatientWithModules(db, patientId))! };
    };

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      if (err instanceof ActivationError) return reply.code(400).send({ error: err.reason });
      if (err instanceof EmailTakenError) return reply.code(409).send({ error: "email-taken" });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    app.post("/doctor/login", async (req, reply) => {
      const body = DoctorLoginRequest.parse(req.body);
      const [doc] = await db.select().from(doctors).where(eq(doctors.email, body.email));
      if (!doc?.passwordHash || !(await verifyPassword(body.password, doc.passwordHash)))
        return reply.code(401).send({ error: "wrong-credentials" });
      const s = await createSession(db, "doctor", doc.id);
      return { token: s.token, expiresAt: s.expiresAt.toISOString() };
    });

    app.get("/patients", doctorOnly, async (req) => listPatients(db, req.session!.subjectId));

    app.post("/patients", doctorOnly, async (req, reply) => {
      const body = CreatePatientRequest.parse(req.body);
      const created = await createPatient(db, req.session!.subjectId as DoctorId, body);
      const code = await issueActivationCode(db, created.patient.id);
      const res: CreatePatientResponse = { ...created, activation: { code: code.code, expiresAt: code.expiresAt.toISOString() } };
      return reply.code(201).send(res);
    });

    app.get<{ Params: { id: string } }>("/patients/:id", doctorOnly, async (req, reply) => {
      const p = await getPatientForDoctor(db, req.session!.subjectId, req.params.id);
      return p ?? reply.code(404).send({ error: "not-found" });
    });

    app.put<{ Params: { id: string } }>("/patients/:id/modules", doctorOnly, async (req, reply) => {
      const p = await getPatientForDoctor(db, req.session!.subjectId, req.params.id);
      if (!p) return reply.code(404).send({ error: "not-found" });
      await setModules(db, p.patient.id, SetModulesRequest.parse(req.body).enabledModules);
      return getPatientWithModules(db, p.patient.id);
    });

    app.post<{ Params: { id: string } }>("/patients/:id/activation-code", doctorOnly, async (req, reply) => {
      const p = await getPatientForDoctor(db, req.session!.subjectId, req.params.id);
      if (!p) return reply.code(404).send({ error: "not-found" });
      const c = await issueActivationCode(db, p.patient.id);
      return { code: c.code, expiresAt: c.expiresAt.toISOString() };
    });

    app.post("/activate", async (req) => {
      const { code } = ActivateRequest.parse(req.body);
      const patientId = await redeemActivationCode(db, code);
      const s = await createSession(db, "patient-setup", patientId);
      const res: ActivateResponse = {
        token: s.token,
        expiresAt: s.expiresAt.toISOString(),
        context: (await getPatientWithModules(db, patientId))!,
        accountEmail: await patientAccountEmail(db, patientId),
      };
      return res;
    });

    app.put("/patient/credentials", setupOnly, async (req) => {
      const body = PatientCredentialsRequest.parse(req.body);
      const patientId = req.session!.subjectId as PatientId;
      await setPatientCredentials(db, patientId, body.email, body.password);
      await deleteSessionsOf(db, patientId); // a reset logs out lost or old phones
      return patientSession(patientId);
    });

    // Slows password guessing: after 5 wrong tries an email is blocked for 15 minutes (per API process).
    const failures = new Map<string, { count: number; until: number }>();
    app.post("/patient/login", async (req, reply) => {
      const body = PatientLoginRequest.parse(req.body);
      const f = failures.get(body.email);
      if (f && f.count >= 5 && f.until > Date.now()) return reply.code(429).send({ error: "too-many-attempts" });
      const patientId = await verifyPatientLogin(db, body.email, body.password);
      if (!patientId) {
        const count = f && f.until > Date.now() ? f.count + 1 : 1;
        failures.set(body.email, { count, until: Date.now() + 15 * 60_000 });
        return reply.code(401).send({ error: "wrong-credentials" });
      }
      failures.delete(body.email);
      return patientSession(patientId);
    });

    app.post("/patient/logout", patientOnly, async (req, reply) => {
      await deleteSession(db, bearer(req)!);
      return reply.code(204).send();
    });

    app.get("/me", patientOnly, async (req, reply) => {
      const ctx = await getPatientWithModules(db, req.session!.subjectId as PatientId);
      return ctx ?? reply.code(404).send({ error: "not-found" });
    });

    /** The patient's own entries of the last ACTIVITY_DAYS days, all zones: type and time, no content. */
    app.get("/activity", patientOnly, async (req): Promise<ActivityItem[]> => {
      const from = new Date(Date.now() - ACTIVITY_DAYS * 86_400_000).toISOString();
      const entries = await journal.list({ patientId: req.session!.subjectId as PatientId, from });
      return entries.map((e) => ({ type: e.type, submittedAt: e.submittedAt }));
    });
  };
}
