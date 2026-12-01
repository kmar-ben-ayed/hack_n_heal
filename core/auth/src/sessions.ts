import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { sessions, type Db } from "@hk/db";

export type Role = "doctor" | "patient";
export interface Session { role: Role; subjectId: string; expiresAt: Date }

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const TTL_DAYS: Record<Role, number> = { doctor: 1, patient: 180 };

export async function createSession(db: Db, role: Role, subjectId: string, now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + TTL_DAYS[role] * 864e5);
  await db.insert(sessions).values({ tokenHash: hash(token), role, subjectId, createdAt: now, expiresAt });
  return { token, expiresAt };
}

export async function resolveSession(db: Db, token: string, now = new Date()): Promise<Session | null> {
  const [row] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, now)));
  return row ? { role: row.role, subjectId: row.subjectId, expiresAt: row.expiresAt } : null;
}
