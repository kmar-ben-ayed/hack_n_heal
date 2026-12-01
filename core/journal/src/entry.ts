import { EntryId, JournalEntry, type PatientId, type ZoneId } from "@hk/contracts";

export interface NewEntry {
  patientId: PatientId;
  zone: ZoneId;
  type: string;
  payload: Record<string, unknown>;
  submittedAt?: string;
  occurredAt?: string;
  source?: JournalEntry["source"];
  inputMode?: JournalEntry["inputMode"];
}

/** Builds a valid JournalEntry with a fresh id and timestamps. Throws if the result is invalid. */
export function makeEntry(input: NewEntry, now: () => Date = () => new Date()): JournalEntry {
  const t = now().toISOString();
  return JournalEntry.parse({
    id: EntryId.parse(globalThis.crypto.randomUUID()),
    patientId: input.patientId,
    zone: input.zone,
    type: input.type,
    payload: input.payload,
    submittedAt: input.submittedAt ?? t,
    recordedAt: t,
    occurredAt: input.occurredAt,
    source: input.source ?? "patient",
    inputMode: input.inputMode ?? "form",
  });
}
