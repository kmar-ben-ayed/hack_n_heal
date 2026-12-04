import { createHash, randomInt } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { PatientId } from "@hk/contracts";
import { activationCodes, type Db } from "@hk/db";

/** No 0/O, 1/I/L, so a code read aloud or handwritten can't be mistyped. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/;

/**
 * Days a code stays valid. Open question for the med team (PDF p.2: "La durée de validité du code");
 * 7 days until they decide.
 */
export const DEFAULT_VALID_DAYS = 7;

export function generateCode(random: (max: number) => number = randomInt): string {
  const pick = () => CODE_ALPHABET[random(CODE_ALPHABET.length)];
  const part = () => Array.from({ length: 4 }, pick).join("");
  return `${part()}-${part()}`;
}

/** Accepts what a patient might type: lower case, spaces, missing or extra dashes. */
export function normalizeCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[\s-]/g, "");
  if (raw.length !== 8) return null;
  const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
  return CODE_PATTERN.test(code) ? code : null;
}

/**
 * Only a hash of each code is stored (like session tokens and caregiver codes): someone who reads the database
 * cannot use an unused code to take over the patient's account.
 */
export const hashActivationCode = (code: string) => createHash("sha256").update(code).digest("hex");

export type ActivationFailure = "invalid-format" | "unknown" | "already-used" | "expired";

export class ActivationError extends Error {
  constructor(public readonly reason: ActivationFailure) {
    super(`Activation refused: ${reason}`);
  }
}

/** Issues a new code for the patient. Any earlier unused code for that patient stops working. */
export async function issueActivationCode(
  db: Db,
  patientId: PatientId,
  opts: { now?: Date; validDays?: number; random?: (max: number) => number } = {},
): Promise<{ code: string; expiresAt: Date }> {
  const now = opts.now ?? new Date();
  const expiresAt = new Date(now.getTime() + (opts.validDays ?? DEFAULT_VALID_DAYS) * 864e5);
  await db
    .update(activationCodes)
    .set({ expiresAt: now })
    .where(and(eq(activationCodes.patientId, patientId), isNull(activationCodes.usedAt), gt(activationCodes.expiresAt, now)));
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode(opts.random);
    const inserted = await db
      .insert(activationCodes)
      .values({ code: hashActivationCode(code), patientId, createdAt: now, expiresAt })
      .onConflictDoNothing()
      .returning({ code: activationCodes.code });
    if (inserted.length) return { code, expiresAt };
  }
  throw new Error("Could not generate a unique activation code");
}

/** Marks the code used and returns its patient. Refuses unknown, used and expired codes. */
export async function redeemActivationCode(db: Db, input: string, now = new Date()): Promise<PatientId> {
  const code = normalizeCode(input);
  if (!code) throw new ActivationError("invalid-format");
  const [used] = await db
    .update(activationCodes)
    .set({ usedAt: now })
    .where(and(eq(activationCodes.code, hashActivationCode(code)), isNull(activationCodes.usedAt), gt(activationCodes.expiresAt, now)))
    .returning({ patientId: activationCodes.patientId });
  if (used) return used.patientId as PatientId;
  const [row] = await db.select().from(activationCodes).where(eq(activationCodes.code, hashActivationCode(code)));
  if (!row) throw new ActivationError("unknown");
  throw new ActivationError(row.usedAt ? "already-used" : "expired");
}
