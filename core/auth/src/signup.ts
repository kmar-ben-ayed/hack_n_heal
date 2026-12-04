import { randomInt, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import { DoctorSignupRequest, SmsCodeRequest, type DoctorApplicationStatus, type DoctorDocument, type SmsCodeResponse } from "@hk/contracts";
import { doctorApplications, doctors, type Db } from "@hk/db";
import { hashPassword, verifyPassword } from "./password.js";

/**
 * Doctor signup, mounted at /core. What is real: the form, its checks, the stored application, the account
 * created from it. What is SIMULATED for the demo, and said on screen:
 * - the SMS: the code is sent back to the screen instead of a text message;
 * - the check of the Ordre des médecins registry and of the scans: a button validates the application.
 * Scans are never stored; only their name, type and size are kept.
 */
const SMS_TTL_MS = 10 * 60_000;
const SMS_MAX_TRIES = 5;
const digits = (phone: string) => phone.replace(/\D/g, "");

export function doctorSignupRoutes(db: Db, opts: { now?: () => Date } = {}) {
  const now = opts.now ?? (() => new Date());
  const smsCodes = new Map<string, { code: string; until: number; tries: number }>();

  async function statusOf(id: string): Promise<DoctorApplicationStatus | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [a] = await db.select().from(doctorApplications).where(eq(doctorApplications.id, id));
    return a
      ? { id: a.id, status: a.status as "pending" | "verified", displayName: a.displayName, documents: a.documents.map((d) => ({ kind: d.kind as DoctorDocument, fileName: d.fileName })), simulated: true }
      : null;
  }

  return async function (app: FastifyInstance) {
    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    /** SIMULATED SMS: the 6-digit code comes back in the answer so the signup screen can show it. */
    app.post("/doctor-signup/sms", async (req) => {
      const { phone } = SmsCodeRequest.parse(req.body);
      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const t = now().getTime();
      for (const [k, v] of smsCodes) if (v.until < t) smsCodes.delete(k); // expired codes don't pile up
      smsCodes.set(digits(phone), { code, until: t + SMS_TTL_MS, tries: 0 });
      return { simulated: true, demoCode: code } satisfies SmsCodeResponse;
    });

    app.post("/doctor-signup", async (req, reply) => {
      const body = DoctorSignupRequest.parse(req.body);
      const sms = smsCodes.get(digits(body.identity.phone));
      if (!sms || sms.until < now().getTime() || sms.code !== body.smsCode) {
        // 5 wrong codes end the code: a new one must be asked for, so the 6 digits cannot be guessed.
        if (sms && ++sms.tries >= SMS_MAX_TRIES) smsCodes.delete(digits(body.identity.phone));
        return reply.code(400).send({ error: "wrong-sms-code" });
      }
      const kinds = new Set(body.documents.map((d) => d.kind));
      if (!kinds.has("cin") || !kinds.has("ordre-card") || !kinds.has("md-diploma")) return reply.code(400).send({ error: "missing-documents" });
      const email = body.identity.email;
      const [taken] = await db.select({ id: doctors.id }).from(doctors).where(eq(doctors.email, email));
      if (taken) return reply.code(409).send({ error: "email-taken" });
      const id = randomUUID();
      const { password: _password, smsCode: _sms, documents, ...details } = body;
      const rows = await db
        .insert(doctorApplications)
        .values({
          id,
          email,
          passwordHash: await hashPassword(body.password),
          displayName: `Dr ${body.identity.firstNameLatin} ${body.identity.lastNameLatin}`,
          details,
          documents: documents.map((d) => ({ kind: d.kind, fileName: d.fileName, size: d.size })),
          phoneVerifiedAt: now(),
          status: "pending",
          createdAt: now(),
        })
        .onConflictDoNothing()
        .returning({ id: doctorApplications.id });
      if (!rows.length) return reply.code(409).send({ error: "email-taken" });
      smsCodes.delete(digits(body.identity.phone));
      return reply.code(201).send(await statusOf(id));
    });

    app.get<{ Params: { id: string } }>("/doctor-signup/:id", async (req, reply) => (await statusOf(req.params.id)) ?? reply.code(404).send({ error: "not-found" }));

    /**
     * SIMULATED verification of the Ordre registry and the scans: creates the doctor account from the application.
     * In production this is done by a person who checks the registry and the documents, never by the applicant.
     */
    app.post<{ Params: { id: string } }>("/doctor-signup/:id/simulate-verification", async (req, reply) => {
      const s = await statusOf(req.params.id);
      if (!s) return reply.code(404).send({ error: "not-found" });
      if (s.status === "verified") return s;
      const [a] = await db.select().from(doctorApplications).where(eq(doctorApplications.id, s.id));
      const identity = (a!.details as { identity?: { phone?: string } }).identity;
      const doctorId = randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(doctors).values({ id: doctorId, displayName: a!.displayName, email: a!.email, passwordHash: a!.passwordHash, phone: identity?.phone ?? null, createdAt: now() });
        await tx.update(doctorApplications).set({ status: "verified", verifiedAt: now(), doctorId }).where(eq(doctorApplications.id, a!.id));
      });
      return statusOf(s.id);
    });
  };
}

/** Login refusal reason for an email whose application is not verified yet. */
export async function pendingApplication(db: Db, email: string): Promise<boolean> {
  const [a] = await db.select({ status: doctorApplications.status }).from(doctorApplications).where(eq(doctorApplications.email, email.toLowerCase()));
  return a?.status === "pending";
}

/**
 * True only when a pending application has this email AND this password: the "pending" answer then goes
 * to the applicant alone, and never tells a stranger that an email has applied.
 */
export async function pendingApplicationMatches(db: Db, email: string, password: string): Promise<boolean> {
  const [a] = await db
    .select({ status: doctorApplications.status, passwordHash: doctorApplications.passwordHash })
    .from(doctorApplications)
    .where(eq(doctorApplications.email, email.toLowerCase()));
  return a?.status === "pending" && (await verifyPassword(password, a.passwordHash));
}
