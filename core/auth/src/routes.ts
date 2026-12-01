import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import {
  ActivateRequest,
  CreatePatientRequest,
  DoctorLoginRequest,
  SetModulesRequest,
  type ActivateResponse,
  type CreatePatientResponse,
  type DoctorId,
  type PatientId,
} from "@hk/contracts";
import { doctors, type Db } from "@hk/db";
import { ActivationError, issueActivationCode, redeemActivationCode } from "./activation.js";
import { verifyPassword } from "./password.js";
import { createPatient, getPatientForDoctor, getPatientWithModules, listPatients, setModules } from "./patients.js";
import { resolveSession, type Role, type Session } from "./sessions.js";
import { createSession } from "./sessions.js";

declare module "fastify" {
  interface FastifyRequest {
    session?: Session;
  }
}

const bearer = (req: FastifyRequest) => req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];

/**
 * Core API, mounted at /core: doctor login, patient creation with an activation code,
 * module switches, activation by the patient, and the patient's own context.
 */
export function coreAuthRoutes(db: Db) {
  return async function (app: FastifyInstance) {
    const requireRole = (role: Role) => async (req: FastifyRequest, reply: FastifyReply) => {
      const token = bearer(req);
      const session = token ? await resolveSession(db, token) : null;
      if (!session || session.role !== role) return reply.code(401).send({ error: "unauthorized" });
      req.session = session;
    };
    const doctorOnly = { preHandler: requireRole("doctor") };
    const patientOnly = { preHandler: requireRole("patient") };

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      if (err instanceof ActivationError) return reply.code(400).send({ error: err.reason });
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
      const s = await createSession(db, "patient", patientId);
      const res: ActivateResponse = {
        token: s.token,
        expiresAt: s.expiresAt.toISOString(),
        context: (await getPatientWithModules(db, patientId))!,
      };
      return res;
    });

    app.get("/me", patientOnly, async (req, reply) => {
      const ctx = await getPatientWithModules(db, req.session!.subjectId as PatientId);
      return ctx ?? reply.code(404).send({ error: "not-found" });
    });
  };
}
