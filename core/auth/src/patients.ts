import { randomUUID } from "node:crypto";
import { and, asc, eq, ne } from "drizzle-orm";
import {
  CreatePatientRequest,
  ModuleId,
  Patient,
  type DoctorId,
  type PatientId,
  type PatientWithModules,
} from "@hk/contracts";
import { doctors, patientModules, patients, type Db } from "@hk/db";
import { dummyHash, hashPassword, verifyPassword } from "./password.js";
import { defaultModulesFor } from "./profiles.js";

const toPatient = (r: typeof patients.$inferSelect): Patient =>
  Patient.parse({
    id: r.id,
    displayName: r.displayName,
    ageBand: r.ageBand,
    sex: r.sex ?? undefined,
    locale: r.locale,
    profiles: r.profiles,
    doctorId: r.doctorId,
    simulated: r.simulated,
  });

async function modulesOf(db: Db, patientId: string): Promise<ModuleId[]> {
  const rows = await db
    .select({ moduleId: patientModules.moduleId })
    .from(patientModules)
    .where(eq(patientModules.patientId, patientId))
    .orderBy(asc(patientModules.moduleId));
  return rows.map((r) => ModuleId.parse(r.moduleId));
}

/** Creates a patient for this doctor. The disease profiles come from the doctor, never from the app. */
export async function createPatient(db: Db, doctorId: DoctorId, input: CreatePatientRequest, simulated = true) {
  const req = CreatePatientRequest.parse(input);
  const id = randomUUID();
  await db.insert(patients).values({
    id,
    doctorId,
    displayName: req.displayName,
    ageBand: req.ageBand,
    sex: req.sex ?? null,
    locale: req.locale,
    profiles: req.profiles,
    simulated,
  });
  await setModules(db, id as PatientId, req.modules ?? defaultModulesFor(req.profiles));
  return (await getPatientWithModules(db, id as PatientId))!;
}

export async function setModules(db: Db, patientId: PatientId, enabled: ModuleId[]): Promise<void> {
  const unique = [...new Set(enabled.map((m) => ModuleId.parse(m)))];
  await db.transaction(async (tx) => {
    await tx.delete(patientModules).where(eq(patientModules.patientId, patientId));
    if (unique.length) await tx.insert(patientModules).values(unique.map((moduleId) => ({ patientId, moduleId })));
  });
}

export async function getPatientWithModules(db: Db, patientId: PatientId): Promise<PatientWithModules | null> {
  const [row] = await db.select().from(patients).where(eq(patients.id, patientId));
  if (!row) return null;
  return { patient: toPatient(row), enabledModules: await modulesOf(db, patientId), hasAccount: row.passwordHash !== null };
}

/** Returns the patient only if this doctor created it. */
export async function getPatientForDoctor(db: Db, doctorId: string, patientId: string) {
  const [row] = await db
    .select({ id: patients.id })
    .from(patients)
    .where(and(eq(patients.id, patientId), eq(patients.doctorId, doctorId)));
  return row ? getPatientWithModules(db, row.id as PatientId) : null;
}

export async function listPatients(db: Db, doctorId: string): Promise<PatientWithModules[]> {
  const rows = await db.select().from(patients).where(eq(patients.doctorId, doctorId)).orderBy(asc(patients.createdAt));
  return Promise.all(
    rows.map(async (r) => ({ patient: toPatient(r), enabledModules: await modulesOf(db, r.id), hasAccount: r.passwordHash !== null })),
  );
}

export class EmailTakenError extends Error {
  constructor() {
    super("email-taken");
  }
}

/** The email on the patient's account, or null before they set one. */
export async function patientAccountEmail(db: Db, patientId: string): Promise<string | null> {
  const [row] = await db.select({ email: patients.email }).from(patients).where(eq(patients.id, patientId));
  return row?.email ?? null;
}

/** Sets (or resets) the email and password the patient uses for later logins. */
export async function setPatientCredentials(db: Db, patientId: string, email: string, password: string) {
  const lower = email.trim().toLowerCase();
  const [clash] = await db
    .select({ id: patients.id })
    .from(patients)
    .where(and(eq(patients.email, lower), ne(patients.id, patientId)));
  if (clash) throw new EmailTakenError();
  await db.update(patients).set({ email: lower, passwordHash: await hashPassword(password) }).where(eq(patients.id, patientId));
}

/** Returns the patient id if the email and password match an account. */
export async function verifyPatientLogin(db: Db, email: string, password: string): Promise<PatientId | null> {
  const [row] = await db
    .select({ id: patients.id, passwordHash: patients.passwordHash })
    .from(patients)
    .where(eq(patients.email, email.trim().toLowerCase()));
  // An unknown email costs the same hash, so the answer time does not tell which emails have an account.
  const ok = await verifyPassword(password, row?.passwordHash ?? (await dummyHash()));
  return row?.passwordHash && ok ? (row.id as PatientId) : null;
}

/** Creates or updates the demo doctor account. Demo only: not production authentication. */
export async function ensureDemoDoctor(db: Db, opts: { email: string; password: string; displayName?: string }) {
  const passwordHash = await hashPassword(opts.password);
  const [existing] = await db.select().from(doctors).where(eq(doctors.email, opts.email));
  if (existing) {
    await db.update(doctors).set({ passwordHash }).where(eq(doctors.id, existing.id));
    return existing.id as DoctorId;
  }
  const id = randomUUID();
  await db.insert(doctors).values({ id, displayName: opts.displayName ?? "Dr Démo", email: opts.email, passwordHash });
  return id as DoctorId;
}
