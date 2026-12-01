import { z } from "zod";
import { EntryId, PatientId, ZoneId } from "./ids.js";

/**
 * One patient input = one journal entry. Every zone writes here so the doctor
 * sees one dated timeline, and every summary claim can link back to entries.
 * The app records only what the patient entered: no inference is stored as an entry.
 */
export const JournalEntry = z.object({
  id: EntryId,
  patientId: PatientId,
  zone: ZoneId,
  /** Namespaced type owned by the zone, e.g. "a.daily-checkin", "b.dose-taken", "c.meal". */
  type: z.string().regex(/^[abc]\.[a-z0-9-]+$|^core\.[a-z0-9-]+$/),
  /** Zone-specific payload; each zone validates it with its own schema. */
  payload: z.record(z.unknown()),
  /** When the patient pressed submit (device clock). */
  submittedAt: z.string().datetime(),
  /** When the server stored it. */
  recordedAt: z.string().datetime(),
  /** Optional: when the patient says it happened (open team decision in the PDF). */
  occurredAt: z.string().datetime().optional(),
  source: z.enum(["patient", "caregiver", "doctor"]),
  inputMode: z.enum(["form", "voice", "photo"]).default("form"),
});
export type JournalEntry = z.infer<typeof JournalEntry>;
