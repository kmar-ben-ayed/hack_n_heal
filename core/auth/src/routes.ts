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
  UpdateDoctorProfileRequest,
  type ActivateResponse,
  type CareTeam,
  type DoctorProfile,
  type CreatePatientResponse,
  type DoctorId,
  type PatientId,
  type PatientSessionResponse,
  ACTIVITY_DAYS,
  type ActivityItem,
} from "@hk/contracts";
import { createPostgresJournal } from "@hk/journal";
import { doctors, patients, type Db } from "@hk/db";
import { doctorOpensPatient } from "./access.js";
import { ActivationError, issueActivationCode, redeemActivationCode } from "./activation.js";
import { alertSummaries, listAlerts, markAlertSeen } from "./alerts.js";
import { FailureLimit } from "./limits.js";
import { dummyHash, verifyPassword } from "./password.js";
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
import { pendingApplicationMatches } from "./signup.js";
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

    // Slows password guessing: 5 wrong tries per email, or 20 per IP, block for 15 minutes (per API process).
    const doctorByEmail = new FailureLimit(5, 15 * 60_000);
    const doctorByIp = new FailureLimit(20, 15 * 60_000);
    app.post("/doctor/login", async (req, reply) => {
      const body = DoctorLoginRequest.parse(req.body);
      const email = body.email.trim().toLowerCase();
      if (doctorByEmail.blocked(email) || doctorByIp.blocked(req.ip)) return reply.code(429).send({ error: "too-many-attempts" });
      const [doc] = await db.select().from(doctors).where(eq(doctors.email, body.email));
      // An unknown email costs the same hash as a known one, so the answer time does not tell which emails exist.
      const ok = await verifyPassword(body.password, doc?.passwordHash ?? (await dummyHash()));
      if (!doc?.passwordHash || !ok) {
        doctorByEmail.fail(email);
        doctorByIp.fail(req.ip);
        // "pending" only to the applicant who typed the application's own password.
        const pending = !doc && (await pendingApplicationMatches(db, body.email, body.password));
        return reply.code(401).send({ error: pending ? "pending-verification" : "wrong-credentials" });
      }
      doctorByEmail.clear(email);
      const s = await createSession(db, "doctor", doc.id);
      return { token: s.token, expiresAt: s.expiresAt.toISOString() };
    });

    /** Ends the doctor's session on the server (the clinic also forgets the token). */
    app.post("/doctor/logout", doctorOnly, async (req, reply) => {
      await deleteSession(db, bearer(req)!);
      return reply.code(204).send();
    });

    // The doctor's practice numbers, for the patient's emergency sheet (task K7).
    const profileOf = async (doctorId: string): Promise<DoctorProfile | null> => {
      const [d] = await db.select().from(doctors).where(eq(doctors.id, doctorId));
      return d ? { displayName: d.displayName, phone: d.phone, secretaryPhone: d.secretaryPhone } : null;
    };
    app.get("/doctor/profile", doctorOnly, async (req, reply) => (await profileOf(req.session!.subjectId)) ?? reply.code(404).send({ error: "not-found" }));
    app.put("/doctor/profile", doctorOnly, async (req, reply) => {
      const body = UpdateDoctorProfileRequest.parse(req.body);
      await db.update(doctors).set({ phone: body.phone, secretaryPhone: body.secretaryPhone }).where(eq(doctors.id, req.session!.subjectId));
      return (await profileOf(req.session!.subjectId)) ?? reply.code(404).send({ error: "not-found" });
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
      const p = await doctorOpensPatient(db, req, req.params.id);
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

    // Alerts raised by any zone through ZoneServices.raiseAlert (task K1).
    app.get("/alerts", doctorOnly, async (req) => alertSummaries(db, req.session!.subjectId));

    app.get<{ Params: { id: string } }>("/patients/:id/alerts", doctorOnly, async (req, reply) => {
      const p = await doctorOpensPatient(db, req, req.params.id);
      return p ? listAlerts(db, p.patient.id) : reply.code(404).send({ error: "not-found" });
    });

    app.put<{ Params: { id: string; alertId: string } }>("/patients/:id/alerts/:alertId/seen", doctorOnly, async (req, reply) => {
      const p = await getPatientForDoctor(db, req.session!.subjectId, req.params.id);
      if (!p || !/^[0-9a-f-]{36}$/i.test(req.params.alertId)) return reply.code(404).send({ error: "not-found" });
      const a = await markAlertSeen(db, p.patient.id, req.params.alertId, req.session!.subjectId);
      return a ?? reply.code(404).send({ error: "not-found" });
    });

    // Codes cannot be guessed one after another: 10 refused codes per IP block /activate for 15 minutes.
    const activateByIp = new FailureLimit(10, 15 * 60_000);
    app.post("/activate", async (req, reply) => {
      if (activateByIp.blocked(req.ip)) return reply.code(429).send({ error: "too-many-attempts" });
      const { code } = ActivateRequest.parse(req.body);
      let patientId: PatientId;
      try {
        patientId = await redeemActivationCode(db, code);
      } catch (err) {
        if (err instanceof ActivationError) activateByIp.fail(req.ip);
        throw err;
      }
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

    // Slows password guessing: 5 wrong tries per email, or 20 per IP, block for 15 minutes (per API process).
    const patientByEmail = new FailureLimit(5, 15 * 60_000);
    const patientByIp = new FailureLimit(20, 15 * 60_000);
    app.post("/patient/login", async (req, reply) => {
      const body = PatientLoginRequest.parse(req.body);
      const email = body.email.trim().toLowerCase();
      if (patientByEmail.blocked(email) || patientByIp.blocked(req.ip)) return reply.code(429).send({ error: "too-many-attempts" });
      const patientId = await verifyPatientLogin(db, body.email, body.password);
      if (!patientId) {
        patientByEmail.fail(email);
        patientByIp.fail(req.ip);
        return reply.code(401).send({ error: "wrong-credentials" });
      }
      patientByEmail.clear(email);
      return patientSession(patientId);
    });

    app.post("/patient/logout", patientOnly, async (req, reply) => {
      await deleteSession(db, bearer(req)!);
      return reply.code(204).send();
    });

    /** The patient's own doctor's numbers (emergency sheet). Null numbers: the sheet says they are not filled in. */
    app.get("/me/care-team", patientOnly, async (req, reply) => {
      const [row] = await db
        .select({ doctorName: doctors.displayName, doctorPhone: doctors.phone, secretaryPhone: doctors.secretaryPhone })
        .from(patients)
        .innerJoin(doctors, eq(doctors.id, patients.doctorId))
        .where(eq(patients.id, req.session!.subjectId));
      return row ? (row satisfies CareTeam) : reply.code(404).send({ error: "not-found" });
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
