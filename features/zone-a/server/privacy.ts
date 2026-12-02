import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { hashKey } from "./cache.js";

/**
 * Privacy and integrity helpers for zone A's server.
 * - What goes to the external AI (NVIDIA): never the patient's free text (it may hold names, phone
 *   numbers, places), never names or ids; see EXTERNAL_TEXT_PLACEHOLDER.
 * - A switch to turn every external AI call off (ZONE_A_AI=off), e.g. if a patient or a hospital
 *   refuses processing outside Tunisia: the app then runs on static questions and factual summaries.
 * - Signatures on the AI questions the server issues, so a submission cannot carry a forged
 *   "question de l'assistant" shown to the doctor.
 * - A per-patient cap on AI calls (cost and abuse).
 */

/** What the external AI sees instead of a free-text answer. */
export const EXTERNAL_TEXT_PLACEHOLDER = "[texte libre du patient, non transmis à l'IA]";

export const aiEnabled = (env: NodeJS.ProcessEnv = process.env) => (env.ZONE_A_AI ?? "on").toLowerCase() !== "off";

/**
 * Key for signing AI questions. ZONE_A_SECRET in production; otherwise derived from the database URL so
 * it is stable across restarts of the same deployment (an unfinished questionnaire survives a restart).
 */
export function signingKey(env: NodeJS.ProcessEnv = process.env): { key: Buffer; fromEnv: boolean } {
  if (env.ZONE_A_SECRET) return { key: Buffer.from(env.ZONE_A_SECRET), fromEnv: true };
  return { key: createHash("sha256").update(`zone-a:${env.DATABASE_URL ?? "dev"}`).digest(), fromEnv: false };
}

/** The part of an AI question that is signed: what the doctor will read and rely on. */
type Signable = { id: string; text: { fr: string }; answer: unknown; topic: string; ai: unknown };
const payload = (q: Signable) => hashKey({ id: q.id, fr: q.text.fr, answer: q.answer, topic: q.topic, ai: q.ai });

export function signQuestion(key: Buffer, q: Signable): string {
  return createHmac("sha256", key).update(payload(q)).digest("base64url");
}

export function verifyQuestion(key: Buffer, q: Signable & { sig?: string }): boolean {
  if (!q.sig) return false;
  const expected = Buffer.from(signQuestion(key, q));
  const given = Buffer.from(q.sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** At most `limit` calls per key over a sliding hour. */
export class HourlyLimit {
  private readonly calls = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly now: () => number = Date.now,
  ) {}
  /** Records a call; false when over the limit (the call should not be made). */
  take(key: string): boolean {
    const t = this.now();
    const recent = (this.calls.get(key) ?? []).filter((x) => t - x < 3_600_000);
    if (recent.length >= this.limit) {
      this.calls.set(key, recent);
      return false;
    }
    recent.push(t);
    this.calls.set(key, recent);
    return true;
  }
}

/** AI question requests allowed per patient per hour (a questionnaire uses about 10). */
export const AI_CALLS_PER_PATIENT_PER_HOUR = 60;
