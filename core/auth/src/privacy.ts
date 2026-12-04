import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { ZodError } from "zod";
import {
  AcceptConsentRequest,
  CONSENT_VERSION,
  CreateCaregiverRequest,
  UpdateCaregiverRequest,
  type Caregiver,
  type CaregiverScope,
  type ConsentStatus,
  type CreateCaregiverResponse,
  type PatientId,
} from "@hk/contracts";
import { caregiverAccess, consents, type Db } from "@hk/db";
import { generateCode, normalizeCode } from "./activation.js";
import { accessLogDays } from "./access.js";
import { requireRole } from "./zone.js";

/**
 * Task K6: consent, caregiver access and the access log (law 2004-63).
 * - Consent: the app shows the consent text right after activation and before home; one row per accepted version.
 * - Caregivers: the patient gives a relative a code and picks what they see (treatment, symptoms, lifestyle, alerts).
 * - Access log: every time a doctor opens something of a patient's record, a row; the patient sees them by day.
 */

const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");

export async function consentStatus(db: Db, patientId: string): Promise<ConsentStatus> {
  const [row] = await db
    .select({ acceptedAt: consents.acceptedAt })
    .from(consents)
    .where(and(eq(consents.patientId, patientId), eq(consents.version, CONSENT_VERSION)));
  return { version: CONSENT_VERSION, acceptedAt: row?.acceptedAt.toISOString() ?? null };
}

/** Records the patient's consent to the current text. Accepting twice keeps the first time. */
export async function acceptConsent(db: Db, patientId: string, version: string, at = new Date()): Promise<ConsentStatus | null> {
  if (version !== CONSENT_VERSION) return null;
  await db.insert(consents).values({ id: randomUUID(), patientId, version, acceptedAt: at }).onConflictDoNothing();
  return consentStatus(db, patientId);
}

const toCaregiver = (r: typeof caregiverAccess.$inferSelect): Caregiver => ({
  id: r.id,
  name: r.name,
  relation: r.relation,
  scopes: r.scopes as CaregiverScope[],
  createdAt: r.createdAt.toISOString(),
});

export async function listCaregivers(db: Db, patientId: string): Promise<Caregiver[]> {
  const rows = await db
    .select()
    .from(caregiverAccess)
    .where(and(eq(caregiverAccess.patientId, patientId), isNull(caregiverAccess.revokedAt)))
    .orderBy(caregiverAccess.createdAt);
  return rows.map(toCaregiver);
}

export async function addCaregiver(db: Db, patientId: string, input: CreateCaregiverRequest, at = new Date()): Promise<CreateCaregiverResponse> {
  const body = CreateCaregiverRequest.parse(input);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const [row] = await db
      .insert(caregiverAccess)
      .values({ id: randomUUID(), patientId, name: body.name, relation: body.relation, scopes: body.scopes, codeHash: hashCode(code), createdAt: at })
      .onConflictDoNothing()
      .returning();
    if (row) return { caregiver: toCaregiver(row), code };
  }
  throw new Error("could not generate a unique caregiver code");
}

export async function updateCaregiver(db: Db, patientId: string, id: string, input: UpdateCaregiverRequest): Promise<Caregiver | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { scopes } = UpdateCaregiverRequest.parse(input);
  const [row] = await db
    .update(caregiverAccess)
    .set({ scopes })
    .where(and(eq(caregiverAccess.id, id), eq(caregiverAccess.patientId, patientId), isNull(caregiverAccess.revokedAt)))
    .returning();
  return row ? toCaregiver(row) : null;
}

/** Ends a relative's access at once. The row stays (with revokedAt) so the patient's history is kept. */
export async function revokeCaregiver(db: Db, patientId: string, id: string, at = new Date()): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const rows = await db
    .update(caregiverAccess)
    .set({ revokedAt: at })
    .where(and(eq(caregiverAccess.id, id), eq(caregiverAccess.patientId, patientId), isNull(caregiverAccess.revokedAt)))
    .returning({ id: caregiverAccess.id });
  return rows.length > 0;
}

/** The live access behind a code the relative typed, or null (unknown, mistyped or removed). */
export async function caregiverByCode(db: Db, input: string): Promise<{ patientId: PatientId; scopes: CaregiverScope[] } | null> {
  const code = normalizeCode(input);
  if (!code) return null;
  const [row] = await db
    .select({ patientId: caregiverAccess.patientId, scopes: caregiverAccess.scopes })
    .from(caregiverAccess)
    .where(and(eq(caregiverAccess.codeHash, hashCode(code)), isNull(caregiverAccess.revokedAt)));
  return row ? { patientId: row.patientId as PatientId, scopes: row.scopes as CaregiverScope[] } : null;
}

/** Patient routes for K6, mounted at /core. The relative's view is in summary.ts (it needs the zones' lines). */
export function corePrivacyRoutes(db: Db) {
  return async function (app: FastifyInstance) {
    const patientOnly = { preHandler: requireRole(db, "patient") };
    const me = (req: FastifyRequest) => req.session!.subjectId;

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    app.get("/me/consent", patientOnly, async (req) => consentStatus(db, me(req)));
    app.post("/me/consent", patientOnly, async (req, reply) => {
      const { version } = AcceptConsentRequest.parse(req.body);
      return (await acceptConsent(db, me(req), version)) ?? reply.code(409).send({ error: "consent-version-changed", version: CONSENT_VERSION });
    });

    app.get("/me/access-log", patientOnly, async (req) => accessLogDays(db, me(req)));

    app.get("/me/caregivers", patientOnly, async (req) => listCaregivers(db, me(req)));
    app.post("/me/caregivers", patientOnly, async (req, reply) => reply.code(201).send(await addCaregiver(db, me(req), req.body as CreateCaregiverRequest)));
    app.put<{ Params: { id: string } }>("/me/caregivers/:id", patientOnly, async (req, reply) => {
      return (await updateCaregiver(db, me(req), req.params.id, req.body as UpdateCaregiverRequest)) ?? reply.code(404).send({ error: "not-found" });
    });
    app.delete<{ Params: { id: string } }>("/me/caregivers/:id", patientOnly, async (req, reply) => {
      return (await revokeCaregiver(db, me(req), req.params.id)) ? reply.code(204).send() : reply.code(404).send({ error: "not-found" });
    });
  };
}
